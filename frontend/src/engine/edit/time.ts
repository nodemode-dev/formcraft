import { TICKS_PER_SECOND, type Rational, type Tick } from './types';

const KNOWN: readonly Rational[] = [
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30, den: 1 },
  { num: 48, den: 1 },
  { num: 50, den: 1 },
  { num: 60, den: 1 },
  { num: 120, den: 1 },
  { num: 24000, den: 1001 },
  { num: 30000, den: 1001 },
  { num: 60000, den: 1001 },
];

export const FPS_CHOICES: readonly Rational[] = KNOWN;

export const DEFAULT_FPS: Rational = { num: 30, den: 1 };

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x || 1;
}

export function roundHalfAway(v: number): number {
  return v < 0 ? -Math.round(-v) : Math.round(v);
}

export function assertTick(t: number): Tick {
  if (!Number.isInteger(t)) throw new Error(`tick must be an integer: ${t}`);
  return t;
}

export function secondsToTicks(sec: number): Tick {
  return roundHalfAway(sec * TICKS_PER_SECOND);
}

export function ticksToSeconds(t: Tick): number {
  return t / TICKS_PER_SECOND;
}

export function fpsValue(fps: Rational): number {
  return fps.num / fps.den;
}

export function normaliseFps(value: number | Rational): Rational {
  const v = typeof value === 'number' ? value : value.num / value.den;
  if (!Number.isFinite(v) || v <= 0) return { ...DEFAULT_FPS };
  for (const k of KNOWN) if (Math.abs(k.num / k.den - v) < 0.01) return { ...k };
  const den = 1000000;
  const num = Math.round(v * den);
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

export function sameFps(a: Rational, b: Rational): boolean {
  return a.num * b.den === b.num * a.den;
}

export function frameTicks(fps: Rational): number {
  return (TICKS_PER_SECOND * fps.den) / fps.num;
}

export function frameIndexAt(t: Tick, fps: Rational): number {
  return Math.floor((t * fps.num) / (TICKS_PER_SECOND * fps.den) + 1e-9);
}

export function frameStart(index: number, fps: Rational): Tick {
  return roundHalfAway((index * TICKS_PER_SECOND * fps.den) / fps.num);
}

export function snapToFrame(t: Tick, fps: Rational): Tick {
  const exact = (t * fps.num) / (TICKS_PER_SECOND * fps.den);
  return frameStart(roundHalfAway(exact), fps);
}

export function floorToFrame(t: Tick, fps: Rational): Tick {
  return frameStart(frameIndexAt(t, fps), fps);
}

export function frameCount(duration: Tick, fps: Rational): number {
  return Math.floor((duration * fps.num) / (TICKS_PER_SECOND * fps.den) + 1e-9);
}

export function frameMidSeconds(index: number, fps: Rational): number {
  return ((index + 0.5) * fps.den) / fps.num;
}

export function formatTimecode(t: Tick, fps: Rational): string {
  const neg = t < 0;
  const frames = frameIndexAt(Math.abs(t), fps);
  const perSec = Math.round(fpsValue(fps));
  const totalSec = Math.floor(Math.abs(t) / TICKS_PER_SECOND);
  const f = Math.max(0, frames - Math.floor((totalSec * fps.num) / fps.den));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const ff = pad(Math.min(f, perSec - 1), String(perSec - 1).length);
  return `${neg ? '-' : ''}${h ? `${h}:` : ''}${pad(m)}:${pad(s)}:${ff}`;
}

export function parseTimecode(text: string, fps: Rational): Tick | null {
  const parts = text.trim().split(':').map((p) => p.trim());
  if (!parts.length || parts.length > 4 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const n = parts.map(Number);
  const frames = n.length >= 3 ? n.pop()! : 0;
  let sec = 0;
  for (const v of n) sec = sec * 60 + v;
  return frameStart(Math.floor((sec * fps.num) / fps.den) + frames, fps);
}
