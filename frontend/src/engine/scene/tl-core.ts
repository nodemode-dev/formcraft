import { DEFAULT_DURATION, MAX_DURATION, MIN_DURATION, SCENE_FPS, type Bezier, type Timeline } from './types';
import { cloneTransform } from './ease';

export const EPS = 1e-6;

export type Refusal = 'no-room' | 'no-next' | 'missing' | 'invalid';

export interface Fail {
  ok: false;
  code: Refusal;
  reason: string;
}

export type Outcome<T> = ({ ok: true } & T) | Fail;

export interface Edit {
  timeline: Timeline;
  id?: string;
  value?: number;
}

export const REASONS: Record<Refusal, string> = {
  'no-room': 'There is no room left on this row.',
  'no-next': 'There is no later clip on this row to blend into.',
  missing: 'That item is no longer on the timeline.',
  invalid: 'That value cannot be used.',
};

export const fail = (code: Refusal): Fail => ({ ok: false, code, reason: REASONS[code] });

export const blankTimeline = (): Timeline => ({ duration: DEFAULT_DURATION, fps: SCENE_FPS, tracks: [], strips: [] });

export function cloneTimeline(tl: Timeline): Timeline {
  return {
    duration: tl.duration,
    fps: tl.fps,
    tracks: tl.tracks.map((t) => ({
      objectId: t.objectId,
      keys: t.keys.map((k) => ({ id: k.id, time: k.time, transform: cloneTransform(k.transform), ease: [...k.ease] as Bezier })),
    })),
    strips: tl.strips.map((s) => ({ ...s, source: { ...s.source }, blend: s.blend ? ([...s.blend] as Bezier) : null })),
  };
}

export const sameTimeline = (a: Timeline, b: Timeline): boolean => JSON.stringify(a) === JSON.stringify(b);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const clampDuration = (d: number): number => (Number.isFinite(d) ? Math.round(clamp(d, MIN_DURATION, MAX_DURATION) * 1000) / 1000 : DEFAULT_DURATION);

export const frameLength = (tl: Timeline): number => 1 / (tl.fps || SCENE_FPS);

export const frameTime = (tl: Timeline, t: number): number => Math.round(t * (tl.fps || SCENE_FPS)) / (tl.fps || SCENE_FPS);

export const frameOf = (tl: Timeline, t: number): number => Math.round(t * (tl.fps || SCENE_FPS));

export const timeOfFrame = (tl: Timeline, frame: number): number => frame / (tl.fps || SCENE_FPS);

export const totalFrames = (tl: Timeline): number => Math.round(tl.duration * (tl.fps || SCENE_FPS));
