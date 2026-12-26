import { pace } from '../../finger';

export interface ReorderSlot { id: string; x: number; w: number }

export interface ReorderOptions {
  scroller: HTMLElement;
  caret: HTMLElement;
  gap: number;
  itemOf(target: EventTarget | null): HTMLElement | null;
  slots(): ReorderSlot[];
  accepts?(ev: PointerEvent): boolean;
  onPress?(id: string): void;
  onClick(id: string): void;
  onDrop(from: number, to: number): void;
}

interface Drag {
  pointer: number;
  id: string;
  item: HTMLElement;
  index: number;
  sx: number;
  sy: number;
  grab: number;
  on: boolean;
  to: number;
  clientX: number;
  raf: number;
  frames: () => number;
}

const THRESHOLD = 5;
const EDGE = 48;
const SPEED = 18;

export class Reorder {
  private drag: Drag | null = null;

  constructor(private readonly o: ReorderOptions) {
    o.scroller.addEventListener('pointerdown', this.down);
    o.scroller.addEventListener('pointermove', this.move);
    o.scroller.addEventListener('pointerup', this.up);
    o.scroller.addEventListener('pointercancel', this.cancel);
    o.scroller.addEventListener('lostpointercapture', this.cancel);
  }

  get dragging(): boolean {
    return !!this.drag?.on;
  }

  destroy(): void {
    const s = this.o.scroller;
    s.removeEventListener('pointerdown', this.down);
    s.removeEventListener('pointermove', this.move);
    s.removeEventListener('pointerup', this.up);
    s.removeEventListener('pointercancel', this.cancel);
    s.removeEventListener('lostpointercapture', this.cancel);
    this.finish();
  }

  private contentX(clientX: number): number {
    const s = this.o.scroller;
    return clientX - s.getBoundingClientRect().left + s.scrollLeft;
  }

  private readonly down = (ev: PointerEvent): void => {
    if (ev.button !== 0 || this.drag) return;
    if (this.o.accepts && !this.o.accepts(ev)) return;
    const item = this.o.itemOf(ev.target);
    const id = item?.dataset.key;
    if (!item || !id) return;
    const index = this.o.slots().findIndex((s) => s.id === id);
    if (index < 0) return;
    const slot = this.o.slots()[index];
    this.drag = { pointer: ev.pointerId, id, item, index, sx: ev.clientX, sy: ev.clientY, grab: this.contentX(ev.clientX) - slot.x, on: false, to: index, clientX: ev.clientX, raf: 0, frames: pace() };
    this.o.onPress?.(id);
  };

  private readonly move = (ev: PointerEvent): void => {
    const d = this.drag;
    if (!d || ev.pointerId !== d.pointer) return;
    d.clientX = ev.clientX;
    if (!d.on) {
      if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < THRESHOLD) return;
      d.on = true;
      try {
        this.o.scroller.setPointerCapture(d.pointer);
      } catch {
        this.finish();
        return;
      }
      d.item.classList.add('is-dragging');
      this.o.scroller.classList.add('is-reordering');
      window.addEventListener('keydown', this.key, true);
      this.loop();
    }
    this.place();
  };

  private readonly up = (ev: PointerEvent): void => {
    const d = this.drag;
    if (!d || ev.pointerId !== d.pointer) return;
    const { on, id, index, to } = d;
    this.finish();
    if (!on) this.o.onClick(id);
    else if (to !== index) this.o.onDrop(index, to);
  };

  private readonly cancel = (): void => {
    if (this.drag) this.finish();
  };

  private readonly key = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    this.finish();
  };

  private place(): void {
    const d = this.drag;
    if (!d || !d.on) return;
    const slots = this.o.slots();
    const x = this.contentX(d.clientX);
    const mine = slots.find((s) => s.id === d.id);
    if (!mine) return;
    d.item.style.translate = `${x - d.grab - mine.x}px 0px`;
    const others = slots.filter((s) => s.id !== d.id);
    let to = 0;
    for (const s of others) if (s.x + s.w / 2 < x) to++;
    d.to = to;
    const at = others[to] ? others[to].x - this.o.gap / 2 : others.length ? others[others.length - 1].x + others[others.length - 1].w + this.o.gap / 2 : 0;
    const caret = this.o.caret;
    if (caret.hidden) caret.hidden = false;
    const next = `translateX(${at}px)`;
    if (caret.style.transform !== next) caret.style.transform = next;
  }

  private loop(): void {
    const d = this.drag;
    if (!d || !d.on) return;
    const gone = d.frames();
    const s = this.o.scroller;
    const r = s.getBoundingClientRect();
    let dx = 0;
    if (d.clientX < r.left + EDGE) dx = -SPEED * Math.min(1, (r.left + EDGE - d.clientX) / EDGE);
    else if (d.clientX > r.right - EDGE) dx = SPEED * Math.min(1, (d.clientX - (r.right - EDGE)) / EDGE);
    if (dx) {
      const before = s.scrollLeft;
      s.scrollLeft = before + dx * gone;
      if (s.scrollLeft !== before) this.place();
    }
    d.raf = requestAnimationFrame(() => this.loop());
  }

  private finish(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    cancelAnimationFrame(d.raf);
    window.removeEventListener('keydown', this.key, true);
    d.item.classList.remove('is-dragging');
    d.item.style.translate = '';
    this.o.scroller.classList.remove('is-reordering');
    if (!this.o.caret.hidden) this.o.caret.hidden = true;
    if (d.on && this.o.scroller.hasPointerCapture(d.pointer)) this.o.scroller.releasePointerCapture(d.pointer);
  }
}
