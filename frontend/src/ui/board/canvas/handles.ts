import { pickNear } from '../../finger';
import type { Pt, Rect } from './geom';
import { RAD } from './geom';

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';

export interface TransformBox { cx: number; cy: number; w: number; h: number; rot: number }

export const RESIZE_HANDLES: readonly HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const HANDLE_PX = 8;
export const HANDLE_HIT_PX = 12;
export const ROTATE_OFFSET_PX = 26;

const SIGN: Record<Exclude<HandleId, 'rot'>, readonly [number, number]> = {
  nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0],
};

const OPPOSITE: Record<Exclude<HandleId, 'rot'>, Exclude<HandleId, 'rot'>> = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };

export const oppositeOf = (h: Exclude<HandleId, 'rot'>): Exclude<HandleId, 'rot'> => OPPOSITE[h];

export const handleSign = (h: Exclude<HandleId, 'rot'>): readonly [number, number] => SIGN[h];

export function axes(rot: number): { u: Pt; v: Pt } {
  const r = rot * RAD;
  return { u: { x: Math.cos(r), y: Math.sin(r) }, v: { x: -Math.sin(r), y: Math.cos(r) } };
}

export function handleAt(box: TransformBox, h: HandleId, zoom: number): Pt {
  const { u, v } = axes(box.rot);
  if (h === 'rot') {
    const d = box.h / 2 + ROTATE_OFFSET_PX / zoom;
    return { x: box.cx - v.x * d, y: box.cy - v.y * d };
  }
  const [sx, sy] = SIGN[h];
  const dx = (sx * box.w) / 2;
  const dy = (sy * box.h) / 2;
  return { x: box.cx + u.x * dx + v.x * dy, y: box.cy + u.y * dx + v.y * dy };
}

export function boxCorners(box: TransformBox): Pt[] {
  const { u, v } = axes(box.rot);
  const hw = box.w / 2;
  const hh = box.h / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({
    x: box.cx + u.x * sx * hw + v.x * sy * hh,
    y: box.cy + u.y * sx * hw + v.y * sy * hh,
  }));
}

export function boxOfRect(r: Rect): TransformBox {
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w, h: r.h, rot: 0 };
}

export function pickHandle(box: TransformBox, world: Pt, zoom: number): HandleId | null {
  const far = (p: Pt): number => Math.max(Math.abs(p.x - world.x), Math.abs(p.y - world.y)) * zoom;
  return pickNear<HandleId>(['rot', ...RESIZE_HANDLES], (h) => far(handleAt(box, h, zoom)), HANDLE_HIT_PX / 2, far({ x: box.cx, y: box.cy }));
}
