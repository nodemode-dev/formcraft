import { describe, expect, it } from 'vitest';
import { compose, decompose, eulerFromBasis, identity, invertAffine, isRotationFree, lookAtEuler, multiply, pointThrough, reframe } from '@src/engine/scene/matrix';
import type { Transform, Vec3 } from '@src/engine/scene/types';

const T = (position: Vec3, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): Transform => ({ position, rotation, scale });

function expectVec(actual: readonly number[], expected: readonly number[], digits = 6): void {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, digits));
}

describe('compose', () => {
  it('builds the identity from a neutral transform', () => {
    expectVec(compose(T([0, 0, 0])), identity());
  });

  it('stores position in the last column and scale on the diagonal', () => {
    const m = compose(T([1, 2, 3], [0, 0, 0], [2, 3, 4]));
    expect([m[12], m[13], m[14], m[15]]).toEqual([1, 2, 3, 1]);
    expect([m[0], m[5], m[10]]).toEqual([2, 3, 4]);
  });

  it('rotates a quarter turn about z', () => {
    const m = compose(T([0, 0, 0], [0, 0, Math.PI / 2]));
    expectVec(pointThrough(m, [1, 0, 0]), [0, 1, 0]);
  });

  it('rotates a quarter turn about x and about y', () => {
    expectVec(pointThrough(compose(T([0, 0, 0], [Math.PI / 2, 0, 0])), [0, 1, 0]), [0, 0, 1]);
    expectVec(pointThrough(compose(T([0, 0, 0], [0, Math.PI / 2, 0])), [0, 0, 1]), [1, 0, 0]);
  });
});

describe('multiply', () => {
  it('leaves a matrix unchanged when multiplied by the identity on either side', () => {
    const m = compose(T([1, 2, 3], [0.3, 0.4, 0.5], [1, 2, 3]));
    expectVec(multiply(identity(), m), m);
    expectVec(multiply(m, identity()), m);
  });

  it('applies the right hand matrix first', () => {
    const move = compose(T([10, 0, 0]));
    const turn = compose(T([0, 0, 0], [0, 0, Math.PI / 2]));
    expectVec(pointThrough(multiply(move, turn), [1, 0, 0]), [10, 1, 0]);
    expectVec(pointThrough(multiply(turn, move), [1, 0, 0]), [0, 11, 0]);
  });
});

describe('invertAffine', () => {
  it('returns the matrix that undoes a transform', () => {
    const m = compose(T([3, -4, 5], [0.2, -0.7, 1.1], [2, 3, 0.5]));
    const inv = invertAffine(m);
    expect(inv).not.toBeNull();
    expectVec(multiply(inv as number[], m), identity());
    expectVec(multiply(m, inv as number[]), identity());
  });

  it('returns null for a singular matrix', () => {
    expect(invertAffine(compose(T([0, 0, 0], [0, 0, 0], [1, 0, 1])))).toBeNull();
  });

  it('inverts a pure translation by negating it', () => {
    const inv = invertAffine(compose(T([1, 2, 3]))) as number[];
    expectVec([inv[12], inv[13], inv[14]], [-1, -2, -3]);
  });
});

describe('decompose', () => {
  it('round trips position, rotation and scale', () => {
    const t = T([1, -2, 3], [0.4, -0.3, 0.9], [2, 0.5, 3]);
    const d = decompose(compose(t));
    expectVec(d.position, t.position);
    expectVec(d.rotation, t.rotation);
    expectVec(d.scale, t.scale);
  });

  it('reports a mirrored basis as a negative x scale', () => {
    const d = decompose(compose(T([0, 0, 0], [0, 0, 0], [-2, 1, 1])));
    expect(d.scale[0]).toBeCloseTo(-2, 6);
    expect(d.scale[1]).toBeCloseTo(2 / 2, 6);
  });

  it('keeps the composed matrix when the result is recomposed', () => {
    const m = compose(T([5, 6, 7], [1.0, 0.5, -0.8], [1.5, 1.5, 1.5]));
    expectVec(compose(decompose(m)), m);
  });

  it('survives a zero scale without producing NaN', () => {
    const d = decompose(compose(T([1, 1, 1], [0, 0, 0], [0, 1, 1])));
    for (const v of [...d.position, ...d.rotation, ...d.scale]) expect(Number.isNaN(v)).toBe(false);
  });

  it('handles gimbal lock at a quarter turn about y', () => {
    const t = T([0, 0, 0], [0.3, Math.PI / 2, 0]);
    const d = decompose(compose(t));
    expect(d.rotation[1]).toBeCloseTo(Math.PI / 2, 5);
    expect(d.rotation[2]).toBe(0);
    expectVec(compose(d), compose(t), 5);
  });
});

