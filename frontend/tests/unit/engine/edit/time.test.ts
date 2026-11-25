import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FPS,
  FPS_CHOICES,
  assertTick,
  floorToFrame,
  formatTimecode,
  frameCount,
  frameIndexAt,
  frameMidSeconds,
  frameStart,
  frameTicks,
  fpsValue,
  normaliseFps,
  parseTimecode,
  roundHalfAway,
  sameFps,
  secondsToTicks,
  snapToFrame,
  ticksToSeconds,
} from '@src/engine/edit/time';
import { TICKS_PER_SECOND } from '@src/engine/edit/types';

const F30 = { num: 30, den: 1 };
const F25 = { num: 25, den: 1 };
const NTSC = { num: 30000, den: 1001 };
const F24N = { num: 24000, den: 1001 };

describe('rounding and tick conversion', () => {
  it('rounds halves away from zero for both signs', () => {
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(-2.4)).toBe(-2);
    expect(roundHalfAway(1.4)).toBe(1);
  });

  it('converts seconds to ticks and back', () => {
    expect(secondsToTicks(1.5)).toBe(1.5 * TICKS_PER_SECOND);
    expect(secondsToTicks(-0.5)).toBe(-0.5 * TICKS_PER_SECOND);
    expect(ticksToSeconds(secondsToTicks(12.25))).toBeCloseTo(12.25, 9);
  });

  it('always yields an integer tick for fractional seconds', () => {
    for (const s of [0.1, 1 / 3, 2.7182818, 99.99999]) expect(Number.isInteger(secondsToTicks(s))).toBe(true);
  });

  it('accepts integer ticks and refuses fractional or non finite ticks', () => {
    expect(assertTick(42)).toBe(42);
    expect(assertTick(-7)).toBe(-7);
    expect(() => assertTick(1.5)).toThrow();
    expect(() => assertTick(NaN)).toThrow();
    expect(() => assertTick(Infinity)).toThrow();
  });
});

describe('normaliseFps', () => {
  it('snaps near known rates to the exact rational', () => {
    expect(normaliseFps(29.97)).toEqual(NTSC);
    expect(normaliseFps(23.976)).toEqual(F24N);
    expect(normaliseFps(59.94)).toEqual({ num: 60000, den: 1001 });
    expect(normaliseFps(30.004)).toEqual(F30);
    expect(normaliseFps(25)).toEqual(F25);
  });

  it('accepts a rational input and reduces an equal value to the known entry', () => {
    expect(normaliseFps({ num: 60, den: 2 })).toEqual(F30);
    expect(normaliseFps({ num: 24000, den: 1001 })).toEqual(F24N);
  });

  it('falls back to the default for zero, negative and non finite input', () => {
    expect(normaliseFps(0)).toEqual(DEFAULT_FPS);
    expect(normaliseFps(-24)).toEqual(DEFAULT_FPS);
    expect(normaliseFps(NaN)).toEqual(DEFAULT_FPS);
    expect(normaliseFps(Infinity)).toEqual(DEFAULT_FPS);
    expect(normaliseFps({ num: 1, den: 0 })).toEqual(DEFAULT_FPS);
  });

  it('reduces an unknown rate to lowest terms', () => {
    const r = normaliseFps(12.5);
    expect(r).toEqual({ num: 25, den: 2 });
    expect(fpsValue(r)).toBe(12.5);
  });

  it('returns a fresh object so callers cannot mutate the shared tables', () => {
    const a = normaliseFps(30);
    a.num = 1;
    expect(normaliseFps(30)).toEqual(F30);
    const d = normaliseFps(0);
    d.den = 9;
    expect(DEFAULT_FPS.den).toBe(1);
  });

  it('keeps every offered choice stable under normalisation', () => {
    for (const c of FPS_CHOICES) expect(sameFps(normaliseFps(c), c)).toBe(true);
  });
});

describe('sameFps and fpsValue', () => {
  it('compares rationals by value not by representation', () => {
    expect(sameFps({ num: 60, den: 2 }, F30)).toBe(true);
    expect(sameFps(NTSC, F30)).toBe(false);
    expect(fpsValue(NTSC)).toBeCloseTo(29.97003, 5);
  });
});

