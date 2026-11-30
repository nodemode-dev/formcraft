export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';

export interface Target {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PlaceOptions {
  side?: Side;
  align?: Align;
  gap?: number;
  pad?: number;
  minHeight?: number;
  cap?: number;
  scale?: number;
}

export interface Placed {
  side: Side;
  left: number;
  top: number;
  maxHeight: number;
}

const DEFAULT_PAD = 8;
const DEFAULT_GAP = 6;
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function px(name: string, fallback: number): number {
  const v = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
}

export function safeArea(pad = DEFAULT_PAD): Target {
  const top = Math.max(px('--cv-titlebar-h', 40), document.querySelector('.cv-titlebar')?.getBoundingClientRect().bottom ?? 0);
  const status = document.querySelector('.cv-status')?.getBoundingClientRect();
  const bottom = status && status.height > 0 ? status.top : window.innerHeight - px('--cv-status-h', 28);
  return { left: pad, top: top + pad / 2, right: window.innerWidth - pad, bottom: bottom - pad / 2 };
}

export const pointTarget = (x: number, y: number): Target => ({ left: x, top: y, right: x, bottom: y });

function along(side: Side, a: Target, size: number, area: Target, align: Align): number {
  const horizontal = side === 'top' || side === 'bottom';
  const lo = horizontal ? a.left : a.top;
  const hi = horizontal ? a.right : a.bottom;
  const room = horizontal ? area.right - area.left : area.bottom - area.top;
  const start = align === 'end' ? hi - size : align === 'center' ? (lo + hi) / 2 - size / 2 : lo;
  const min = horizontal ? area.left : area.top;
  return Math.max(min, Math.min(start, min + Math.max(0, room - size)));
}

/** Places a fixed-position floating panel next to a target rectangle or point, inside the area between the title bar
 *  and the status bar. It prefers the asked side, flips to the other side when that does not fit, shifts along the edge
 *  to stay on screen, and caps max-height so a tall panel scrolls inside itself. The panel must already be rendered
 *  (not display none); hide it with visibility while measuring. For a point target, a panel that overflows the right
 *  edge opens to the left of the point instead of covering it. */
export function placeFloating(panel: HTMLElement, target: Target, opts: PlaceOptions = {}): Placed {
  const pad = opts.pad ?? DEFAULT_PAD;
  const gap = opts.gap ?? DEFAULT_GAP;
  const k = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const area = safeArea(pad);
  const point = target.left === target.right && target.top === target.bottom;
  const pref = opts.side ?? 'bottom';
  panel.style.maxHeight = '';
  panel.style.overflowY = '';
  const w = panel.offsetWidth * k;
  const full = panel.offsetHeight * k;
  const natural = Math.min(full, opts.cap ?? full);
  const gapOf = point ? 0 : gap;
  const room = (s: Side): number =>
    s === 'bottom' ? area.bottom - target.bottom - gapOf : s === 'top' ? target.top - area.top - gapOf : s === 'right' ? area.right - target.right - gapOf : target.left - area.left - gapOf;
  const need = (s: Side): number => (s === 'top' || s === 'bottom' ? natural : w);
  let side = pref;
  if (room(side) < need(side) && room(OPPOSITE[side]) > room(side)) side = OPPOSITE[side];
  const vertical = side === 'top' || side === 'bottom';
  const cap = Math.max(opts.minHeight ?? 96, vertical ? room(side) : area.bottom - area.top);
  const height = Math.min(natural, cap);
  let left: number;
  let top: number;
  if (vertical) {
    let align = opts.align ?? 'start';
    if (point && target.left + w > area.right && target.left - w >= area.left) align = 'end';
    left = along(side, target, w, area, align);
    top = side === 'bottom' ? target.bottom + gapOf : target.top - gapOf - height;
    top = Math.max(area.top, Math.min(top, area.bottom - height));
  } else {
    top = along(side, target, height, area, opts.align ?? 'start');
    left = side === 'right' ? target.right + gapOf : target.left - gapOf - w;
    left = Math.max(area.left, Math.min(left, area.right - w));
  }
  const maxHeight = Math.floor(Math.min(height, area.bottom - area.top) / k);
  if (full > height) {
    panel.style.maxHeight = `${maxHeight}px`;
    panel.style.overflowY = 'auto';
  }
  panel.style.left = `${Math.round(left / k)}px`;
  panel.style.top = `${Math.round(top / k)}px`;
  panel.dataset.side = side;
  return { side, left, top, maxHeight };
}
