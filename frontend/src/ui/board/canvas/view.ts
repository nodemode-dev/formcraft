import type { BoardNode, Viewport } from '../../../engine/board/types';
import { Emitter } from '../../../engine/emitter';
import { toast } from '../../toasts';
import { t } from '../../i18n';
import { alignNodes, connectNodes, distributeNodes, duplicateNodes, toggleLock, unlockAll, type Align, type Axis } from './arrange';
import { TextEditor } from './editor';
import { Tree, clamp, pointInPoly, polyHitsRect, rectsIntersect, type Pt, type Rect } from './geom';
import { boxOfRect, type TransformBox } from './handles';
import { MediaCache } from './media';
import { autoGroup, packCollage, pickTargets } from './layout';
import { applyBox, fitToGrid, groupNodes, mediaNode, removeWithDescendants, textNode, ungroupNodes, worldBox } from './ops';
import type { CanvasPort } from './port';
import { Renderer } from './render';
import type { Guide } from './snap';
import { fitHeight, TEXT_DEFAULT } from './text';

export type Tool = 'select' | 'lasso' | 'text';

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
export const ZOOM_STEP = 1.1;
export const FIT_PAD = 48;
const SAVE_VIEW_MS = 220;
const FLASH_MS = 700;

export class CanvasView {
  readonly events = new Emitter<{ change: []; tool: []; live: [] }>();
  readonly videos = new Map<string, HTMLVideoElement>();
  readonly media: MediaCache;
  readonly renderer: Renderer;
  readonly editor: TextEditor;
  tool: Tool = 'select';
  hover: string | null = null;
  guides: Guide[] = [];
  marquee: Rect | null = null;
  lasso: Pt[] | null = null;
  draft: BoardNode[] | null = null;
  vp: Viewport;
  private treeCache: Tree | null = null;
  private treeFor: readonly BoardNode[] | null = null;
  private raf = 0;
  private saveTimer = 0;
  private flashTimer = 0;
  private disposed = false;
  private offscreenShown = false;
  frames = 0;

  get selection(): ReadonlySet<string> {
    return this.port.selection();
  }

  get alive(): boolean {
    return !this.disposed;
  }

  constructor(readonly port: CanvasPort, readonly canvas: HTMLCanvasElement, layer: HTMLElement, private readonly onOffscreen: (shown: boolean) => void) {
    this.media = new MediaCache(() => this.invalidate());
    this.renderer = new Renderer(canvas, this.media);
    this.vp = { ...port.viewport() };
    this.editor = new TextEditor(layer, {
      commit: (id, text, height, isNew) => this.commitText(id, text, height, isNew),
      cancel: (id, isNew) => this.cancelText(id, isNew),
    });
  }

  nodes(): readonly BoardNode[] {
    return this.draft ?? this.port.nodes();
  }

  tree(): Tree {
    const list = this.nodes();
    if (!this.treeCache || this.treeFor !== list) {
      this.treeCache = new Tree(list);
      this.treeFor = list;
    }
    return this.treeCache;
  }

  touch(): void {
    this.treeFor = null;
    this.invalidate();
  }