describe('frame grid', () => {
  it('computes ticks per frame', () => {
    expect(frameTicks(F30)).toBe(TICKS_PER_SECOND / 30);
    expect(frameTicks(F25)).toBe(TICKS_PER_SECOND / 25);
    expect(frameTicks(F24N)).toBeCloseTo(5005, 9);
  });

  it('indexes frames with a floor at frame boundaries', () => {
    const ft = frameTicks(F30);
    expect(frameIndexAt(0, F30)).toBe(0);
    expect(frameIndexAt(ft - 1, F30)).toBe(0);
    expect(frameIndexAt(ft, F30)).toBe(1);
    expect(frameIndexAt(ft * 7 + 5, F30)).toBe(7);
  });

  it('puts every frame start back on its own index for fractional frame lengths', () => {
    for (let i = 0; i < 500; i++) expect(frameIndexAt(frameStart(i, F24N), F24N)).toBe(i);
    for (let i = 0; i < 500; i++) expect(frameIndexAt(frameStart(i, NTSC), NTSC)).toBe(i);
  });

  it('snaps to the nearest frame and rounds exact halves away from zero', () => {
    const ft = frameTicks(F30);
    expect(snapToFrame(ft + 10, F30)).toBe(ft);
    expect(snapToFrame(ft * 2 - 10, F30)).toBe(ft * 2);
    expect(snapToFrame(ft / 2, F30)).toBe(ft);
    expect(snapToFrame(-ft / 2, F30)).toBe(-ft);
  });

  it('floors to the frame at or before a tick', () => {
    const ft = frameTicks(F30);
    expect(floorToFrame(ft * 3 + ft - 1, F30)).toBe(ft * 3);
    expect(floorToFrame(ft * 3, F30)).toBe(ft * 3);
    expect(floorToFrame(ft - 1, F30)).toBe(0);
  });

  it('counts whole frames inside a duration', () => {
    expect(frameCount(TICKS_PER_SECOND, F30)).toBe(30);
    expect(frameCount(TICKS_PER_SECOND - 1, F30)).toBe(29);
    expect(frameCount(0, F30)).toBe(0);
    expect(frameCount(TICKS_PER_SECOND * 10, F24N)).toBe(239);
  });

  it('gives the middle of a frame in seconds', () => {
    expect(frameMidSeconds(0, F30)).toBeCloseTo(1 / 60, 12);
    expect(frameMidSeconds(29, F30)).toBeCloseTo(29.5 / 30, 12);
  });
});

describe('formatTimecode', () => {
  it('formats minutes, seconds and frames with padding', () => {
    expect(formatTimecode(0, F30)).toBe('00:00:00');
    expect(formatTimecode(TICKS_PER_SECOND * 1.5, F30)).toBe('00:01:15');
    expect(formatTimecode(TICKS_PER_SECOND * 75, F30)).toBe('01:15:00');
  });

  it('shows the hour only when there is one', () => {
    expect(formatTimecode(TICKS_PER_SECOND * 3661, F30)).toBe('1:01:01:00');
    expect(formatTimecode(TICKS_PER_SECOND * 3599, F30)).toBe('59:59:00');
  });

  it('prefixes a minus sign for negative ticks', () => {
    expect(formatTimecode(-TICKS_PER_SECOND, F30)).toBe('-00:01:00');
  });

  it('sizes the frame field to the frame rate', () => {
    expect(formatTimecode(frameStart(5, { num: 120, den: 1 }), { num: 120, den: 1 })).toBe('00:00:005');
    expect(formatTimecode(frameStart(5, F25), F25)).toBe('00:00:05');
  });

  it('never shows a frame number past the last frame of the second for NTSC rates', () => {
    for (let i = 0; i < 400; i += 7) {
      const tc = formatTimecode(frameStart(i, NTSC), NTSC);
      const ff = Number(tc.split(':').pop());
      expect(ff).toBeGreaterThanOrEqual(0);
      expect(ff).toBeLessThanOrEqual(29);
    }
  });
});

describe('parseTimecode', () => {
  it('parses seconds, minutes:seconds and full timecodes', () => {
    expect(parseTimecode('5', F30)).toBe(TICKS_PER_SECOND * 5);
    expect(parseTimecode('00:01:15', F30)).toBe(TICKS_PER_SECOND * 1.5);
    expect(parseTimecode('1:15', F30)).toBe(TICKS_PER_SECOND * 75);
    expect(parseTimecode('1:00:00:00', F30)).toBe(TICKS_PER_SECOND * 3600);
  });

  it('tolerates surrounding whitespace', () => {
    expect(parseTimecode('  00:02:00 ', F30)).toBe(TICKS_PER_SECOND * 2);
    expect(parseTimecode('00 : 02 : 00', F30)).toBe(TICKS_PER_SECOND * 2);
  });

  it('refuses malformed text', () => {
    for (const bad of ['', '   ', 'abc', '1:xx', '-1:00', '1.5:00', '1:2:3:4:5', '::', '00:00:-1']) {
      expect(parseTimecode(bad, F30)).toBeNull();
    }
  });

  it('round trips with formatTimecode on frame boundaries', () => {
    for (const fps of [F30, F25, { num: 24, den: 1 }, { num: 60, den: 1 }]) {
      for (const i of [0, 1, 17, fpsValue(fps) - 1, fpsValue(fps) * 61 + 3, fpsValue(fps) * 3725 + 9]) {
        const t = frameStart(i, fps);
        expect(parseTimecode(formatTimecode(t, fps), fps)).toBe(t);
      }
    }
  });
});
