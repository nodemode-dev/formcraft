import { needsShaping } from './audio/shape';
import { fadeFactor } from './keyframes';
import { hasSource, minDuration } from './speed';
import { snapToFrame } from './time';
import { currentScene, elementEnd, findElement, patchById, withScene } from './tracks';
import { TICKS_PER_SECOND, type EditDoc, type EditElement, type EditScene, type EditTrack, type Tick } from './types';

export const DISSOLVE_DEFAULT: Tick = TICKS_PER_SECOND;

export interface Span {
  from: Tick;
  to: Tick;
}

export function previousAt(track: EditTrack, el: EditElement): EditElement | null {
  return track.elements.find((o) => o.id !== el.id && elementEnd(o) === el.start) ?? null;
}

export function nextAt(track: EditTrack, el: EditElement): EditElement | null {
  const end = elementEnd(el);
  return track.elements.find((o) => o.id !== el.id && o.start === end) ?? null;
}

export function dissolveRoom(a: EditElement, b: EditElement): Tick {
  return Math.min(a.duration, b.duration);
}

export function dissolveLength(track: EditTrack, el: EditElement): Tick {
  if (!el.dissolveIn || el.dissolveIn <= 0) return 0;
  const prev = previousAt(track, el);
  return prev ? Math.min(el.dissolveIn, dissolveRoom(prev, el)) : 0;
}

export function shownSpan(track: EditTrack, el: EditElement): Span {
  const lead = dissolveLength(track, el);
  const next = nextAt(track, el);
  const tail = next ? dissolveLength(track, next) : 0;
  return { from: el.start - Math.floor(lead / 2), to: elementEnd(el) + Math.ceil(tail / 2) };
}

export function shownAt(track: EditTrack, el: EditElement, t: Tick): boolean {
  if (el.start <= t && t < elementEnd(el)) return true;
  if (!el.dissolveIn && !track.elements.some((o) => o.dissolveIn && o.start === elementEnd(el))) return false;
  const s = shownSpan(track, el);
  return s.from <= t && t < s.to;
}

const progress = (t: Tick, cut: Tick, len: Tick): number => Math.min(1, Math.max(0, (t - (cut - Math.floor(len / 2))) / len));

export function dissolveIn(track: EditTrack, el: EditElement, t: Tick): number {
  const len = dissolveLength(track, el);
  return len > 0 ? progress(t, el.start, len) : 1;
}

function room(el: EditElement, tail: boolean): Tick {
  if (!hasSource(el) || needsShaping(el)) return 0;
  return Math.floor((tail ? el.trimEnd : el.trimStart) / (el.speed > 0 ? el.speed : 1));
}

const ramp = (t: Tick, a: Tick, b: Tick): number => (b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : t >= b ? 1 : 0);

export function crossGain(track: EditTrack, el: EditElement, t: Tick): number {
  let g = 1;
  const len = dissolveLength(track, el);
  if (len > 0) {
    const half = Math.floor(len / 2);
    g *= Math.sin((ramp(t, el.start - Math.min(half, room(el, false)), el.start + (len - half)) * Math.PI) / 2);
  }
  const next = nextAt(track, el);
  const out = next ? dissolveLength(track, next) : 0;
  if (out > 0) {
    const half = Math.floor(out / 2);
    const end = elementEnd(el);
    g *= Math.cos((ramp(t, end - half, end + Math.min(out - half, room(el, true))) * Math.PI) / 2);
  }
  return g;
}

export function soundGain(track: EditTrack, el: EditElement, t: Tick): number {
  const local = Math.min(el.duration, Math.max(0, t - el.start));
  return fadeFactor(el, local) * crossGain(track, el, t);
}

export function soundShaped(track: EditTrack, el: EditElement): boolean {
  if (el.fadeIn || el.fadeOut || dissolveLength(track, el) > 0) return true;
  const next = nextAt(track, el);
  return !!next && dissolveLength(track, next) > 0;
}

export interface Cut {
  a: EditElement;
  b: EditElement;
  at: Tick;
}

export function cutsOf(track: EditTrack): Cut[] {
  const out: Cut[] = [];
  for (const b of track.elements) {
    const a = previousAt(track, b);
    if (a) out.push({ a, b, at: b.start });
  }
  return out;
}

function partner(scene: EditScene, videoId: string): { el: EditElement; track: EditTrack } | null {
  for (const t of scene.tracks) for (const e of t.elements) if (e.kind === 'audio' && e.extractedFrom === videoId) return { el: e, track: t };
  return null;
}

export function setDissolveOp(doc: EditDoc, id: string, length: Tick | undefined): EditDoc {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found) return doc;
  const prev = previousAt(found.track, found.el);
  if (length !== undefined && !prev) return doc;
  const value =
    length === undefined || !prev
      ? undefined
      : Math.max(minDuration(doc.fps) * 2, Math.min(dissolveRoom(prev, found.el), snapToFrame(length, doc.fps)));
  if (value === found.el.dissolveIn) return doc;
  let next = patchById(scene, id, (e) => ({ ...e, dissolveIn: value }));
  if (found.el.kind === 'video' && prev && prev.kind === 'video') {
    const pa = partner(next, prev.id);
    const pb = partner(next, found.el.id);
    if (pa && pb && pa.track.id === pb.track.id && elementEnd(pa.el) === pb.el.start) {
      next = patchById(next, pb.el.id, (e) => ({ ...e, dissolveIn: value === undefined ? undefined : Math.min(value, dissolveRoom(pa.el, pb.el)) }));
    }
  }
  return withScene(doc, next);
}

export function cutNear(scene: EditScene, at: Tick, prefer: readonly string[], within: Tick): Cut | null {
  const picked = new Set(prefer);
  let best: Cut | null = null;
  let bestD = Infinity;
  for (const track of scene.tracks) {
    if (track.locked) continue;
    for (const c of cutsOf(track)) {
      const d = Math.abs(c.at - at) - (picked.has(c.a.id) || picked.has(c.b.id) ? within : 0);
      if (d < bestD && Math.abs(c.at - at) <= within) {
        bestD = d;
        best = c;
      }
    }
  }
  return best;
}
