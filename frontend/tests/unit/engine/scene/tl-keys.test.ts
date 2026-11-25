import { describe, expect, it } from 'vitest';
import { addKey, autoKey, deleteKey, dropKeys, dropKeysAfter, hasKeys, moveKey, sampleAt, sampleTrack, setKeyEase, trackOf } from '@src/engine/scene/tl-keys';
import { blankTimeline } from '@src/engine/scene/tl-core';
import type { Timeline, Transform } from '@src/engine/scene/types';

const at = (x: number, y = 0, z = 0): Transform => ({ position: [x, y, z], rotation: [0, 0, 0], scale: [1, 1, 1] });

function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error('expected success');
  return r as Extract<T, { ok: true }>;
}

function withKeys(times: number[], id = 'o1'): Timeline {
  let tl = blankTimeline();
  for (const t of times) tl = must(addKey(tl, id, at(t * 10), t, 'linear')).timeline;
  return tl;
}

describe('addKey', () => {
  it('creates a track and inserts the key', () => {
    const r = must(addKey(blankTimeline(), 'o1', at(1), 2));
    expect(r.replaced).toBe(false);
    expect(r.timeline.tracks).toHaveLength(1);
    expect(r.timeline.tracks[0].keys[0]).toMatchObject({ id: r.id, time: 2, ease: [0.42, 0, 0.58, 1] });
  });

  it('does not mutate the input timeline', () => {
    const tl = blankTimeline();
    addKey(tl, 'o1', at(1), 2);
    expect(tl.tracks).toEqual([]);
  });

  it('keeps keys sorted by time', () => {
    const tl = withKeys([5, 1, 3]);
    expect(trackOf(tl, 'o1')?.keys.map((k) => k.time)).toEqual([1, 3, 5]);
  });

  it('clamps the time into the duration', () => {
    const tl = must(addKey(blankTimeline(), 'o1', at(0), -4)).timeline;
    const tl2 = must(addKey(tl, 'o1', at(0), 99)).timeline;
    expect(trackOf(tl2, 'o1')?.keys.map((k) => k.time)).toEqual([0, 10]);
  });

  it('replaces the pose of a key within the merge window and keeps its id and ease', () => {
    const first = must(addKey(blankTimeline(), 'o1', at(1), 2, 'out'));
    const again = must(addKey(first.timeline, 'o1', at(9), 2.0005));
    expect(again.replaced).toBe(true);
    expect(again.id).toBe(first.id);
    const keys = trackOf(again.timeline, 'o1')?.keys ?? [];
    expect(keys).toHaveLength(1);
    expect(keys[0].transform.position[0]).toBe(9);
    expect(keys[0].ease).toEqual([0, 0, 0.58, 1]);
  });

  it('replaces the ease on merge when one is given', () => {
    const first = must(addKey(blankTimeline(), 'o1', at(1), 2));
    const again = must(addKey(first.timeline, 'o1', at(1), 2, 'linear'));
    expect(trackOf(again.timeline, 'o1')?.keys[0].ease).toEqual([0, 0, 1, 1]);
  });

  it('adds a separate key just outside the merge window', () => {
    const first = must(addKey(blankTimeline(), 'o1', at(1), 2));
    const again = must(addKey(first.timeline, 'o1', at(1), 2.002));
    expect(again.replaced).toBe(false);
    expect(trackOf(again.timeline, 'o1')?.keys).toHaveLength(2);
  });

  it('refuses a non finite time', () => {
    for (const t of [NaN, Infinity, -Infinity]) {
      const r = addKey(blankTimeline(), 'o1', at(1), t);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('invalid');
    }
  });

  it('stores a copy of the transform', () => {
    const t = at(1);
    const r = must(addKey(blankTimeline(), 'o1', t, 1));
    t.position[0] = 50;
    expect(trackOf(r.timeline, 'o1')?.keys[0].transform.position[0]).toBe(1);
  });
});

