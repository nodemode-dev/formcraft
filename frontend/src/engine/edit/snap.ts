import { elementEnd } from './tracks';
import type { EditScene, Tick } from './types';

export const SNAP_PX = 10;

export interface SnapHit {
  tick: Tick;
  snapped: boolean;
  candidate: Tick | null;
}

export function snapTick(value: Tick, candidates: Iterable<Tick>, pxPerTick: number, thresholdPx: number = SNAP_PX): SnapHit {
  if (!(pxPerTick > 0)) return { tick: value, snapped: false, candidate: null };
  let best: Tick | null = null;
  let bestPx = Infinity;
  for (const c of candidates) {
    const px = Math.abs(c - value) * pxPerTick;
    if (px > thresholdPx) continue;
    if (px < bestPx || (px === bestPx && best !== null && c < best)) {
      best = c;
      bestPx = px;
    }
  }
  return best === null ? { tick: value, snapped: false, candidate: null } : { tick: best, snapped: true, candidate: best };
}

export interface SpanSnap {
  delta: Tick;
  snapped: boolean;
  candidate: Tick | null;
  edge: 'start' | 'end' | null;
}

export function snapSpan(start: Tick, end: Tick, candidates: readonly Tick[], pxPerTick: number, thresholdPx: number = SNAP_PX): SpanSnap {
  const a = snapTick(start, candidates, pxPerTick, thresholdPx);
  const b = snapTick(end, candidates, pxPerTick, thresholdPx);
  if (!a.snapped && !b.snapped) return { delta: 0, snapped: false, candidate: null, edge: null };
  const da = a.snapped ? Math.abs(a.tick - start) : Infinity;
  const db = b.snapped ? Math.abs(b.tick - end) : Infinity;
  const pickStart = da < db || (da === db && (a.tick as number) <= (b.tick as number));
  return pickStart
    ? { delta: a.tick - start, snapped: true, candidate: a.tick, edge: 'start' }
    : { delta: b.tick - end, snapped: true, candidate: b.tick, edge: 'end' };
}

export interface CandidateOptions {
  exclude?: ReadonlySet<string>;
  playhead?: Tick;
  bookmarks?: boolean;
  zero?: boolean;
}

export function snapCandidates(scene: EditScene, opts: CandidateOptions = {}): Tick[] {
  const set = new Set<Tick>();
  if (opts.zero !== false) set.add(0);
  if (opts.playhead !== undefined) set.add(opts.playhead);
  if (opts.bookmarks !== false) for (const b of scene.bookmarks) set.add(b.t);
  for (const t of scene.tracks) {
    for (const e of t.elements) {
      if (opts.exclude && opts.exclude.has(e.id)) continue;
      set.add(e.start);
      set.add(elementEnd(e));
    }
  }
  return [...set].sort((x, y) => x - y);
}
