import type { SceneStore } from '../../../engine/scene/store';
import { isAncestor } from '../../../engine/scene/tree';
import { setHidden } from '../../dom';
import { pace } from '../../finger';

export interface Shown {
  id: string;
  depth: number;
  group: boolean;
  open: boolean;
  kids: number;
  node: HTMLElement;
}

export interface Drop {
  parent: string | null;
  before: string | null;
  row: number;
  edge: 'top' | 'bottom' | 'into';
  depth: number;
}

const START_PX = 5;
const EDGE_PX = 28;
const SCROLL_PX = 12;

function allowed(store: SceneStore, dragId: string, plan: Drop): boolean {
  const drag = store.object(dragId);
  if (!drag) return false;
  const { parent, before } = plan;
  if (parent === dragId || before === dragId) return false;
  if (parent !== null) {
    const p = store.object(parent);
    if (!p || p.kind !== 'group' || isAncestor((i) => store.object(i), dragId, parent)) return false;
  }
  if (drag.kind === 'camera') {
    if (parent !== null || dragId === store.firstCameraId) return false;
    if (before !== null) {
      const all = store.objects;
      if (all.findIndex((o) => o.id === before) <= all.findIndex((o) => o.id === store.firstCameraId)) return false;
    }
  }
  if (parent === drag.parent) {
    const sibs = store.children(parent);
    const at = sibs.findIndex((s) => s.id === dragId);
    const following = at >= 0 && sibs[at + 1] ? sibs[at + 1].id : null;
    if (before === following) return false;
  }
  return true;
}

export function planDrop(store: SceneStore, dragId: string, shown: readonly Shown[], y: number, rowH: number): Drop | null {
  if (!shown.length || rowH <= 0) return null;
  const idx = Math.floor(y / rowH);
  let plan: Drop;
  if (idx >= shown.length) {
    plan = { parent: null, before: null, row: shown.length - 1, edge: 'bottom', depth: 0 };
  } else {
    const at = Math.max(0, idx);
    const row = shown[at];
    const target = store.object(row.id);
    if (!target) return null;
    const f = idx < 0 ? 0 : (y - idx * rowH) / rowH;
    if (row.group && f > 0.25 && f < 0.75) {
      plan = { parent: row.id, before: null, row: at, edge: 'into', depth: row.depth + 1 };
    } else if (f < 0.5) {
      plan = { parent: target.parent, before: target.id, row: at, edge: 'top', depth: row.depth };
    } else if (row.group && row.open && row.kids > 0) {
      plan = { parent: row.id, before: store.children(row.id)[0].id, row: at, edge: 'bottom', depth: row.depth + 1 };
    } else {
      const sibs = store.children(target.parent);
      const i = sibs.findIndex((s) => s.id === target.id);
      plan = { parent: target.parent, before: sibs[i + 1] ? sibs[i + 1].id : null, row: at, edge: 'bottom', depth: row.depth };
    }
  }
  return allowed(store, dragId, plan) ? plan : null;
}

export interface DragDeps {
  scroller: HTMLElement;
  list: HTMLElement;
  line: HTMLElement;
  store: SceneStore;
  shown(): readonly Shown[];
  enabled(): boolean;
}

interface Press {
  id: string;
  pointer: number;
  x: number;
  y: number;
  started: boolean;
  clientY: number;
  plan: Drop | null;
  source: HTMLElement;
}

export class RowDrag {
  private press: Press | null = null;
  private lit: HTMLElement | null = null;
  private frame = 0;
  private swallow = false;
  private signature = '';

