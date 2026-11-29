import type { Bezier, Timeline, Transform } from './types';
import { addKey } from './tl-keys';
import { EPS, cloneTimeline, fail, type Outcome } from './tl-core';

export interface KeySpec {
  objectId: string;
  time: number;
  transform: Transform;
  ease?: Bezier | string;
}

export interface KeyRange {
  objectId: string;
  keyIds?: readonly string[];
  from?: number;
  to?: number;
}

export function addKeys(tl: Timeline, specs: readonly KeySpec[]): Outcome<{ timeline: Timeline; ids: string[]; replaced: number }> {
  let next = tl;
  const ids: string[] = [];
  let replaced = 0;
  for (const spec of specs) {
    const out = addKey(next, spec.objectId, spec.transform, spec.time, spec.ease);
    if (!out.ok) return out;
    next = out.timeline;
    ids.push(out.id ?? '');
    if (out.replaced) replaced++;
  }
  return { ok: true, timeline: next === tl ? cloneTimeline(tl) : next, ids, replaced };
}

export function removeKeys(tl: Timeline, ranges: readonly KeyRange[]): { timeline: Timeline; removed: string[] } {
  const next = cloneTimeline(tl);
  const removed: string[] = [];
  for (const range of ranges) {
    const track = next.tracks.find((t) => t.objectId === range.objectId);
    if (!track) continue;
    const lo = range.from ?? -Infinity;
    const hi = range.to ?? Infinity;
    track.keys = track.keys.filter((k) => {
      const hit = range.keyIds ? range.keyIds.includes(k.id) : k.time >= lo - EPS && k.time <= hi + EPS;
      if (hit) removed.push(k.id);
      return !hit;
    });
  }
  next.tracks = next.tracks.filter((t) => t.keys.length > 0);
  return { timeline: next, removed };
}

export function setRate(tl: Timeline, fps: number): Outcome<{ timeline: Timeline }> {
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) return fail('invalid');
  const next = cloneTimeline(tl);
  next.fps = fps;
  return { ok: true, timeline: next };
}
