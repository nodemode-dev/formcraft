import type { Transform, Vec3 } from './types';

export type Mat = number[];

const TINY = 1e-12;

export const identity = (): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function compose(t: Transform): Mat {
  const [x, y, z] = t.rotation;
  const a = Math.cos(x);
  const b = Math.sin(x);
  const c = Math.cos(y);
  const d = Math.sin(y);
  const e = Math.cos(z);
  const f = Math.sin(z);
  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;
  const [sx, sy, sz] = t.scale;
  return [
    c * e * sx, (af + be * d) * sx, (bf - ae * d) * sx, 0,
    -c * f * sy, (ae - bf * d) * sy, (be + af * d) * sy, 0,
    d * sz, -b * c * sz, a * c * sz, 0,
    t.position[0], t.position[1], t.position[2], 1,
  ];
}

export function multiply(a: Mat, b: Mat): Mat {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

export function invertAffine(m: Mat): Mat | null {
  const c0: Vec3 = [m[0], m[1], m[2]];
  const c1: Vec3 = [m[4], m[5], m[6]];
  const c2: Vec3 = [m[8], m[9], m[10]];
  const r0 = cross(c1, c2);
  const det = dot(c0, r0);
  if (Math.abs(det) < TINY) return null;
  const r1 = cross(c2, c0);
  const r2 = cross(c0, c1);
  const rows = [r0, r1, r2].map((r) => [r[0] / det, r[1] / det, r[2] / det]);
  const out = identity();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[j * 4 + i] = rows[i][j];
  const t: Vec3 = [m[12], m[13], m[14]];
  for (let i = 0; i < 3; i++) out[12 + i] = -(rows[i][0] * t[0] + rows[i][1] * t[1] + rows[i][2] * t[2]);
  return out;
}

export function eulerFromBasis(m11: number, m12: number, m13: number, m22: number, m23: number, m32: number, m33: number): Vec3 {
  const y = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), y, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), y, 0];
}

export function decompose(m: Mat): Transform {
  const c0: Vec3 = [m[0], m[1], m[2]];
  const c1: Vec3 = [m[4], m[5], m[6]];
  const c2: Vec3 = [m[8], m[9], m[10]];
  let sx = length(c0);
  const sy = length(c1);
  const sz = length(c2);
  if (dot(c0, cross(c1, c2)) < 0) sx = -sx;
  const ax = sx || 1;
  const ay = sy || 1;
  const az = sz || 1;
  const rotation = eulerFromBasis(m[0] / ax, m[4] / ay, m[8] / az, m[5] / ay, m[9] / az, m[6] / ay, m[10] / az);
  return { position: [m[12], m[13], m[14]], rotation, scale: [sx, sy, sz] };
}

export function pointThrough(m: Mat, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

export function isRotationFree(m: Mat): boolean {
  const flat = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const eye = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return flat.every((v, i) => Math.abs(v - eye[i]) < TINY);
}

export function reframe(rel: Mat, t: Transform): Transform {
  if (isRotationFree(rel)) {
    return {
      position: [t.position[0] + rel[12], t.position[1] + rel[13], t.position[2] + rel[14]],
      rotation: [...t.rotation],
      scale: [...t.scale],
    };
  }
  return decompose(multiply(rel, compose(t)));
}

export function lookAtEuler(position: Vec3, target: Vec3): Vec3 {
  let z: Vec3 = [position[0] - target[0], position[1] - target[1], position[2] - target[2]];
  const zl = length(z) || 1;
  z = [z[0] / zl, z[1] / zl, z[2] / zl];
  let x = cross([0, 1, 0], z);
  const xl = length(x);
  x = xl < TINY ? [1, 0, 0] : [x[0] / xl, x[1] / xl, x[2] / xl];
  const y = cross(z, x);
  return eulerFromBasis(x[0], y[0], z[0], y[1], z[1], y[2], z[2]);
}
