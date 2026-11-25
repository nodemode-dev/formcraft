import { describe, expect, it } from 'vitest';
import {
  GAP,
  Geo,
  KEY_ROW_H,
  LANE_H,
  MAX_CONTENT_PX,
  PX_PER_SEC,
  ZOOM_MAX,
  animatedProps,
  buildRows,
  clamp,
  clipEnd,
  formatClock,
  isMedia,
  nearestRow,
  rowAtY,
  sliderToZoom,
  zoomBounds,
  zoomToSlider,
} from '@src/ui/edit/timeline/model';
import { TICKS_PER_SECOND } from '@src/engine/edit/types';
import { clip, key, track } from '../../../_support/CF03';

describe('Geo', () => {
  it('maps ticks to pixels at zoom one', () => {
    const g = new Geo();
    expect(g.pps).toBe(PX_PER_SEC);
    expect(g.x(TICKS_PER_SECOND)).toBeCloseTo(PX_PER_SEC, 9);
    expect(g.x(0)).toBe(0);
  });

  it('scales with zoom and inverts exactly', () => {
    const g = new Geo();
    g.set(4);
    expect(g.pps).toBe(PX_PER_SEC * 4);
    for (const px of [0, 1, 123.5, 9999]) expect(g.x(g.t(px))).toBeCloseTo(px, 6);
  });

  it('reports whether set changed the zoom and bumps the version only then', () => {
    const g = new Geo();
    expect(g.set(1)).toBe(false);
    expect(g.version).toBe(0);
    expect(g.set(2)).toBe(true);
    expect(g.version).toBe(1);
    expect(g.set(2)).toBe(false);
    expect(g.version).toBe(1);
  });
});

describe('zoomBounds', () => {
  it('fits a short project into a quarter of the view width', () => {
    const { min, max } = zoomBounds(10 * TICKS_PER_SECOND, 1000);
    expect(min).toBeCloseTo(1000 / (4 * PX_PER_SEC * 10), 9);
    expect(max).toBe(ZOOM_MAX);
  });

  it('never lets the minimum exceed one', () => {
    expect(zoomBounds(TICKS_PER_SECOND, 100000).min).toBe(1);
  });

  it('floors the minimum at 0.005 for very long projects', () => {
    expect(zoomBounds(100000 * TICKS_PER_SECOND, 800).min).toBe(0.005);
  });

  it('treats an empty project as one second long', () => {
    expect(zoomBounds(0, 1000)).toEqual(zoomBounds(TICKS_PER_SECOND, 1000));
  });

  it('caps the maximum so content never exceeds the pixel limit', () => {
    const sec = 20000;
    const { max } = zoomBounds(sec * TICKS_PER_SECOND, 1000);
    expect(max).toBeLessThan(ZOOM_MAX);
    expect(PX_PER_SEC * max * (sec + 60)).toBeLessThanOrEqual(MAX_CONTENT_PX + 1e-6);
  });

  it('keeps the maximum at or above the minimum', () => {
    for (const sec of [1, 60, 3600, 1e6]) {
      const { min, max } = zoomBounds(sec * TICKS_PER_SECOND, 1200);
      expect(max).toBeGreaterThanOrEqual(min);
    }
  });
});

describe('zoom slider mapping', () => {
  it('maps the ends of the range to 0 and 1', () => {
    expect(zoomToSlider(0.1, 0.1, 10)).toBeCloseTo(0, 9);
    expect(zoomToSlider(10, 0.1, 10)).toBeCloseTo(1, 9);
  });

  it('is logarithmic so the geometric mean sits in the middle', () => {
    expect(zoomToSlider(1, 0.1, 10)).toBeCloseTo(0.5, 9);
    expect(sliderToZoom(0.5, 0.1, 10)).toBeCloseTo(1, 9);
  });

  it('clamps out of range input', () => {
    expect(zoomToSlider(100, 0.1, 10)).toBe(1);
    expect(zoomToSlider(0.001, 0.1, 10)).toBe(0);
    expect(sliderToZoom(-3, 0.1, 10)).toBeCloseTo(0.1, 9);
    expect(sliderToZoom(7, 0.1, 10)).toBeCloseTo(10, 9);
  });

  it('round trips', () => {
    for (const z of [0.2, 0.7, 1.9, 5, 9.9]) expect(sliderToZoom(zoomToSlider(z, 0.1, 10), 0.1, 10)).toBeCloseTo(z, 9);
  });

  it('returns 0 for a degenerate range', () => {
    expect(zoomToSlider(2, 3, 3)).toBe(0);
    expect(zoomToSlider(2, 5, 3)).toBe(0);
  });
});

describe('animatedProps', () => {
  it('lists the sorted names of curves that have keys', () => {
    const a = clip('a', 0, 100, { anim: { y: { keys: [key('k1', 0, 1)], pre: 'hold', post: 'hold' }, x: { keys: [key('k2', 0, 1)], pre: 'hold', post: 'hold' } } });
    const b = clip('b', 100, 100, { anim: { x: { keys: [key('k3', 0, 1)], pre: 'hold', post: 'hold' }, opacity: { keys: [], pre: 'hold', post: 'hold' } } });
    expect(animatedProps(track('t', 'overlay', 'video', [a, b]))).toEqual(['x', 'y']);
  });

  it('returns an empty list when nothing is animated', () => {
    expect(animatedProps(track('t', 'overlay', 'video', [clip('a', 0, 10)]))).toEqual([]);
  });

  it('returns the same list for the same track object', () => {
    const t = track('t', 'overlay', 'video', [clip('a', 0, 10)]);
    expect(animatedProps(t)).toBe(animatedProps(t));
  });
});

