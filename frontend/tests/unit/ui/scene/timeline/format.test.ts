import { describe, expect, it } from 'vitest';
import type { Timeline } from '@src/engine/scene/types';
import { LANE_PAD, clock, fraction, parseSeconds, rulerMarks, timeAt, timecode, total } from '@src/ui/scene/timeline/format';

const tl = (fps: number): Timeline => ({ duration: 10, fps, tracks: [], strips: [] });

describe('clock', () => {
  it('formats whole seconds as minutes and padded seconds', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(9)).toBe('0:09');
    expect(clock(65)).toBe('1:05');
    expect(clock(600)).toBe('10:00');
  });

  it('floors fractions and clamps negatives to zero', () => {
    expect(clock(59.9)).toBe('0:59');
    expect(clock(-5)).toBe('0:00');
  });

  it('absorbs tiny float error just below a whole second', () => {
    expect(clock(2 - 1e-12)).toBe('0:02');
  });
});

describe('total', () => {
  it('shows whole lengths like a clock', () => {
    expect(total(10)).toBe('0:10');
    expect(total(60)).toBe('1:00');
    expect(total(10.0000001)).toBe('0:10');
  });

  it('appends trimmed fractional seconds', () => {
    expect(total(10.5)).toBe('0:10.5');
    expect(total(10.25)).toBe('0:10.25');
    expect(total(61.5)).toBe('1:01.5');
  });
});

describe('timecode', () => {
  it('counts minutes, seconds and frames', () => {
    expect(timecode(tl(30), 0)).toBe('0:00:00');
    expect(timecode(tl(30), 1)).toBe('0:01:00');
    expect(timecode(tl(30), 1.5)).toBe('0:01:15');
    expect(timecode(tl(30), 61)).toBe('1:01:00');
  });

  it('rounds to the nearest frame and clamps negatives', () => {
    expect(timecode(tl(30), 1 / 30 + 0.001)).toBe('0:00:01');
    expect(timecode(tl(30), -3)).toBe('0:00:00');
  });

  it('uses the timeline frame rate', () => {
    expect(timecode(tl(24), 1.5)).toBe('0:01:12');
  });

  it('falls back to the default rate when fps is zero', () => {
    expect(timecode(tl(0), 1.5)).toBe(timecode(tl(30), 1.5));
  });
});

describe('parseSeconds', () => {
  it('reads plain seconds', () => {
    expect(parseSeconds('12')).toBe(12);
    expect(parseSeconds('  2.5 ')).toBe(2.5);
    expect(parseSeconds('0')).toBe(0);
  });

  it('reads minute and hour forms', () => {
    expect(parseSeconds('1:30')).toBe(90);
    expect(parseSeconds('0:05')).toBe(5);
    expect(parseSeconds('1:00:00')).toBe(3600);
    expect(parseSeconds('1:30.5')).toBe(90.5);
  });

  it('refuses empty, negative, malformed and over-long input', () => {
    for (const text of ['', '   ', '-1', 'abc', '1:-5', '1:xx', '1:2:3:4', 'Infinity', '1:Infinity']) expect(parseSeconds(text)).toBeNull();
  });
});

describe('fraction', () => {
  it('divides into the range zero to one', () => {
    expect(fraction(5, 10)).toBe(0.5);
    expect(fraction(-2, 10)).toBe(0);
    expect(fraction(30, 10)).toBe(1);
  });

  it('returns zero for a non-positive duration', () => {
    expect(fraction(5, 0)).toBe(0);
    expect(fraction(5, -4)).toBe(0);
  });
});

describe('timeAt', () => {
  const rect = { left: 100, width: 400 };

  it('maps the lane ends to the ends of the timeline', () => {
    expect(timeAt(100 + LANE_PAD, rect, 10)).toBe(0);
    expect(timeAt(100 + 400 - LANE_PAD, rect, 10)).toBeCloseTo(10, 10);
  });

  it('maps the middle of the lane to half the duration', () => {
    expect(timeAt(300, rect, 10)).toBeCloseTo(5, 10);
  });

  it('clamps points outside the lane', () => {
    expect(timeAt(0, rect, 10)).toBe(0);
    expect(timeAt(9999, rect, 10)).toBe(10);
  });

  it('survives a lane narrower than its padding', () => {
    const t = timeAt(110, { left: 100, width: 10 }, 10);
    expect(Number.isFinite(t)).toBe(true);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(10);
  });
});

describe('rulerMarks', () => {
  it('ticks every quarter second up to fifteen seconds', () => {
    const marks = rulerMarks(8);
    expect(marks).toHaveLength(33);
    expect(marks[1].t).toBe(0.25);
    expect(marks[1].kind).toBe('sub');
    expect(marks[4].kind).toBe('sec');
  });

  it('marks every fifth whole second as major and labels each second up to eight seconds', () => {
    const marks = rulerMarks(8);
    expect(marks[0]).toEqual({ t: 0, kind: 'major', label: '0:00' });
    expect(marks[20].kind).toBe('major');
    expect(marks[4].label).toBe('0:01');
    expect(marks[8].label).toBe('0:02');
  });

  it('labels every fifth second between eight and thirty seconds', () => {
    const marks = rulerMarks(20);
    expect(marks[2].t).toBe(1);
    expect(marks[2].label).toBe('');
    const five = marks.find((m) => m.t === 5);
    expect(five?.label).toBe('0:05');
    expect(five?.kind).toBe('major');
  });

  it('uses whole second ticks and ten second labels past thirty seconds', () => {
    const marks = rulerMarks(45);
    expect(marks).toHaveLength(46);
    expect(marks.every((m) => m.kind !== 'sub')).toBe(true);
    expect(marks.find((m) => m.t === 5)?.label).toBe('');
    expect(marks.find((m) => m.t === 10)?.label).toBe('0:10');
    expect(marks.find((m) => m.t === 40)?.label).toBe('0:40');
  });

  it('switches step at the boundaries', () => {
    expect(rulerMarks(15)[1].t).toBe(0.25);
    expect(rulerMarks(16)[1].t).toBe(0.5);
    expect(rulerMarks(30)[1].t).toBe(0.5);
    expect(rulerMarks(31)[1].t).toBe(1);
  });

  it('always starts at zero and ends at the last whole step', () => {
    const marks = rulerMarks(10.6);
    expect(marks[0].t).toBe(0);
    expect(marks[marks.length - 1].t).toBe(10.5);
  });
});
