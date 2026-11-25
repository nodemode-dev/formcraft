import { describe, expect, it } from 'vitest';
import { SNAP_PX, snapCandidates, snapSpan, snapTick } from '@src/engine/edit/snap';
import type { EditScene } from '@src/engine/edit/types';

function scene(): EditScene {
  const el = (id: string, start: number, duration: number) => ({ id, start, duration, kind: 'text' });
  return {
    id: 's',
    name: 's',
    main: true,
    bookmarks: [{ id: 'b', t: 500 }],
    tracks: [
      { id: 't1', elements: [el('a', 100, 50), el('b', 150, 100)] },
      { id: 't2', elements: [el('c', 1000, 20)] },
    ],
  } as unknown as EditScene;
}

describe('snapTick', () => {
  it('snaps to the nearest candidate within the pixel threshold', () => {
    const hit = snapTick(103, [0, 100, 200], 1);
    expect(hit).toEqual({ tick: 100, snapped: true, candidate: 100 });
  });

  it('does not snap beyond the threshold and returns the value unchanged', () => {
    const hit = snapTick(150, [0, 100, 200], 1);
    expect(hit).toEqual({ tick: 150, snapped: false, candidate: null });
  });

  it('measures the threshold in pixels so zoom changes the reach', () => {
    expect(snapTick(103, [100], 1).snapped).toBe(true);
    expect(snapTick(103, [100], 10).snapped).toBe(false);
    expect(snapTick(1000, [900], 0.1).snapped).toBe(true);
  });

  it('includes a candidate exactly at the threshold and excludes one just past it', () => {
    expect(snapTick(100 + SNAP_PX, [100], 1).snapped).toBe(true);
    expect(snapTick(100 + SNAP_PX + 1, [100], 1).snapped).toBe(false);
  });

  it('honours a custom threshold', () => {
    expect(snapTick(120, [100], 1, 25).snapped).toBe(true);
    expect(snapTick(120, [100], 1, 5).snapped).toBe(false);
  });

  it('prefers the closer of two candidates', () => {
    expect(snapTick(48, [40, 52, 60], 1).tick).toBe(52);
  });

  it('breaks an exact tie toward the earlier candidate whatever the input order', () => {
    expect(snapTick(50, [40, 60], 1).tick).toBe(40);
    expect(snapTick(50, [60, 40], 1).tick).toBe(40);
  });

  it('refuses to snap when the zoom is zero, negative or not a number', () => {
    for (const z of [0, -1, NaN]) expect(snapTick(100, [100], z)).toEqual({ tick: 100, snapped: false, candidate: null });
  });

  it('handles no candidates and any iterable', () => {
    expect(snapTick(5, [], 1).snapped).toBe(false);
    expect(snapTick(5, new Set([4, 90]), 1)).toEqual({ tick: 4, snapped: true, candidate: 4 });
  });
});

describe('snapSpan', () => {
  it('reports nothing when neither edge is near a candidate', () => {
    expect(snapSpan(100, 200, [1000], 1)).toEqual({ delta: 0, snapped: false, candidate: null, edge: null });
  });

  it('snaps the start edge and returns the shift to apply', () => {
    expect(snapSpan(103, 400, [100], 1)).toEqual({ delta: -3, snapped: true, candidate: 100, edge: 'start' });
  });

  it('snaps the end edge when only it is near', () => {
    expect(snapSpan(100, 205, [210], 1)).toEqual({ delta: 5, snapped: true, candidate: 210, edge: 'end' });
  });

  it('uses the edge with the smaller shift when both could snap', () => {
    const r = snapSpan(100, 200, [103, 199], 1);
    expect(r.edge).toBe('end');
    expect(r.delta).toBe(-1);
    expect(r.candidate).toBe(199);
  });

  it('prefers the start edge on equal shifts', () => {
    const r = snapSpan(100, 200, [105, 195], 1);
    expect(r.edge).toBe('start');
    expect(r.delta).toBe(5);
  });

  it('applying the delta lands the snapped edge exactly on the candidate', () => {
    const r = snapSpan(97, 300, [100], 2);
    expect(97 + r.delta).toBe(100);
  });
});

describe('snapCandidates', () => {
  it('collects zero, bookmarks and element edges sorted without duplicates', () => {
    expect(snapCandidates(scene())).toEqual([0, 100, 150, 250, 500, 1000, 1020]);
  });

  it('adds the playhead and merges it with an equal edge', () => {
    expect(snapCandidates(scene(), { playhead: 777 })).toContain(777);
    const merged = snapCandidates(scene(), { playhead: 150 });
    expect(merged.filter((t) => t === 150)).toHaveLength(1);
  });

  it('skips excluded elements but keeps their neighbours', () => {
    const out = snapCandidates(scene(), { exclude: new Set(['a', 'c']) });
    expect(out).toEqual([0, 150, 250, 500]);
  });

  it('can drop zero and bookmarks', () => {
    expect(snapCandidates(scene(), { zero: false, bookmarks: false })).toEqual([100, 150, 250, 1000, 1020]);
  });

  it('gives only zero for an empty scene', () => {
    const empty = { id: 'e', name: 'e', main: true, tracks: [], bookmarks: [] } as unknown as EditScene;
    expect(snapCandidates(empty)).toEqual([0]);
    expect(snapCandidates(empty, { zero: false })).toEqual([]);
  });
});