describe('buildRows', () => {
  const animated = (id: string, props: string[]) =>
    clip(id, 0, 1000, { anim: Object.fromEntries(props.map((p) => [p, { keys: [key(`${id}-${p}`, 0, 1)], pre: 'hold', post: 'hold' }])) });

  it('stacks closed rows with a gap between them', () => {
    const tracks = [track('v', 'main', 'video'), track('a', 'audio', 'audio'), track('x', 'overlay', 'text')];
    const { rows, total } = buildRows(tracks, new Set());
    expect(rows.map((r) => r.top)).toEqual([0, LANE_H.video + GAP, LANE_H.video + LANE_H.audio + 2 * GAP]);
    expect(rows.map((r) => r.height)).toEqual([LANE_H.video, LANE_H.audio, LANE_H.text]);
    expect(total).toBe(LANE_H.video + LANE_H.audio + LANE_H.text + 3 * GAP);
  });

  it('grows an open row by one key row per animated property', () => {
    const t = track('t', 'overlay', 'text', [animated('a', ['x', 'y', 'scale'])]);
    const { rows } = buildRows([t, track('u', 'overlay', 'text')], new Set(['t']));
    expect(rows[0].open).toBe(true);
    expect(rows[0].props).toEqual(['scale', 'x', 'y']);
    expect(rows[0].height).toBe(LANE_H.text + 3 * KEY_ROW_H);
    expect(rows[1].top).toBe(rows[0].height + GAP);
  });

  it('does not open a row that has no animated properties', () => {
    const t = track('t', 'overlay', 'text', [clip('a', 0, 10)]);
    const { rows } = buildRows([t], new Set(['t']));
    expect(rows[0].open).toBe(false);
    expect(rows[0].height).toBe(LANE_H.text);
  });

  it('does not open a row that is not in the open set', () => {
    const t = track('t', 'overlay', 'text', [animated('a', ['x'])]);
    expect(buildRows([t], new Set(['other'])).rows[0].open).toBe(false);
  });

  it('handles no tracks', () => {
    expect(buildRows([], new Set())).toEqual({ rows: [], total: 0 });
  });
});

describe('rowAtY', () => {
  const tracks = [
    track('v', 'main', 'video'),
    track('t', 'overlay', 'text', [clip('a', 0, 1000, { anim: { x: { keys: [key('k1', 0, 1)], pre: 'hold', post: 'hold' }, y: { keys: [key('k2', 0, 1)], pre: 'hold', post: 'hold' } } })]),
  ];
  const { rows } = buildRows(tracks, new Set(['t']));

  it('finds the row containing a y coordinate', () => {
    expect(rowAtY(rows, 10)?.row.id).toBe('v');
    expect(rowAtY(rows, 10)?.prop).toBeNull();
    expect(rowAtY(rows, rows[1].top + 5)?.row.id).toBe('t');
  });

  it('returns null above the first row and below the last', () => {
    expect(rowAtY(rows, -GAP)).toBeNull();
    expect(rowAtY(rows, rows[1].top + rows[1].height + GAP)).toBeNull();
  });

  it('gives the half gap to each neighbouring row', () => {
    const boundary = rows[0].top + rows[0].height + GAP / 2;
    expect(rowAtY(rows, boundary - 0.5)?.row.id).toBe('v');
    expect(rowAtY(rows, boundary)?.row.id).toBe('t');
  });

  it('reports the animated property under the pointer in an open row', () => {
    const r = rows[1];
    expect(rowAtY(rows, r.top + r.base - 1)?.prop).toBeNull();
    expect(rowAtY(rows, r.top + r.base)?.prop).toBe('x');
    expect(rowAtY(rows, r.top + r.base + KEY_ROW_H)?.prop).toBe('y');
  });

  it('clamps to the last property inside the trailing gap', () => {
    const r = rows[1];
    expect(rowAtY(rows, r.top + r.height + GAP / 2 - 0.1)?.prop).toBe('y');
  });

  it('returns null for no rows', () => {
    expect(rowAtY([], 0)).toBeNull();
  });
});

describe('nearestRow', () => {
  const { rows } = buildRows([track('v', 'main', 'video'), track('a', 'audio', 'audio'), track('t', 'overlay', 'text')], new Set());

  it('picks the row whose lane centre is closest', () => {
    expect(nearestRow(rows, -500)?.id).toBe('v');
    expect(nearestRow(rows, rows[1].top + 10)?.id).toBe('a');
    expect(nearestRow(rows, 9999)?.id).toBe('t');
  });

  it('returns null when there are no rows', () => {
    expect(nearestRow([], 10)).toBeNull();
  });
});

describe('clip helpers', () => {
  it('detects media elements by speed and trim fields', () => {
    expect(isMedia(clip('a', 0, 10))).toBe(true);
    const plain = clip('c', 0, 10);
    const bare = { ...plain } as Record<string, unknown>;
    delete bare.speed;
    delete bare.trimStart;
    expect(isMedia(bare as never)).toBe(false);
  });

  it('computes the end of a clip', () => {
    expect(clipEnd(clip('a', 300, 700))).toBe(1000);
  });

  it('clamps a value into a range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
  });
});

describe('formatClock', () => {
  it('pads minutes and seconds', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(5)).toBe('00:05');
    expect(formatClock(75)).toBe('01:15');
  });

  it('adds hours only when needed', () => {
    expect(formatClock(3599)).toBe('59:59');
    expect(formatClock(3600)).toBe('1:00:00');
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('floors fractions and clamps negatives to zero', () => {
    expect(formatClock(59.9)).toBe('00:59');
    expect(formatClock(-4)).toBe('00:00');
  });
});
