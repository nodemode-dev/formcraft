import { describe, expect, it } from 'vitest';
import { KEY_EPS, clampCurve, cropAnim, sampleCurve, scaleAnim, sortKeys, upsertKey } from '@src/engine/edit/curves';
import type { AnimCurve, AnimMap, Keyframe } from '@src/engine/edit/types';

let n = 0;
function key(t: number, v: Keyframe['v'], seg: Keyframe['seg'] = 'linear', extra: Partial<Keyframe> = {}): Keyframe {
  n += 1;
  return { id: `k${n}`, t, v, seg, tangent: 'auto', ...extra };
}

function curve(keys: Keyframe[], pre: AnimCurve['pre'] = 'hold', post: AnimCurve['post'] = 'hold'): AnimCurve {
  return { keys, pre, post };
}

describe('sampleCurve', () => {
  it('returns undefined for a curve without keys', () => {
    expect(sampleCurve(curve([]), 100)).toBeUndefined();
  });

  it('holds the single key value everywhere', () => {
    const c = curve([key(500, 7)], 'linear', 'linear');
    expect(sampleCurve(c, 0)).toBe(7);
    expect(sampleCurve(c, 500)).toBe(7);
    expect(sampleCurve(c, 9999)).toBe(7);
  });

  it('holds the end values outside the range by default', () => {
    const c = curve([key(100, 0), key(200, 10)]);
    expect(sampleCurve(c, -50)).toBe(0);
    expect(sampleCurve(c, 100)).toBe(0);
    expect(sampleCurve(c, 200)).toBe(10);
    expect(sampleCurve(c, 900)).toBe(10);
  });

  it('extends the end slope after the last key when post extrapolation is linear', () => {
    const c = curve([key(0, 0), key(100, 10)], 'linear', 'linear');
    expect(sampleCurve(c, 200)).toBeCloseTo(20, 9);
    expect(sampleCurve(c, 100)).toBe(10);
  });

  it('extends the start slope before the first key when pre extrapolation is linear', () => {
    const c = curve([key(0, 0), key(100, 10)], 'linear', 'hold');
    expect(sampleCurve(c, -100)).toBeCloseTo(-10, 9);
    expect(sampleCurve(c, -50)).toBeCloseTo(-5, 9);
    expect(sampleCurve(c, 0)).toBe(0);
    const three = curve([key(10, 4), key(20, 2), key(90, 0)], 'linear', 'hold');
    expect(sampleCurve(three, 0)).toBeCloseTo(6, 9);
  });

  it('keeps the held side flat when only the other side extrapolates', () => {
    const c = curve([key(0, 0), key(100, 10)], 'hold', 'linear');
    expect(sampleCurve(c, -100)).toBe(0);
    expect(sampleCurve(c, 200)).toBeCloseTo(20, 9);
  });

  it('interpolates linear segments', () => {
    const c = curve([key(0, 0), key(100, 10)]);
    expect(sampleCurve(c, 50)).toBeCloseTo(5, 9);
    expect(sampleCurve(c, 25)).toBeCloseTo(2.5, 9);
  });

  it('holds the earlier value across a step segment until the next key', () => {
    const c = curve([key(0, 1, 'step'), key(100, 9)]);
    expect(sampleCurve(c, 99)).toBe(1);
    expect(sampleCurve(c, 100)).toBe(9);
  });

  it('picks the right segment among several keys', () => {
    const c = curve([key(0, 0), key(100, 100), key(200, 100), key(300, 0)]);
    expect(sampleCurve(c, 50)).toBeCloseTo(50, 9);
    expect(sampleCurve(c, 150)).toBeCloseTo(100, 9);
    expect(sampleCurve(c, 250)).toBeCloseTo(50, 9);
  });

  it('eases bezier segments: slow start, symmetric middle, reaches the end value', () => {
    const c = curve([key(0, 0, 'bezier'), key(1000, 100)]);
    expect(sampleCurve(c, 250) as number).toBeLessThan(25);
    expect(sampleCurve(c, 500)).toBeCloseTo(50, 3);
    expect(sampleCurve(c, 750) as number).toBeGreaterThan(75);
    expect(sampleCurve(c, 1000)).toBe(100);
  });

  it('uses the key curve for a bezier segment when given', () => {
    const c = curve([key(0, 0, 'bezier', { curve: [0.9, 0, 1, 0.1] }), key(1000, 100)]);
    expect(sampleCurve(c, 500) as number).toBeLessThan(20);
  });

  it('interpolates colour tuples channel by channel', () => {
    const c = curve([key(0, [0, 0, 0, 1]), key(100, [1, 0.5, 0.25, 1])]);
    const v = sampleCurve(c, 50) as number[];
    expect(v[0]).toBeCloseTo(0.5, 9);
    expect(v[1]).toBeCloseTo(0.25, 9);
    expect(v[2]).toBeCloseTo(0.125, 9);
    expect(v[3]).toBeCloseTo(1, 9);
  });

  it('does not extrapolate colour tuples linearly', () => {
    const c = curve([key(0, [0, 0, 0, 1]), key(100, [1, 1, 1, 1])], 'linear', 'linear');
    expect(sampleCurve(c, 500)).toEqual([1, 1, 1, 1]);
  });

  it('does not divide by zero when two keys share a tick', () => {
    const c = curve([key(0, 0), key(0, 10), key(100, 20)]);
    for (const t of [-1, 0, 1, 50, 100]) expect(Number.isFinite(sampleCurve(c, t) as number)).toBe(true);
  });
});

