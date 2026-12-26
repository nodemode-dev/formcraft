import type { Item } from '../../../engine/board/doc';
import { HEADER_H, layoutBoard, nearestCard, PAD, type CardBox, type Layout, type LaneInput } from '../../../engine/board/layout';
import { filtering } from '../../../engine/board/search';
import { el, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { pace } from '../../finger';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { BoardContext } from '../context';
import { aspectOf, learnAspects, openExternal } from '../shell/media';
import { useAsReference } from '../shell/reference';
import { createCard, paintCard, placeCard, rebind, type CardNode } from './card';
import type { Adder } from './add';

const POOL_MAX = 96;
const DRAG_PX = 4;
const EDGE = 48;
const SCROLL_STEP = 18;

interface Head {
  el: HTMLElement;
  key: string;
  name: HTMLElement;
  input: HTMLInputElement;
  pill: HTMLElement;
  chev: HTMLElement;
  del: HTMLElement;
  y: number;
  w: number;
  sig: string;
}

export interface GridOptions {
  ctx: BoardContext;
  adder: Adder;
  open(id: string): void;
}

export class GridView {
  readonly root: HTMLElement;
  readonly scroller: HTMLElement;
  private readonly sizer: HTMLElement;
  private readonly marquee: HTMLElement;
  private readonly dropLine: HTMLElement;
  private dropTarget: { before: string | null; section: string | null } | null = null;
  private dragIds: Set<string> | null = null;
  private suppressClick = false;
  private readonly empty: HTMLElement;
  private readonly emptyText: HTMLElement;
  private readonly cards = new Map<string, CardNode>();
  private readonly heads = new Map<string, Head>();
  private renameWanted = '';
  private boxes = new Map<string, CardBox>();
  private byY: CardBox[] = [];
  private tallest = 0;
  private readonly pool: CardNode[] = [];
  private layout: Layout | null = null;
  private width = 0;
  private height = 0;
  private dirty = true;
  private raf = 0;
  private active = true;
  private lastHeight = -1;
  private editor: { id: string; area: HTMLTextAreaElement; done: boolean } | null = null;
  private drag: { id: number; sx: number; sy: number; on: boolean; base: Set<string>; add: boolean; x: number; y: number; raf: number } | null = null;
  focusId: string | null = null;

  constructor(private readonly o: GridOptions) {
    this.root = el<HTMLElement>(
      `<div class="fc-bg-pane"><div class="fc-bg-scroll" tabindex="0" role="listbox" aria-multiselectable="true" data-dragscroll>` +
        `<div class="fc-bg-sizer"></div><div class="fc-bg-marquee" hidden></div><div class="fc-bg-drop" hidden></div></div>` +
        `<div class="fc-bg-empty" hidden><span class="fc-bg-empty-icon">${icon('board', 28)}</span><p class="fc-bg-empty-text"></p>` +
        `<div class="fc-empty-acts"><button class="cv-btn cv-btn-primary" type="button" data-en="Add pictures">${t('Add pictures')}</button>` +
        `<button class="cv-btn" type="button" data-empty="library" data-en="From library">${t('From library')}</button>` +
        `<button class="fc-demo-link" type="button" data-demo-for="board" data-en="Open the demo">${t('Open the demo')}</button>` +
        `<button class="fc-demo-link" type="button" data-tour-for="board" data-en="Take the tour">${t('Take the tour')}</button></div>` +
        `<div class="fc-empty-acts" data-empty-filter hidden><button class="cv-btn" type="button" data-empty="clear" data-en="Clear filters">${t('Clear filters')}</button></div></div></div>`,
    );
    this.scroller = q(this.root, '.fc-bg-scroll');
    this.sizer = q(this.root, '.fc-bg-sizer');
    this.marquee = q(this.root, '.fc-bg-marquee');
    this.dropLine = q(this.root, '.fc-bg-drop');
    this.empty = q(this.root, '.fc-bg-empty');
    this.emptyText = q(this.root, '.fc-bg-empty-text');
    q(this.root, '.fc-empty-acts .cv-btn').addEventListener('click', () => this.o.adder.chooseFiles());
    q(this.root, '[data-empty="library"]').addEventListener('click', () => void this.o.adder.fromLibrary());
    q(this.root, '[data-empty="clear"]').addEventListener('click', () => this.store.clearFilters());
    this.wire();
  }

  private get store() {
    return this.o.ctx.store;
  }

  setActive(on: boolean): void {
    this.active = on;
    if (on) {
      this.measure();
      this.schedule(true);
    }
  }

  private wire(): void {
    const s = this.store;
    s.on('items', () => {
      learnAspects(s);
      this.schedule(true);
    });
    s.on('sections', () => this.schedule(true));
    s.on('sectionAdded', (id) => {
      if (this.active) this.renameWanted = id;
    });
    s.on('filter', () => this.schedule(true));
    s.on('view', () => this.schedule(true));
    s.on('reset', () => {
      this.focusId = null;
      this.cancelEdit();
      this.scroller.scrollTop = 0;
      for (const c of this.cards.values()) c.el.remove();
      this.cards.clear();
      learnAspects(s);
      this.schedule(true);
    });
    s.on('selection', () => this.schedule(false));
    this.scroller.addEventListener('scroll', () => this.schedule(false), { passive: true });
    new ResizeObserver(() => {
      if (!this.active) return;
      this.measure();
    }).observe(this.scroller);
    this.scroller.addEventListener('click', (e) => this.onClick(e));
    this.scroller.addEventListener('dblclick', (e) => this.onDouble(e));
    this.scroller.addEventListener('pointerdown', (e) => this.onDown(e));
    this.scroller.addEventListener('keydown', (e) => this.onKey(e));
    this.scroller.addEventListener('focusin', (e) => {
      const card = (e.target as Element).closest<HTMLElement>('.fc-bg-card');
      if (card?.dataset.id && this.focusId !== card.dataset.id) {
        this.focusId = card.dataset.id;
        this.schedule(false);
      }
    });
  }

  private measure(): void {
    const w = this.scroller.clientWidth;
    const h = this.scroller.clientHeight;
    if (w === this.width && h === this.height) return;
    const widthChanged = w !== this.width;
    this.width = w;
    this.height = h;
    this.schedule(widthChanged);
  }

  schedule(relayout: boolean): void {
    if (relayout) this.dirty = true;
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.flush();
    });
  }

  flush(): void {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (!this.active) return;
    if (!this.width) this.measure();
    if (!this.width) return;
    if (this.dirty || !this.layout) {
      this.dirty = false;
      this.compute();
    }
    this.paint();
  }

  private lanes(): { lanes: LaneInput[]; sectioned: boolean } {
    const s = this.store;
    const secs = s.sections;
    const visible = s.visible();
    const tot = new Map<string | null, number>();
    for (const i of s.items) tot.set(i.section, (tot.get(i.section) ?? 0) + 1);
    if (!secs.length) {
      return {
        sectioned: false,
        lanes: [{ id: null, name: t('Ungrouped'), collapsed: false, total: s.items.length, items: visible.map((i) => ({ id: i.id, aspect: aspectOf(i) })) }],
      };
    }
    const bucket = new Map<string | null, Array<{ id: string; aspect: number }>>();
    bucket.set(null, []);
    for (const sec of secs) bucket.set(sec.id, []);
    for (const i of visible) (bucket.get(i.section) ?? (bucket.get(null) as Array<{ id: string; aspect: number }>)).push({ id: i.id, aspect: aspectOf(i) });
    const lanes: LaneInput[] = [{ id: null, name: t('Ungrouped'), collapsed: false, total: tot.get(null) ?? 0, items: bucket.get(null) ?? [] }];
    for (const sec of secs) lanes.push({ id: sec.id, name: sec.name, collapsed: sec.collapsed, total: tot.get(sec.id) ?? 0, items: bucket.get(sec.id) ?? [] });
    return { lanes, sectioned: true };
  }

  private compute(): void {
    const { lanes, sectioned } = this.lanes();
    const layout = layoutBoard(this.width, this.store.density, lanes, sectioned);
    this.layout = layout;
    this.boxes = new Map(layout.cards.map((c) => [c.id, c]));
    this.byY = layout.cards.slice().sort((p, r) => p.y - r.y);
    this.tallest = layout.cards.reduce((m, c) => Math.max(m, c.h), 0);
    if (layout.height !== this.lastHeight) {
      this.lastHeight = layout.height;
      this.sizer.style.height = `${layout.height}px`;
    }
    const total = this.store.items.length;
    const none = layout.cards.length === 0 && !lanes.some((l) => l.collapsed && l.items.length);
    const hide = !(none && (total === 0 || filtering(this.store.filters)));
    setHidden(this.empty, hide);
    if (!hide) setText(this.emptyText, total === 0 ? t('Nothing on this board yet. Add pictures, notes, colours or links.') : t('No items match your search.'));
    if (!hide) setHidden(q(this.empty, '.fc-empty-acts'), total !== 0);
    if (!hide) setHidden(q(this.empty, '[data-empty-filter]'), total === 0);
    this.syncHeads(layout, sectioned);
  }

  private syncHeads(layout: Layout, sectioned: boolean): void {
    const want = new Set<string>();
    if (sectioned) {
      for (const hb of layout.headers) {
        const key = hb.id ?? '';
        want.add(key);
        let h = this.heads.get(key);
        if (!h) {
          h = this.buildHead(key);
          this.heads.set(key, h);
          this.sizer.appendChild(h.el);
        }
        const w = layout.width - PAD * 2;
        if (h.y !== hb.y) {
          h.y = hb.y;
          h.el.style.transform = `translate3d(${PAD}px, ${hb.y}px, 0)`;
        }
        if (h.w !== w) {
          h.w = w;
          h.el.style.width = `${w}px`;
        }
        const sig = `${hb.name}|${hb.count}|${hb.total}|${hb.collapsed}`;
        if (h.sig !== sig) {
          h.sig = sig;
          if (document.activeElement !== h.input) setText(h.name, hb.name);
          setText(h.pill, hb.count === hb.total ? String(hb.total) : `${hb.count} / ${hb.total}`);
          setClass(h.el, 'is-collapsed', hb.collapsed);
          setAttr(h.chev, 'aria-expanded', hb.collapsed ? 'false' : 'true');
        }
        setHidden(h.del, hb.id === null);
      }
      const fresh = this.renameWanted ? this.heads.get(this.renameWanted) : undefined;
      if (fresh && this.active) {
        this.renameWanted = '';
        this.startRename(fresh, this.store.section(fresh.key)?.name ?? '');
      }
    }
    for (const [key, h] of this.heads) {
      if (want.has(key)) continue;
      h.el.remove();
      this.heads.delete(key);
    }
  }

  private buildHead(key: string): Head {
    const root = el<HTMLElement>(
      `<div class="fc-bg-head" data-lane="${key}">` +
        `<button class="fc-bg-head-chev" type="button" data-act="fold" aria-expanded="true">${icon('chevronDown', 14)}</button>` +
        `<button class="fc-bg-head-name" type="button" data-act="rename"></button>` +
        `<input class="fc-bg-head-input" type="text" maxlength="80" hidden spellcheck="false" autocomplete="off">` +
        `<span class="fc-bg-pill"></span>` +
        `<button class="fc-bg-head-del" type="button" data-act="drop-section" data-en-title="Delete section" title="${t('Delete section')}" aria-label="${t('Delete section')}">${icon('trash', 14)}</button></div>`,
    );
    const input = q<HTMLInputElement>(root, '.fc-bg-head-input');
    const name = q(root, '.fc-bg-head-name');
    let cancelled = false;
    const finish = (commit: boolean): void => {
      if (input.hidden) return;
      input.hidden = true;
      name.hidden = false;
      if (commit && key) this.store.renameSection(key, input.value);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelled = true;
        finish(false);
      }
    });
    input.addEventListener('blur', () => {
      finish(!cancelled);
      cancelled = false;
    });
    return { el: root, key, name, input, pill: q(root, '.fc-bg-pill'), chev: q(root, '.fc-bg-head-chev'), del: q(root, '.fc-bg-head-del'), y: NaN, w: NaN, sig: '' };
  }

  private paint(): void {
    const layout = this.layout;
    if (!layout) return;
    const top = this.scroller.scrollTop;
    const bottom = top + this.scroller.clientHeight;
    const lo = top - 600;
    const hi = bottom + 600;
    const store = this.store;
    const keep = new Set<string>();
    const order: CardBox[] = [];
    const sorted = this.byY;
    let a = 0;
    let z = sorted.length;
    while (a < z) {
      const m = (a + z) >> 1;
      if (sorted[m].y < lo - this.tallest) a = m + 1;
      else z = m;
    }
    for (let i = a; i < sorted.length && sorted[i].y <= hi; i++) {
      const c = sorted[i];
      if (c.y + c.h < lo) continue;
      keep.add(c.id);
      order.push(c);
    }
    for (const id of [this.editor?.id, this.focusId]) {
      const c = id ? this.boxes.get(id) : undefined;
      if (c && !keep.has(c.id)) {
        keep.add(c.id);
        order.push(c);
      }
    }
    for (const [id, node] of this.cards) {
      if (keep.has(id)) continue;
      node.el.remove();
      this.cards.delete(id);
      if (this.pool.length < POOL_MAX) this.pool.push(node);
    }
    const sel = store.selection;
    const first = this.focusId && this.boxes.has(this.focusId) ? this.focusId : order[0]?.id ?? null;
    for (const c of order) {
      const item = store.item(c.id);
      if (!item) continue;
      let node = this.cards.get(c.id);
      if (!node) {
        const spare = this.pool.pop();
        node = spare ? rebind(spare, c.id) : createCard(c.id);
        this.cards.set(c.id, node);
        this.sizer.appendChild(node.el);
      }
      paintCard(node, item, { selected: sel.has(c.id), focused: c.id === first, editing: this.editor?.id === c.id, width: c.w });
      placeCard(node, c.x, c.y, c.w, c.h);
    }
  }

  reveal(id: string): void {
    this.flush();
    const box = this.boxes.get(id);
    if (!box) return;
    const top = this.scroller.scrollTop;
    const bottom = top + this.scroller.clientHeight;
    if (box.y < top + 8) this.scroller.scrollTop = Math.max(0, box.y - PAD);
    else if (box.y + box.h > bottom - 96) this.scroller.scrollTop = box.y + box.h - this.scroller.clientHeight + 112;
    this.flush();
  }

  focusCard(id: string): void {
    this.focusId = id;
    this.reveal(id);
    this.cards.get(id)?.el.focus({ preventScroll: true });
  }

  targets(): string[] {
    const sel = this.store.selection;
    if (sel.size) return Array.from(sel);
    return this.focusId && this.store.item(this.focusId) ? [this.focusId] : [];
  }

  private idAt(e: Event): { id: string; node: CardNode } | null {
    const card = (e.target as Element).closest<HTMLElement>('.fc-bg-card');
    const id = card?.dataset.id;
    const node = id ? this.cards.get(id) : undefined;
    return id && node ? { id, node } : null;
  }

  private onClick(e: MouseEvent): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (this.drag?.on) return;
    const t0 = e.target as Element;
    const headBtn = t0.closest<HTMLElement>('.fc-bg-head [data-act]');
    if (headBtn) {
      this.headAct(headBtn);
      return;
    }
    const hit = this.idAt(e);
    if (!hit) return;
    const item = this.store.item(hit.id);
    if (!item) return;
    this.focusId = hit.id;
    const act = t0.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'star') {
      const n = Number((t0.closest<HTMLElement>('[data-n]') as HTMLElement).dataset.n);
      this.store.setRating([hit.id], n === item.rating ? 0 : n);
      return;
    }
    if (act === 'open') {
      this.activate(hit.id);
      return;
    }
    if (act === 'ref') {
      useAsReference([item]);
      return;
    }
    if (act === 'delete') {
      this.store.removeItems([hit.id]);
      return;
    }
    if (this.editor?.id === hit.id) return;
    this.store.select([hit.id], 'toggle');
  }

  private startRename(h: Head, name: string): void {
    h.input.value = name;
    h.input.hidden = false;
    h.name.hidden = true;
    h.input.focus();
    h.input.select();
  }

  private headAct(btn: HTMLElement): void {
    const head = btn.closest<HTMLElement>('.fc-bg-head');
    const key = head?.dataset.lane ?? '';
    const h = this.heads.get(key);
    const act = btn.dataset.act;
    if (!h) return;
    if (act === 'fold' && key) this.store.setCollapsed(key, !this.store.section(key)?.collapsed);
    else if (act === 'fold') return;
    else if (act === 'rename' && key) this.startRename(h, this.store.section(key)?.name ?? '');
    else if (act === 'drop-section' && key) this.store.removeSection(key);
  }

  private activate(id: string): void {
    const item = this.store.item(id);
    if (!item) return;
    if (item.kind === 'link') void openExternal(item.url);
    else if (item.kind === 'note') this.edit(id);
    else this.o.open(id);
  }

  private onDouble(e: MouseEvent): void {
    const hit = this.idAt(e);
    if (!hit || (e.target as Element).closest('[data-act], textarea')) return;
    const item = this.store.item(hit.id);
    if (!item) return;
    if (item.kind === 'note') this.edit(hit.id);
    else if (item.kind === 'link') void openExternal(item.url);
    else this.o.open(hit.id);
  }

  openFocused(): void {
    const id = this.focusId ?? this.store.selection.values().next().value ?? null;
    if (!id) return;
    const item = this.store.item(id);
    if (!item) return;
    if (item.kind === 'note') this.edit(id);
    else if (item.kind === 'link') void openExternal(item.url);
    else this.o.open(id);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dir[e.code];
    if (d && this.layout) {
      e.preventDefault();
      const from = this.focusId ? this.boxes.get(this.focusId) : undefined;
      const next = from ? nearestCard(this.layout.cards, from, d[0], d[1]) : this.layout.cards.find((c) => c.y + c.h >= this.scroller.scrollTop) ?? null;
      if (next) this.focusCard(next.id);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      this.openFocused();
    } else if (e.key === ' ' && this.focusId) {
      e.preventDefault();
      this.store.select([this.focusId], 'toggle');
    }
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const t0 = e.target as Element;
    const card = t0.closest<HTMLElement>('.fc-bg-card');
    if (card) {
      this.startCardDrag(e, card);
      return;
    }
    if (t0.closest('.fc-bg-head')) return;
    const r = this.scroller.getBoundingClientRect();
    if (e.clientX > r.left + this.scroller.clientWidth || e.clientY > r.top + this.scroller.clientHeight) return;
    if (this.editor) this.commitEdit();
    const x = e.clientX - r.left + this.scroller.scrollLeft;
    const y = e.clientY - r.top + this.scroller.scrollTop;
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    this.drag = { id: e.pointerId, sx: x, sy: y, on: false, base: new Set(add ? this.store.selection : []), add, x: e.clientX, y: e.clientY, raf: 0 };
    this.scroller.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => this.onMove(ev);
    const up = (ev: PointerEvent): void => {
      this.scroller.removeEventListener('pointermove', move);
      this.scroller.removeEventListener('pointerup', up);
      this.scroller.removeEventListener('pointercancel', up);
      const d = this.drag;
      if (!d) return;
      cancelAnimationFrame(d.raf);
      if (this.scroller.hasPointerCapture(d.id)) this.scroller.releasePointerCapture(d.id);
      const moved = d.on;
      this.drag = null;
      setHidden(this.marquee, true);
      if (!moved && ev.type === 'pointerup' && !d.add) this.store.clearSelection();
    };
    this.scroller.addEventListener('pointermove', move);
    this.scroller.addEventListener('pointerup', up);
    this.scroller.addEventListener('pointercancel', up);
    this.scroller.focus({ preventScroll: true });
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    const r = this.scroller.getBoundingClientRect();
    const x = e.clientX - r.left + this.scroller.scrollLeft;
    const y = e.clientY - r.top + this.scroller.scrollTop;
    if (!d.on && Math.hypot(x - d.sx, y - d.sy) < DRAG_PX) return;
    if (!d.on) {
      d.on = true;
      setHidden(this.marquee, false);
      const frames = pace();
      const tick = (): void => {
        if (!this.drag || !this.drag.on) return;
        const gone = frames();
        const rr = this.scroller.getBoundingClientRect();
        let dy = 0;
        if (this.drag.y < rr.top + EDGE) dy = -SCROLL_STEP;
        else if (this.drag.y > rr.bottom - EDGE) dy = SCROLL_STEP;
        if (dy) {
          this.scroller.scrollTop += dy * gone;
          this.marqueeTo(this.drag.x, this.drag.y);
        }
        this.drag.raf = requestAnimationFrame(tick);
      };
      d.raf = requestAnimationFrame(tick);
    }
    this.marqueeTo(e.clientX, e.clientY);
  }

  private startCardDrag(e: PointerEvent, card: HTMLElement): void {
    const id = card.dataset.id ?? '';
    if (!id || (e.target as Element).closest('[data-act], textarea') || this.editor?.id === id) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const pid = e.pointerId;
    let on = false;
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      if (!on) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_PX) return;
        on = true;
        const sel = this.store.selection;
        this.dragIds = new Set(sel.has(id) ? Array.from(sel) : [id]);
        for (const [cid, node] of this.cards) setClass(node.el, 'is-dragging', this.dragIds.has(cid));
        setClass(this.root, 'is-reordering', true);
      }
      const r = this.scroller.getBoundingClientRect();
      if (ev.clientY < r.top + EDGE) this.scroller.scrollTop -= SCROLL_STEP;
      else if (ev.clientY > r.bottom - EDGE) this.scroller.scrollTop += SCROLL_STEP;
      this.dropAt(ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!on) return;
      this.suppressClick = ev.type === 'pointerup';
      window.setTimeout(() => {
        this.suppressClick = false;
      }, 0);
      const ids = this.dragIds;
      const target = this.dropTarget;
      this.dragIds = null;
      this.dropTarget = null;
      setHidden(this.dropLine, true);
      setClass(this.root, 'is-reordering', false);
      for (const node of this.cards.values()) setClass(node.el, 'is-dragging', false);
      if (ev.type === 'pointerup' && ids && target) this.store.reorderItems(ids, target.before, target.section);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private dropAt(cx: number, cy: number): void {
    const layout = this.layout;
    const ids = this.dragIds;
    if (!layout || !ids) return;
    const r = this.scroller.getBoundingClientRect();
    const x = cx - r.left + this.scroller.scrollLeft;
    const y = cy - r.top + this.scroller.scrollTop;
    let target: { before: string | null; section: string | null } | null = null;
    let line: { x: number; y: number; w: number } | null = null;
    const head = layout.headers.find((h) => y >= h.y && y <= h.y + HEADER_H);
    if (head) {
      target = { before: null, section: head.id };
      line = { x: PAD, y: head.y + HEADER_H, w: layout.width - PAD * 2 };
    } else {
      const c = layout.cards.find((b) => !ids.has(b.id) && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      const item = c ? this.store.item(c.id) : undefined;
      if (c && item) {
        const upper = y < c.y + c.h / 2;
        let before: string | null = c.id;
        if (!upper) {
          const all = this.store.items;
          const at = all.findIndex((i) => i.id === c.id);
          before = all.slice(at + 1).find((i) => !ids.has(i.id) && i.section === item.section)?.id ?? null;
        }
        target = { before, section: item.section };
        line = { x: c.x, y: upper ? c.y - layout.gap / 2 : c.y + c.h + layout.gap / 2, w: c.w };
      }
    }
    this.dropTarget = target;
    setHidden(this.dropLine, !line);
    if (line) {
      const st = this.dropLine.style;
      st.transform = `translate3d(${line.x}px, ${Math.round(line.y - 1.5)}px, 0)`;
      st.width = `${line.w}px`;
    }
  }

  private marqueeTo(cx: number, cy: number): void {
    const d = this.drag;
    if (!d || !this.layout) return;
    const r = this.scroller.getBoundingClientRect();
    const x = Math.max(0, Math.min(this.width, cx - r.left + this.scroller.scrollLeft));
    const y = Math.max(0, cy - r.top + this.scroller.scrollTop);
    const x0 = Math.min(x, d.sx);
    const y0 = Math.min(y, d.sy);
    const x1 = Math.max(x, d.sx);
    const y1 = Math.max(y, d.sy);
    const m = this.marquee.style;
    m.transform = `translate3d(${x0}px, ${y0}px, 0)`;
    m.width = `${x1 - x0}px`;
    m.height = `${y1 - y0}px`;
    const hit = new Set(d.base);
    for (const c of this.layout.cards) if (c.x < x1 && c.x + c.w > x0 && c.y < y1 && c.y + c.h > y0) hit.add(c.id);
    this.store.select(hit, 'set');
  }

  edit(id: string): void {
    const item = this.store.item(id);
    if (!item || item.kind !== 'note') return;
    if (this.editor) this.commitEdit();
    this.reveal(id);
    const node = this.cards.get(id);
    const host = node?.face.querySelector<HTMLElement>('.fc-bg-note');
    if (!node || !host) return;
    const area = el<HTMLTextAreaElement>('<textarea class="fc-bg-note-edit" spellcheck="false" rows="1"></textarea>');
    area.value = item.text;
    area.setAttribute('aria-label', t('Note'));
    host.appendChild(area);
    this.editor = { id, area, done: false };
    this.schedule(false);
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.commitEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelEdit();
      }
    });
    area.addEventListener('blur', () => this.commitEdit());
    area.addEventListener('click', (e) => e.stopPropagation());
    area.addEventListener('dblclick', (e) => e.stopPropagation());
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }

  private closeEditor(): { id: string; value: string } | null {
    const ed = this.editor;
    if (!ed || ed.done) return null;
    ed.done = true;
    this.editor = null;
    const value = ed.area.value;
    ed.area.remove();
    this.schedule(false);
    return { id: ed.id, value };
  }

  commitEdit(): void {
    const r = this.closeEditor();
    if (!r) return;
    this.store.updateItem(r.id, { text: r.value });
    this.cards.get(r.id)?.el.focus({ preventScroll: true });
  }

  cancelEdit(): void {
    const r = this.closeEditor();
    if (r) this.cards.get(r.id)?.el.focus({ preventScroll: true });
  }

  get editing(): boolean {
    return this.editor !== null;
  }

  visibleIds(): string[] {
    return this.store.visible().map((i) => i.id);
  }

  itemsSnapshot(): readonly Item[] {
    return this.store.visible();
  }
}
