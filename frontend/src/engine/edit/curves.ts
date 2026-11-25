import { evalBezier } from '../scene/ease';
import { newId } from '../scene/ids';
import type { AnimCurve, AnimMap, Bezier4, Keyframe, KeyValue, Tick } from './types';

export const KEY_EPS: Tick = 12;

const DEFAULT_BEZIER: Bezier4 = [0.42, 0, 0.58, 1];

function mix(a: KeyValue, b: KeyValue, k: number): KeyValue {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * k;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => v + (b[i] - v) * k) as [number, number, number, number];
  return a;
}

function slopeEnd(a: Keyframe, b: Keyframe, t: Tick): KeyValue {
  if (typeof a.v === 'number' && typeof b.v === 'number') {
    const dt = b.t - a.t;
    const rate = (b.v - a.v) / (dt < 0 ? Math.min(-1, dt) : Math.max(1, dt));
    return b.v + rate * (t - b.t);
  }
  return b.v;
}

export function sampleCurve(curve: AnimCurve, t: Tick): KeyValue | undefined {
  const keys = curve.keys;
  if (!keys.length) return undefined;
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (t <= first.t) {
    if (t < first.t && curve.pre === 'linear' && keys.length > 1) return slopeEnd(keys[1], first, t);
    return first.v;
  }
  if (t >= last.t) {
    if (t > last.t && curve.post === 'linear' && keys.length > 1) return slopeEnd(keys[keys.length - 2], last, t);
    return last.v;
  }
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  if (a.seg === 'step') return a.v;
  const x = (t - a.t) / Math.max(1, b.t - a.t);
  const k = a.seg === 'bezier' ? evalBezier(a.curve ?? DEFAULT_BEZIER, x) : x;
  return mix(a.v, b.v, k);
}

export function sortKeys(keys: Keyframe[]): Keyframe[] {
  return keys.slice().sort((a, b) => a.t - b.t);
}

export function upsertKey(curve: AnimCurve, t: Tick, v: KeyValue): AnimCurve {
  const hit = curve.keys.find((k) => Math.abs(k.t - t) <= KEY_EPS);
  if (hit) return { ...curve, keys: curve.keys.map((k) => (k === hit ? { ...k, v } : k)) };
  const fresh: Keyframe = { id: newId(), t, v, seg: 'linear', tangent: 'auto' };
  return { ...curve, keys: sortKeys([...curve.keys, fresh]) };
}

export function cropAnim(anim: AnimMap, from: Tick, to: Tick): AnimMap {
  const out: AnimMap = {};
  for (const [prop, curve] of Object.entries(anim)) {
    if (!curve.keys.length) continue;
    const inside = curve.keys.filter((k) => k.t >= from && k.t <= to).map((k) => ({ ...k, t: k.t - from }));
    const needStart = curve.keys.some((k) => k.t < from) || inside.length === 0;
    const needEnd = curve.keys.some((k) => k.t > to) || inside.length === 0;
    const keys = inside.slice();
    const before = curve.keys.filter((k) => k.t < from).pop();
    if (needStart && !keys.some((k) => k.t === 0)) {
      const v = sampleCurve(curve, from);
      if (v !== undefined) keys.push({ id: newId(), t: 0, v, seg: before ? before.seg : 'linear', curve: before?.curve, tangent: before ? before.tangent : 'auto' });
    }
    const span = to - from;
    if (needEnd && span > 0 && !keys.some((k) => k.t === span)) {
      const v = sampleCurve(curve, to);
      if (v !== undefined) keys.push({ id: newId(), t: span, v, seg: 'linear', tangent: 'auto' });
    }
    if (keys.length) out[prop] = { ...curve, keys: sortKeys(keys) };
  }
  return out;
}

export function scaleAnim(anim: AnimMap, ratio: number, max: Tick): AnimMap {
  const out: AnimMap = {};
  for (const [prop, curve] of Object.entries(anim)) {
    const keys: Keyframe[] = [];
    for (const k of sortKeys(curve.keys)) {
      const t = Math.min(max, Math.max(0, Math.round(k.t * ratio)));
      const prev = keys[keys.length - 1];
      if (prev && t - prev.t <= KEY_EPS) keys[keys.length - 1] = { ...k, t: prev.t };
      else keys.push({ ...k, t });
    }
    if (keys.length) out[prop] = { ...curve, keys };
  }
  return out;
}

export function clampCurve(c: Bezier4): Bezier4 {
  const f = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
  return [f(c[0], 0, 1), f(c[1], -0.5, 1.5), f(c[2], 0, 1), f(c[3], -0.5, 1.5)];
}