describe('sortKeys and upsertKey', () => {
  it('sorts by time without mutating the input', () => {
    const input = [key(300, 3), key(100, 1), key(200, 2)];
    const out = sortKeys(input);
    expect(out.map((k) => k.t)).toEqual([100, 200, 300]);
    expect(input.map((k) => k.t)).toEqual([300, 100, 200]);
  });

  it('replaces the value of a key within the tolerance and keeps its id and time', () => {
    const c = curve([key(100, 1), key(500, 2)]);
    const out = upsertKey(c, 100 + KEY_EPS, 42);
    expect(out.keys).toHaveLength(2);
    expect(out.keys[0].v).toBe(42);
    expect(out.keys[0].t).toBe(100);
    expect(out.keys[0].id).toBe(c.keys[0].id);
  });

  it('inserts a new sorted linear key just outside the tolerance', () => {
    const c = curve([key(100, 1), key(500, 2)]);
    const out = upsertKey(c, 100 + KEY_EPS + 1, 5);
    expect(out.keys.map((k) => k.t)).toEqual([100, 100 + KEY_EPS + 1, 500]);
    const fresh = out.keys[1];
    expect(fresh.v).toBe(5);
    expect(fresh.seg).toBe('linear');
    expect(fresh.tangent).toBe('auto');
    expect(fresh.id).not.toBe(c.keys[0].id);
    expect(fresh.id).not.toBe(c.keys[1].id);
  });

  it('appends before and after existing keys in order', () => {
    const c = curve([key(100, 1)]);
    const out = upsertKey(upsertKey(c, 900, 9), 0, 0);
    expect(out.keys.map((k) => k.t)).toEqual([0, 100, 900]);
  });

  it('leaves the original curve untouched', () => {
    const c = curve([key(100, 1)]);
    upsertKey(c, 100, 5);
    upsertKey(c, 700, 5);
    expect(c.keys).toHaveLength(1);
    expect(c.keys[0].v).toBe(1);
  });

  it('keeps the extrapolation settings', () => {
    const out = upsertKey(curve([], 'linear', 'linear'), 10, 1);
    expect(out.pre).toBe('linear');
    expect(out.post).toBe('linear');
  });
});

