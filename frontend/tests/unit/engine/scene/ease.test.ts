import { describe, expect, it } from 'vitest';
import { cloneTransform, easeNameOf, evalBezier, lerp, lerpTransform, lerpVec3, sameBezier, toBezier } from '@src/engine/scene/ease';
import type { Bezier, Transform } from '@src/engine/scene/types';

describe('toBezier', () => {
  it('resolves a named ease to a fresh copy of its curve', () => {
    const a = toBezier('inOut');
    expect(a).toEqual([0.42, 0, 0.58, 1]);
    a[0] = 0.9;
    expect(toBezier('inOut')[0]).toBe(0.42);
  });

  it('accepts a four number array', () => {
    expect(toBezier([0.1, 0.2, 0.3, 0.4])).toEqual([0.1, 0.2, 0.3, 0.4]);
  });

  it('clamps every control value into the range 0 to 1', () => {
    expect(toBezier([-1, 2, 0.5, 9])).toEqual([0, 1, 0.5, 1]);
  });

  it('falls back to in-out for an unknown name', () => {
    expect(toBezier('bounce')).toEqual([0.42, 0, 0.58, 1]);
  });

  it('uses the supplied fallback for malformed arrays', () => {
    const fb: Bezier = [0, 0, 1, 1];
    expect(toBezier([1, 2, 3], fb)).toEqual(fb);
    expect(toBezier([0, 0, 0, 0, 0], fb)).toEqual(fb);
    expect(toBezier([0, 'x', 0, 0], fb)).toEqual(fb);
    expect(toBezier([0, NaN, 0, 0], fb)).toEqual(fb);
    expect(toBezier([0, Infinity, 0, 0], fb)).toEqual(fb);
  });

  it('falls back for non array, non string input', () => {
    expect(toBezier(null)).toEqual([0.42, 0, 0.58, 1]);
    expect(toBezier(42)).toEqual([0.42, 0, 0.58, 1]);
    expect(toBezier({ 0: 1 })).toEqual([0.42, 0, 0.58, 1]);
  });

  it('does not alias the fallback array', () => {
    const fb: Bezier = [0, 0, 1, 1];
    const out = toBezier(undefined, fb);
    out[0] = 0.5;
    expect(fb[0]).toBe(0);
  });
});

describe('sameBezier and easeNameOf', () => {
  it('compares all four components', () => {
    expect(sameBezier([0, 0, 1, 1], [0, 0, 1, 1])).toBe(true);
    expect(sameBezier([0, 0, 1, 1], [0, 0, 1, 0.9])).toBe(false);
    expect(sameBezier([0.1, 0, 1, 1], [0, 0, 1, 1])).toBe(false);
  });

  it('names each built in curve', () => {
    for (const name of ['linear', 'in', 'out', 'inOut'] as const) {
      expect(easeNameOf(toBezier(name))).toBe(name);
    }
  });

  it('returns null for a custom curve', () => {
    expect(easeNameOf([0.1, 0.2, 0.3, 0.4])).toBeNull();
  });
});

describe('evalBezier', () => {
  const curves: Record<string, Bezier> = {
    linear: [0, 0, 1, 1],
    in: [0.42, 0, 1, 1],
    out: [0, 0, 0.58, 1],
    inOut: [0.42, 0, 0.58, 1],
    css: [0.25, 0.1, 0.25, 1],
  };

  it('pins the endpoints for every curve', () => {
    for (const c of Object.values(curves)) {
      expect(evalBezier(c, 0)).toBe(0);
      expect(evalBezier(c, 1)).toBe(1);
    }
  });

  it('clamps inputs outside the unit range and non numbers', () => {
    const c = curves.inOut;
    expect(evalBezier(c, -5)).toBe(0);
    expect(evalBezier(c, 7)).toBe(1);
    expect(evalBezier(c, NaN)).toBe(0);
    expect(evalBezier(c, Infinity)).toBe(1);
  });

  it('is the identity for the linear curve', () => {
    for (const x of [0.1, 0.33, 0.5, 0.99]) expect(evalBezier(curves.linear, x)).toBe(x);
  });

  it('is symmetric around the middle for in-out', () => {
    expect(evalBezier(curves.inOut, 0.5)).toBeCloseTo(0.5, 6);
    expect(evalBezier(curves.inOut, 0.25) + evalBezier(curves.inOut, 0.75)).toBeCloseTo(1, 6);
  });

  it('starts slow for ease-in and ends slow for ease-out', () => {
    expect(evalBezier(curves.in, 0.5)).toBeLessThan(0.5);
    expect(evalBezier(curves.out, 0.5)).toBeGreaterThan(0.5);
  });

  it('matches the known value of the standard css ease at the midpoint', () => {
    expect(evalBezier(curves.css, 0.5)).toBeCloseTo(0.8024, 3);
  });

  it('is monotonic non decreasing across the range for the built in curves', () => {
    for (const c of Object.values(curves)) {
      let prev = 0;
      for (let i = 1; i <= 100; i++) {
        const v = evalBezier(c, i / 100);
        expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = v;
      }
    }
  });

  it('stays finite for steep control points that defeat newton iteration', () => {
    const steep: Bezier = [1, 0, 0, 1];
    for (let i = 1; i < 50; i++) {
      const v = evalBezier(steep, i / 50);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(-1e-6);
      expect(v).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
});

describe('lerp helpers', () => {
  const a: Transform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const b: Transform = { position: [10, -10, 4], rotation: [2, 4, 6], scale: [3, 3, 3] };

  it('interpolates numbers including extrapolation', () => {
    expect(lerp(2, 6, 0)).toBe(2);
    expect(lerp(2, 6, 1)).toBe(6);
    expect(lerp(2, 6, 0.25)).toBe(3);
    expect(lerp(2, 6, 2)).toBe(10);
  });

  it('interpolates vectors per component', () => {
    expect(lerpVec3([0, 10, 20], [10, 20, 40], 0.5)).toEqual([5, 15, 30]);
  });

  it('interpolates all three parts of a transform', () => {
    expect(lerpTransform(a, b, 0.5)).toEqual({ position: [5, -5, 2], rotation: [1, 2, 3], scale: [2, 2, 2] });
  });

  it('clones a transform deeply', () => {
    const c = cloneTransform(b);
    expect(c).toEqual(b);
    c.position[0] = 99;
    c.scale[2] = 99;
    expect(b.position[0]).toBe(10);
    expect(b.scale[2]).toBe(3);
  });
});
