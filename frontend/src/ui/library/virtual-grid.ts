import { mediaThumbUrl, type Media, type MediaKind } from '../../io/api';
import { el, isMac, patchList, q, setAttr, setClass, setHidden, setHtml, setText } from '../dom';
import { pace } from '../finger';
import { t } from '../i18n';
import { icon } from '../icons';
import { coverKey, ensureCover, onCover } from '../viewers/cover';
import { modelFormat } from '../viewers/kinds';
import { DRAG_PX, EDGE_PX, FADE_MS, GLIDE_MS, KIND_ICON, SCROLL_MAX, badgeText, ease, groupFor, groupKey, stillMotion, thumbKind, thumbWidth } from './grid-shared';
import { batchGroups, type Batch } from './library-store';

export interface GridHooks {
  selection(selected: ReadonlyMap<string, Media>): void;
  open(m: Media): void;
  menu(x: number, y: number): void;
  favorite(ids: string[], on: boolean): void;
  more(): void;
  remove(): void;
  drag(e: PointerEvent, ids: string[]): void;
}

interface Section { key: string; label: string; start: number; end: number; items: number; top: number; height: number; rows: number; head: number }

interface Tile {
  node: HTMLElement;
  img: HTMLImageElement;
  glyph: HTMLElement;
  badge: HTMLElement;
  name: HTMLElement;
  group: HTMLElement;
  gnum: HTMLElement;
  id: string;
  kind: MediaKind | '';
  i: number;
  x: number;
  y: number;
  epoch: number;
  layout: number;
  token: number;
  thumb: '' | 'busy' | 'done' | 'fail';
}

interface Job { tile: Tile; token: number; id: string; url: string }
interface Marquee { id: number; sx: number; sy: number; cx: number; cy: number; x0: number; y0: number; on: boolean; additive: boolean; base: Map<string, Media>; raf: number; frames: () => number; k: number }
interface Pending { id: number; x: number; y: number; media: Media; slot: number; moved: boolean }

const OVERSCAN_MIN = 240;
const OVERSCAN_MAX = 720;
const THUMB_MS = 80;
const THUMB_PARALLEL = 10;
const WAIT_MAX = 160;
const SEEN_MAX = 2400;
const POOL_MAX = 480;
const RETRY_MS = 15000;
const RETRY_MAX = 4;
const MORE_ROWS = 6;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

const PROTOTYPE = (() => {
  const holder = document.createElement('template');
  holder.innerHTML =
    `<div class="fc-ls-tile" role="option" aria-selected="false">` +
    `<span class="fc-ls-media"><img class="fc-ls-img" alt="" decoding="async" draggable="false"><span class="fc-ls-glyph"></span></span>` +
    `<span class="fc-ls-badge" hidden></span><span class="fc-ls-name"></span>` +
    `<span class="fc-ls-group" role="button" aria-expanded="false" hidden>${icon('layers', 12)}<span class="fc-ls-gnum"></span></span>` +
    `<span class="fc-ls-fav" aria-hidden="true">${icon('star', 14)}</span><span class="fc-ls-check" aria-hidden="true">${icon('check', 12)}</span></div>`;
  return holder.content.firstElementChild as HTMLElement;
})();

export class VirtualGrid {
  readonly el: HTMLElement;
  private readonly box: HTMLElement;
  private readonly secs: HTMLElement;
  private readonly layer: HTMLElement;
  private readonly tailEl: HTMLElement;
  private readonly marqueeEl: HTMLElement;
  private readonly hoverBar: HTMLElement;
  private readonly hoverStar: HTMLElement;
  private readonly probe: HTMLElement;
  private readonly resize: ResizeObserver | null;

  private entries: Media[] = [];
  private idx = new Map<string, number>();
  private slots: number[] = [];
  private slotIdx = new Map<number, number>();
  private order: number[] = [];
  private flat: Media[] | null = null;
  private batchAt = new Map<number, Batch>();
  private readonly opened = new Set<string>();
  private layoutId = 0;
  private sections: Section[] = [];
  private total = 0;
  private cols = 5;
  private grouped = true;
  private width = 0;
  private viewH = 0;
  private tile = 0;
  private gap = 8;
  private head = 44;
  private secGap = 12;
  private boxTop = 0;
  private tailPx = 0;
  private epoch = 0;
  private ready = false;
  private rover = -1;
  private anchorId = '';
  private hoverId = '';
  private frame = 0;
  private thumbTimer = 0;
  private suppressClick = false;
  private marquee: Marquee | null = null;
  private pending: Pending | null = null;

  private readonly mounted = new Map<string, Tile>();
  private readonly offCover = onCover((id) => this.coverArrived(id));
  private readonly pool: Tile[] = [];
  private readonly selected = new Map<string, Media>();
  private readonly seen = new Set<string>();
  private readonly failed = new Map<string, { at: number; tries: number }>();
  private readonly waiting: Job[] = [];
  private inflight = 0;
  private serial = 0;

