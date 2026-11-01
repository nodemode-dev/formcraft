import { EASE, KEY_MERGE_SEC, type Bezier, type Keyframe, type Timeline, type Track, type Transform } from './types';
import { cloneTransform, evalBezier, lerpTransform, toBezier } from './ease';
import { newId } from './ids';
import { EPS, clamp, cloneTimeline, fail, frameTime, type Edit, type Outcome } from './tl-core';

export function trackOf(tl: Timeline, objectId: string): Track | undefined {
  return tl.tracks.find((t) => t.objectId === objectId);
}

export const hasKeys = (tl: Timeline, objectId: string): boolean => (trackOf(tl, objectId)?.keys.length ?? 0) > 0;

export function sampleTrack(track: Track, t: number): Transform | null {
  const keys = track.keys;
  if (!keys.length) return null;
  if (t <= keys[0].time || keys.length === 1) return cloneTransform(keys[0].transform);
  const last = keys[keys.length - 1];
  if (t >= last.time) return cloneTransform(last.transform);
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].time <= t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const span = b.time - a.time;
  const k = span > 0 ? (t - a.time) / span : 1;
  return lerpTransform(a.transform, b.transform, evalBezier(a.ease, k));
}

export function sampleAt(tl: Timeline, objectId: string, t: number): Transform | null {
  const track = trackOf(tl, objectId);
  return track ? sampleTrack(track, t) : null;
}

const byTime = (a: Keyframe, b: Keyframe): number => a.time - b.time;

function findKey(tl: Timeline, objectId: string, keyId: string): { track: Track; index: number } | null {
  const track = trackOf(tl, objectId);
  if (!track) return null;
  const index = track.keys.findIndex((k) => k.id === keyId);
  return index < 0 ? null : { track, index };
}

function prune(tl: Timeline): void {
  tl.tracks = tl.tracks.filter((t) => t.keys.length > 0);
}

export function addKey(tl: Timeline, objectId: string, transform: Transform, time: number, ease?: Bezier | string): Outcome<Edit & { replaced: boolean }> {
  if (!Number.isFinite(time)) return fail('invalid');
  const next = cloneTimeline(tl);
  const at = clamp(time, 0, next.duration);
  let track = trackOf(next, objectId);
  if (!track) {
    track = { objectId, keys: [] };
    next.tracks.push(track);
  }
  const near = track.keys.find((k) => Math.abs(k.time - at) <= KEY_MERGE_SEC);
  if (near) {
    near.transform = cloneTransform(transform);
    if (ease !== undefined) near.ease = toBezier(ease);
    return { ok: true, timeline: next, id: near.id, replaced: true };
  }
  const key: Keyframe = { id: newId(), time: at, transform: cloneTransform(transform), ease: toBezier(ease ?? EASE.inOut) };
  track.keys.push(key);
  track.keys.sort(byTime);
  return { ok: true, timeline: next, id: key.id, replaced: false };
}

export function moveKey(tl: Timeline, objectId: string, keyId: string, time: number): Outcome<Edit> {
  if (!Number.isFinite(time)) return fail('invalid');
  const next = cloneTimeline(tl);
  const found = findKey(next, objectId, keyId);
  if (!found) return fail('missing');
  const at = clamp(frameTime(next, time), 0, next.duration);
  const key = found.track.keys[found.index];
  found.track.keys = found.track.keys.filter((k) => k.id === keyId || Math.abs(k.time - at) > KEY_MERGE_SEC);
  key.time = at;
  found.track.keys.sort(byTime);
  return { ok: true, timeline: next, id: keyId, value: at };
}

export function deleteKey(tl: Timeline, objectId: string, keyId: string): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const found = findKey(next, objectId, keyId);
  if (!found) return fail('missing');
  found.track.keys.splice(found.index, 1);
  prune(next);
  return { ok: true, timeline: next, id: keyId };
}

export function dropKeysAfter(tl: Timeline, end: number): Timeline {
  const next = cloneTimeline(tl);
  for (const track of next.tracks) track.keys = track.keys.filter((k) => k.time <= end + EPS);
  prune(next);
  return next;
}

export function setKeyEase(tl: Timeline, objectId: string, keyId: string, ease: Bezier | string): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const found = findKey(next, objectId, keyId);
  if (!found) return fail('missing');
  found.track.keys[found.index].ease = toBezier(ease);
  return { ok: true, timeline: next, id: keyId };
}

export function autoKey(tl: Timeline, objectId: string, transform: Transform, time: number): Outcome<Edit & { replaced: boolean }> {
  if (!hasKeys(tl, objectId)) return fail('missing');
  return addKey(tl, objectId, transform, time);
}

export function dropKeys(tl: Timeline, objectIds: ReadonlySet<string>): Timeline {
  const next = cloneTimeline(tl);
  next.tracks = next.tracks.filter((t) => !objectIds.has(t.objectId));
  next.strips = next.strips.filter((s) => !objectIds.has(s.objectId));
  return next;
}
