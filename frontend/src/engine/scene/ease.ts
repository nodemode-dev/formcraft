import { EASE, type Bezier, type EaseName, type Transform, type Vec3 } from './types';

export function toBezier(value: unknown, fallback: Bezier = EASE.inOut): Bezier {
  if (typeof value === 'string' && value in EASE) return [...EASE[value as EaseName]] as Bezier;
  if (!Array.isArray(value) || value.length !== 4) return [...fallback] as Bezier;
  const out = value.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : NaN));
  if (out.some((v) => Number.isNaN(v))) return [...fallback] as Bezier;
  return out as Bezier;
}

export function sameBezier(a: Bezier, b: Bezier): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

export function easeNameOf(b: Bezier): EaseName | null {
  for (const name of Object.keys(EASE) as EaseName[]) if (sameBezier(b, EASE[name] as unknown as Bezier)) return name;
  return null;
}

function axis(p1: number, p2: number): (s: number) => number {
  const c = 3 * p1;
  const b = 3 * (p2 - p1) - c;
  const a = 1 - c - b;
  return (s) => ((a * s + b) * s + c) * s;
}

function slope(p1: number, p2: number): (s: number) => number {
  const c = 3 * p1;
  const b = 3 * (p2 - p1) - c;
  const a = 1 - c - b;
  return (s) => (3 * a * s + 2 * b) * s + c;
}

export function evalBezier(curve: Bezier, x: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const [x1, y1, x2, y2] = curve;
  if (x1 === y1 && x2 === y2) return x;
  const px = axis(x1, x2);
  const dx = slope(x1, x2);
  let s = x;
  for (let i = 0; i < 8; i++) {
    const err = px(s) - x;
    if (Math.abs(err) < 1e-9) return axis(y1, y2)(s);
    const d = dx(s);
    if (Math.abs(d) < 1e-6) break;
    s -= err / d;
  }
  if (!(s >= 0 && s <= 1) || Math.abs(px(s) - x) > 1e-6) {
    let lo = 0;
    let hi = 1;
    s = x;
    for (let i = 0; i < 48; i++) {
      const v = px(s);
      if (Math.abs(v - x) < 1e-9) break;
      if (v < x) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
  }
  return axis(y1, y2)(s);
}

export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

export const lerpVec3 = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

export function lerpTransform(a: Transform, b: Transform, k: number): Transform {
  return {
    position: lerpVec3(a.position, b.position, k),
    rotation: lerpVec3(a.rotation, b.rotation, k),
    scale: lerpVec3(a.scale, b.scale, k),
  };
}

export function cloneTransform(t: Transform): Transform {
  return { position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] };
}
