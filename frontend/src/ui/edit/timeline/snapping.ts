import { snapCandidates, snapTick } from '../../../engine/edit/snap';
import type { EditScene, Tick } from '../../../engine/edit/types';

export function candidates(scene: EditScene, playhead: Tick, exclude: ReadonlySet<string>, skipBookmark?: string): Tick[] {
  const base = snapCandidates(scene, { exclude, playhead: playhead >= 0 ? playhead : undefined, bookmarks: skipBookmark === undefined });
  if (skipBookmark === undefined) return base;
  const set = new Set(base);
  for (const b of scene.bookmarks) if (b.id !== skipBookmark) set.add(b.t);
  return Array.from(set).sort((a, b) => a - b);
}

export interface SnapResult {
  delta: Tick;
  at: Tick;
}

export function snapPoints(points: readonly Tick[], cands: readonly Tick[], ppt: number): SnapResult | null {
  let best: SnapResult | null = null;
  let bestD = Infinity;
  for (const p of points) {
    const hit = snapTick(p, cands, ppt);
    if (!hit.snapped || hit.candidate === null) continue;
    const d = Math.abs(hit.candidate - p);
    if (d < bestD || (d === bestD && best && hit.candidate < best.at)) {
      bestD = d;
      best = { delta: hit.candidate - p, at: hit.candidate };
    }
  }
  return best;
}
