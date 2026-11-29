import { TICKS_PER_SECOND, type Tick } from '../types';
import { timeStretch } from './stretch';

export interface ShapeSource {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface ShapeClip {
  trimStart: Tick;
  duration: Tick;
  speed: number;
  keepPitch: boolean;
  reverse?: boolean;
}

export const needsShaping = (el: ShapeClip): boolean => !!el.reverse || (el.keepPitch && Math.abs(el.speed - 1) > 1e-4);

export const shapeKey = (id: string, el: ShapeClip): string => `${id}|${el.trimStart}|${el.duration}|${el.speed}|${el.keepPitch ? 1 : 0}|${el.reverse ? 1 : 0}`;

function resample(c: Float32Array, rate: number): Float32Array {
  const n = Math.max(1, Math.round(c.length / rate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * rate;
    const j = Math.floor(x);
    const f = x - j;
    const a = c[Math.min(c.length - 1, j)] ?? 0;
    const b = c[Math.min(c.length - 1, j + 1)] ?? 0;
    out[i] = a + (b - a) * f;
  }
  return out;
}

export function shapeClip(src: ShapeSource, el: ShapeClip): Float32Array[] {
  const sr = src.sampleRate;
  const from = Math.max(0, Math.floor((el.trimStart / TICKS_PER_SECOND) * sr));
  const to = Math.min(src.length, Math.ceil(((el.trimStart + el.duration * el.speed) / TICKS_PER_SECOND) * sr));
  let parts: Float32Array[] = [];
  for (let c = 0; c < src.numberOfChannels; c++) {
    const raw = src.getChannelData(c).subarray(from, Math.max(from, to));
    parts.push(el.reverse ? raw.slice().reverse() : raw);
  }
  if (Math.abs(el.speed - 1) <= 1e-4) return parts.map((p) => (el.reverse ? p : p.slice()));
  if (el.keepPitch) return timeStretch(parts, sr, el.speed);
  parts = parts.map((p) => resample(p, el.speed));
  return parts;
}