describe('eulerFromBasis', () => {
  it('clamps an out of range sine instead of returning NaN', () => {
    const e = eulerFromBasis(0, 0, 1.0000001, 1, 0, 0, 1);
    expect(Number.isNaN(e[1])).toBe(false);
    expect(e[1]).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('pointThrough', () => {
  it('applies scale then rotation then translation', () => {
    const m = compose(T([1, 0, 0], [0, 0, Math.PI / 2], [2, 2, 2]));
    expectVec(pointThrough(m, [1, 0, 0]), [1, 2, 0]);
  });
});

describe('isRotationFree', () => {
  it('is true for translation only matrices and the identity', () => {
    expect(isRotationFree(identity())).toBe(true);
    expect(isRotationFree(compose(T([5, 6, 7])))).toBe(true);
  });

  it('is false once there is any rotation or scale', () => {
    expect(isRotationFree(compose(T([0, 0, 0], [0.01, 0, 0])))).toBe(false);
    expect(isRotationFree(compose(T([0, 0, 0], [0, 0, 0], [2, 1, 1])))).toBe(false);
  });
});

describe('reframe', () => {
  it('only adds the offset for a translation only change of frame', () => {
    const rel = compose(T([1, 2, 3]));
    const out = reframe(rel, T([10, 10, 10], [0.5, 0, 0], [2, 2, 2]));
    expect(out).toEqual({ position: [11, 12, 13], rotation: [0.5, 0, 0], scale: [2, 2, 2] });
  });

  it('does not share arrays with the input on the fast path', () => {
    const t = T([0, 0, 0], [0.1, 0.2, 0.3]);
    const out = reframe(identity(), t);
    out.rotation[0] = 9;
    expect(t.rotation[0]).toBe(0.1);
  });

  it('keeps the world position of a point when a parent turns', () => {
    const rel = compose(T([0, 0, 0], [0, 0, Math.PI / 2]));
    const t = T([1, 0, 0]);
    const out = reframe(rel, t);
    expectVec(out.position, [0, 1, 0]);
  });
});

describe('lookAtEuler', () => {
  it('faces down the negative z axis when the target is straight ahead', () => {
    expectVec(lookAtEuler([0, 0, 5], [0, 0, 0]), [0, 0, 0]);
  });

  it('turns a quarter turn about y for a target on the x axis', () => {
    const e = lookAtEuler([0, 0, 0], [5, 0, 0]);
    expect(Math.abs(e[1])).toBeCloseTo(Math.PI / 2, 6);
  });

  it('produces a rotation whose forward axis points at the target', () => {
    const pos: Vec3 = [1, 2, 3];
    const target: Vec3 = [4, 6, -2];
    const m = compose(T(pos, lookAtEuler(pos, target)));
    const forward = pointThrough(m, [0, 0, -1]).map((v, i) => v - pos[i]);
    const dir = target.map((v, i) => v - pos[i]);
    const len = Math.hypot(...dir);
    expectVec(forward, dir.map((v) => v / len), 5);
  });

  it('does not produce NaN when position equals target or looks straight up', () => {
    for (const e of [lookAtEuler([1, 1, 1], [1, 1, 1]), lookAtEuler([0, 0, 0], [0, 5, 0])]) {
      for (const v of e) expect(Number.isNaN(v)).toBe(false);
    }
  });
});