  invalidate(): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.frame();
    });
  }

  private frame(): void {
    if (this.disposed) return;
    this.frames++;
    const tree = this.tree();
    this.renderer.draw({
      tree,
      vp: this.vp,
      selection: this.selection,
      hover: this.hover,
      box: this.transformBox(tree),
      guides: this.guides,
      marquee: this.marquee,
      lasso: this.lasso,
      editing: this.editor.id,
      videos: this.videos,
    });
    this.checkOffscreen(tree);
    if (this.videos.size) this.invalidate();
  }

  private checkOffscreen(tree: Tree): void {
    let shown = false;
    if (tree.top.length) {
      const z = this.vp.zoom;
      const view: Rect = { x: -this.vp.x / z, y: -this.vp.y / z, w: this.renderer.width / z, h: this.renderer.height / z };
      shown = !tree.top.some((n) => rectsIntersect(tree.bounds(n), view));
    }
    if (shown !== this.offscreenShown) {
      this.offscreenShown = shown;
      this.onOffscreen(shown);
    }
  }

  transformBox(tree: Tree): TransformBox | null {
    const ids = this.topSelection(tree);
    if (!ids.length || ids.some((id) => tree.byId.get(id)?.locked)) return null;
    if (ids.length === 1) {
      const n = tree.byId.get(ids[0]);
      if (!n) return null;
      const m = tree.world(n);
      const c = { x: m[0] * (n.width / 2) + m[2] * (n.height / 2) + m[4], y: m[1] * (n.width / 2) + m[3] * (n.height / 2) + m[5] };
      return { cx: c.x, cy: c.y, w: n.width, h: n.height, rot: n.rotation };
    }
    const box = worldBox(tree, ids);
    return box ? boxOfRect(box) : null;
  }

  topSelection(tree: Tree = this.tree()): string[] {
    return tree.top.filter((n) => this.selection.has(n.id)).map((n) => n.id);
  }

  resize(w: number, h: number): void {
    this.renderer.resize(w, h);
    this.syncEditor();
    this.invalidate();
  }

  repaintTheme(): void {
    this.renderer.readPalette();
    this.invalidate();
  }

  toWorld(clientX: number, clientY: number): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.vp.x) / this.vp.zoom, y: (clientY - r.top - this.vp.y) / this.vp.zoom };
  }

  viewCentre(): Pt {
    return { x: (this.renderer.width / 2 - this.vp.x) / this.vp.zoom, y: (this.renderer.height / 2 - this.vp.y) / this.vp.zoom };
  }

  setViewport(v: Viewport, persist = true): void {
    this.vp = { x: v.x, y: v.y, zoom: clamp(v.zoom, ZOOM_MIN, ZOOM_MAX) };
    this.syncEditor();
    this.invalidate();
    this.events.emit('change');
    if (!persist) return;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flushViewport(), SAVE_VIEW_MS);
  }

  flushViewport(): void {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    const cur = this.port.viewport();
    if (cur.x === this.vp.x && cur.y === this.vp.y && cur.zoom === this.vp.zoom) return;
    this.port.setViewport({ ...this.vp });
  }

  adoptViewport(): void {
    const v = this.port.viewport();
    if (v.x === this.vp.x && v.y === this.vp.y && v.zoom === this.vp.zoom) return;
    this.vp = { ...v };
    this.syncEditor();
    this.invalidate();
    this.events.emit('change');
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const z = clamp(this.vp.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    if (z === this.vp.zoom) return;
    const wx = (sx - this.vp.x) / this.vp.zoom;
    const wy = (sy - this.vp.y) / this.vp.zoom;
    this.setViewport({ x: sx - wx * z, y: sy - wy * z, zoom: z });
  }

  panBy(dx: number, dy: number): void {
    this.setViewport({ x: this.vp.x + dx, y: this.vp.y + dy, zoom: this.vp.zoom });
  }

  fit(): void {
    const tree = this.tree();
    const box = worldBox(tree, tree.top.map((n) => n.id));
    const W = this.renderer.width;
    const H = this.renderer.height;
    if (!box || !(box.w > 0) || !(box.h > 0) || W <= 0 || H <= 0) {
      this.setViewport({ x: W / 2, y: H / 2, zoom: 1 });
      return;
    }
    const z = clamp(Math.min((W - FIT_PAD * 2) / box.w, (H - FIT_PAD * 2) / box.h), ZOOM_MIN, ZOOM_MAX);
    this.setViewport({ x: W / 2 - (box.x + box.w / 2) * z, y: H / 2 - (box.y + box.h / 2) * z, zoom: z });
  }

  resetView(): void {
    this.setViewport({ x: 0, y: 0, zoom: 1 });
  }

  setTool(tool: Tool): void {
    if (this.tool === tool) return;
    this.tool = tool;
    this.events.emit('tool');
    this.events.emit('change');
  }

  select(ids: Iterable<string>): void {
    const next = Array.from(new Set(ids));
    const cur = this.selection;
    if (next.length === cur.size && next.every((id) => cur.has(id))) return;
    this.port.select(next);
    this.invalidate();
  }

  selectAll(): void {
    this.select(this.tree().top.map((n) => n.id));
  }

  clearSelection(): void {
    this.select([]);
  }

  commit(next: BoardNode[]): void {
    this.draft = null;
    this.port.commit(next);
    this.touch();
  }

  deleteSelection(): void {
    const tree = this.tree();
    const ids = this.topSelection(tree).filter((id) => !tree.byId.get(id)?.locked);
    const arrows = new Set(this.port.nodes().filter((n) => n.kind === 'arrow' && this.selection.has(n.id)).map((n) => n.id));
    if (!ids.length && !arrows.size) {
      if (this.selection.size) toast(t('Locked items cannot be deleted. Unlock them first.'), 'info', { key: 'bc-locked' });
      return;
    }
    this.select([]);
    this.commit(removeWithDescendants(this.port.nodes(), new Set(ids)).filter((n) => !arrows.has(n.id)));
  }

  private flash(guides: Guide[]): void {
    this.guides = guides;
    this.invalidate();
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.guides = [];
      this.invalidate();
    }, FLASH_MS);
  }

  align(how: Align): void {
    const res = alignNodes(this.port.nodes(), this.topSelection(), how);
    if (!res) {
      toast(t('Select two or more unlocked items to align them.'), 'info', { key: 'bc-align' });
      return;
    }
    this.commit(res.nodes);
    this.flash(res.guides);
  }

  distribute(axis: Axis): void {
    const next = distributeNodes(this.port.nodes(), this.topSelection(), axis);
    if (!next) {
      toast(t('Select three or more unlocked items to space them evenly.'), 'info', { key: 'bc-align' });
      return;
    }
    this.commit(next);
  }

  toggleLock(): void {
    const res = toggleLock(this.port.nodes(), this.topSelection());
    if (!res) return;
    this.commit(res.nodes);
    toast(res.locked ? t('Locked. Locked items cannot be moved or deleted.') : t('Unlocked.'), 'info', { key: 'bc-lock' });
  }

  unlockAll(): void {
    const next = unlockAll(this.port.nodes());
    if (next) this.commit(next);
  }

  hasLocked(): boolean {
    return this.port.nodes().some((n) => n.locked);
  }

  connect(): void {
    const tree = this.tree();
    const ids = Array.from(this.selection).filter((id) => tree.byId.has(id) && !tree.byId.get(id)?.parent);
    const next = connectNodes(this.port.nodes(), ids);
    if (!next) {
      toast(t('Select two or more items to connect them with arrows.'), 'info', { key: 'bc-connect' });
      return;
    }
    this.commit(next);
  }

  duplicate(): void {
    const roots = this.topSelection();
    if (!roots.length) return;
    const res = duplicateNodes(this.port.nodes(), roots, { x: 24, y: 24 });
    this.commit([...this.port.nodes(), ...res.added]);
    this.select(res.roots);
  }

  group(): void {
    const ids = this.topSelection();
    const res = groupNodes(this.port.nodes(), ids);
    if (!res) return;
    this.commit(res.nodes);
    this.select([res.id]);
  }

  ungroup(): void {
    const res = ungroupNodes(this.port.nodes(), this.topSelection());
    if (!res) return;
    this.commit(res.nodes);
    this.select(res.ids);
  }

  canGroup(): boolean {
    return this.topSelection().length >= 2;
  }

  canUngroup(): boolean {
    const tree = this.tree();
    return this.topSelection(tree).some((id) => tree.byId.get(id)?.kind === 'group');
  }

  layoutReady(): boolean {
    const tree = this.tree();
    return tree.top.length >= 2;
  }

  fitToGrid(): void {
    const nodes = this.port.nodes();
    const sel = new Set(this.topSelection());
    if (!nodes.length) return;
    this.commit(fitToGrid(nodes, sel));
  }

  pack(): void {
    const targets = pickTargets(this.port.nodes(), this.selection);
    const next = packCollage(this.port.nodes(), targets);
    if (!next) {
      toast(t('Add at least two items to pack them.'), 'info', { key: 'bc-pack' });
      return;
    }
    this.commit(next);
    this.select(targets);
  }

  autoGroup(): void {
    const targets = pickTargets(this.port.nodes(), this.selection);
    const res = autoGroup(this.port.nodes(), targets);
    if (!res) {
      toast(t('No nearby items to group.'), 'info', { key: 'bc-auto' });
      return;
    }
    this.commit(res.nodes);
    this.select([]);
    toast(res.groups === 1 ? t('Made 1 group.') : t('Made {n} groups.').replace('{n}', String(res.groups)), 'success', { key: 'bc-auto-done' });
  }

  addNodes(list: BoardNode[], select = true): void {
    if (!list.length) return;
    this.commit([...this.port.nodes(), ...list]);
    if (select) this.select(list.map((n) => n.id));
  }

  toggleSnapping(): void {
    this.port.setSnapping(!this.port.snapping());
    this.events.emit('change');
  }

  undo(): void {
    this.editor.finish(true);
    this.port.undo();
    this.draft = null;
    this.touch();
  }

  redo(): void {
    this.editor.finish(true);
    this.port.redo();
    this.draft = null;
    this.touch();
  }

  addMedia(items: ReadonlyArray<{ id: string; kind: string; width: number | null; height: number | null }>, at?: Pt): number {
    const out: BoardNode[] = [];
    const there = this.port.nodes();
    const taken = (c: Pt): boolean => there.concat(out).some((n) => !n.parent && Math.abs(n.x + n.width / 2 - c.x) < 24 && Math.abs(n.y + n.height / 2 - c.y) < 24);
    let c: Pt = at ?? this.viewCentre();
    for (const m of items) {
      if (m.kind !== 'image' && m.kind !== 'video') continue;
      for (let tries = 0; tries < 80 && taken(c); tries += 1) c = { x: c.x + 64, y: c.y + 48 };
      out.push(mediaNode(m.kind, m.id, m.width, m.height, c));
      c = { x: c.x + 64, y: c.y + 48 };
    }
    this.addNodes(out);
    return out.length;
  }

  newNoteAt(p: Pt): void {
    const n = textNode(p);
    this.beginEdit(n, true);
  }

  editNode(id: string): void {
    const n = this.tree().byId.get(id);
    if (n && n.kind === 'text') this.beginEdit(n, false);
  }

  private beginEdit(n: BoardNode, isNew: boolean): void {
    if (isNew) this.draft = [...this.port.nodes(), n];
    this.touch();
    const tree = this.tree();
    this.select(isNew ? [] : this.rootOf(tree, n));
    this.editor.begin({ id: n.id, width: n.width, height: n.height, text: n.text, world: tree.world(n), isNew }, this.viewMat());
    this.invalidate();
  }

  private rootOf(tree: Tree, n: BoardNode): string[] {
    let cur: BoardNode = n;
    while (cur.parent) {
      const p = tree.byId.get(cur.parent);
      if (!p) break;
      cur = p;
    }
    return [cur.id];
  }

  viewMat(): readonly [number, number, number, number, number, number] {
    return [this.vp.zoom, 0, 0, this.vp.zoom, this.vp.x, this.vp.y];
  }

  syncEditor(): void {
    const id = this.editor.id;
    if (!id) return;
    const n = this.tree().byId.get(id);
    if (n) this.editor.place(this.tree().world(n), this.viewMat());
  }

  private commitText(id: string, text: string, height: number, isNew: boolean): void {
    const base = this.port.nodes();
    const clean = text.replace(/\s+$/g, '');
    if (isNew) {
      const draft = this.draft?.find((n) => n.id === id);
      this.draft = null;
      if (!draft || !clean) {
        this.touch();
        return;
      }
      const placed = { ...draft, text: clean, height: Math.max(draft.height, fitHeight(clean, draft.width, draft.height), height) };
      this.commit([...base, placed]);
      this.select([id]);
      this.setTool('select');
      return;
    }
    const cur = base.find((n) => n.id === id);
    this.draft = null;
    if (!cur || !clean || clean === cur.text) {
      this.touch();
      return;
    }
    const h = Math.max(cur.height, fitHeight(clean, cur.width, cur.height), height);
    this.commit(base.map((n) => (n.id === id ? { ...n, text: clean, height: h } : n)));
  }

  private cancelText(_id: string, isNew: boolean): void {
    if (isNew) this.draft = null;
    this.touch();
  }

  toggleVideo(id: string): void {
    const live = this.videos.get(id);
    if (live) {
      live.pause();
      live.removeAttribute('src');
      live.load();
      this.videos.delete(id);
      this.invalidate();
      return;
    }
    const n = this.tree().byId.get(id);
    const mid = n?.asset?.$media;
    if (!n || n.kind !== 'video' || !mid) return;
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.crossOrigin = 'anonymous';
    v.src = `/api/media/${encodeURIComponent(mid)}/file`;
    this.videos.set(id, v);
    void v.play().catch(() => {
      this.videos.delete(id);
      toast(t('This video could not be played here.'), 'warning', { key: 'bc-video' });
      this.invalidate();
    });
    this.invalidate();
  }

  dropStaleVideos(): void {
    const tree = this.tree();
    for (const id of Array.from(this.videos.keys())) {
      if (tree.byId.has(id)) continue;
      const v = this.videos.get(id);
      v?.pause();
      this.videos.delete(id);
    }
    const keep = new Set<string>();
    for (const n of tree.nodes) if (n.asset) keep.add(n.asset.$media);
    this.media.prune(keep);
  }

  nodesChanged(): void {
    this.touch();
    this.dropStaleVideos();
    this.events.emit('change');
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.flashTimer);
    this.flushViewport();
    this.editor.dispose();
    for (const v of this.videos.values()) v.pause();
    this.videos.clear();
    this.media.dispose();
  }

  applyBoxes(patches: ReadonlyArray<{ id: string; box: Partial<Pick<BoardNode, 'x' | 'y' | 'width' | 'height' | 'rotation'>> }>, base: readonly BoardNode[]): BoardNode[] {
    let out = base.slice();
    for (const p of patches) out = applyBox(out, p.id, p.box);
    return out;
  }

  insideLasso(poly: readonly Pt[]): string[] {
    const tree = this.tree();
    const hits: string[] = [];
    for (const n of tree.top) {
      if (n.locked) continue;
      const quad = tree.corners(n);
      if (polyHitsRect(poly, quad) || quad.some((c) => pointInPoly(c, poly))) hits.push(n.id);
    }
    return hits;
  }

  insideRect(r: Rect): string[] {
    const tree = this.tree();
    return tree.top.filter((n) => !n.locked && rectsIntersect(tree.bounds(n), r)).map((n) => n.id);
  }
}