  constructor(private readonly deps: DragDeps) {
    const s = deps.scroller;
    s.addEventListener('pointerdown', this.onDown);
    s.addEventListener('pointermove', this.onMove);
    s.addEventListener('pointerup', this.onUp);
    s.addEventListener('pointercancel', () => this.finish(false));
    s.addEventListener('lostpointercapture', () => this.finish(false));
    s.addEventListener(
      'click',
      (e) => {
        if (!this.swallow) return;
        this.swallow = false;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
  }

  get active(): boolean {
    return this.press?.started === true;
  }

  cancel(): void {
    this.finish(false);
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.swallow = false;
    if (e.button !== 0 || !this.deps.enabled()) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input')) return;
    const row = target.closest<HTMLElement>('.fc-sp-row');
    const id = row?.dataset.key;
    if (!row || !id) return;
    const obj = this.deps.store.object(id);
    if (!obj || id === this.deps.store.firstCameraId) return;
    this.press = { id, pointer: e.pointerId, x: e.clientX, y: e.clientY, started: false, clientY: e.clientY, plan: null, source: row };
  };

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointer) return;
    if (!p.started) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < START_PX) return;
      p.started = true;
      this.deps.scroller.setPointerCapture(e.pointerId);
      this.deps.scroller.classList.add('is-dragging');
      p.source.classList.add('is-dragging');
      this.loop();
    }
    p.clientY = e.clientY;
    this.plan();
  };

  private readonly onUp = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointer) return;
    if (!p.started) {
      this.press = null;
      return;
    }
    p.clientY = e.clientY;
    this.plan();
    this.finish(true);
  };

  private loop(): void {
    cancelAnimationFrame(this.frame);
    const frames = pace();
    const step = (): void => {
      const p = this.press;
      if (!p || !p.started) return;
      const gone = frames();
      const box = this.deps.scroller.getBoundingClientRect();
      const top = p.clientY - box.top;
      const bottom = box.bottom - p.clientY;
      let by = 0;
      if (top < EDGE_PX) by = -Math.ceil(((EDGE_PX - top) / EDGE_PX) * SCROLL_PX);
      else if (bottom < EDGE_PX) by = Math.ceil(((EDGE_PX - bottom) / EDGE_PX) * SCROLL_PX);
      if (by !== 0) {
        const before = this.deps.scroller.scrollTop;
        this.deps.scroller.scrollTop = before + by * gone;
        if (this.deps.scroller.scrollTop !== before) this.plan();
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private plan(): void {
    const p = this.press;
    if (!p) return;
    const shown = this.deps.shown();
    const rowH = shown.length ? shown[0].node.offsetHeight : 0;
    const y = p.clientY - this.deps.list.getBoundingClientRect().top;
    p.plan = planDrop(this.deps.store, p.id, shown, y, rowH);
    this.paint(p.plan, shown, rowH);
  }

  private paint(plan: Drop | null, shown: readonly Shown[], rowH: number): void {
    const { line } = this.deps;
    const sig = plan ? `${plan.row}|${plan.edge}|${plan.depth}` : '';
    if (sig === this.signature) return;
    this.signature = sig;
    const into = plan && plan.edge === 'into' ? shown[plan.row].node : null;
    if (this.lit !== into) {
      this.lit?.classList.remove('is-drop-into');
      into?.classList.add('is-drop-into');
      this.lit = into;
    }
    const showLine = !!plan && plan.edge !== 'into';
    setHidden(line, !showLine);
    if (plan && showLine) {
      const y = this.deps.list.offsetTop + (plan.row + (plan.edge === 'bottom' ? 1 : 0)) * rowH;
      line.style.transform = `translateY(${y - 1}px)`;
      line.style.setProperty('--depth', String(plan.depth));
    }
  }

  private finish(drop: boolean): void {
    const p = this.press;
    this.press = null;
    cancelAnimationFrame(this.frame);
    if (!p) return;
    const { scroller, line, store } = this.deps;
    if (p.started && scroller.hasPointerCapture(p.pointer)) scroller.releasePointerCapture(p.pointer);
    scroller.classList.remove('is-dragging');
    p.source.classList.remove('is-dragging');
    this.lit?.classList.remove('is-drop-into');
    this.lit = null;
    this.signature = '';
    setHidden(line, true);
    if (!p.started) return;
    this.swallow = true;
    window.setTimeout(() => {
      this.swallow = false;
    }, 0);
    const plan = p.plan;
    const obj = store.object(p.id);
    if (!drop || !plan || !obj) return;
    if (plan.parent === obj.parent) store.reorder(p.id, plan.before);
    else store.reparent(p.id, plan.parent, plan.before);
    store.select(p.id);
  }
}
