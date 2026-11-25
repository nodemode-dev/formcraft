import { describe, expect, it } from 'vitest';
import { addStrip, addTransition, fitStrip, fitStripsInside, moveStrip, removeStrip, removeTransition, rowStrips, setStripLoop, setTransitionEase, trimStrip, weightsAt } from '@src/engine/scene/tl-strips';
import { blankTimeline } from '@src/engine/scene/tl-core';
import type { Timeline } from '@src/engine/scene/types';

const src = { kit: 'walk' };

function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error('expected success');
  return r as Extract<T, { ok: true }>;
}

function code(r: { ok: boolean }): string | null {
  return r.ok ? null : (r as { code: string }).code;
}

function row(specs: Array<[string, number, number]>, duration = 10): Timeline {
  let tl = { ...blankTimeline(), duration };
  for (const [id, start, length] of specs) tl = must(addStrip(tl, 'o1', src, id, { id, start, length })).timeline;
  return tl;
}

const startOf = (tl: Timeline, id: string): number => tl.strips.find((s) => s.id === id)!.start;
const lengthOf = (tl: Timeline, id: string): number => tl.strips.find((s) => s.id === id)!.length;

describe('addStrip', () => {
  it('places the first strip at zero with defaults', () => {
    const r = must(addStrip(blankTimeline(), 'o1', src, 'Walk'));
    expect(r.value).toBe(0);
    expect(r.timeline.strips[0]).toMatchObject({ objectId: 'o1', name: 'Walk', start: 0, length: 1, loop: true, fitted: false, blend: null });
  });

  it('puts a second strip in the first free gap when no start is asked for', () => {
    const tl = row([['a', 0, 2]]);
    const r = must(addStrip(tl, 'o1', src, 'b', { length: 1 }));
    expect(r.value).toBe(2);
  });

  it('honours a wanted start when the space is free', () => {
    const r = must(addStrip(blankTimeline(), 'o1', src, 'a', { start: 4, length: 2 }));
    expect(r.value).toBe(4);
  });

  it('slides to the nearest gap that fits when the wanted start is taken', () => {
    const tl = row([['a', 3, 2]]);
    const r = must(addStrip(tl, 'o1', src, 'b', { start: 3.9, length: 1 }));
    expect(r.value).toBeCloseTo(5, 6);
    const r2 = must(addStrip(tl, 'o1', src, 'c', { start: 3.1, length: 1 }));
    expect(r2.value).toBeCloseTo(2, 6);
  });

  it('refuses when the row has no gap large enough', () => {
    const tl = row([['a', 0, 10]]);
    expect(code(addStrip(tl, 'o1', src, 'b'))).toBe('no-room');
  });

  it('allows the same time on a different object row', () => {
    const tl = row([['a', 0, 10]]);
    const r = must(addStrip(tl, 'o2', src, 'b', { start: 0 }));
    expect(r.value).toBe(0);
  });

  it('clamps an over long strip to the duration', () => {
    const r = must(addStrip(blankTimeline(), 'o1', src, 'a', { length: 99 }));
    expect(r.timeline.strips[0].length).toBe(10);
  });

  it('treats a non finite start as no preference', () => {
    const tl = row([['a', 0, 1]]);
    expect(must(addStrip(tl, 'o1', src, 'b', { start: NaN })).value).toBe(1);
  });

  it('copies the source so later edits do not leak', () => {
    const s = { kit: 'x' };
    const r = must(addStrip(blankTimeline(), 'o1', s, 'a'));
    s.kit = 'y';
    expect(r.timeline.strips[0].source).toEqual({ kit: 'x' });
  });

  it('does not change the input timeline', () => {
    const tl = blankTimeline();
    addStrip(tl, 'o1', src, 'a');
    expect(tl.strips).toEqual([]);
  });
});

describe('rowStrips', () => {
  it('returns only the object strips ordered by start', () => {
    const tl = row([['b', 4, 1], ['a', 1, 1]]);
    expect(rowStrips(tl, 'o1').map((s) => s.id)).toEqual(['a', 'b']);
    expect(rowStrips(tl, 'o2')).toEqual([]);
  });
});

describe('moveStrip', () => {
  it('moves into free space', () => {
    const tl = row([['a', 0, 1], ['b', 1, 1]]);
    expect(startOf(must(moveStrip(tl, 'a', 5)).timeline, 'a')).toBeCloseTo(5, 6);
  });

  it('can move into the gap it just left', () => {
    const tl = row([['a', 2, 2]]);
    expect(must(moveStrip(tl, 'a', 2.5)).value).toBeCloseTo(2.5, 6);
  });

  it('refuses to overlap a neighbour and lands in the nearest gap', () => {
    const tl = row([['a', 0, 1], ['b', 1, 1]]);
    const r = must(moveStrip(tl, 'a', 1.2));
    expect(r.value).toBeCloseTo(2, 6);
  });

  it('reports missing and invalid', () => {
    const full = row([['a', 0, 5], ['b', 5, 5]]);
    expect(code(moveStrip(full, 'ghost', 3))).toBe('missing');
    expect(code(moveStrip(full, 'a', NaN))).toBe('invalid');
  });
});

