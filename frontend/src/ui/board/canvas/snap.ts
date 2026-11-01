import { GRID_STEP } from '../../../engine/board/types';
import type { Rect } from './geom';

export const SNAP_PX = 6;

export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }
export interface SnapResult { dx: number; dy: number; guides: Guide[] }

interface Hit { delta: number; at: number; other: Rect }

function nearest(mine: readonly number[], others: ReadonlyArray<{ line: number; rect: Rect }>, limit: number): Hit | null {
  let best: Hit | null = null;
  for (const m of mine) {
    for (const o of others) {
      const d = o.line - m;
      if (Math.abs(d) > limit) continue;
      if (!best || Math.abs(d) < Math.abs(best.delta)) best = { delta: d, at: o.line, other: o.rect };
    }
  }
  return best;
}

export function snapMove(box: Rect, others: readonly Rect[], zoom: number): SnapResult {
  const limit = SNAP_PX / zoom;
  const xs = others.flatMap((r) => [r.x, r.x + r.w / 2, r.x + r.w].map((line) => ({ line, rect: r })));
  const ys = others.flatMap((r) => [r.y, r.y + r.h / 2, r.y + r.h].map((line) => ({ line, rect: r })));
  const hx = nearest([box.x, box.x + box.w / 2, box.x + box.w], xs, limit);
  const hy = nearest([box.y, box.y + box.h / 2, box.y + box.h], ys, limit);
  const dx = hx ? hx.delta : Math.round(box.x / GRID_STEP) * GRID_STEP - box.x;
  const dy = hy ? hy.delta : Math.round(box.y / GRID_STEP) * GRID_STEP - box.y;
  const guides: Guide[] = [];
  const moved: Rect = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
  if (hx) guides.push({ axis: 'x', at: hx.at, from: Math.min(moved.y, hx.other.y), to: Math.max(moved.y + moved.h, hx.other.y + hx.other.h) });
  if (hy) guides.push({ axis: 'y', at: hy.at, from: Math.min(moved.x, hy.other.x), to: Math.max(moved.x + moved.w, hy.other.x + hy.other.w) });
  return { dx, dy, guides };
}
