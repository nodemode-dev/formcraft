import { evalBezier } from '../scene/ease';
import { isColourProp, linearToHex, readBase } from './paths';
import type { Bezier4, EditElement, Keyframe, KeyValue, Tick, Transform2D } from './types';

export type LinearRgba = [number, number, number, number];

export { readBase };

function chan(v: KeyValue, c: number): number {
  return typeof v === 'number' ? v : v[c];
}

function chord(a: Keyframe, b: Keyframe, c: number): number {
  const dt = b.t - a.t;
  return dt > 0 ? (chan(b.v, c) - chan(a.v, c)) / dt : 0;
}

function slopeAt(keys: readonly Keyframe[], j: number, c: number): number {
  const k = keys[j];
  if (k.tangent === 'flat') return 0;
  if (j > 0 && j < keys.length - 1) return chord(keys[j - 1], keys[j + 1], c);
  return j === 0 ? chord(keys[0], keys[1], c) : chord(keys[j - 1], keys[j], c);
}

function curveFor(keys: readonly Keyframe[], i: number, c: number): Bezier4 {
  const k0 = keys[i];
  const k1 = keys[i + 1];
  if (k0.curve) {
    const out: Bezier4 = [k0.curve[0], k0.curve[1], k0.curve[2], k0.curve[3]];
    if (k0.tangent === 'flat') out[1] = 0;
    if (k1.tangent === 'flat') out[3] = 1;
    return out;
  }
  const dt = k1.t - k0.t;
  const slope = chord(k0, k1, c);
  if (slope === 0 || dt <= 0) return [1 / 3, 0, 2 / 3, 1];
  const r0 = Math.min(3, Math.max(0, slopeAt(keys, i, c) / slope));
  const r1 = Math.min(3, Math.max(0, slopeAt(keys, i + 1, c) / slope));
  return [1 / 3, r0 / 3, 2 / 3, 1 - r1 / 3];
}

function startSlope(keys: readonly Keyframe[], c: number): number {
  const k0 = keys[0];
  if (k0.tangent === 'flat' || k0.seg === 'step') return 0;
  const m = chord(k0, keys[1], c);
  if (k0.seg === 'linear') return m;
  const cv = curveFor(keys, 0, c);
  return cv[0] > 1e-6 ? (cv[1] / cv[0]) * m : m;
}

function endSlope(keys: readonly Keyframe[], c: number): number {
  const n = keys.length;
  const prev = keys[n - 2];
  if (keys[n - 1].tangent === 'flat' || prev.seg === 'step') return 0;
  const m = chord(prev, keys[n - 1], c);
  if (prev.seg === 'linear') return m;
  const cv = curveFor(keys, n - 2, c);
  return 1 - cv[2] > 1e-6 ? ((1 - cv[3]) / (1 - cv[2])) * m : m;
}

function evalChannel(keys: readonly Keyframe[], c: number, t: number, pre: 'hold' | 'linear', post: 'hold' | 'linear'): number {
  const n = keys.length;
  const first = keys[0];
  const last = keys[n - 1];
  if (n === 1 || t <= first.t) {
    const v = chan(first.v, c);
    return n > 1 && t < first.t && pre === 'linear' ? v + startSlope(keys, c) * (t - first.t) : v;
  }
  if (t >= last.t) {
    const v = chan(last.v, c);
    return t > last.t && post === 'linear' ? v + endSlope(keys, c) * (t - last.t) : v;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const k0 = keys[lo];
  const k1 = keys[lo + 1];
  const v0 = chan(k0.v, c);
  const v1 = chan(k1.v, c);
  if (k0.seg === 'step') return v0;
  const u = (t - k0.t) / (k1.t - k0.t);
  if (k0.seg === 'linear') return v0 + (v1 - v0) * u;
  return v0 + (v1 - v0) * evalBezier(curveFor(keys, lo, c), u);
}

function sorted(keys: readonly Keyframe[]): readonly Keyframe[] {
  for (let i = 1; i < keys.length; i++) if (keys[i].t < keys[i - 1].t) return [...keys].sort((a, b) => a.t - b.t);
  return keys;
}

export function evalProp(el: EditElement, prop: string, localTick: Tick, base: number): number;
export function evalProp(el: EditElement, prop: string, localTick: Tick, base: [number, number, number, number]): [number, number, number, number];
export function evalProp(el: EditElement, prop: string, localTick: Tick, base: KeyValue): KeyValue;
export function evalProp(el: EditElement, prop: string, localTick: Tick, base: KeyValue): KeyValue {
  const curve = el.anim?.[prop];
  if (!curve || !curve.keys.length) return base;
  const keys = sorted(curve.keys);
  const colour = Array.isArray(base) || Array.isArray(keys[0].v);
  if (!colour) return evalChannel(keys, 0, localTick, curve.pre, curve.post);
  const out: LinearRgba = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) out[c] = Math.min(1, Math.max(0, evalChannel(keys, c, localTick, curve.pre, curve.post)));
  return out;
}

export function isColourValue(v: KeyValue | undefined): v is LinearRgba {
  return Array.isArray(v);
}

export function resolveProp(el: EditElement, prop: string, localTick: Tick): KeyValue | undefined {
  const base = readBase(el, prop);
  if (base === undefined) return undefined;
  return evalProp(el, prop, localTick, base);
}

export function resolveNumber(el: EditElement, prop: string, localTick: Tick, fallback: number): number {
  const v = resolveProp(el, prop, localTick);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function resolveTransform(el: EditElement, localTick: Tick): Transform2D {
  const t = el.transform;
  return {
    x: evalProp(el, 'x', localTick, t.x),
    y: evalProp(el, 'y', localTick, t.y),
    scale: evalProp(el, 'scale', localTick, t.scale),
    scaleX: evalProp(el, 'scaleX', localTick, t.scaleX),
    scaleY: evalProp(el, 'scaleY', localTick, t.scaleY),
    rotation: evalProp(el, 'rotation', localTick, t.rotation),
    opacity: Math.min(1, Math.max(0, evalProp(el, 'opacity', localTick, t.opacity))),
  };
}

export function fadeFactor(el: EditElement, localTick: Tick): number {
  let f = 1;
  if (el.fadeIn && el.fadeIn > 0) f *= Math.min(1, Math.max(0, localTick / el.fadeIn));
  if (el.fadeOut && el.fadeOut > 0) f *= Math.min(1, Math.max(0, (el.duration - localTick) / el.fadeOut));
  return f;
}

export function resolveColour(el: EditElement, prop: string, localTick: Tick, fallback: string): string {
  if (!isColourProp(prop)) return fallback;
  const base = readBase(el, prop);
  if (!isColourValue(base)) return fallback;
  return linearToHex(evalProp(el, prop, localTick, base));
}
