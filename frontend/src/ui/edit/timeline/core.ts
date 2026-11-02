import type { EditStore } from '../../../engine/edit/store';
import type { EditElement, Tick } from '../../../engine/edit/types';
import type { EditContext } from '../context';
import type { Geo, Row } from './model';

export interface Core {
  readonly store: EditStore;
  readonly ctx: EditContext;
  readonly geo: Geo;
  readonly root: HTMLElement;
  readonly scroll: HTMLElement;
  readonly canvas: HTMLElement;
  readonly over: HTMLElement;
  readonly keep: Set<string>;
  rows: Row[];
  readonly open: Set<string>;
  scrollX(): number;
  scrollY(): number;
  viewW(): number;
  playhead(): Tick;
  seek(t: Tick): void;
  sync(): void;
  point(e: { clientX: number; clientY: number }): { x: number; y: number };
  showSnap(t: Tick | null): void;
  showDrop(x: number | null, y?: number, h?: number): void;
  markDrop(trackId: string | null): void;
  markTarget(clipId: string | null): void;
  zoomTo(zoom: number, anchorX?: number): void;
  fit(): void;
  clipEl(id: string): EditElement | null;
  openGraph(anchor: HTMLElement): void;
  openSpeed(id: string, at: { x: number; y: number }): void;
  openBookmark(id: string, anchor: HTMLElement): void;
}

export interface TrackHandlers {
  move(e: PointerEvent): void;
  end(e: PointerEvent): void;
  cancel(): void;
}

export function trackPointer(core: Core, e: PointerEvent, h: TrackHandlers, autoscroll = true): void {
  const id = e.pointerId;
  let last: PointerEvent = e;
  let raf = 0;
  const edge = 28;
  const tick = (): void => {
    raf = 0;
    const r = core.scroll.getBoundingClientRect();
    let dx = 0;
    if (last.clientX < r.left + edge) dx = -Math.ceil((r.left + edge - last.clientX) / 3);
    else if (last.clientX > r.right - edge) dx = Math.ceil((last.clientX - (r.right - edge)) / 3);
    if (dx) {
      const before = core.scroll.scrollLeft;
      core.scroll.scrollLeft = before + dx;
      if (core.scroll.scrollLeft !== before) h.move(last);
      raf = requestAnimationFrame(tick);
    }
  };
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    last = ev;
    h.move(ev);
    if (autoscroll && !raf) raf = requestAnimationFrame(tick);
  };
  const off = (): void => {
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', abort, true);
    window.removeEventListener('keydown', key, true);
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    off();
    h.end(ev);
  };
  const abort = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    off();
    h.cancel();
  };
  const key = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    off();
    h.cancel();
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', abort, true);
  window.addEventListener('keydown', key, true);
}

export interface Popover {
  readonly node: HTMLElement;
  close(): void;
}

let current: Popover | null = null;

export function closePopover(): void {
  current?.close();
}

export interface Anchor {
  x: number;
  y: number;
  bottom?: number;
}

export const anchorOf = (r: DOMRect): Anchor => ({ x: r.left, y: r.top, bottom: r.bottom });

export function openPopover(node: HTMLElement, anchor: Anchor, onClose: () => void = () => undefined): Popover {
  closePopover();
  node.classList.add('fc-etl-pop');
  node.style.visibility = 'hidden';
  (document.getElementById('overlay-root') ?? document.body).appendChild(node);
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  const ax = anchor.x;
  const ay = anchor.y;
  const below = anchor.bottom !== undefined ? anchor.bottom + 6 : ay;
  const above = ay - h - 6;
  const top = below + h <= window.innerHeight - 4 ? below : Math.max(4, above);
  node.style.left = `${Math.round(Math.max(4, Math.min(ax, window.innerWidth - w - 4)))}px`;
  node.style.top = `${Math.round(Math.max(4, top))}px`;
  node.style.visibility = '';
  let closed = false;
  const down = (e: PointerEvent): void => {
    if (e.target instanceof Node && node.contains(e.target)) return;
    pop.close();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pop.close();
  };
  document.addEventListener('pointerdown', down, true);
  window.addEventListener('keydown', key, true);
  const pop: Popover = {
    node,
    close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      node.remove();
      if (current === pop) current = null;
      onClose();
    },
  };
  current = pop;
  return pop;
}
