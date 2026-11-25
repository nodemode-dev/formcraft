import { describe, expect, it } from 'vitest';
import { candidates, snapPoints } from '@src/ui/edit/timeline/snapping';
import { clip, scene, track } from '../../../_support/CF03';

const mark = (id: string, t: number) => ({ id, t, note: '', color: '#fff', duration: 0 });

describe('candidates', () => {
  const s = scene([track('v', 'main', 'video', [clip('a', 100, 50), clip('b', 300, 100)])], [mark('m1', 700), mark('m2', 900)]);

  it('lists zero, clip edges and bookmarks sorted and unique', () => {
    expect(candidates(s, -1, new Set())).toEqual([0, 100, 150, 300, 400, 700, 900]);
  });

  it('includes the playhead when it is not negative', () => {
    expect(candidates(s, 555, new Set())).toContain(555);
    expect(candidates(s, 0, new Set())).toEqual([0, 100, 150, 300, 400, 700, 900]);
  });

  it('leaves the playhead out when it is negative', () => {
    expect(candidates(s, -50, new Set())).not.toContain(-50);
  });

  it('excludes the edges of excluded clips', () => {
    expect(candidates(s, -1, new Set(['b']))).toEqual([0, 100, 150, 700, 900]);
  });

  it('keeps other bookmarks but drops the one being dragged', () => {
    const out = candidates(s, -1, new Set(), 'm1');
    expect(out).not.toContain(700);
    expect(out).toContain(900);
    expect(out).toEqual([...out].sort((x, y) => x - y));
  });

  it('works for a scene with no clips', () => {
    expect(candidates(scene([]), -1, new Set())).toEqual([0]);
  });
});

describe('snapPoints', () => {
  it('returns null when nothing is within range', () => {
    expect(snapPoints([100], [500, 900], 1)).toBeNull();
  });

  it('returns null with no points or no candidates', () => {
    expect(snapPoints([], [10], 1)).toBeNull();
    expect(snapPoints([10], [], 1)).toBeNull();
  });

  it('reports the shift that lands a point on a candidate', () => {
    expect(snapPoints([100], [105], 1)).toEqual({ delta: 5, at: 105 });
    expect(snapPoints([100], [96], 1)).toEqual({ delta: -4, at: 96 });
  });

  it('uses the pixel scale to decide the reach', () => {
    expect(snapPoints([100], [130], 1)).toBeNull();
    expect(snapPoints([100], [130], 0.3)).toEqual({ delta: 30, at: 130 });
  });

  it('chooses the point with the smallest distance among several', () => {
    expect(snapPoints([100, 200], [108, 202], 1)).toEqual({ delta: 2, at: 202 });
  });

  it('breaks an equal distance tie toward the lower candidate', () => {
    expect(snapPoints([100, 200], [103, 203], 1)).toEqual({ delta: 3, at: 103 });
    expect(snapPoints([200, 100], [203, 103], 1)).toEqual({ delta: 3, at: 103 });
  });

  it('returns a zero delta for a point already on a candidate', () => {
    expect(snapPoints([40], [40, 45], 1)).toEqual({ delta: 0, at: 40 });
  });

  it('returns null for a non positive scale', () => {
    expect(snapPoints([100], [100], 0)).toBeNull();
    expect(snapPoints([100], [100], -1)).toBeNull();
  });
});