describe('trimStrip', () => {
  it('shortens and lengthens within free space', () => {
    const tl = row([['a', 0, 2]]);
    expect(must(trimStrip(tl, 'a', 1)).value).toBe(1);
    expect(must(trimStrip(tl, 'a', 4)).value).toBe(4);
  });

  it('stops at the next strip', () => {
    const tl = row([['a', 0, 1], ['b', 3, 1]]);
    expect(must(trimStrip(tl, 'a', 9)).value).toBe(3);
  });

  it('stops at the end of the timeline', () => {
    const tl = row([['a', 8, 1]]);
    expect(must(trimStrip(tl, 'a', 9)).value).toBe(2);
  });

  it('never goes below one frame and clears the fitted flag', () => {
    let tl = row([['a', 0, 2]]);
    tl = must(fitStrip(tl, 'a', 1)).timeline;
    expect(tl.strips[0].fitted).toBe(true);
    const r = must(trimStrip(tl, 'a', 0));
    expect(r.value).toBeCloseTo(1 / 30, 9);
    expect(r.timeline.strips[0].fitted).toBe(false);
  });

  it('reports missing and invalid', () => {
    const tl = row([['a', 0, 2]]);
    expect(code(trimStrip(tl, 'x', 1))).toBe('missing');
    expect(code(trimStrip(tl, 'a', Infinity))).toBe('invalid');
  });
});

describe('fitStrip', () => {
  it('shrinks to the clip length and marks it fitted', () => {
    const tl = row([['a', 0, 4]]);
    const r = must(fitStrip(tl, 'a', 1.5));
    expect(r.value).toBe(1.5);
    expect(r.timeline.strips[0].fitted).toBe(true);
  });

  it('never grows a strip', () => {
    const tl = row([['a', 0, 2]]);
    expect(must(fitStrip(tl, 'a', 8)).value).toBe(2);
  });

  it('refuses zero, negative and missing', () => {
    const tl = row([['a', 0, 2]]);
    expect(code(fitStrip(tl, 'a', 0))).toBe('invalid');
    expect(code(fitStrip(tl, 'a', -1))).toBe('invalid');
    expect(code(fitStrip(tl, 'zz', 1))).toBe('missing');
  });
});

describe('loop and remove', () => {
  it('toggles loop', () => {
    const tl = row([['a', 0, 2]]);
    expect(must(setStripLoop(tl, 'a', false)).timeline.strips[0].loop).toBe(false);
    expect(code(setStripLoop(tl, 'zz', false))).toBe('missing');
  });

  it('removes a strip and clears the blend of a lead that becomes last', () => {
    let tl = row([['a', 0, 1], ['b', 2, 1]]);
    tl = must(addTransition(tl, 'a')).timeline;
    expect(tl.strips.find((s) => s.id === 'a')!.blend).not.toBeNull();
    tl = must(removeStrip(tl, 'b')).timeline;
    expect(tl.strips.find((s) => s.id === 'a')!.blend).toBeNull();
    expect(code(removeStrip(tl, 'b'))).toBe('missing');
  });
});

describe('transitions', () => {
  it('keeps an existing gap that is already wide enough', () => {
    const tl = row([['a', 0, 1], ['b', 2, 1]]);
    const r = must(addTransition(tl, 'a', 'linear'));
    expect(r.value).toBeCloseTo(1, 6);
    expect(startOf(r.timeline, 'b')).toBe(2);
    expect(r.timeline.strips.find((s) => s.id === 'a')!.blend).toEqual([0, 0, 1, 1]);
  });

  it('pushes the follower later to open the minimum gap when there is room', () => {
    const tl = row([['a', 0, 1], ['b', 1, 1]]);
    const r = must(addTransition(tl, 'a'));
    expect(startOf(r.timeline, 'b')).toBeCloseTo(1.3, 6);
    expect(r.value).toBeCloseTo(0.3, 6);
  });

  it('shortens the lead when the follower cannot move', () => {
    const tl = row([['a', 0, 2], ['b', 2, 8]]);
    const r = must(addTransition(tl, 'a'));
    expect(lengthOf(r.timeline, 'a')).toBeCloseTo(1.7, 6);
    expect(startOf(r.timeline, 'b')).toBe(2);
    expect(r.timeline.strips.find((s) => s.id === 'a')!.fitted).toBe(false);
  });

  it('refuses when neither strip can give way', () => {
    const tl = row([['a', 0, 0.3], ['b', 0.3, 9.7]]);
    expect(code(addTransition(tl, 'a'))).toBe('no-room');
  });

  it('refuses without a later strip and for a missing strip', () => {
    const tl = row([['a', 0, 1]]);
    expect(code(addTransition(tl, 'a'))).toBe('no-next');
    expect(code(addTransition(tl, 'nope'))).toBe('missing');
  });

  it('removes a transition and edits its ease', () => {
    let tl = row([['a', 0, 1], ['b', 2, 1]]);
    expect(code(setTransitionEase(tl, 'a', 'in'))).toBe('missing');
    tl = must(addTransition(tl, 'a')).timeline;
    tl = must(setTransitionEase(tl, 'a', 'in')).timeline;
    expect(tl.strips.find((s) => s.id === 'a')!.blend).toEqual([0.42, 0, 1, 1]);
    tl = must(removeTransition(tl, 'a')).timeline;
    expect(tl.strips.find((s) => s.id === 'a')!.blend).toBeNull();
    expect(code(removeTransition(tl, 'zz'))).toBe('missing');
  });
});

