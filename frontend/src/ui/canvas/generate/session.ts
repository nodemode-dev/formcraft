import type { MaskStroke } from '../../../engine/canvas/types';

export type Mode = 'whole' | 'mask' | 'extend';
export type Side = 'auto' | 'left' | 'right' | 'top' | 'bottom' | 'all';

export interface Rect { x: number; y: number; width: number; height: number }
export interface Pad { l: number; t: number; r: number; b: number }

export interface RunMeta {
  mode: Mode;
  rect: Rect;
  pad: Pad | null;
  startedAt: number;
  baseKey: string;
}

const metas = new Map<string, RunMeta>();
const listeners = new Set<() => void>();

export const runs = {
  set(jobId: string, meta: RunMeta): void {
    metas.set(jobId, meta);
    for (const fn of listeners) fn();
  },
  get: (jobId: string): RunMeta | undefined => metas.get(jobId),
  on(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export function padFor(side: Side, percent: number, width: number, height: number): Pad | null {
  if (side === 'auto') return null;
  const dx = Math.round((width * percent) / 100);
  const dy = Math.round((height * percent) / 100);
  return {
    l: side === 'left' || side === 'all' ? dx : 0,
    r: side === 'right' || side === 'all' ? dx : 0,
    t: side === 'top' || side === 'all' ? dy : 0,
    b: side === 'bottom' || side === 'all' ? dy : 0,
  };
}

export function maskBounds(mask: ReadonlyArray<Readonly<MaskStroke>>, width: number, height: number): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of mask) {
    if (s.mode !== 'add') continue;
    const r = s.size / 2;
    for (let i = 0; i + 1 < s.points.length; i += 2) {
      x0 = Math.min(x0, s.points[i] - r);
      y0 = Math.min(y0, s.points[i + 1] - r);
      x1 = Math.max(x1, s.points[i] + r);
      y1 = Math.max(y1, s.points[i + 1] + r);
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width, height };
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(width, x1);
  y1 = Math.min(height, y1);
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}
