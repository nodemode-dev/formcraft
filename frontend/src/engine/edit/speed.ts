import { floorToFrame, frameStart } from './time';
import type { AudioElement, EditElement, Rational, Tick, VideoElement } from './types';

export const SPEED_MIN = 0.01;
export const SPEED_MAX = 5;

export type SourceElement = VideoElement | AudioElement;

export const hasSource = (el: EditElement): el is SourceElement => el.kind === 'video' || el.kind === 'audio';

export function clampSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, v)) * 100) / 100;
}

export const minDuration = (fps: Rational): Tick => Math.max(1, frameStart(1, fps));

export function frameDuration(raw: Tick, fps: Rational): Tick {
  return Math.max(minDuration(fps), floorToFrame(Math.max(0, raw), fps));
}

export const sourceSpan = (el: SourceElement): Tick => Math.max(0, el.sourceDuration - el.trimStart - el.trimEnd);

export const spanFor = (duration: Tick, speed: number): Tick => Math.round(duration * speed);

export function withTrimEnd(el: SourceElement, duration: Tick): SourceElement {
  const trimEnd = Math.max(0, el.sourceDuration - el.trimStart - spanFor(duration, el.speed));
  return trimEnd === el.trimEnd ? el : { ...el, trimEnd };
}

export function withTrimStart(el: SourceElement, duration: Tick): SourceElement {
  const trimStart = Math.max(0, el.sourceDuration - el.trimEnd - spanFor(duration, el.speed));
  return trimStart === el.trimStart ? el : { ...el, trimStart };
}

export function trimsConsistent(el: SourceElement): boolean {
  return Math.abs(el.trimStart + spanFor(el.duration, el.speed) + el.trimEnd - el.sourceDuration) <= 1;
}