  constructor(private readonly hooks: GridHooks) {
    this.el = el(
      `<div class="fc-ls-scroll" role="listbox" aria-multiselectable="true" tabindex="0">` +
        `<div class="fc-ls-box"><div class="fc-ls-secs"></div><div class="fc-ls-layer">` +
        `<div class="fc-ls-hover" hidden><span class="fc-ls-hbtn" data-act="fav" role="button" aria-label="${t('Favourite')}" data-en-title="Favourite" title="${t('Favourite')}">${icon('star', 14)}</span>` +
        `<span class="fc-ls-hbtn" data-act="more" role="button" aria-label="${t('More')}" data-en-title="More" title="${t('More')}">${icon('more', 14)}</span></div></div>` +
        `<div class="fc-ls-tail" aria-hidden="true"></div><div class="fc-ls-marquee" hidden></div>` +
        `<div class="fc-ls-probe" aria-hidden="true"><span></span><span></span><span></span></div></div></div>`,
    );
    this.box = q(this.el, '.fc-ls-box');
    this.secs = q(this.el, '.fc-ls-secs');
    this.layer = q(this.el, '.fc-ls-layer');
    this.tailEl = q(this.el, '.fc-ls-tail');
    this.marqueeEl = q(this.el, '.fc-ls-marquee');
    this.hoverBar = q(this.el, '.fc-ls-hover');
    this.hoverStar = q(this.hoverBar, '[data-act="fav"]');
    this.probe = q(this.el, '.fc-ls-probe');
    this.resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.measure()) : null;
    this.resize?.observe(this.el);
    this.wire();
  }

  get count(): number {
    return this.entries.length;
  }

  get items(): readonly Media[] {
    if (!this.flat) this.flat = this.order.map((k) => this.entries[k]);
    return this.flat;
  }

  get picked(): ReadonlyMap<string, Media> {
    return this.selected;
  }

  has(id: string): boolean {
    return this.idx.has(id);
  }

  get(id: string): Media | undefined {
    const i = this.idx.get(id);
    return i === undefined ? undefined : this.entries[i];
  }

  focus(): void {
    this.el.focus({ preventScroll: true });
  }

  setColumns(n: number): void {
    if (n === this.cols) return;
    const a = this.anchor();
    this.cols = n;
    this.geometry();
    this.restore(a);
    this.render();
  }

  setContain(on: boolean): void {
    setClass(this.el, 'is-contain', on);
  }

  setGrouped(on: boolean): void {
    if (on === this.grouped) return;
    this.grouped = on;
    this.rebuild();
    this.render();
  }

  setTotal(total: number): void {
    const next = Math.max(total, this.entries.length);
    if (next === this.total) return;
    this.total = next;
    this.setTail();
    this.render();
  }

  setItems(items: Media[], total: number, keepScroll = false): void {
    const top = this.el.scrollTop;
    this.entries = this.dedupe(items);
    this.total = Math.max(total, this.entries.length);
    this.pruneSelection();
    this.rebuild();
    this.el.scrollTop = keepScroll ? top : 0;
    this.render();
  }

  append(items: Media[], total: number): void {
    let added = 0;
    for (const m of items) {
      if (this.idx.has(m.id)) continue;
      this.idx.set(m.id, this.entries.length);
      this.entries.push(m);
      added++;
    }
    this.total = Math.max(total, this.entries.length);
    if (added) this.rebuild();
    else this.setTail();
    this.render();
  }

  insert(items: Media[], before: (a: Media, b: Media) => boolean): void {
    this.glide(() => {
      for (const m of items) {
        if (this.idx.has(m.id)) continue;
        let lo = 0;
        let hi = this.entries.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (before(m, this.entries[mid])) hi = mid;
          else lo = mid + 1;
        }
        this.entries.splice(lo, 0, m);
        this.reindex();
      }
      this.total = Math.max(this.total, this.entries.length);
      this.rebuild();
      this.render();
    });
  }

  remove(ids: Iterable<string>): void {
    const drop = new Set<string>();
    for (const id of ids) if (this.idx.has(id)) drop.add(id);
    if (!drop.size) return;
    const a = this.anchor(drop);
    let touched = false;
    for (const id of drop) touched = this.selected.delete(id) || touched;
    this.glide(() => {
      this.entries = this.entries.filter((m) => !drop.has(m.id));
      this.total = Math.max(this.entries.length, this.total - drop.size);
      this.reindex();
      this.rebuild();
      this.restore(a);
      this.render();
    });
    if (touched) this.hooks.selection(this.selected);
  }

  patch(m: Media): boolean {
    const i = this.idx.get(m.id);
    if (i === undefined) return false;
    this.entries[i] = m;
    this.flat = null;
    if (this.selected.has(m.id)) this.selected.set(m.id, m);
    const tile = this.mounted.get(m.id);
    if (tile) this.bind(tile, tile.i);
    if (this.hoverId === m.id) setClass(this.hoverStar, 'is-on', m.favorite);
    return true;
  }

  scrollToTop(): void {
    this.el.scrollTop = 0;
    this.render();
  }

  setSelection(next: Map<string, Media>): void {
    for (const id of Array.from(this.selected.keys())) {
      if (next.has(id)) continue;
      this.selected.delete(id);
      this.paint(id);
    }
    for (const [id, m] of next) {
      const had = this.selected.has(id);
      this.selected.set(id, m);
      if (!had) this.paint(id);
    }
    this.hooks.selection(this.selected);
  }

  selectAll(): void {
    const all = new Map<string, Media>();
    for (const m of this.entries) all.set(m.id, m);
    this.setSelection(all);
  }

  clearSelection(): void {
    this.anchorId = '';
    if (this.selected.size) this.setSelection(new Map());
  }

  tileRect(id: string): DOMRect | null {
    return this.mounted.get(id)?.node.getBoundingClientRect() ?? null;
  }

  private headPx(): number {
    return this.grouped ? this.head : 0;
  }

  private dedupe(items: Media[]): Media[] {
    const seen = new Set<string>();
    const out: Media[] = [];
    for (const m of items) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
    this.idx = new Map(out.map((m, i) => [m.id, i]));
    return out;
  }

  private reindex(): void {
    this.idx = new Map(this.entries.map((m, i) => [m.id, i]));
  }

  private at(slot: number): Media | undefined {
    const e = this.slots[slot];
    return e === undefined ? undefined : this.entries[e];
  }

  private batchOfSlot(slot: number): Batch | undefined {
    const e = this.slots[slot];
    return e === undefined ? undefined : this.batchAt.get(e);
  }

  private folded(slot: number): Batch | undefined {
    const b = this.batchOfSlot(slot);
    return b && !this.opened.has(b.job) ? b : undefined;
  }

  private slotOf(id: string): number {
    const e = this.idx.get(id);
    if (e === undefined) return -1;
    const b = this.batchAt.get(e);
    return this.slotIdx.get(b && !this.opened.has(b.job) ? b.members[0] : e) ?? -1;
  }

  private members(slot: number): Media[] {
    const b = this.folded(slot);
    if (b) return b.members.map((k) => this.entries[k]);
    const m = this.at(slot);
    return m ? [m] : [];
  }

  private compose(): void {
    this.batchAt = new Map();
    this.slotIdx = new Map();
    this.slots = [];
    this.order = [];
    this.flat = null;
    if (this.grouped) for (const b of batchGroups(this.entries)) for (const k of b.members) this.batchAt.set(k, b);
    for (let e = 0; e < this.entries.length; e++) {
      const b = this.batchAt.get(e);
      if (!b) {
        this.slotIdx.set(e, this.slots.length);
        this.slots.push(e);
        this.order.push(e);
      } else if (b.members[0] === e) {
        const open = this.opened.has(b.job);
        for (const k of b.members) {
          if (open || k === e) {
            this.slotIdx.set(k, this.slots.length);
            this.slots.push(k);
          }
          this.order.push(k);
        }
      }
    }
  }

  private stamp(slot: number): number {
    const b = this.batchOfSlot(slot);
    const m = b ? this.entries[b.members[0]] : this.at(slot);
    return Date.parse(m?.createdAt ?? '') || 0;
  }

  private toggleBatch(slot: number): void {
    const b = this.batchOfSlot(slot);
    if (!b) return;
    const lead = this.entries[b.members[0]];
    const keep = { id: lead.id, off: this.posOf(slot).y - (this.el.scrollTop - this.boxTop) };
    const rover = this.at(this.rover)?.id ?? '';
    if (this.opened.has(b.job)) this.opened.delete(b.job);
    else this.opened.add(b.job);
    this.glide(() => {
      this.rebuild();
      this.restore(keep);
      if (rover) this.rover = Math.max(0, this.slotOf(rover));
      this.render();
    });
  }

  private pruneSelection(): void {
    let dropped = false;
    for (const id of Array.from(this.selected.keys())) {
      const m = this.get(id);
      if (!m) {
        this.selected.delete(id);
        dropped = true;
      } else this.selected.set(id, m);
    }
    if (dropped) this.hooks.selection(this.selected);
  }

  private measure(): void {
    const w = this.box.clientWidth;
    const h = this.el.clientHeight;
    const was = this.ready;
    this.ready = w > 0 && h > 0;
    if (!this.ready) return;
    this.viewH = h;
    if (!was || w !== this.width) {
      const keep = was ? this.anchor() : null;
      const read = (n: number, fallback: number): number => {
        const node = this.probe.children[n];
        return node instanceof HTMLElement && node.offsetWidth > 0 ? node.offsetWidth : fallback;
      };
      this.gap = read(0, this.gap);
      this.head = read(1, this.head);
      this.secGap = read(2, this.secGap);
      this.width = w;
      this.boxTop = this.box.offsetTop;
      this.geometry();
      this.restore(keep);
    }
    this.render();
  }

  private rebuild(): void {
    this.compose();
    this.layoutId++;
    this.sections = this.build();
    this.geometry();
  }

  private build(): Section[] {
    const out: Section[] = [];
    const n = this.slots.length;
    if (!n) return out;
    if (!this.grouped) {
      out.push({ key: 'all', label: '', start: 0, end: n, items: this.entries.length, top: 0, height: 0, rows: 0, head: 0 });
      return out;
    }
    const now = new Date();
    const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const used = new Set<string>();
    let cur: Section | null = null;
    let curKey = '';
    for (let i = 0; i < n; i++) {
      const ts = this.stamp(i);
      const key = groupKey(ts, sod);
      if (!cur || key !== curKey) {
        if (cur) cur.end = i;
        let unique = key;
        for (let k = 2; used.has(unique); k++) unique = `${key}#${k}`;
        used.add(unique);
        cur = { key: unique, label: groupFor(ts, sod).label, start: i, end: n, items: 0, top: 0, height: 0, rows: 0, head: 0 };
        curKey = key;
        out.push(cur);
      }
      cur.items += this.folded(i)?.members.length ?? 1;
    }
    return out;
  }

  private geometry(): void {
    if (!this.width) return;
    const cols = this.cols;
    this.tile = Math.max(1, (this.width - this.gap * (cols - 1)) / cols);
    const pitch = this.tile + this.gap;
    let y = 0;
    for (const s of this.sections) {
      s.rows = Math.ceil((s.end - s.start) / cols);
      s.head = this.headPx();
      s.top = y;
      s.height = s.head + (s.rows ? s.rows * pitch - this.gap : 0) + (this.grouped ? this.secGap : 0);
      y += s.height;
    }
    this.epoch++;
    this.box.style.setProperty('--fc-ls-t', `${this.tile}px`);
    patchList(this.secs, this.sections, {
      key: (s) => s.key,
      create: (s) => this.buildSection(s),
      update: (n, s) => this.fillSection(n, s),
    });
    this.setTail();
  }

  private setTail(): void {
    const rest = Math.max(0, this.total - this.entries.length);
    const px = rest ? Math.ceil(rest / this.cols) * (this.tile + this.gap) : 0;
    if (px === this.tailPx) return;
    this.tailPx = px;
    this.tailEl.style.height = `${px}px`;
  }

  private buildSection(s: Section): HTMLElement {
    const n = el(`<section class="fc-ls-sec"><h3 class="fc-ls-head"><span class="fc-ls-gtitle"></span><span class="fc-ls-gcount"></span></h3></section>`);
    n.dataset.key = s.key;
    this.fillSection(n, s);
    return n;
  }

  private fillSection(n: HTMLElement, s: Section): void {
    const px = `${s.height}px`;
    if (n.style.height !== px) n.style.height = px;
    setHidden(q(n, '.fc-ls-head'), !this.grouped);
    setText(q(n, '.fc-ls-gtitle'), t(s.label));
    setText(q(n, '.fc-ls-gcount'), String(s.items));
  }

  private sectionAt(y: number): number {
    let lo = 0;
    let hi = this.sections.length - 1;
    let at = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.sections[mid].top <= y) {
        at = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return at;
  }

  private sectionOf(i: number): number {
    let lo = 0;
    let hi = this.sections.length - 1;
    let at = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.sections[mid].start <= i) {
        at = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return at;
  }

  private posOf(i: number): { x: number; y: number } {
    const s = this.sections[this.sectionOf(i)];
    const j = i - s.start;
    const pitch = this.tile + this.gap;
    return { x: (j % this.cols) * pitch, y: s.top + s.head + Math.floor(j / this.cols) * pitch };
  }

  private indexAt(x: number, y: number): number {
    if (!this.sections.length) return -1;
    const s = this.sections[this.sectionAt(y)];
    const pitch = this.tile + this.gap;
    const row = clamp(Math.floor((y - s.top - s.head) / pitch), 0, Math.max(0, s.rows - 1));
    const col = clamp(Math.floor(x / pitch), 0, this.cols - 1);
    return Math.min(s.end - 1, s.start + row * this.cols + col);
  }

  private anchor(skip?: Set<string>): { id: string; off: number } | null {
    if (!this.ready || !this.slots.length) return null;
    const y = this.el.scrollTop - this.boxTop;
    let i = this.indexAt(0, y + this.headPx() + 1);
    while (i >= 0 && i < this.slots.length && skip?.has((this.at(i) as Media).id)) i++;
    const m = this.at(i);
    return m ? { id: m.id, off: this.posOf(i).y - y } : null;
  }

  private restore(a: { id: string; off: number } | null): void {
    if (!a) return;
    const i = this.slotOf(a.id);
    if (i < 0) return;
    this.el.scrollTop = this.posOf(i).y + this.boxTop - a.off;
  }

  private render(): void {
    if (!this.ready || !this.width) return;
    this.viewH = this.el.clientHeight;
    const top = this.el.scrollTop - this.boxTop;
    const over = clamp(this.viewH * 0.8, OVERSCAN_MIN, OVERSCAN_MAX);
    const lo = top - over;
    const hi = top + this.viewH + over;
    const pitch = this.tile + this.gap;
    const need = new Map<string, number>();
    for (let s = this.sections.length ? this.sectionAt(lo) : 0; s < this.sections.length && this.sections[s].top < hi; s++) {
      const sec = this.sections[s];
      const y0 = sec.top + sec.head;
      const r0 = Math.max(0, Math.floor((lo - y0) / pitch));
      const r1 = Math.min(sec.rows - 1, Math.floor((hi - y0) / pitch));
      for (let r = r0; r <= r1; r++) {
        for (let c = 0; c < this.cols; c++) {
          const i = sec.start + r * this.cols + c;
          if (i >= sec.end) break;
          need.set((this.at(i) as Media).id, i);
        }
      }
    }
    for (const [id, tile] of this.mounted) if (!need.has(id)) this.release(id, tile);
    for (const [id, i] of need) {
      const tile = this.mounted.get(id);
      if (!tile) {
        const fresh = this.acquire();
        this.mounted.set(id, fresh);
        this.bind(fresh, i);
        this.layer.insertBefore(fresh.node, this.successor(fresh, i, need));
      } else if (tile.layout !== this.layoutId) {
        this.bind(tile, i);
      } else if (tile.epoch !== this.epoch || tile.i !== i) {
        this.place(tile, i);
      }
    }
    if (this.rover >= 0) this.paintRover();
    if (this.hoverId && !this.mounted.has(this.hoverId)) this.hideHover();
    this.queueThumbs();
    const last = this.sections[this.sections.length - 1];
    const end = last ? last.top + last.height : 0;
    if (this.entries.length < this.total && hi >= end - MORE_ROWS * pitch) this.hooks.more();
  }

  private successor(fresh: Tile, i: number, need: ReadonlyMap<string, number>): Node | null {
    let next: Node | null = null;
    let at = Infinity;
    for (const [id, tile] of this.mounted) {
      const j = need.get(id);
      if (tile !== fresh && j !== undefined && j > i && j < at) {
        at = j;
        next = tile.node;
      }
    }
    return next;
  }

  private acquire(): Tile {
    const pooled = this.pool.pop();
    if (pooled) return pooled;
    const node = PROTOTYPE.cloneNode(true) as HTMLElement;
    return {
      node,
      img: q<HTMLImageElement>(node, '.fc-ls-img'),
      glyph: q(node, '.fc-ls-glyph'),
      badge: q(node, '.fc-ls-badge'),
      name: q(node, '.fc-ls-name'),
      group: q(node, '.fc-ls-group'),
      gnum: q(node, '.fc-ls-gnum'),
      id: '',
      kind: '',
      i: -1,
      x: 0,
      y: 0,
      epoch: -1,
      layout: -1,
      token: 0,
      thumb: '',
    };
  }

  private release(id: string, tile: Tile): void {
    this.mounted.delete(id);
    tile.node.remove();
    tile.id = '';
    tile.token = ++this.serial;
    tile.thumb = '';
    if (this.pool.length < POOL_MAX) this.pool.push(tile);
  }

  private bind(tile: Tile, i: number): void {
    const m = this.at(i) as Media;
    const node = tile.node;
    const changed = tile.id !== m.id;
    if (changed) {
      tile.id = m.id;
      tile.token = ++this.serial;
      tile.thumb = '';
      node.id = `fl-${m.id}`;
      node.dataset.id = m.id;
      tile.img.removeAttribute('src');
      node.classList.remove('is-loaded');
    }
    const viewless = m.kind === 'model' && modelFormat(m) === null;
    const thumbs = thumbKind(m.kind) && !viewless;
    setAttr(node, 'title', viewless ? t('Stored in the library and can be downloaded, but cannot be previewed or placed in a scene yet.') : null);
    setClass(node, 'has-thumb', thumbs);
    setClass(node, 'is-fav', m.favorite);
    setClass(node, 'is-hid', m.hidden);
    setAttr(node, 'data-kind', m.kind);
    const on = this.selected.has(m.id);
    setClass(node, 'is-selected', on);
    setAttr(node, 'aria-selected', String(on));
    setAttr(node, 'aria-label', m.name);
    setText(tile.name, m.name);
    const text = badgeText(m);
    setText(tile.badge, text);
    setHidden(tile.badge, !text);
    if (changed || tile.kind !== m.kind) {
      tile.kind = m.kind;
      setHtml(tile.glyph, thumbs ? '' : icon(KIND_ICON[m.kind] ?? 'newFile', 22), thumbs ? 'thumb' : m.kind);
    }
    const b = this.batchOfSlot(i);
    const shut = b !== undefined && !this.opened.has(b.job);
    const chip = b !== undefined && this.entries[b.members[0]].id === m.id;
    setClass(node, 'is-batch', shut);
    setClass(node, 'in-batch', b !== undefined && !shut);
    setClass(node, 'has-chip', chip);
    setHidden(tile.group, !chip);
    if (b && chip) {
      setText(tile.gnum, String(b.members.length));
      setAttr(tile.group, 'aria-expanded', String(!shut));
      const hint = shut ? t('Show all {n} files from this run').replace('{n}', String(b.members.length)) : t('Hide the files from this run');
      setAttr(tile.group, 'title', hint);
      setAttr(tile.group, 'aria-label', hint);
    }
    tile.layout = this.layoutId;
    this.place(tile, i);
    if (changed && thumbs) this.reuseSeen(tile, m);
    if (changed && !viewless && (m.kind === 'model' || m.kind === 'splat')) {
      void ensureCover(m, { still: () => this.mounted.has(m.id), shown: () => this.onScreen(m.id) });
    }
  }

  private onScreen(id: string): boolean {
    const tile = this.mounted.get(id);
    if (!tile || !this.ready) return false;
    const top = this.el.scrollTop - this.boxTop;
    return tile.y + this.tile > top && tile.y < top + this.viewH;
  }

  private place(tile: Tile, i: number): void {
    const p = this.posOf(i);
    tile.i = i;
    tile.epoch = this.epoch;
    if (tile.x === p.x && tile.y === p.y && tile.node.style.translate) return;
    tile.x = p.x;
    tile.y = p.y;
    tile.node.style.translate = `${p.x}px ${p.y}px`;
  }

  private url(m: Media): string {
    const base = mediaThumbUrl(m.id, thumbWidth(this.cols));
    const cover = m.kind === 'model' || m.kind === 'splat' ? coverKey(m) : '';
    return cover ? `${base}&c=${encodeURIComponent(cover)}` : base;
  }

  private coverArrived(id: string): void {
    const tile = this.mounted.get(id);
    if (!tile) return;
    tile.thumb = '';
    this.queueThumbs();
  }

  private reuseSeen(tile: Tile, m: Media): void {
    const url = this.url(m);
    if (!this.seen.has(url)) return;
    tile.img.src = url;
    tile.node.classList.add('is-loaded');
    tile.thumb = 'done';
  }

  private queueThumbs(): void {
    if (this.thumbTimer) return;
    this.thumbTimer = window.setTimeout(() => {
      this.thumbTimer = 0;
      this.thumbPass();
    }, THUMB_MS);
  }

  private thumbPass(): void {
    if (!this.ready) return;
    const pitch = this.tile + this.gap;
    const top = this.el.scrollTop - this.boxTop - pitch;
    const bottom = top + this.viewH + 2 * pitch;
    const now = Date.now();
    let again = false;
    for (const tile of this.mounted.values()) {
      const m = this.at(tile.i);
      if (!m || !thumbKind(m.kind) || (m.kind === 'model' && modelFormat(m) === null)) continue;
      if (tile.thumb === 'fail') {
        const f = this.failed.get(m.id);
        if (!f || f.tries >= RETRY_MAX) continue;
        again = true;
        if (now - f.at < RETRY_MS) continue;
        tile.thumb = '';
      }
      if (tile.thumb !== '' || tile.y + this.tile < top || tile.y > bottom) continue;
      this.startThumb(tile, m);
    }
    if (again) this.thumbTimer = window.setTimeout(() => {
      this.thumbTimer = 0;
      this.thumbPass();
    }, RETRY_MS / 3);
  }

  private startThumb(tile: Tile, m: Media): void {
    tile.thumb = 'busy';
    const job: Job = { tile, token: tile.token, id: m.id, url: this.url(m) };
    if (this.inflight < THUMB_PARALLEL) {
      this.run(job);
      return;
    }
    this.waiting.push(job);
    if (this.waiting.length > WAIT_MAX) {
      const drop = this.waiting.shift();
      if (drop && drop.tile.token === drop.token) drop.tile.thumb = '';
    }
  }

  private run(job: Job): void {
    this.inflight++;
    const probe = new Image();
    probe.decoding = 'async';
    const finish = (ok: boolean): void => {
      this.inflight--;
      const { tile, token, id, url } = job;
      if (tile.token === token && tile.id === id) {
        if (ok) {
          tile.img.src = url;
          tile.node.classList.add('is-loaded');
          tile.thumb = 'done';
          this.remember(url);
          this.failed.delete(id);
        } else {
          tile.thumb = 'fail';
          this.failed.set(id, { at: Date.now(), tries: (this.failed.get(id)?.tries ?? 0) + 1 });
          const kind = this.at(tile.i)?.kind ?? 'other';
          setHtml(tile.glyph, icon(KIND_ICON[kind] ?? 'newFile', 22), kind);
        }
      }
      this.pump();
    };
    probe.onload = () => {
      if (typeof probe.decode === 'function') probe.decode().catch(() => undefined).then(() => finish(true));
      else finish(true);
    };
    probe.onerror = () => finish(false);
    probe.src = job.url;
  }

  private pump(): void {
    while (this.inflight < THUMB_PARALLEL && this.waiting.length) {
      const job = this.waiting.pop() as Job;
      if (job.tile.token === job.token && job.tile.id === job.id) this.run(job);
    }
  }

  private remember(url: string): void {
    this.seen.add(url);
    if (this.seen.size <= SEEN_MAX) return;
    const first = this.seen.values().next().value;
    if (first !== undefined) this.seen.delete(first);
  }

  private paint(id: string): void {
    const tile = this.mounted.get(id);
    if (!tile) return;
    const on = this.selected.has(id);
    setClass(tile.node, 'is-selected', on);
    setAttr(tile.node, 'aria-selected', String(on));
  }

  private paintRover(): void {
    const m = this.at(this.rover);
    for (const tile of this.mounted.values()) setClass(tile.node, 'is-rover', m !== undefined && tile.id === m.id);
    setAttr(this.el, 'aria-activedescendant', m && this.mounted.has(m.id) ? `fl-${m.id}` : null);
  }

  private setRover(i: number): void {
    this.rover = clamp(i, 0, this.slots.length - 1);
    this.ensureVisible(this.rover);
    this.render();
    this.paintRover();
  }

  private ensureVisible(i: number): void {
    const p = this.posOf(i);
    const top = p.y + this.boxTop;
    const view = this.el.scrollTop;
    if (top - this.headPx() < view) this.el.scrollTop = top - this.headPx() - this.gap;
    else if (top + this.tile > view + this.viewH) this.el.scrollTop = top + this.tile - this.viewH + this.gap;
  }

  private hideHover(): void {
    this.hoverId = '';
    setHidden(this.hoverBar, true);
  }

  private showHover(tile: Tile): void {
    if (this.hoverId === tile.id) return;
    this.hoverId = tile.id;
    const m = this.at(tile.i);
    this.hoverBar.style.translate = `${tile.x + this.tile - 4}px ${tile.y + 4}px`;
    setClass(this.hoverStar, 'is-on', !!m?.favorite);
    setHidden(this.hoverBar, false);
  }

  private tileFrom(e: Event): Tile | null {
    const target = e.target instanceof Element ? e.target : null;
    const id = target?.closest<HTMLElement>('.fc-ls-tile')?.dataset.id;
    return id ? (this.mounted.get(id) ?? null) : null;
  }

  private wire(): void {
    let queued = false;
    this.el.addEventListener(
      'scroll',
      () => {
        if (queued) return;
        queued = true;
        this.frame = requestAnimationFrame(() => {
          queued = false;
          this.render();
        });
      },
      { passive: true },
    );
    this.el.addEventListener('pointerover', (e) => {
      if (this.marquee?.on || this.pending?.moved) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.fc-ls-hover')) return;
      const tile = this.tileFrom(e);
      if (tile) this.showHover(tile);
      else this.hideHover();
    });
    this.el.addEventListener('pointerleave', () => this.hideHover());
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e, true));
    this.el.addEventListener('pointercancel', (e) => this.up(e, false));
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('dblclick', (e) => {
      if ((e.target as Element).closest('.fc-ls-hover, .fc-ls-group')) return;
      const tile = this.tileFrom(e);
      const m = tile ? this.at(tile.i) : undefined;
      if (m) this.hooks.open(m);
    });
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const tile = this.tileFrom(e);
      const m = tile ? this.at(tile.i) : undefined;
      if (!tile || !m) return;
      this.rover = tile.i;
      this.paintRover();
      if (!this.selected.has(m.id)) {
        this.anchorId = m.id;
        this.setSelection(new Map(this.members(tile.i).map((x) => [x.id, x])));
      }
      this.hooks.menu(e.clientX, e.clientY);
    });
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('focus', () => {
      if (this.rover < 0 && this.slots.length) this.rover = 0;
      if (this.rover >= 0) this.paintRover();
    });
  }

  private scale(): number {
    return this.box.getBoundingClientRect().width / (this.box.offsetWidth || 1) || 1;
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0 || this.marquee || this.pending) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.fc-ls-hover, .fc-ls-group')) return;
    const tile = this.tileFrom(e);
    if (tile) {
      const m = this.at(tile.i);
      if (!m) return;
      const p: Pending = { id: e.pointerId, x: e.clientX, y: e.clientY, media: m, slot: tile.i, moved: false };
      this.pending = p;
      const done = (ev: PointerEvent): void => {
        if (ev.pointerId !== p.id) return;
        window.removeEventListener('pointerup', done, true);
        window.removeEventListener('pointercancel', done, true);
        if (this.pending === p) this.pending = null;
        if (p.moved) window.setTimeout(() => (this.suppressClick = false), 0);
      };
      window.addEventListener('pointerup', done, true);
      window.addEventListener('pointercancel', done, true);
      return;
    }
    const cr = this.box.getBoundingClientRect();
    const k = this.scale();
    const additive = e.shiftKey || (isMac ? e.metaKey : e.ctrlKey);
    this.marquee = {
      id: e.pointerId,
      sx: (e.clientX - cr.left) / k,
      sy: (e.clientY - cr.top) / k,
      cx: e.clientX,
      cy: e.clientY,
      x0: e.clientX,
      y0: e.clientY,
      on: false,
      additive,
      base: additive ? new Map(this.selected) : new Map(),
      raf: 0,
      frames: pace(),
      k,
    };
  }

  private move(e: PointerEvent): void {
    const p = this.pending;
    if (p && e.pointerId === p.id) {
      if (p.moved || Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX) return;
      p.moved = true;
      this.suppressClick = true;
      this.hideHover();
      if (!this.selected.has(p.media.id)) {
        this.anchorId = p.media.id;
        this.setSelection(new Map(this.members(p.slot).map((x) => [x.id, x])));
      }
      this.hooks.drag(e, Array.from(this.selected.keys()));
      return;
    }
    const d = this.marquee;
    if (!d || e.pointerId !== d.id) return;
    d.cx = e.clientX;
    d.cy = e.clientY;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_PX) return;
      d.on = true;
      try {
        this.el.setPointerCapture(d.id);
      } catch {
        d.on = true;
      }
      d.k = this.scale();
      this.hideHover();
      setHidden(this.marqueeEl, false);
      this.el.classList.add('is-dragging');
      d.raf = requestAnimationFrame(() => this.tick());
    }
    this.paintMarquee();
  }

  private up(e: PointerEvent, commit: boolean): void {
    const d = this.marquee;
    if (!d || e.pointerId !== d.id) return;
    const moved = d.on;
    this.stopMarquee(!commit);
    if (moved) {
      this.suppressClick = true;
      window.setTimeout(() => (this.suppressClick = false), 0);
    } else if (commit && !d.additive && this.selected.size) {
      this.anchorId = '';
      this.setSelection(new Map());
    }
  }

  private stopMarquee(restore: boolean): void {
    const d = this.marquee;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    this.marquee = null;
    if (d.on && this.el.hasPointerCapture(d.id)) this.el.releasePointerCapture(d.id);
    this.el.classList.remove('is-dragging');
    setHidden(this.marqueeEl, true);
    if (restore && d.on) this.setSelection(d.base);
  }

  private tick(): void {
    const d = this.marquee;
    if (!d?.on) return;
    const gone = d.frames();
    const sr = this.el.getBoundingClientRect();
    let dy = 0;
    if (d.cy < sr.top + EDGE_PX) dy = -Math.min(SCROLL_MAX, 2 + ((sr.top + EDGE_PX - d.cy) / EDGE_PX) * SCROLL_MAX);
    else if (d.cy > sr.bottom - EDGE_PX) dy = Math.min(SCROLL_MAX, 2 + ((d.cy - (sr.bottom - EDGE_PX)) / EDGE_PX) * SCROLL_MAX);
    if (dy) {
      const was = this.el.scrollTop;
      this.el.scrollTop = was + dy * gone;
      if (this.el.scrollTop !== was) {
        this.render();
        this.paintMarquee();
      }
    }
    d.raf = requestAnimationFrame(() => this.tick());
  }

  private paintMarquee(): void {
    const d = this.marquee;
    if (!d?.on) return;
    const cr = this.box.getBoundingClientRect();
    const x = (d.cx - cr.left) / d.k;
    const y = (d.cy - cr.top) / d.k;
    const l = Math.min(d.sx, x);
    const tp = Math.min(d.sy, y);
    const r = Math.max(d.sx, x);
    const b = Math.max(d.sy, y);
    const st = this.marqueeEl.style;
    st.left = `${l}px`;
    st.top = `${tp}px`;
    st.width = `${r - l}px`;
    st.height = `${b - tp}px`;
    const next = new Map(d.base);
    this.hits(l, tp, r, b, next);
    this.setSelection(next);
  }

  private hits(l: number, tp: number, r: number, b: number, into: Map<string, Media>): void {
    if (!this.sections.length) return;
    const pitch = this.tile + this.gap;
    const c0 = Math.max(0, Math.floor(l / pitch));
    const c1 = Math.min(this.cols - 1, Math.floor(r / pitch));
    for (let s = this.sectionAt(tp); s < this.sections.length && this.sections[s].top <= b; s++) {
      const sec = this.sections[s];
      const y0 = sec.top + sec.head;
      const r0 = Math.max(0, Math.floor((tp - y0) / pitch));
      const r1 = Math.min(sec.rows - 1, Math.floor((b - y0) / pitch));
      for (let row = r0; row <= r1; row++) {
        const top = y0 + row * pitch;
        if (top + this.tile < tp || top > b) continue;
        for (let col = c0; col <= c1; col++) {
          const x = col * pitch;
          if (x + this.tile < l || x > r) continue;
          const i = sec.start + row * this.cols + col;
          if (i >= sec.end) break;
          for (const x of this.members(i)) into.set(x.id, x);
        }
      }
    }
  }

  private click(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const btn = target.closest<HTMLElement>('.fc-ls-hbtn');
    if (btn) {
      const m = this.get(this.hoverId);
      const slot = m ? this.slotOf(m.id) : -1;
      if (!m || slot < 0) return;
      const group = this.members(slot);
      if (btn.dataset.act === 'fav') {
        this.hooks.favorite(group.map((x) => x.id), !m.favorite);
        return;
      }
      if (!this.selected.has(m.id)) {
        this.anchorId = m.id;
        this.setSelection(new Map(group.map((x) => [x.id, x])));
      }
      const r = btn.getBoundingClientRect();
      this.hooks.menu(r.left, r.bottom + 4);
      return;
    }
    if (this.suppressClick) return;
    const tile = this.tileFrom(e);
    const m = tile ? this.at(tile.i) : undefined;
    if (!tile || !m) return;
    if (target.closest('.fc-ls-group')) {
      this.toggleBatch(tile.i);
      return;
    }
    const mod = isMac ? e.metaKey : e.ctrlKey;
    this.rover = tile.i;
    this.paintRover();
    const from = this.anchorId ? this.slotOf(this.anchorId) : -1;
    if (e.shiftKey && from >= 0) {
      const next = mod ? new Map(this.selected) : new Map<string, Media>();
      for (let i = Math.min(from, tile.i); i <= Math.max(from, tile.i); i++) for (const x of this.members(i)) next.set(x.id, x);
      this.setSelection(next);
      return;
    }
    const next = new Map(this.selected);
    const on = next.has(m.id);
    for (const x of this.members(tile.i)) {
      if (on) next.delete(x.id);
      else next.set(x.id, x);
    }
    this.anchorId = m.id;
    this.setSelection(next);
  }

  private vertical(i: number, dir: 1 | -1): number {
    const at = this.sectionOf(i);
    const s = this.sections[at];
    const j = i - s.start;
    const col = j % this.cols;
    const row = Math.floor(j / this.cols);
    if (dir === 1) {
      if (row < s.rows - 1) return Math.min(s.end - 1, i + this.cols);
      const next = this.sections[at + 1];
      return next ? Math.min(next.end - 1, next.start + col) : i;
    }
    if (row > 0) return i - this.cols;
    const prev = this.sections[at - 1];
    return prev ? Math.min(prev.end - 1, prev.start + (prev.rows - 1) * this.cols + col) : i;
  }

  private key(e: KeyboardEvent): void {
    if (e.target !== this.el) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const n = this.slots.length;
    if (mod && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      this.selectAll();
      return;
    }
    if (e.key === 'Escape') {
      if (this.marquee?.on) {
        e.preventDefault();
        e.stopPropagation();
        this.stopMarquee(true);
      } else if (this.selected.size) {
        e.preventDefault();
        e.stopPropagation();
        this.clearSelection();
      }
      return;
    }
    if (!n) return;
    const m = this.at(this.rover);
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!this.selected.size) return;
      e.preventDefault();
      this.hooks.remove();
      return;
    }
    if (e.key === 'Enter') {
      if (!m) return;
      e.preventDefault();
      this.hooks.open(m);
      return;
    }
    if (e.key === ' ') {
      if (!m) return;
      e.preventDefault();
      const next = new Map(this.selected);
      const on = next.has(m.id);
      for (const x of this.members(this.rover)) {
        if (on) next.delete(x.id);
        else next.set(x.id, x);
      }
      this.anchorId = m.id;
      this.setSelection(next);
      return;
    }
    if ((e.key === 'g' || e.key === 'G') && !mod && !e.altKey && !e.shiftKey) {
      if (!this.batchOfSlot(this.rover)) return;
      e.preventDefault();
      this.toggleBatch(this.rover);
      return;
    }
    if ((e.key === 'f' || e.key === 'F') && !mod && !e.altKey) {
      const ids = this.selected.size ? Array.from(this.selected.keys()) : m ? this.members(this.rover).map((x) => x.id) : [];
      const first = this.get(ids[0]);
      if (!first) return;
      e.preventDefault();
      this.hooks.favorite(ids, !first.favorite);
      return;
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      if (!m) return;
      e.preventDefault();
      if (!this.selected.has(m.id)) this.setSelection(new Map(this.members(this.rover).map((x) => [x.id, x])));
      const r = this.mounted.get(m.id)?.node.getBoundingClientRect() ?? this.el.getBoundingClientRect();
      this.hooks.menu(r.left + r.width / 2, r.top + r.height / 2);
      return;
    }
    const start = this.rover < 0 ? 0 : this.rover;
    const page = Math.max(1, Math.floor(this.viewH / (this.tile + this.gap)) - 1);
    let to = start;
    if (e.key === 'ArrowRight') to = Math.min(n - 1, start + 1);
    else if (e.key === 'ArrowLeft') to = Math.max(0, start - 1);
    else if (e.key === 'ArrowDown') to = this.vertical(start, 1);
    else if (e.key === 'ArrowUp') to = this.vertical(start, -1);
    else if (e.key === 'PageDown') for (let k = 0; k < page; k++) to = this.vertical(to, 1);
    else if (e.key === 'PageUp') for (let k = 0; k < page; k++) to = this.vertical(to, -1);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = n - 1;
    else return;
    e.preventDefault();
    this.setRover(to);
    if (!e.shiftKey) return;
    const held = this.anchorId ? this.slotOf(this.anchorId) : -1;
    const base = held >= 0 ? held : start;
    if (!this.anchorId) this.anchorId = (this.at(start) as Media).id;
    const next = new Map<string, Media>();
    for (let i = Math.min(base, to); i <= Math.max(base, to); i++) for (const x of this.members(i)) next.set(x.id, x);
    this.setSelection(next);
  }

  private glide(change: () => void): void {
    if (stillMotion() || typeof Element.prototype.animate !== 'function' || !this.ready) {
      change();
      return;
    }
    const before = new Map<string, { x: number; y: number }>();
    for (const [id, tile] of this.mounted) before.set(id, { x: tile.x, y: tile.y });
    change();
    for (const [id, tile] of this.mounted) {
      const was = before.get(id);
      if (!was) {
        tile.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: ease() });
        continue;
      }
      const mx = was.x - tile.x;
      const my = was.y - tile.y;
      if (!mx && !my) continue;
      tile.node.animate([{ transform: `translate(${mx}px, ${my}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: ease() });
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.thumbTimer);
    this.resize?.disconnect();
    this.offCover();
  }
}
