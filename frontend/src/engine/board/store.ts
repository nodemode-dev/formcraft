import { Emitter } from '../emitter';
import { cleanTag, clampRating, cloneNodes, DEFAULT_SECTION, NAME_MAX, newItem, normaliseHex, parseBoard, sameNodes, ZOOM_MAX, ZOOM_MIN, type Item } from './doc';
import { matches, NO_FILTERS, searchText, tagsOf, type Filters } from './search';
import { newId } from '../scene/ids';
import {
  BOARD_HISTORY_LIMIT,
  type BoardDoc,
  type BoardEvents,
  type BoardNode,
  type BoardView,
  type Density,
  type ItemKind,
  type Section,
  type Viewport,
} from './types';

export type StoreEvents = BoardEvents & { filter: []; sectionAdded: [string] };
export type SelectMode = 'set' | 'add' | 'toggle' | 'remove';
export type NewItem = Partial<Item> & { kind: ItemKind };

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && Array.from(a).every((x) => b.has(x));

interface Snap { nodes?: BoardNode[]; items?: Item[]; sections?: Section[] }
type Part = keyof Snap;
const deep = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class BoardStore {
  private doc_: BoardDoc;
  private index = new Map<string, Item>();
  private selected_ = new Set<string>();
  private nodeSelected_ = new Set<string>();
  private filters_: Filters = NO_FILTERS;
  private hay = new WeakMap<Item, string>();
  private visible_: Item[] | null = null;
  private tags_: string[] | null = null;
  private past: Snap[] = [];
  private future: Snap[] = [];
  private gesture: BoardNode[] | null = null;
  private rev_ = 0;
  private dirty_ = false;
  private readonly emitter = new Emitter<StoreEvents>();

  constructor(initial?: unknown) {
    this.doc_ = parseBoard(initial).doc;
    this.reindex();
  }

  get doc(): Readonly<BoardDoc> {
    return this.doc_;
  }

  get items(): readonly Item[] {
    return this.doc_.items;
  }

  get sections(): readonly Section[] {
    return this.doc_.sections;
  }

  get nodes(): readonly BoardNode[] {
    return this.doc_.nodes;
  }

  get view(): BoardView {
    return this.doc_.view;
  }

  get density(): Density {
    return this.doc_.density;
  }

  get viewport(): Readonly<Viewport> {
    return this.doc_.viewport;
  }

  get snapping(): boolean {
    return this.doc_.snapping;
  }

  get selection(): ReadonlySet<string> {
    return this.selected_;
  }

  get nodeSelection(): ReadonlySet<string> {
    return this.nodeSelected_;
  }

  get filters(): Filters {
    return this.filters_;
  }

  get dirty(): boolean {
    return this.dirty_;
  }

  get rev(): number {
    return this.rev_;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get historySize(): number {
    return this.past.length;
  }

  on<E extends keyof StoreEvents>(event: E, fn: (...args: StoreEvents[E]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  item(id: string): Item | undefined {
    return this.index.get(id);
  }

  node(id: string): Readonly<BoardNode> | undefined {
    return this.doc_.nodes.find((n) => n.id === id);
  }

  section(id: string): Section | undefined {
    return this.doc_.sections.find((s) => s.id === id);
  }

  private reindex(): void {
    this.index = new Map(this.doc_.items.map((i) => [i.id, i]));
    this.visible_ = null;
    this.tags_ = null;
  }

  private touch(): void {
    this.rev_++;
    if (!this.dirty_) {
      this.dirty_ = true;
      this.emitter.emit('dirty', true);
    }
  }

  private snap(parts: readonly Part[]): Snap {
    const s: Snap = {};
    for (const p of parts) (s as Record<Part, unknown>)[p] = deep(this.doc_[p]);
    return s;
  }

  private remember(s: Snap): void {
    this.past.push(s);
    if (this.past.length > BOARD_HISTORY_LIMIT) this.past.splice(0, this.past.length - BOARD_HISTORY_LIMIT);
    this.future = [];
    this.emitter.emit('history');
  }

  private restore(s: Snap): Snap {
    const inverse = this.snap(Object.keys(s) as Part[]);
    if (s.nodes) this.doc_.nodes = s.nodes;
    if (s.sections) this.doc_.sections = s.sections;
    if (s.items) {
      for (const i of s.items) {
        const now = this.index.get(i.id);
        if (now?.asset && !i.asset) {
          i.asset = now.asset;
          i.aspect = now.aspect;
        }
      }
      this.doc_.items = s.items;
      this.reindex();
      const kept = new Set(Array.from(this.selected_).filter((id) => this.index.has(id)));
      if (kept.size !== this.selected_.size) {
        this.selected_ = kept;
        this.emitter.emit('selection');
      }
    }
    this.touch();
    if (s.nodes) {
      this.pruneNodeSelection();
      this.emitter.emit('nodes');
    }
    if (s.sections) this.emitter.emit('sections');
    if (s.items || s.sections) this.emitter.emit('items');
    return inverse;
  }

  markSaved(rev: number): void {
    if (rev !== this.rev_ || !this.dirty_) return;
    this.dirty_ = false;
    this.emitter.emit('dirty', false);
  }

  load(input: unknown): string[] {
    const { doc, issues } = parseBoard(input);
    this.doc_ = doc;
    this.reindex();
    this.selected_ = new Set();
    this.nodeSelected_ = new Set();
    this.filters_ = NO_FILTERS;
    this.past = [];
    this.future = [];
    this.gesture = null;
    const was = this.dirty_;
    this.dirty_ = false;
    this.rev_++;
    this.emitter.emit('reset');
    this.emitter.emit('items');
    this.emitter.emit('sections');
    this.emitter.emit('nodes');
    this.emitter.emit('view');
    this.emitter.emit('selection');
    this.emitter.emit('history');
    this.emitter.emit('filter');
    if (was) this.emitter.emit('dirty', false);
    return issues;
  }

  addItems(list: readonly NewItem[], silent = false): Item[] {
    const made = list.map((init) => newItem(init.kind, init));
    if (!made.length) return made;
    this.remember(this.snap(['items']));
    this.doc_.items.push(...made);
    for (const i of made) this.index.set(i.id, i);
    this.visible_ = null;
    this.tags_ = null;
    this.touch();
    if (!silent) this.emitter.emit('items');
    return made;
  }

  addItem(init: NewItem): Item {
    return this.addItems([init])[0];
  }

  updateItem(id: string, patch: Partial<Omit<Item, 'id' | 'kind'>>): boolean {
    const item = this.index.get(id);
    if (!item) return false;
    const before = this.snap(['items']);
    let changed = false;
    let meaningful = false;
    const set = <K extends keyof Item>(k: K, v: Item[K]): void => {
      if (JSON.stringify(item[k]) !== JSON.stringify(v)) {
        item[k] = v;
        changed = true;
        if (k !== 'asset' && k !== 'aspect') meaningful = true;
      }
    };
    if (patch.text !== undefined) set('text', patch.text.slice(0, 20000));
    if (patch.url !== undefined) set('url', patch.url.slice(0, 2048));
    if (patch.title !== undefined) set('title', patch.title.slice(0, 300));
    if (patch.caption !== undefined) set('caption', patch.caption.slice(0, 2000));
    if (patch.colour !== undefined) set('colour', item.kind === 'colour' ? normaliseHex(patch.colour, item.colour) : patch.colour);
    if (patch.rating !== undefined) set('rating', clampRating(patch.rating));
    if (patch.asset !== undefined) set('asset', patch.asset);
    if (patch.section !== undefined) set('section', patch.section === null || this.section(patch.section) ? patch.section : null);
    if (patch.aspect !== undefined && patch.aspect > 0 && Number.isFinite(patch.aspect)) set('aspect', Math.min(patch.aspect, 20));
    if (patch.tags !== undefined) set('tags', Array.from(new Set(patch.tags.map(cleanTag).filter(Boolean))));
    if (!changed) return false;
    if (meaningful) this.remember(before);
    this.hay.delete(item);
    this.visible_ = null;
    this.tags_ = null;
    this.touch();
    this.emitter.emit('items');
    return true;
  }

  removeItems(ids: Iterable<string>): number {
    const gone = new Set(Array.from(ids).filter((id) => this.index.has(id)));
    if (!gone.size) return 0;
    this.remember(this.snap(['items']));
    this.doc_.items = this.doc_.items.filter((i) => !gone.has(i.id));
    this.reindex();
    let sel = false;
    for (const id of gone) sel = this.selected_.delete(id) || sel;
    this.touch();
    this.emitter.emit('items');
    if (sel) this.emitter.emit('selection');
    return gone.size;
  }

  setRating(ids: Iterable<string>, rating: number): number {
    const r = clampRating(rating);
    const before = this.snap(['items']);
    let n = 0;
    let any = false;
    for (const id of ids) {
      const item = this.index.get(id);
      if (!item) continue;
      n++;
      if (item.rating !== r) {
        item.rating = r;
        any = true;
      }
    }
    if (any) {
      this.remember(before);
      this.visible_ = null;
      this.touch();
      this.emitter.emit('items');
    }
    return n;
  }

  addTag(id: string, tag: string): boolean {
    const item = this.index.get(id);
    const t = cleanTag(tag);
    if (!item || !t || item.tags.includes(t)) return false;
    return this.updateItem(id, { tags: [...item.tags, t] });
  }

  removeTag(id: string, tag: string): boolean {
    const item = this.index.get(id);
    if (!item || !item.tags.includes(tag)) return false;
    return this.updateItem(id, { tags: item.tags.filter((x) => x !== tag) });
  }

  addSection(name: string = DEFAULT_SECTION): Section {
    const s: Section = { id: newId(), name: name.trim().slice(0, NAME_MAX) || DEFAULT_SECTION, collapsed: false };
    this.remember(this.snap(['sections']));
    this.doc_.sections.push(s);
    this.touch();
    this.emitter.emit('sections');
    this.emitter.emit('sectionAdded', s.id);
    return s;
  }

  renameSection(id: string, name: string): boolean {
    const s = this.section(id);
    const next = name.trim().slice(0, NAME_MAX);
    if (!s || !next || s.name === next) return false;
    this.remember(this.snap(['sections']));
    s.name = next;
    this.touch();
    this.emitter.emit('sections');
    return true;
  }

  setCollapsed(id: string, collapsed: boolean): boolean {
    const s = this.section(id);
    if (!s || s.collapsed === collapsed) return false;
    s.collapsed = collapsed;
    this.touch();
    this.emitter.emit('sections');
    return true;
  }

  removeSection(id: string): boolean {
    if (!this.section(id)) return false;
    this.remember(this.snap(['sections', 'items']));
    this.doc_.sections = this.doc_.sections.filter((s) => s.id !== id);
    for (const i of this.doc_.items) if (i.section === id) i.section = null;
    this.visible_ = null;
    this.touch();
    this.emitter.emit('sections');
    this.emitter.emit('items');
    return true;
  }

  moveToSection(ids: Iterable<string>, section: string | null): number {
    if (section !== null && !this.section(section)) return 0;
    const before = this.snap(['items']);
    let n = 0;
    let moved = false;
    for (const id of ids) {
      const item = this.index.get(id);
      if (!item) continue;
      n++;
      moved = moved || item.section !== section;
      item.section = section;
    }
    if (moved) this.remember(before);
    if (n) {
      this.visible_ = null;
      this.touch();
      this.emitter.emit('items');
    }
    return n;
  }

  reorderItems(ids: Iterable<string>, before: string | null, section: string | null): boolean {
    if (section !== null && !this.section(section)) return false;
    const want = new Set(Array.from(ids).filter((id) => this.index.has(id)));
    if (!want.size || (before !== null && want.has(before))) return false;
    const snap = this.snap(['items']);
    const moving = this.doc_.items.filter((i) => want.has(i.id));
    const rest = this.doc_.items.filter((i) => !want.has(i.id));
    let at = before === null ? -1 : rest.findIndex((i) => i.id === before);
    if (at < 0) {
      at = rest.length;
      for (let k = rest.length - 1; k >= 0; k--) if (rest[k].section === section) {
        at = k + 1;
        break;
      }
    }
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    const changed = next.some((i, k) => i !== this.doc_.items[k]) || moving.some((i) => i.section !== section);
    if (!changed) return false;
    this.remember(snap);
    for (const i of moving) i.section = section;
    this.doc_.items = next;
    this.visible_ = null;
    this.touch();
    this.emitter.emit('items');
    return true;
  }

  setView(view: BoardView): void {
    if (this.doc_.view === view) return;
    this.doc_.view = view;
    this.touch();
    this.emitter.emit('view');
  }

  setDensity(density: Density): void {
    if (this.doc_.density === density) return;
    this.doc_.density = density;
    this.touch();
    this.emitter.emit('view');
  }

  setSnapping(on: boolean): void {
    if (this.doc_.snapping === on) return;
    this.doc_.snapping = on;
    this.touch();
    this.emitter.emit('view');
  }

  setViewport(v: Viewport): void {
    const next = { x: v.x, y: v.y, zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom)) };
    const cur = this.doc_.viewport;
    if (cur.x === next.x && cur.y === next.y && cur.zoom === next.zoom) return;
    this.doc_.viewport = next;
    this.touch();
    this.emitter.emit('view');
  }

  select(ids: Iterable<string>, mode: SelectMode = 'set'): void {
    const next = mode === 'set' ? new Set<string>() : new Set(this.selected_);
    for (const id of ids) {
      if (!this.index.has(id)) continue;
      if (mode === 'remove') next.delete(id);
      else if (mode === 'toggle' && next.has(id)) next.delete(id);
      else next.add(id);
    }
    if (same(next, this.selected_)) return;
    this.selected_ = next;
    this.emitter.emit('selection');
  }

  clearSelection(): void {
    if (!this.selected_.size) return;
    this.selected_ = new Set();
    this.emitter.emit('selection');
  }

  selectNodes(ids: Iterable<string>, mode: SelectMode = 'set'): void {
    const have = new Set(this.doc_.nodes.map((n) => n.id));
    const next = mode === 'set' ? new Set<string>() : new Set(this.nodeSelected_);
    for (const id of ids) {
      if (!have.has(id)) continue;
      if (mode === 'remove') next.delete(id);
      else if (mode === 'toggle' && next.has(id)) next.delete(id);
      else next.add(id);
    }
    if (same(next, this.nodeSelected_)) return;
    this.nodeSelected_ = next;
    this.emitter.emit('selection');
  }

  setFilters(patch: Partial<{ query: string; tags: Iterable<string>; minRating: number }>): void {
    const f = this.filters_;
    const next: Filters = {
      query: patch.query ?? f.query,
      tags: patch.tags ? new Set(patch.tags) : f.tags,
      minRating: patch.minRating === undefined ? f.minRating : Math.min(5, Math.max(0, Math.round(patch.minRating))),
    };
    if (next.query === f.query && next.minRating === f.minRating && same(next.tags as Set<string>, f.tags as Set<string>)) return;
    this.filters_ = next;
    this.visible_ = null;
    this.emitter.emit('filter');
  }

  clearFilters(): void {
    this.setFilters({ query: '', tags: [], minRating: 0 });
  }

  get tags(): string[] {
    this.tags_ ??= tagsOf(this.doc_.items);
    return this.tags_;
  }

  visible(): readonly Item[] {
    if (this.visible_) return this.visible_;
    const f = this.filters_;
    const on = f.query.trim() !== '' || f.tags.size > 0 || f.minRating > 0;
    this.visible_ = on
      ? this.doc_.items.filter((i) => {
          let h = this.hay.get(i);
          if (h === undefined) {
            h = searchText(i);
            this.hay.set(i, h);
          }
          return matches(i, f, h);
        })
      : this.doc_.items;
    return this.visible_;
  }

  private commitNodes(next: BoardNode[], before: BoardNode[], history: boolean): void {
    this.doc_.nodes = next;
    if (history) this.remember({ nodes: before });
    this.touch();
    this.pruneNodeSelection();
    this.emitter.emit('nodes');
  }

  private pruneNodeSelection(): void {
    if (!this.nodeSelected_.size) return;
    const have = new Set(this.doc_.nodes.map((n) => n.id));
    const kept = new Set(Array.from(this.nodeSelected_).filter((id) => have.has(id)));
    if (kept.size !== this.nodeSelected_.size) {
      this.nodeSelected_ = kept;
      this.emitter.emit('selection');
    }
  }

  edit(fn: (nodes: BoardNode[]) => void, opts: { history?: boolean } = {}): boolean {
    const before = cloneNodes(this.doc_.nodes);
    const next = cloneNodes(this.doc_.nodes);
    fn(next);
    if (sameNodes(before, next)) return false;
    this.commitNodes(next, before, opts.history !== false);
    return true;
  }

  beginGesture(): void {
    this.gesture = cloneNodes(this.doc_.nodes);
  }

  live(fn: (nodes: BoardNode[]) => void): void {
    const next = cloneNodes(this.doc_.nodes);
    fn(next);
    if (sameNodes(this.doc_.nodes, next)) return;
    this.doc_.nodes = next;
    this.touch();
    this.emitter.emit('nodes');
  }

  commitGesture(): boolean {
    const before = this.gesture;
    this.gesture = null;
    if (!before || sameNodes(before, this.doc_.nodes)) return false;
    this.touch();
    this.remember({ nodes: before });
    return true;
  }

  cancelGesture(): void {
    const before = this.gesture;
    this.gesture = null;
    if (!before || sameNodes(before, this.doc_.nodes)) return;
    this.doc_.nodes = before;
    this.pruneNodeSelection();
    this.emitter.emit('nodes');
  }

  undo(): boolean {
    this.commitGesture();
    const prev = this.past.pop();
    if (!prev) return false;
    this.future.push(this.restore(prev));
    this.emitter.emit('history');
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.restore(next));
    this.emitter.emit('history');
    return true;
  }

  clearHistory(): void {
    if (!this.past.length && !this.future.length) return;
    this.past = [];
    this.future = [];
    this.emitter.emit('history');
  }

  addNodes(nodes: ReadonlyArray<Omit<BoardNode, 'id'> & { id?: string }>, opts: { history?: boolean } = {}): BoardNode[] {
    const made: BoardNode[] = nodes.map((n) => ({ ...n, id: n.id ?? newId(), asset: n.asset ? { ...n.asset } : null }));
    this.edit((list) => list.push(...made), opts);
    return made;
  }

  removeNodes(ids: Iterable<string>, opts: { history?: boolean } = {}): number {
    const gone = new Set(ids);
    let again = true;
    while (again) {
      again = false;
      for (const n of this.doc_.nodes) {
        if (n.parent && gone.has(n.parent) && !gone.has(n.id)) {
          gone.add(n.id);
          again = true;
        }
      }
    }
    const count = this.doc_.nodes.filter((n) => gone.has(n.id)).length;
    if (count) this.edit((list) => {
      for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i].id)) list.splice(i, 1);
    }, opts);
    return count;
  }
}