describe('weightsAt', () => {
  const tl = (() => {
    let t = row([['a', 1, 2], ['b', 4, 2]]);
    t = must(addTransition(t, 'a', 'linear')).timeline;
    return t;
  })();

  it('is fully at rest before, after and between strips without a blend', () => {
    expect(weightsAt(tl, 'o1', 0.5)).toEqual({ strips: [], rest: 1 });
    expect(weightsAt(tl, 'o1', 8)).toEqual({ strips: [], rest: 1 });
    expect(weightsAt(tl, 'o2', 2)).toEqual({ strips: [], rest: 1 });
  });

  it('gives full weight and local time inside a strip', () => {
    const w = weightsAt(tl, 'o1', 1.5);
    expect(w.rest).toBe(0);
    expect(w.strips).toEqual([{ stripId: 'a', weight: 1, localTime: 0.5 }]);
  });

  it('treats the start as inside and the end as outside', () => {
    expect(weightsAt(tl, 'o1', 1).strips[0].stripId).toBe('a');
    expect(weightsAt(tl, 'o1', 2.999).strips[0].stripId).toBe('a');
    expect(weightsAt(tl, 'o1', 3).strips.map((x) => x.stripId)).toEqual(['a', 'b']);
  });

  it('crossfades across a transition gap with weights summing to one', () => {
    const w = weightsAt(tl, 'o1', 3.5);
    expect(w.rest).toBe(0);
    expect(w.strips.map((s) => s.stripId)).toEqual(['a', 'b']);
    expect(w.strips[0].weight + w.strips[1].weight).toBeCloseTo(1, 9);
    expect(w.strips[0].weight).toBeGreaterThan(0.1);
    expect(w.strips[1].weight).toBeGreaterThan(0.1);
    expect(w.strips[0].localTime).toBe(2);
    expect(w.strips[1].localTime).toBe(0);
  });

  it('moves the blend weight toward the follower over the gap', () => {
    const early = weightsAt(tl, 'o1', 3.2).strips[1].weight;
    const late = weightsAt(tl, 'o1', 3.8).strips[1].weight;
    expect(late).toBeGreaterThan(early);
  });

  it('includes the final instant when a strip ends exactly at the duration', () => {
    const t = row([['z', 8, 2]]);
    const w = weightsAt(t, 'o1', 10);
    expect(w.strips).toEqual([{ stripId: 'z', weight: 1, localTime: 2 }]);
  });
});

describe('fitStripsInside', () => {
  it('leaves a valid timeline unchanged', () => {
    const t = row([['a', 0, 2], ['b', 3, 2]]);
    const r = fitStripsInside(t);
    expect(r.dropped).toEqual([]);
    expect(r.timeline.strips.map((s) => [s.start, s.length])).toEqual([[0, 2], [3, 2]]);
  });

  it('pulls a strip that sticks out back inside and unfits it', () => {
    const t = row([['a', 4, 3]]);
    t.duration = 5;
    t.strips[0].fitted = true;
    const r = fitStripsInside(t);
    expect(r.timeline.strips[0].start).toBe(2);
    expect(r.timeline.strips[0].length).toBe(3);
    expect(r.timeline.strips[0].fitted).toBe(true);
  });

  it('shortens a strip longer than the duration and clears fitted', () => {
    const t = row([['a', 0, 8]]);
    t.duration = 5;
    t.strips[0].fitted = true;
    const r = fitStripsInside(t);
    expect(r.timeline.strips[0].length).toBe(5);
    expect(r.timeline.strips[0].fitted).toBe(false);
  });

  it('drops strips that no longer have any room', () => {
    const t = row([['a', 0, 5], ['b', 5, 5]]);
    t.duration = 5;
    const r = fitStripsInside(t);
    expect(r.dropped).toEqual(['a']);
    expect(r.timeline.strips.map((s) => s.id)).toEqual(['b']);
  });

  it('clears a blend on a strip that becomes last', () => {
    let t = row([['a', 0, 1], ['b', 5, 5]]);
    t = must(addTransition(t, 'a')).timeline;
    t.duration = 3;
    const r = fitStripsInside(t);
    const last = rowStrips(r.timeline, 'o1').pop()!;
    expect(last.blend).toBeNull();
  });
});