describe('cropAnim', () => {
  const ramp = (): AnimMap => ({ x: curve([key(0, 0), key(1000, 100)]) });

  it('bakes boundary keys from the sampled value when the range has no keys inside', () => {
    const out = cropAnim(ramp(), 250, 750);
    expect(out.x.keys.map((k) => k.t)).toEqual([0, 500]);
    expect(out.x.keys[0].v).toBeCloseTo(25, 9);
    expect(out.x.keys[1].v).toBeCloseTo(75, 9);
  });

  it('re-bases kept keys to the start of the range', () => {
    const anim: AnimMap = { y: curve([key(0, 0), key(100, 10), key(200, 20), key(300, 30)]) };
    const out = cropAnim(anim, 100, 200);
    expect(out.y.keys.map((k) => [k.t, k.v])).toEqual([[0, 10], [100, 20]]);
  });

  it('adds a start key when earlier keys are cut away', () => {
    const anim: AnimMap = { y: curve([key(0, 0), key(100, 10), key(300, 30)]) };
    const out = cropAnim(anim, 50, 300);
    expect(out.y.keys[0].t).toBe(0);
    expect(out.y.keys[0].v).toBeCloseTo(5, 9);
    expect(out.y.keys[out.y.keys.length - 1].t).toBe(250);
  });

  it('keeps every key when the range covers the whole curve', () => {
    const out = cropAnim(ramp(), 0, 1000);
    expect(out.x.keys.map((k) => [k.t, k.v])).toEqual([[0, 0], [1000, 100]]);
  });

  it('drops curves with no keys', () => {
    const out = cropAnim({ a: curve([]), b: curve([key(0, 1)]) }, 0, 100);
    expect(Object.keys(out)).toEqual(['b']);
  });

  it('returns keys sorted by time', () => {
    const out = cropAnim({ x: curve([key(0, 0), key(400, 40), key(1000, 100)]) }, 100, 600);
    const ts = out.x.keys.map((k) => k.t);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
  });

  it('does not modify the source animation', () => {
    const anim = ramp();
    cropAnim(anim, 250, 750);
    expect(anim.x.keys).toHaveLength(2);
    expect(anim.x.keys[0].t).toBe(0);
  });
});

describe('scaleAnim', () => {
  it('stretches key times by the ratio', () => {
    const out = scaleAnim({ x: curve([key(0, 0), key(100, 1), key(200, 2)]) }, 2, 10000);
    expect(out.x.keys.map((k) => k.t)).toEqual([0, 200, 400]);
  });

  it('clamps key times into zero..max', () => {
    const out = scaleAnim({ x: curve([key(0, 0), key(100, 1), key(900, 2)]) }, 3, 500);
    expect(out.x.keys.map((k) => k.t)).toEqual([0, 300, 500]);
  });

  it('merges keys that end up within the tolerance of each other', () => {
    const out = scaleAnim({ x: curve([key(0, 0), key(100, 1), key(200, 2)]) }, 0.01, 10000);
    expect(out.x.keys).toHaveLength(1);
    expect(out.x.keys[0].t).toBe(0);
  });

  it('sorts unsorted keys before scaling', () => {
    const out = scaleAnim({ x: curve([key(200, 2), key(0, 0), key(100, 1)]) }, 1, 1000);
    expect(out.x.keys.map((k) => k.v)).toEqual([0, 1, 2]);
  });

  it('keeps empty curves out of the result and leaves the input alone', () => {
    const anim: AnimMap = { a: curve([]), b: curve([key(50, 1)]) };
    const out = scaleAnim(anim, 2, 1000);
    expect(Object.keys(out)).toEqual(['b']);
    expect(anim.b.keys[0].t).toBe(50);
  });

  it('keeps pre and post extrapolation modes', () => {
    const out = scaleAnim({ x: curve([key(0, 0)], 'linear', 'linear') }, 1, 100);
    expect(out.x.pre).toBe('linear');
    expect(out.x.post).toBe('linear');
  });
});

describe('clampCurve', () => {
  it('limits x handles to 0..1 and y handles to -0.5..1.5', () => {
    expect(clampCurve([2, -2, -1, 9])).toEqual([1, -0.5, 0, 1.5]);
  });

  it('keeps in range handles unchanged', () => {
    expect(clampCurve([0.42, 0, 0.58, 1])).toEqual([0.42, 0, 0.58, 1]);
    expect(clampCurve([0.2, 1.4, 0.8, -0.4])).toEqual([0.2, 1.4, 0.8, -0.4]);
  });

  it('replaces non finite handles with the lower bound', () => {
    expect(clampCurve([NaN, NaN, NaN, NaN])).toEqual([0, -0.5, 0, -0.5]);
  });
});
