import { DEFAULT_STRIP_SEC, EASE, TRANSITION_GAP_SEC, type Bezier, type ClipSource, type Strip, type Timeline } from './types';
import { evalBezier, toBezier } from './ease';
import { newId } from './ids';
import { EPS, clamp, cloneTimeline, fail, frameLength, frameTime, type Edit, type Outcome } from './tl-core';

export interface StripWeight {
  stripId: string;
  weight: number;
  localTime: number;
}

export interface RowWeights {
  strips: StripWeight[];
  rest: number;
}

export function rowStrips(tl: Timeline, objectId: string): Strip[] {
  return tl.strips.filter((s) => s.objectId === objectId).sort((a, b) => a.start - b.start);
}

const endOf = (s: Strip): number => s.start + s.length;

function gapsOf(tl: Timeline, objectId: string, skipId?: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = 0;
  for (const s of rowStrips(tl, objectId)) {
    if (s.id === skipId) continue;
    if (s.start - at > EPS) out.push([at, s.start]);
    at = Math.max(at, endOf(s));
  }
  if (tl.duration - at > EPS) out.push([at, tl.duration]);
  return out;
}

function place(gaps: Array<[number, number]>, length: number, want?: number): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const [a, b] of gaps) {
    if (b - a + EPS < length) continue;
    if (want === undefined) return a;
    const start = Math.min(Math.max(want, a), Math.max(a, b - length));
    const distance = Math.abs(start - want);
    if (distance < bestDistance) {
      best = start;
      bestDistance = distance;
    }
  }
  return best;
}

function tidy(tl: Timeline): void {
  const objects = new Set(tl.strips.map((s) => s.objectId));
  for (const id of objects) {
    const row = rowStrips(tl, id);
    row.forEach((s, i) => {
      if (s.blend && i === row.length - 1) s.blend = null;
    });
  }
}

export function addStrip(tl: Timeline, objectId: string, source: ClipSource, name: string, opts: { start?: number; length?: number; loop?: boolean; id?: string } = {}): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const length = clamp(opts.length ?? DEFAULT_STRIP_SEC, frameLength(next), next.duration);
  const want = opts.start === undefined || !Number.isFinite(opts.start) ? undefined : frameTime(next, opts.start);
  const start = place(gapsOf(next, objectId), length, want);
  if (start === null) return fail('no-room');
  const strip: Strip = { id: opts.id ?? newId(), objectId, source: { ...source }, name, start, length, loop: opts.loop ?? true, fitted: false, blend: null };
  next.strips.push(strip);
  tidy(next);
  return { ok: true, timeline: next, id: strip.id, value: start };
}

export function moveStrip(tl: Timeline, stripId: string, start: number): Outcome<Edit> {
  if (!Number.isFinite(start)) return fail('invalid');
  const next = cloneTimeline(tl);
  const strip = next.strips.find((s) => s.id === stripId);
  if (!strip) return fail('missing');
  const placed = place(gapsOf(next, strip.objectId, stripId), strip.length, frameTime(next, start));
  if (placed === null) return fail('no-room');
  strip.start = placed;
  tidy(next);
  return { ok: true, timeline: next, id: stripId, value: placed };
}

export function trimStrip(tl: Timeline, stripId: string, length: number): Outcome<Edit> {
  if (!Number.isFinite(length)) return fail('invalid');
  const next = cloneTimeline(tl);
  const strip = next.strips.find((s) => s.id === stripId);
  if (!strip) return fail('missing');
  const follower = rowStrips(next, strip.objectId).find((s) => s.id !== stripId && s.start >= endOf(strip) - EPS);
  const room = (follower ? follower.start : next.duration) - strip.start;
  const wanted = Math.max(frameLength(next), frameTime(next, length));
  strip.length = Math.min(wanted, Math.max(frameLength(next), room));
  strip.fitted = false;
  return { ok: true, timeline: next, id: stripId, value: strip.length };
}

export function fitStrip(tl: Timeline, stripId: string, clipLength: number): Outcome<Edit> {
  if (!Number.isFinite(clipLength) || clipLength <= 0) return fail('invalid');
  const next = cloneTimeline(tl);
  const strip = next.strips.find((s) => s.id === stripId);
  if (!strip) return fail('missing');
  strip.length = Math.min(strip.length, Math.max(frameLength(next), clipLength));
  strip.fitted = true;
  return { ok: true, timeline: next, id: stripId, value: strip.length };
}

