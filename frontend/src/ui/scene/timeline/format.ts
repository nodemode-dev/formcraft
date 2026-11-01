import type { Timeline } from '../../../engine/scene/types';
import { SCENE_FPS } from '../../../engine/scene/types';
import { clamp } from '../../../engine/scene/tl-core';

export const LANE_PAD = 14;

const two = (n: number): string => String(n).padStart(2, '0');

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds + 1e-9));
  return `${Math.floor(whole / 60)}:${two(whole % 60)}`;
}

export function total(seconds: number): string {
  if (Math.abs(seconds - Math.round(seconds)) < 1e-6) return clock(Math.round(seconds));
  const whole = Math.floor(seconds);
  const frac = (seconds - whole).toFixed(2).replace(/0+$/, '').slice(1);
  return `${Math.floor(whole / 60)}:${two(whole % 60)}${frac}`;
}

export function timecode(tl: Timeline, seconds: number): string {
  const fps = tl.fps || SCENE_FPS;
  const frame = Math.max(0, Math.round(seconds * fps));
  const perMinute = fps * 60;
  return `${Math.floor(frame / perMinute)}:${two(Math.floor((frame % perMinute) / fps))}:${two(frame % fps)}`;
}

export function parseSeconds(text: string): number | null {
  const raw = text.trim();
  if (!raw) return null;
  if (raw.includes(':')) {
    const parts = raw.split(':').map((p) => Number(p));
    if (parts.length > 3 || parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
    return parts.reduce((acc, p) => acc * 60 + p, 0);
  }
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export const fraction = (t: number, duration: number): number => (duration > 0 ? clamp(t / duration, 0, 1) : 0);

export function timeAt(clientX: number, rect: { left: number; width: number }, duration: number): number {
  const span = Math.max(1, rect.width - 2 * LANE_PAD);
  return clamp(((clientX - rect.left - LANE_PAD) / span) * duration, 0, duration);
}

export interface Mark {
  t: number;
  kind: 'sub' | 'sec' | 'major';
  label: string;
}

export function rulerMarks(duration: number): Mark[] {
  const step = duration <= 15 ? 0.25 : duration <= 30 ? 0.5 : 1;
  const labelStep = duration <= 8 ? 1 : duration <= 30 ? 5 : 10;
  const marks: Mark[] = [];
  const count = Math.floor(duration / step + 1e-9);
  for (let i = 0; i <= count; i++) {
    const t = i * step;
    const whole = Math.abs(t - Math.round(t)) < 1e-9;
    const sec = Math.round(t);
    marks.push({ t, kind: whole && sec % 5 === 0 ? 'major' : whole ? 'sec' : 'sub', label: whole && sec % labelStep === 0 ? clock(sec) : '' });
  }
  return marks;
}
