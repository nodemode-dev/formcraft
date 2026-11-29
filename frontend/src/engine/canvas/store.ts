import { Emitter, type Unsubscribe } from '../emitter';
import { newId } from '../scene/ids';
import {
  CANVAS_FORMAT, PASTE_OFFSET_PX,
  type BlendMode, type CanvasAspect, type CanvasBase, type CanvasDoc, type CanvasEvents, type CanvasFrame, type CanvasNode, type CanvasRect, type CanvasScene, type MaskStroke, type ResultBundle, type TextAlign,
} from './types';
import {
  MAX_BUNDLES, MAX_MASK_STROKES, MAX_NODES, MAX_PROMPT, NO_BASE_KEY,
  baseKey, blankCanvas, cleanNode, sceneContent, sceneSize, cloneNode, cloneScene, colour, contentSignature, emptyScene, parseCanvas, sceneIsEmpty, serializeCanvas,
} from './doc';
import { SnapshotHistory } from './history';
import { nodeBounds, rectsIntersect, type Rect } from './geometry';
import { newMaskStroke } from './nodes';

export type NodePatch = Partial<{
  x: number; y: number; rotation: number; scaleX: number; scaleY: number; locked: boolean; hidden: boolean; name: string; width: number; height: number;
  fill: string; colour: string; size: number; opacity: number; points: number[];
  asset: { $media: string }; model: { $media: string }; render: { $media: string };
  view: { scale: number; yaw: number; pitch: number; fov: number };
  text: string; font: string; weight: number; align: TextAlign; lineHeight: number;
  alpha: number; blend: BlendMode; group: string; feather: number; invert: boolean;
}>;

export type TransformPatch = { id: string } & Partial<Pick<NodePatch, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>;
export type ZOrder = 'up' | 'down' | 'front' | 'back';