export function setStripLoop(tl: Timeline, stripId: string, loop: boolean): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const strip = next.strips.find((s) => s.id === stripId);
  if (!strip) return fail('missing');
  strip.loop = loop;
  return { ok: true, timeline: next, id: stripId };
}

export function removeStrip(tl: Timeline, stripId: string): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const at = next.strips.findIndex((s) => s.id === stripId);
  if (at < 0) return fail('missing');
  next.strips.splice(at, 1);
  tidy(next);
  return { ok: true, timeline: next, id: stripId };
}

export function addTransition(tl: Timeline, stripId: string, ease: Bezier | string = EASE.inOut): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const lead = next.strips.find((s) => s.id === stripId);
  if (!lead) return fail('missing');
  const row = rowStrips(next, lead.objectId);
  const at = row.findIndex((s) => s.id === stripId);
  const follower = row[at + 1];
  if (!follower) return fail('no-next');
  const need = Math.max(0, TRANSITION_GAP_SEC - (follower.start - endOf(lead)));
  if (need > EPS) {
    const after = row[at + 2];
    const room = (after ? after.start : next.duration) - endOf(follower);
    if (room + EPS >= need) follower.start += need;
    else if (lead.length - need + EPS >= frameLength(next)) {
      lead.length -= need;
      lead.fitted = false;
    } else return fail('no-room');
  }
  lead.blend = toBezier(ease);
  return { ok: true, timeline: next, id: stripId, value: follower.start - endOf(lead) };
}

export function removeTransition(tl: Timeline, stripId: string): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const lead = next.strips.find((s) => s.id === stripId);
  if (!lead) return fail('missing');
  lead.blend = null;
  return { ok: true, timeline: next, id: stripId };
}

export function setTransitionEase(tl: Timeline, stripId: string, ease: Bezier | string): Outcome<Edit> {
  const next = cloneTimeline(tl);
  const lead = next.strips.find((s) => s.id === stripId);
  if (!lead || !lead.blend) return fail('missing');
  lead.blend = toBezier(ease);
  return { ok: true, timeline: next, id: stripId };
}

export function weightsAt(tl: Timeline, objectId: string, t: number): RowWeights {
  const row = rowStrips(tl, objectId);
  let inside: Strip | null = null;
  for (const s of row) if (t >= s.start - 1e-9 && t < endOf(s) - 1e-9) inside = s;
  if (!inside) {
    const last = row[row.length - 1];
    if (last && Math.abs(t - endOf(last)) <= 1e-9 && endOf(last) >= tl.duration - 1e-9) inside = last;
  }
  if (inside) return { strips: [{ stripId: inside.id, weight: 1, localTime: Math.min(inside.length, Math.max(0, t - inside.start)) }], rest: 0 };
  let lead: Strip | null = null;
  let follower: Strip | null = null;
  for (let i = 0; i < row.length - 1; i++) {
    if (endOf(row[i]) <= t && row[i + 1].start > t) {
      lead = row[i];
      follower = row[i + 1];
    }
  }
  if (lead && follower && lead.blend) {
    const span = follower.start - endOf(lead);
    if (span > EPS) {
      const w = evalBezier(lead.blend, (t - endOf(lead)) / span);
      return {
        strips: [
          { stripId: lead.id, weight: 1 - w, localTime: lead.length },
          { stripId: follower.id, weight: w, localTime: 0 },
        ],
        rest: 0,
      };
    }
  }
  return { strips: [], rest: 1 };
}

export function fitStripsInside(tl: Timeline): { timeline: Timeline; dropped: string[] } {
  const next = cloneTimeline(tl);
  const dropped: string[] = [];
  const keep: Strip[] = [];
  const objects = Array.from(new Set(next.strips.map((s) => s.objectId)));
  for (const id of objects) {
    const row = rowStrips(next, id);
    let limit = next.duration;
    for (let i = row.length - 1; i >= 0; i--) {
      const s = row[i];
      const length = Math.min(s.length, limit);
      if (length + EPS < frameLength(next)) {
        dropped.push(s.id);
        continue;
      }
      if (length < s.length) s.fitted = false;
      s.length = length;
      s.start = Math.max(0, Math.min(s.start, limit - length));
      limit = s.start;
      keep.push(s);
    }
  }
  next.strips = next.strips.filter((s) => keep.includes(s));
  tidy(next);
  return { timeline: next, dropped };
}
