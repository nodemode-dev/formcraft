import { describe, expect, it } from 'vitest';
import {
  SPEED_MAX,
  SPEED_MIN,
  clampSpeed,
  frameDuration,
  hasSource,
  minDuration,
  sourceSpan,
  spanFor,
  trimsConsistent,
  withTrimEnd,
  withTrimStart,
  type SourceElement,
} from '@src/engine/edit/speed';
import type { EditElement } from '@src/engine/edit/types';

const F30 = { num: 30, den: 1 };

function clip(over: Partial<SourceElement> = {}): SourceElement {
  return { id: 'v', kind: 'video', start: 0, duration: 60000, sourceDuration: 120000, trimStart: 0, trimEnd: 0, speed: 2, ...over } as unknown as SourceElement;
}

describe('clampSpeed', () => {
  it('keeps values inside the range and rounds to two decimals', () => {
    expect(clampSpeed(1)).toBe(1);
    expect(clampSpeed(1.234)).toBe(1.23);
    expect(clampSpeed(2.5)).toBe(2.5);
  });

  it('clamps to the limits', () => {
    expect(clampSpeed(0)).toBe(SPEED_MIN);
    expect(clampSpeed(-3)).toBe(SPEED_MIN);
    expect(clampSpeed(100)).toBe(SPEED_MAX);
  });

  it('falls back to normal speed for non finite input', () => {
    expect(clampSpeed(NaN)).toBe(1);
    expect(clampSpeed(Infinity)).toBe(1);
    expect(clampSpeed(-Infinity)).toBe(1);
  });
});

describe('frame durations', () => {
  it('has a minimum of one frame', () => {
    expect(minDuration(F30)).toBe(4000);
    expect(minDuration({ num: 24000, den: 1001 })).toBe(5005);
  });

  it('floors a raw duration to whole frames', () => {
    expect(frameDuration(12500, F30)).toBe(12000);
    expect(frameDuration(12000, F30)).toBe(12000);
  });

  it('never goes below one frame, even for zero or negative input', () => {
    expect(frameDuration(0, F30)).toBe(4000);
    expect(frameDuration(-99999, F30)).toBe(4000);
    expect(frameDuration(3999, F30)).toBe(4000);
  });
});

describe('source spans and trims', () => {
  it('detects elements that carry a source', () => {
    expect(hasSource({ kind: 'video' } as EditElement)).toBe(true);
    expect(hasSource({ kind: 'audio' } as EditElement)).toBe(true);
    expect(hasSource({ kind: 'image' } as EditElement)).toBe(false);
    expect(hasSource({ kind: 'text' } as EditElement)).toBe(false);
  });

  it('computes the usable source span and never goes negative', () => {
    expect(sourceSpan(clip({ trimStart: 10000, trimEnd: 20000 }))).toBe(90000);
    expect(sourceSpan(clip({ trimStart: 100000, trimEnd: 100000 }))).toBe(0);
  });

  it('scales a timeline duration into source time by speed', () => {
    expect(spanFor(1000, 2)).toBe(2000);
    expect(spanFor(1000, 0.5)).toBe(500);
    expect(spanFor(3, 0.5)).toBe(2);
    expect(Number.isInteger(spanFor(1001, 1.37))).toBe(true);
  });

  it('shortening a clip at the tail grows the end trim by the removed source time', () => {
    const out = withTrimEnd(clip(), 30000);
    expect(out.trimEnd).toBe(60000);
    expect(out.trimStart).toBe(0);
  });

  it('extending the tail past the source clamps the end trim at zero', () => {
    expect(withTrimEnd(clip(), 90000).trimEnd).toBe(0);
  });

  it('returns the same object when the trim does not change', () => {
    const el = clip({ trimEnd: 0, duration: 60000 });
    expect(withTrimEnd(el, 60000)).toBe(el);
    const el2 = clip({ trimStart: 0 });
    expect(withTrimStart(el2, 60000)).toBe(el2);
  });

  it('shortening a clip at the head grows the start trim', () => {
    const out = withTrimStart(clip(), 20000);
    expect(out.trimStart).toBe(80000);
    expect(out.trimEnd).toBe(0);
  });

  it('does not mutate the input element', () => {
    const el = clip();
    withTrimEnd(el, 1000);
    withTrimStart(el, 1000);
    expect(el.trimEnd).toBe(0);
    expect(el.trimStart).toBe(0);
  });

  it('keeps trims consistent with the duration after a trim edit', () => {
    const base = clip({ speed: 1.5, sourceDuration: 300000, duration: 100000 });
    const a = withTrimEnd(base, 80000);
    expect(trimsConsistent({ ...a, duration: 80000 })).toBe(true);
    const b = withTrimStart(base, 50000);
    expect(trimsConsistent({ ...b, duration: 50000 })).toBe(true);
  });

  it('reports inconsistent trims', () => {
    expect(trimsConsistent(clip({ duration: 60000, speed: 2, trimStart: 0, trimEnd: 0 }))).toBe(true);
    expect(trimsConsistent(clip({ duration: 60000, speed: 2, trimStart: 5000, trimEnd: 0 }))).toBe(false);
    expect(trimsConsistent(clip({ duration: 60000, speed: 2, trimEnd: 1 }))).toBe(true);
  });
});