interface Gesture {
  label: string;
  before: CanvasScene;
  key: string;
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class CanvasStore {
  private doc_: CanvasDoc = blankCanvas();
  private readonly emitter = new Emitter<CanvasEvents>();
  private readonly history = new SnapshotHistory();
  private selected_: string[] = [];
  private clipboard_: CanvasNode[] = [];
  private pasteCount = 0;
  private gesture: Gesture | null = null;
  private loadToken = 0;
  private rev_ = 0;
  private touched = false;
  private dirty_ = false;
  private savedSig: string;

  constructor(input?: unknown) {
    if (input !== undefined) this.doc_ = parseCanvas(input);
    this.savedSig = contentSignature(this.doc_);
  }

  on<K extends keyof CanvasEvents>(event: K, fn: (...args: CanvasEvents[K]) => void): Unsubscribe {
    return this.emitter.on(event, fn);
  }

  get doc(): Readonly<CanvasDoc> {
    return this.doc_;
  }

  get base(): Readonly<CanvasBase> | null {
    return this.doc_.base;
  }

  get baseKey(): string {
    return baseKey(this.doc_.base);
  }

  get size(): { width: number; height: number } {
    return sceneSize(this.doc_.base, this.doc_.aspect, this.doc_.scenes[this.baseKey]);
  }

  get content(): CanvasRect {
    return sceneContent(this.doc_.base, this.doc_.aspect, this.doc_.scenes[this.baseKey]);
  }

  get extended(): boolean {
    const s = this.size;
    const c = this.content;
    return c.x > 0 || c.y > 0 || c.x + c.width < s.width || c.y + c.height < s.height;
  }

  groupMembers(id: string): string[] {
    const g = this.node(id)?.group;
    return g ? this.liveScene().nodes.filter((n) => n.group === g).map((n) => n.id) : [id];
  }

  get background(): string {
    return this.doc_.background;
  }

  get aspect(): CanvasAspect {
    return this.doc_.aspect;
  }

  get scene(): Readonly<CanvasScene> {
    return this.liveScene();
  }

  get nodes(): ReadonlyArray<Readonly<CanvasNode>> {
    return this.liveScene().nodes;
  }

  get mask(): ReadonlyArray<Readonly<MaskStroke>> {
    return this.liveScene().mask;
  }

  get revision(): number {
    return this.rev_;
  }

  get editing(): boolean {
    return this.gesture !== null;
  }

  get selected(): readonly string[] {
    return this.selected_;
  }

  get hasSelection(): boolean {
    return this.selected_.length > 0;
  }

  get dirty(): boolean {
    return this.dirty_;
  }

  get canUndo(): boolean {
    return this.history.canUndo && !this.gesture;
  }

  get canRedo(): boolean {
    return this.history.canRedo && !this.gesture;
  }

  get undoLabel(): string | null {
    return this.history.undoLabel;
  }

  get redoLabel(): string | null {
    return this.history.redoLabel;
  }

  get historySize(): number {
    return this.history.size;
  }

  get clipboardCount(): number {
    return this.clipboard_.length;
  }

  node(id: string): Readonly<CanvasNode> | undefined {
    return this.liveScene().nodes.find((n) => n.id === id);
  }

  selectedNodes(): Array<Readonly<CanvasNode>> {
    const set = new Set(this.selected_);
    return this.liveScene().nodes.filter((n) => set.has(n.id));
  }

  isSelected(id: string): boolean {
    return this.selected_.includes(id);
  }

  sceneOf(key: string): Readonly<CanvasScene> | undefined {
    return this.doc_.scenes[key];
  }

  // ---- loading and saving

  load(input: unknown): void {
    this.gesture = null;
    this.doc_ = parseCanvas(input);
    this.selected_ = [];
    this.clipboard_ = [];
    this.pasteCount = 0;
    this.history.clear();
    this.loadToken++;
    this.rev_++;
    this.savedSig = contentSignature(this.doc_);
    const was = this.dirty_;
    this.dirty_ = false;
    this.emitter.emit('reset');
    this.emitter.emit('selection', this.selected_);
    this.emitter.emit('history');
    if (was) this.emitter.emit('dirty', false);
  }

  serialize(): CanvasDoc {
    return serializeCanvas(this.doc_);
  }

  markSaved(): void {
    this.savedSig = contentSignature(this.doc_);
    this.checkDirty();
  }

  // ---- base and per-base scenes

  nextLoad(): number {
    return ++this.loadToken;
  }

  isCurrentLoad(token: number): boolean {
    return token === this.loadToken;
  }

  invalidateLoads(): void {
    this.loadToken++;
  }

  setBase(base: CanvasBase | null, token?: number): boolean {
    if (token !== undefined && token !== this.loadToken) return false;
    if (token === undefined) this.loadToken++;
    const clean = base ? this.cleanBase(base) : null;
    if (base && !clean) return false;
    if (baseKey(clean) === this.baseKey) return true;
    this.dropGesture();
    this.doc_.base = clean;
    this.liveScene();
    const hadSelection = this.selected_.length > 0;
    this.selected_ = [];
    this.pasteCount = 0;
    const hadHistory = this.history.clear();
    this.rev_++;
    this.emitter.emit('base');
    this.emitter.emit('scene');
    if (hadSelection) this.emitter.emit('selection', this.selected_);
    if (hadHistory) this.emitter.emit('history');
    this.checkDirty();
    return true;
  }

  setAspect(aspect: CanvasAspect): void {
    if (aspect === this.doc_.aspect || !['3:2', '2:3', '1:1'].includes(aspect)) return;
    const before = this.size;
    this.doc_.aspect = aspect;
    const after = this.size;
    if (before.width !== after.width || before.height !== after.height) {
      this.rev_++;
      this.emitter.emit('base');
      this.emitter.emit('scene');
    }
    this.checkDirty();
  }

  setBackground(value: string): void {
    const c = colour(value, this.doc_.background);
    if (c === this.doc_.background) return;
    this.doc_.background = c;
    this.rev_++;
    this.emitter.emit('scene');
    this.checkDirty();
  }

  // ---- selection

  select(ids: readonly string[]): void {
    const live = new Set(this.liveScene().nodes.map((n) => n.id));
    const next: string[] = [];
    for (const id of ids) if (live.has(id) && !next.includes(id)) next.push(id);
    this.setSelection(next);
  }

  addToSelection(ids: readonly string[]): void {
    this.select([...this.selected_, ...ids]);
  }

  toggleSelection(id: string): void {
    this.select(this.selected_.includes(id) ? this.selected_.filter((s) => s !== id) : [...this.selected_, id]);
  }

  selectAll(): void {
    this.select(this.liveScene().nodes.map((n) => n.id));
  }

  clearSelection(): void {
    this.setSelection([]);
  }

  selectInRect(rect: Rect, additive = false): string[] {
    const hit = this.liveScene().nodes.filter((n) => !(n.kind === 'line' && n.erase) && rectsIntersect(rect, nodeBounds(n))).map((n) => n.id);
    this.select(additive ? [...this.selected_, ...hit] : hit);
    return hit;
  }

  // ---- gestures

  begin(label: string): boolean {
    if (this.gesture) return false;
    this.gesture = { label, before: cloneScene(this.liveScene()), key: this.baseKey };
    return true;
  }

  commit(): boolean {
    const g = this.gesture;
    if (!g) return false;
    this.gesture = null;
    if (g.key !== this.baseKey || sameJson(g.before, this.liveScene())) return false;
    this.history.push(g.label, g.before);
    this.afterRecorded();
    return true;
  }

  cancel(): boolean {
    const g = this.gesture;
    if (!g) return false;
    this.gesture = null;
    if (g.key !== this.baseKey) return false;
    if (sameJson(g.before, this.liveScene())) return false;
    this.doc_.scenes[g.key] = g.before;
    this.rev_++;
    this.pruneSelection();
    this.emitter.emit('scene');
    return true;
  }

  // ---- history

  undo(): boolean {
    if (this.gesture) return false;
    const prev = this.history.undo(cloneScene(this.liveScene()));
    return prev ? this.restore(prev) : false;
  }

  redo(): boolean {
    if (this.gesture) return false;
    const next = this.history.redo(cloneScene(this.liveScene()));
    return next ? this.restore(next) : false;
  }

  // ---- node operations

  addNode(node: CanvasNode, select = false): CanvasNode | null {
    const out = this.addNodes([node], select);
    return out[0] ?? null;
  }

  addNodes(nodes: readonly CanvasNode[], select = false): CanvasNode[] {
    return this.edit('Add', (s) => {
      const added: CanvasNode[] = [];
      const seen = new Set(s.nodes.map((n) => n.id));
      for (const raw of nodes) {
        if (s.nodes.length >= MAX_NODES) break;
        const n = cleanNode(raw, seen);
        if (!n) continue;
        s.nodes.push(n);
        added.push(n);
      }
      if (added.length) this.touch();
      return added;
    }, (added) => {
      if (select && added.length) this.setSelection(added.map((n) => n.id));
    });
  }

  updateNode(id: string, patch: NodePatch): boolean {
    return this.edit('Edit', (s) => this.patchNode(s, id, patch));
  }

  updateNodes(patches: ReadonlyArray<{ id: string; patch: NodePatch }>, label = 'Edit'): number {
    return this.edit(label, (s) => {
      let n = 0;
      for (const p of patches) if (this.patchNode(s, p.id, p.patch)) n++;
      return n;
    });
  }

  transformNodes(updates: readonly TransformPatch[], label = 'Transform'): number {
    return this.edit(label, (s) => {
      let n = 0;
      for (const u of updates) {
        const cur = s.nodes.find((x) => x.id === u.id);
        if (!cur || cur.locked) continue;
        const { id: _id, ...patch } = u;
        if (this.patchNode(s, u.id, patch)) n++;
      }
      return n;
    });
  }

  moveBy(ids: readonly string[], dx: number, dy: number): number {
    return this.edit('Move', (s) => {
      let n = 0;
      const set = new Set(ids);
      for (const node of s.nodes) {
        if (!set.has(node.id) || node.locked) continue;
        if (this.patchNode(s, node.id, { x: node.x + dx, y: node.y + dy })) n++;
      }
      return n;
    });
  }

  moveUp(ids: readonly string[] = this.selected_): boolean {
    return this.reorder(ids, 'up');
  }

  moveDown(ids: readonly string[] = this.selected_): boolean {
    return this.reorder(ids, 'down');
  }

  toFront(ids: readonly string[] = this.selected_): boolean {
    return this.reorder(ids, 'front');
  }

  toBack(ids: readonly string[] = this.selected_): boolean {
    return this.reorder(ids, 'back');
  }

  reorder(ids: readonly string[], mode: ZOrder): boolean {
    const label = mode === 'up' ? 'Bring forward' : mode === 'down' ? 'Send backward' : mode === 'front' ? 'Bring to front' : 'Send to back';
    return this.edit(label, (s) => {
      const pick = new Set(s.nodes.filter((n) => ids.includes(n.id) && !n.locked).map((n) => n.id));
      if (!pick.size) return false;
      const before = s.nodes.map((n) => n.id);
      const list = s.nodes;
      if (mode === 'front' || mode === 'back') {
        const sel = list.filter((n) => pick.has(n.id));
        const rest = list.filter((n) => !pick.has(n.id));
        s.nodes = mode === 'front' ? [...rest, ...sel] : [...sel, ...rest];
      } else if (mode === 'up') {
        for (let i = list.length - 2; i >= 0; i--) if (pick.has(list[i].id) && !pick.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]];
      } else {
        for (let i = 1; i < list.length; i++) if (pick.has(list[i].id) && !pick.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]];
      }
      const changed = !sameJson(before, s.nodes.map((n) => n.id));
      if (changed) this.touch();
      return changed;
    });
  }

  moveTo(ids: readonly string[], index: number): boolean {
    return this.edit('Reorder layers', (s) => {
      const pick = new Set(ids);
      const sel = s.nodes.filter((n) => pick.has(n.id));
      if (!sel.length) return false;
      const before = s.nodes.map((n) => n.id);
      const below = s.nodes.slice(0, Math.max(0, Math.min(s.nodes.length, index))).filter((n) => !pick.has(n.id));
      const above = s.nodes.slice(Math.max(0, Math.min(s.nodes.length, index))).filter((n) => !pick.has(n.id));
      s.nodes = [...below, ...sel, ...above];
      const changed = !sameJson(before, s.nodes.map((n) => n.id));
      if (changed) this.touch();
      return changed;
    });
  }

  lock(ids: readonly string[] = this.selected_): number {
    return this.setLocked(ids, true);
  }

  unlock(ids: readonly string[] = this.selected_): number {
    return this.setLocked(ids, false);
  }

  duplicate(ids: readonly string[] = this.selected_): CanvasNode[] {
    const out = this.edit('Duplicate', (s) => {
      const set = new Set(ids);
      const copies = s.nodes.filter((n) => set.has(n.id)).map((n) => this.offsetCopy(n, PASTE_OFFSET_PX));
      return this.append(s, copies);
    });
    if (out.length) this.setSelection(out.map((n) => n.id));
    return out;
  }

  delete(ids: readonly string[] = this.selected_): number {
    return this.edit('Delete', (s) => {
      const set = new Set(ids);
      const keep = s.nodes.filter((n) => !set.has(n.id) || n.locked);
      const removed = s.nodes.length - keep.length;
      if (removed) {
        s.nodes = keep;
        this.touch();
      }
      return removed;
    });
  }

  copy(ids: readonly string[] = this.selected_): number {
    const set = new Set(ids);
    this.clipboard_ = this.liveScene().nodes.filter((n) => set.has(n.id)).map((n) => cloneNode(n));
    this.pasteCount = 0;
    return this.clipboard_.length;
  }

  paste(): CanvasNode[] {
    if (!this.clipboard_.length) return [];
    const offset = PASTE_OFFSET_PX * (this.pasteCount + 1);
    const out = this.edit('Paste', (s) => this.append(s, this.clipboard_.map((n) => this.offsetCopy(n, offset))));
    if (out.length) {
      this.pasteCount++;
      this.setSelection(out.map((n) => n.id));
    }
    return out;
  }

  recolourShapes(fill: string, ids: readonly string[] = this.selected_): number {
    const c = colour(fill, '');
    if (!c) return 0;
    return this.edit('Recolour', (s) => {
      const set = new Set(ids);
      let n = 0;
      for (const node of s.nodes) {
        if (node.kind === 'shape' && set.has(node.id) && node.fill !== c) {
          node.fill = c;
          n++;
        }
      }
      if (n) this.touch();
      return n;
    });
  }

  groupNodes(ids: readonly string[] = this.selected_): string | null {
    const gid = newId();
    const done = this.edit('Group', (s) => {
      const pick = new Set(ids);
      const sel = s.nodes.filter((n) => pick.has(n.id));
      if (sel.length < 2) return false;
      const top = s.nodes.findIndex((n) => n.id === sel[sel.length - 1].id);
      const below = s.nodes.slice(0, top + 1).filter((n) => !pick.has(n.id));
      const above = s.nodes.slice(top + 1).filter((n) => !pick.has(n.id));
      for (const n of sel) n.group = gid;
      s.nodes = [...below, ...sel, ...above];
      this.touch();
      return true;
    });
    return done ? gid : null;
  }

  ungroup(ids: readonly string[] = this.selected_): number {
    return this.edit('Ungroup', (s) => {
      const pick = new Set(ids);
      const groups = new Set(s.nodes.filter((n) => pick.has(n.id) && n.group).map((n) => n.group));
      let n = 0;
      for (const node of s.nodes) {
        if (node.group && groups.has(node.group)) {
          delete node.group;
          n++;
        }
      }
      if (n) this.touch();
      return n;
    });
  }

  flip(axis: 'x' | 'y', ids: readonly string[] = this.selected_): number {
    const nodes = this.liveScene().nodes.filter((n) => ids.includes(n.id) && !n.locked);
    if (!nodes.length) return 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const n of nodes) {
      const b = nodeBounds(n);
      lo = Math.min(lo, axis === 'x' ? b.x : b.y);
      hi = Math.max(hi, axis === 'x' ? b.x + b.width : b.y + b.height);
    }
    const mid = lo + hi;
    return this.updateNodes(
      nodes.map((n) => ({
        id: n.id,
        patch: axis === 'x' ? { x: mid - n.x, rotation: -n.rotation, scaleX: -n.scaleX } : { y: mid - n.y, rotation: -n.rotation, scaleY: -n.scaleY },
      })),
      axis === 'x' ? 'Flip horizontal' : 'Flip vertical',
    );
  }

  replaceNodes(ids: readonly string[], node: CanvasNode, label: string): CanvasNode | null {
    const out = this.edit(label, (s) => {
      const pick = new Set(ids);
      const at = s.nodes.findIndex((n) => pick.has(n.id));
      if (at < 0) return null;
      const keep = s.nodes.filter((n) => !pick.has(n.id));
      const seen = new Set(keep.map((n) => n.id));
      const clean = cleanNode(node, seen);
      if (!clean) return null;
      const index = s.nodes.slice(0, at).filter((n) => !pick.has(n.id)).length;
      keep.splice(index, 0, clean);
      s.nodes = keep;
      this.touch();
      return clean;
    });
    if (out) this.setSelection([out.id]);
    return out;
  }

  setFrame(rect: CanvasRect, label = 'Crop'): boolean {
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (!this.doc_.base || w < 1 || h < 1 || w > 16384 || h > 16384) return false;
    const dx = Math.round(rect.x);
    const dy = Math.round(rect.y);
    const was = this.content;
    const cur = this.size;
    if (!dx && !dy && w === cur.width && h === cur.height) return false;
    return this.edit(label, (s) => {
      for (const n of s.nodes) {
        n.x -= dx;
        n.y -= dy;
      }
      for (const m of s.mask) for (let i = 0; i + 1 < m.points.length; i += 2) {
        m.points[i] -= dx;
        m.points[i + 1] -= dy;
      }
      const frame: CanvasFrame = { width: w, height: h, content: { x: was.x - dx, y: was.y - dy, width: was.width, height: was.height } };
      s.frame = frame;
      this.touch();
      return true;
    });
  }

  // ---- mask

  addMaskStroke(stroke: Omit<MaskStroke, 'id'> & { id?: string }): MaskStroke | null {
    return this.edit('Mask', (s) => {
      if (s.mask.length >= MAX_MASK_STROKES) return null;
      const cleaned = parseCanvas({ scenes: { k: { mask: [{ ...newMaskStroke(stroke.points, stroke.size, stroke.mode), fill: stroke.fill, invert: stroke.invert, feather: stroke.feather, ...(stroke.id ? { id: stroke.id } : {}) }] } } }).scenes.k.mask[0];
      if (!cleaned) return null;
      if (s.mask.some((m) => m.id === cleaned.id)) cleaned.id = newId();
      s.mask.push(cleaned);
      this.touch();
      return cleaned;
    });
  }

  removeMaskStrokes(ids: readonly string[]): number {
    return this.edit('Delete mask', (s) => {
      const set = new Set(ids);
      const keep = s.mask.filter((m) => !set.has(m.id));
      const removed = s.mask.length - keep.length;
      if (removed) {
        s.mask = keep;
        this.touch();
      }
      return removed;
    });
  }

  clearMask(): number {
    return this.edit('Clear mask', (s) => {
      const n = s.mask.length;
      if (n) {
        s.mask = [];
        this.touch();
      }
      return n;
    });
  }

  // ---- resets

  resetCanvas(): boolean {
    return this.edit('Reset canvas', (s) => {
      if (sceneIsEmpty(s)) return false;
      s.nodes = [];
      s.mask = [];
      delete s.frame;
      this.touch();
      return true;
    });
  }

  resetAll(): void {
    this.gesture = null;
    this.doc_ = blankCanvas();
    this.selected_ = [];
    this.clipboard_ = [];
    this.pasteCount = 0;
    this.history.clear();
    this.loadToken++;
    this.rev_++;
    this.emitter.emit('reset');
    this.emitter.emit('base');
    this.emitter.emit('scene');
    this.emitter.emit('selection', this.selected_);
    this.emitter.emit('results');
    this.emitter.emit('history');
    this.checkDirty();
  }

  // ---- results

  get results(): ReadonlyArray<Readonly<ResultBundle>> {
    return this.doc_.results;
  }

  get pending(): ReadonlyArray<Readonly<ResultBundle>> {
    return this.doc_.results.filter((b) => b.status === 'pending');
  }

  resultsView(): Array<Readonly<ResultBundle>> {
    const pending = this.doc_.results.filter((b) => b.status === 'pending').reverse();
    const rest = this.doc_.results.filter((b) => b.status !== 'pending').reverse();
    return [...pending, ...rest];
  }

  bundleByJob(jobId: string): Readonly<ResultBundle> | undefined {
    return this.doc_.results.find((b) => b.jobId === jobId);
  }

  addPending(jobId: string, count: number, prompt: string): ResultBundle | null {
    if (!jobId || this.bundleByJob(jobId)) return null;
    const bundle: ResultBundle = {
      id: newId(), jobId, status: 'pending', count: Math.max(1, Math.min(16, Math.round(Number.isFinite(count) ? count : 1))), media: [],
      prompt: prompt.slice(0, MAX_PROMPT), error: null, createdAt: new Date().toISOString(),
    };
    this.doc_.results.push(bundle);
    if (this.doc_.results.length > MAX_BUNDLES) {
      const idx = this.doc_.results.findIndex((b) => b.status !== 'pending');
      if (idx >= 0) this.doc_.results.splice(idx, 1);
    }
    this.resultsChanged();
    return bundle;
  }

  resolveBundle(jobId: string, media: readonly string[]): ResultBundle | null {
    const b = this.doc_.results.find((x) => x.jobId === jobId);
    if (!b) return null;
    const ids = media.filter((m) => typeof m === 'string' && m.length > 0).slice(0, 16);
    if (!ids.length) return this.failBundle(jobId, 'No images came back');
    b.status = 'done';
    b.media = ids;
    b.error = null;
    this.resultsChanged();
    return b;
  }

  failBundle(jobId: string, error: string): ResultBundle | null {
    const b = this.doc_.results.find((x) => x.jobId === jobId);
    if (!b) return null;
    b.status = 'failed';
    b.error = (error || 'Generation failed').slice(0, MAX_PROMPT);
    this.resultsChanged();
    return b;
  }

  removeBundle(id: string): boolean {
    const i = this.doc_.results.findIndex((b) => b.id === id);
    if (i < 0) return false;
    this.doc_.results.splice(i, 1);
    this.resultsChanged();
    return true;
  }

  reconcilePending(isLive: (jobId: string) => boolean): number {
    let n = 0;
    for (const b of this.doc_.results) {
      if (b.status === 'pending' && !isLive(b.jobId)) {
        b.status = 'failed';
        b.error = 'Interrupted';
        n++;
      }
    }
    if (n) this.resultsChanged();
    return n;
  }

  // ---- internals

  private cleanBase(base: CanvasBase): CanvasBase | null {
    const doc = parseCanvas({ base });
    return doc.base;
  }

  private liveScene(): CanvasScene {
    const key = this.baseKey;
    return (this.doc_.scenes[key] ??= emptyScene());
  }

  private touch(): void {
    this.touched = true;
  }

  private edit<T>(label: string, fn: (s: CanvasScene) => T, after?: (out: T) => void): T {
    const s = this.liveScene();
    const recording = !this.gesture;
    const before = recording ? cloneScene(s) : null;
    this.touched = false;
    const out = fn(this.liveScene());
    if (!this.touched) return out;
    this.touched = false;
    this.rev_++;
    if (recording && before) this.history.push(label, before);
    this.pruneSelection();
    after?.(out);
    this.emitter.emit('scene');
    if (recording) this.afterRecorded();
    return out;
  }

  private afterRecorded(): void {
    this.emitter.emit('history');
    this.checkDirty();
  }

  private patchNode(s: CanvasScene, id: string, patch: NodePatch): boolean {
    const i = s.nodes.findIndex((n) => n.id === id);
    if (i < 0) return false;
    const cur = s.nodes[i];
    const merged: Record<string, unknown> = { ...cur };
    const allowed = new Set(['x', 'y', 'rotation', 'scaleX', 'scaleY', 'locked', 'hidden', 'name', 'alpha', 'blend', 'group']);
    if (cur.kind === 'image') ['width', 'height', 'asset'].forEach((k) => allowed.add(k));
    else if (cur.kind === 'shape') ['width', 'height', 'fill', 'points', 'feather', 'invert'].forEach((k) => allowed.add(k));
    else if (cur.kind === 'text') ['width', 'height', 'text', 'font', 'size', 'weight', 'colour', 'align', 'lineHeight'].forEach((k) => allowed.add(k));
    else if (cur.kind === 'line') ['colour', 'size', 'opacity', 'points'].forEach((k) => allowed.add(k));
    else ['width', 'height', 'model', 'render', 'view'].forEach((k) => allowed.add(k));
    for (const [k, v] of Object.entries(patch)) if (allowed.has(k) && v !== undefined) merged[k] = v;
    const next = cleanNode(merged, new Set());
    if (!next) return false;
    next.id = cur.id;
    if (sameJson(next, cur)) return false;
    s.nodes[i] = next;
    this.touch();
    return true;
  }

  private setLocked(ids: readonly string[], value: boolean): number {
    return this.edit(value ? 'Lock' : 'Unlock', (s) => {
      const set = new Set(ids);
      let n = 0;
      for (const node of s.nodes) {
        if (set.has(node.id) && node.locked !== value) {
          node.locked = value;
          n++;
        }
      }
      if (n) this.touch();
      return n;
    });
  }

  private offsetCopy(n: CanvasNode, offset: number): CanvasNode {
    const c = cloneNode(n);
    c.id = newId();
    c.locked = false;
    c.x += offset;
    c.y += offset;
    return c;
  }

  private append(s: CanvasScene, copies: CanvasNode[]): CanvasNode[] {
    const added: CanvasNode[] = [];
    for (const c of copies) {
      if (s.nodes.length >= MAX_NODES) break;
      s.nodes.push(c);
      added.push(c);
    }
    if (added.length) this.touch();
    return added;
  }

  private restore(scene: CanvasScene): boolean {
    this.doc_.scenes[this.baseKey] = scene;
    this.rev_++;
    const hadSelection = this.selected_.length > 0;
    this.selected_ = [];
    this.emitter.emit('scene');
    if (hadSelection) this.emitter.emit('selection', this.selected_);
    this.afterRecorded();
    return true;
  }

  private dropGesture(): void {
    if (this.gesture) this.cancel();
  }

  private setSelection(next: string[]): void {
    if (sameJson(next, this.selected_)) return;
    this.selected_ = next;
    this.emitter.emit('selection', this.selected_);
  }

  private pruneSelection(): void {
    if (!this.selected_.length) return;
    const live = new Set(this.liveScene().nodes.map((n) => n.id));
    const next = this.selected_.filter((id) => live.has(id));
    if (next.length !== this.selected_.length) this.setSelection(next);
  }

  private resultsChanged(): void {
    this.emitter.emit('results');
    this.checkDirty();
  }

  private checkDirty(): void {
    const now = contentSignature(this.doc_) !== this.savedSig;
    if (now === this.dirty_) return;
    this.dirty_ = now;
    this.emitter.emit('dirty', now);
  }
}

export { CANVAS_FORMAT, NO_BASE_KEY };
