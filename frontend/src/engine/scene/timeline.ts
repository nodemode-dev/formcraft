import { KEY_MERGE_SEC, MAX_DURATION, SCENE_FPS, type Bezier, type ClipSource, type Keyframe, type Strip, type Timeline, type Track, type Transform } from './types';
import { toBezier } from './ease';
import { newId, validId } from './ids';
import { EPS, blankTimeline, clamp, clampDuration, cloneTimeline, fail, type Edit, type Outcome } from './tl-core';
import { dropKeysAfter } from './tl-keys';
import { fitStripsInside, rowStrips } from './tl-strips';

export * from './ease';
export * from './tl-core';
export * from './tl-keys';
export * from './tl-strips';

const MAX_KEYS = 20000;
const MAX_STRIPS = 4000;
const MAX_TRACKS = 2000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

function vec(v: unknown, fallback: [number, number, number], lo: number, hi: number): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3) return [...fallback];
  return [num(v[0], fallback[0], lo, hi), num(v[1], fallback[1], lo, hi), num(v[2], fallback[2], lo, hi)];
}

function scaleVec(v: unknown): [number, number, number] {
  const raw = vec(v, [1, 1, 1], -1e6, 1e6);
  return raw.map((s) => (Math.abs(s) < 1e-4 ? (s < 0 ? -1e-4 : 1e-4) : s)) as [number, number, number];
}

export function cleanTransform(v: unknown): Transform {
  const r = isRecord(v) ? v : {};
  return { position: vec(r.position, [0, 0, 0], -1e6, 1e6), rotation: vec(r.rotation, [0, 0, 0], -1e4, 1e4), scale: scaleVec(r.scale) };
}

function cleanSource(v: unknown): ClipSource | null {
  if (!isRecord(v)) return null;
  if (typeof v.kit === 'string' && v.kit && v.kit.length <= 200) return { kit: v.kit };
  if (typeof v.$media === 'string' && v.$media && v.$media.length <= 200) {
    const out: { $media: string; clip?: number } = { $media: v.$media };
    if (typeof v.clip === 'number' && Number.isInteger(v.clip) && v.clip >= 0 && v.clip < 1000) out.clip = v.clip;
    return out;
  }
  if (typeof v.embedded === 'number' && Number.isInteger(v.embedded) && v.embedded >= 0 && v.embedded < 1000) return { embedded: v.embedded };
  return null;
}

export function parseTimeline(raw: unknown, liveIds: ReadonlySet<string>, issues: string[]): Timeline {
  const out = blankTimeline();
  if (raw === null || raw === undefined || raw === '') return out;
  if (!isRecord(raw)) {
    issues.push('timeline: not an object, reset to empty');
    return out;
  }
  out.duration = clampDuration(typeof raw.duration === 'number' ? raw.duration : out.duration);
  out.fps = typeof raw.fps === 'number' && Number.isInteger(raw.fps) && raw.fps >= 1 && raw.fps <= 120 ? raw.fps : SCENE_FPS;
  let keyCount = 0;
  const seenKeys = new Set<string>();
  if (Array.isArray(raw.tracks)) {
    for (const rawTrack of raw.tracks.slice(0, MAX_TRACKS)) {
      if (!isRecord(rawTrack) || typeof rawTrack.objectId !== 'string' || !liveIds.has(rawTrack.objectId)) {
        issues.push('timeline: track skipped (unknown object)');
        continue;
      }
      if (out.tracks.some((t) => t.objectId === rawTrack.objectId)) {
        issues.push('timeline: duplicate track skipped');
        continue;
      }
      const keys: Keyframe[] = [];
      for (const rawKey of Array.isArray(rawTrack.keys) ? rawTrack.keys : []) {
        if (!isRecord(rawKey) || typeof rawKey.time !== 'number' || !Number.isFinite(rawKey.time) || keyCount >= MAX_KEYS) continue;
        const time = clamp(rawKey.time, 0, MAX_DURATION);
        if (keys.some((k) => Math.abs(k.time - time) <= KEY_MERGE_SEC)) continue;
        let id = validId(rawKey.id) ? rawKey.id : newId();
        if (seenKeys.has(id)) id = newId();
        seenKeys.add(id);
        keys.push({ id, time, transform: cleanTransform(rawKey.transform), ease: toBezier(rawKey.ease) });
        keyCount++;
      }
      if (!keys.length) continue;
      keys.sort((a, b) => a.time - b.time);
      out.tracks.push({ objectId: rawTrack.objectId, keys } as Track);
    }
  }
  const seenStrips = new Set<string>();
  const wanted: Strip[] = [];
  if (Array.isArray(raw.strips)) {
    for (const s of raw.strips.slice(0, MAX_STRIPS)) {
      if (!isRecord(s) || typeof s.objectId !== 'string' || !liveIds.has(s.objectId)) {
        issues.push('timeline: clip skipped (unknown object)');
        continue;
      }
      const source = cleanSource(s.source);
      if (!source) {
        issues.push('timeline: clip skipped (no usable source)');
        continue;
      }
      let id = validId(s.id) ? s.id : newId();
      if (seenStrips.has(id)) id = newId();
      seenStrips.add(id);
      const frame = 1 / out.fps;
      wanted.push({
        id,
        objectId: s.objectId,
        source,
        name: typeof s.name === 'string' ? s.name.slice(0, 120) : '',
        start: num(s.start, 0, 0, MAX_DURATION),
        length: num(s.length, 1, frame, MAX_DURATION),
        loop: typeof s.loop === 'boolean' ? s.loop : true,
        fitted: typeof s.fitted === 'boolean' ? s.fitted : false,
        blend: s.blend === null || s.blend === undefined ? null : (toBezier(s.blend) as Bezier),
      });
    }
  }
  wanted.sort((a, b) => a.start - b.start);
  for (const s of wanted) {
    const row = rowStrips(out, s.objectId);
    const clash = row.some((r) => s.start < r.start + r.length - EPS && s.start + s.length > r.start + EPS);
    if (clash) {
      issues.push('timeline: overlapping clip dropped');
      continue;
    }
    out.strips.push(s);
  }
  const fitted = fitStripsInside(out);
  if (fitted.dropped.length) issues.push('timeline: clips outside the duration dropped');
  return fitted.timeline;
}

export function setDuration(tl: Timeline, seconds: number): Outcome<Edit> {
  if (!Number.isFinite(seconds)) return fail('invalid');
  const next = cloneTimeline(tl);
  next.duration = clampDuration(seconds);
  const timeline = dropKeysAfter(fitStripsInside(next).timeline, next.duration);
  return { ok: true, timeline, value: timeline.duration };
}