describe('sampling', () => {
  it('returns null for an empty track and unknown object', () => {
    expect(sampleTrack({ objectId: 'x', keys: [] }, 1)).toBeNull();
    expect(sampleAt(blankTimeline(), 'nope', 1)).toBeNull();
  });

  it('holds the first value before the first key and the last value after the last', () => {
    const tl = withKeys([2, 4]);
    expect(sampleAt(tl, 'o1', 0)?.position[0]).toBe(20);
    expect(sampleAt(tl, 'o1', 3.99)?.position[0]).toBeLessThan(40);
    expect(sampleAt(tl, 'o1', 9)?.position[0]).toBe(40);
  });

  it('returns the only key for any time on a single key track', () => {
    const tl = withKeys([3]);
    expect(sampleAt(tl, 'o1', 0)?.position[0]).toBe(30);
    expect(sampleAt(tl, 'o1', 8)?.position[0]).toBe(30);
  });

  it('interpolates linearly between keys with a linear ease', () => {
    const tl = withKeys([2, 4]);
    expect(sampleAt(tl, 'o1', 3)?.position[0]).toBeCloseTo(30, 6);
    expect(sampleAt(tl, 'o1', 2.5)?.position[0]).toBeCloseTo(25, 6);
  });

  it('uses the ease of the key at the start of the segment', () => {
    let tl = withKeys([0, 10]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    tl = must(setKeyEase(tl, 'o1', id, 'in')).timeline;
    expect(sampleAt(tl, 'o1', 5)?.position[0]).toBeLessThan(50);
    tl = must(setKeyEase(tl, 'o1', id, 'out')).timeline;
    expect(sampleAt(tl, 'o1', 5)?.position[0]).toBeGreaterThan(50);
  });

  it('picks the right segment among several keys', () => {
    const tl = withKeys([0, 1, 2, 3]);
    expect(sampleAt(tl, 'o1', 2.5)?.position[0]).toBeCloseTo(25, 6);
    expect(sampleAt(tl, 'o1', 0.5)?.position[0]).toBeCloseTo(5, 6);
  });

  it('returns a copy that does not alias the stored key', () => {
    const tl = withKeys([1]);
    const s = sampleAt(tl, 'o1', 0)!;
    s.position[0] = 999;
    expect(sampleAt(tl, 'o1', 0)?.position[0]).toBe(10);
  });
});

describe('moveKey', () => {
  it('moves a key and snaps it to a frame', () => {
    const tl = withKeys([1, 5]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    const r = must(moveKey(tl, 'o1', id, 2.01));
    expect(r.value).toBeCloseTo(2 / 1 + 0, 1);
    expect(r.value! * 30).toBeCloseTo(Math.round(r.value! * 30), 9);
  });

  it('keeps keys sorted after a move past a neighbour', () => {
    const tl = withKeys([1, 3, 5]);
    const first = trackOf(tl, 'o1')!.keys[0].id;
    const r = must(moveKey(tl, 'o1', first, 4));
    expect(trackOf(r.timeline, 'o1')?.keys.map((k) => k.id)).toEqual([
      trackOf(tl, 'o1')!.keys[1].id,
      first,
      trackOf(tl, 'o1')!.keys[2].id,
    ]);
  });

  it('replaces another key it lands on', () => {
    const tl = withKeys([1, 3]);
    const [a, b] = trackOf(tl, 'o1')!.keys;
    const r = must(moveKey(tl, 'o1', a.id, 3));
    const keys = trackOf(r.timeline, 'o1')!.keys;
    expect(keys).toHaveLength(1);
    expect(keys[0].id).toBe(a.id);
    expect(keys.some((k) => k.id === b.id)).toBe(false);
  });

  it('clamps into the duration', () => {
    const tl = withKeys([1]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    expect(must(moveKey(tl, 'o1', id, 500)).value).toBe(10);
    expect(must(moveKey(tl, 'o1', id, -5)).value).toBe(0);
  });

  it('refuses unknown keys and non finite times', () => {
    const tl = withKeys([1]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    const missing = moveKey(tl, 'o1', 'nope', 2);
    expect(missing.ok === false && missing.code).toBe('missing');
    const bad = moveKey(tl, 'o1', id, NaN);
    expect(bad.ok === false && bad.code).toBe('invalid');
    const noTrack = moveKey(tl, 'other', id, 2);
    expect(noTrack.ok === false && noTrack.code).toBe('missing');
  });
});

describe('deleteKey and prune', () => {
  it('removes the key and drops the track when it becomes empty', () => {
    const tl = withKeys([1]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    const r = must(deleteKey(tl, 'o1', id));
    expect(r.timeline.tracks).toEqual([]);
    expect(hasKeys(r.timeline, 'o1')).toBe(false);
  });

  it('keeps the track while keys remain', () => {
    const tl = withKeys([1, 2]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    expect(trackOf(must(deleteKey(tl, 'o1', id)).timeline, 'o1')?.keys).toHaveLength(1);
  });

  it('reports a missing key', () => {
    const r = deleteKey(withKeys([1]), 'o1', 'ghost');
    expect(r.ok).toBe(false);
  });
});

describe('dropKeysAfter, dropKeys and autoKey', () => {
  it('drops keys later than the end and keeps the boundary key', () => {
    const tl = withKeys([1, 4, 6]);
    expect(trackOf(dropKeysAfter(tl, 4), 'o1')?.keys.map((k) => k.time)).toEqual([1, 4]);
  });

  it('removes tracks that end up empty', () => {
    expect(dropKeysAfter(withKeys([5]), 2).tracks).toEqual([]);
  });

  it('dropKeys removes tracks of the listed objects only', () => {
    let tl = withKeys([1], 'a');
    tl = must(addKey(tl, 'b', at(1), 1)).timeline;
    const out = dropKeys(tl, new Set(['a']));
    expect(out.tracks.map((t) => t.objectId)).toEqual(['b']);
  });

  it('autoKey refuses an object with no keys and writes one when it has keys', () => {
    const empty = autoKey(blankTimeline(), 'o1', at(1), 1);
    expect(empty.ok === false && empty.code).toBe('missing');
    const tl = withKeys([1]);
    const r = must(autoKey(tl, 'o1', at(77), 3));
    expect(trackOf(r.timeline, 'o1')?.keys).toHaveLength(2);
  });
});

describe('setKeyEase', () => {
  it('sets a named ease and a custom ease', () => {
    const tl = withKeys([1]);
    const id = trackOf(tl, 'o1')!.keys[0].id;
    expect(trackOf(must(setKeyEase(tl, 'o1', id, 'in')).timeline, 'o1')?.keys[0].ease).toEqual([0.42, 0, 1, 1]);
    expect(trackOf(must(setKeyEase(tl, 'o1', id, [0.1, 0.2, 0.3, 0.4])).timeline, 'o1')?.keys[0].ease).toEqual([0.1, 0.2, 0.3, 0.4]);
  });

  it('reports a missing key', () => {
    expect(setKeyEase(withKeys([1]), 'o1', 'ghost', 'in').ok).toBe(false);
  });
});
