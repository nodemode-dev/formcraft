import { describe, expect, it } from 'vitest';
import {
  addKey, addStrip, blankTimeline, clamp, clampDuration, cleanTransform, cloneTimeline, fail, frameLength, frameOf, frameTime,
  parseTimeline, sameTimeline, setDuration, timeOfFrame, totalFrames, trackOf,
} from '@src/engine/scene/timeline';
import { ID_PATTERN, newId, validId } from '@src/engine/scene/ids';
import type { Timeline } from '@src/engine/scene/types';

const live = new Set(['o1', 'o2']);
const key = (time: number, extra: Record<string, unknown> = {}) => ({ id: `k${time}`, time, transform: {}, ease: 'linear', ...extra });

function parse(raw: unknown): { tl: Timeline; issues: string[] } {
  const issues: string[] = [];
  return { tl: parseTimeline(raw, live, issues), issues };
}

describe('timeline frame helpers', () => {
  const tl = blankTimeline();

  it('starts blank at ten seconds and thirty frames per second', () => {
    expect(tl).toEqual({ duration: 10, fps: 30, tracks: [], strips: [] });
  });

  it('converts between seconds and frames', () => {
    expect(frameOf(tl, 1)).toBe(30);
    expect(timeOfFrame(tl, 15)).toBe(0.5);
    expect(totalFrames(tl)).toBe(300);
    expect(frameLength(tl)).toBeCloseTo(1 / 30, 12);
  });

  it('snaps a time to the nearest frame', () => {
    expect(frameTime(tl, 0.51)).toBeCloseTo(15 / 30, 12);
    expect(frameTime(tl, 0.52)).toBeCloseTo(16 / 30, 12);
  });

  it('falls back to thirty frames per second when fps is zero', () => {
    const odd = { ...tl, fps: 0 };
    expect(frameOf(odd, 1)).toBe(30);
    expect(totalFrames(odd)).toBe(300);
  });

  it('clamps numbers', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  it('clamps durations to one to sixty seconds and rounds to milliseconds', () => {
    expect(clampDuration(0)).toBe(1);
    expect(clampDuration(1000)).toBe(60);
    expect(clampDuration(2.00049)).toBe(2);
    expect(clampDuration(NaN)).toBe(10);
    expect(clampDuration(Infinity)).toBe(10);
  });

  it('builds a refusal with a reason', () => {
    const f = fail('no-room');
    expect(f.ok).toBe(false);
    expect(f.code).toBe('no-room');
    expect(f.reason.length).toBeGreaterThan(0);
    expect(fail('invalid').reason).not.toBe(fail('missing').reason);
  });

  it('clones deeply and compares by content', () => {
    let t = blankTimeline();
    const k = addKey(t, 'o1', { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] }, 1);
    if (!k.ok) throw new Error('x');
    t = k.timeline;
    const s = addStrip(t, 'o1', { kit: 'walk' }, 'W');
    if (!s.ok) throw new Error('x');
    t = s.timeline;
    const copy = cloneTimeline(t);
    expect(sameTimeline(t, copy)).toBe(true);
    copy.tracks[0].keys[0].transform.position[0] = 99;
    copy.strips[0].source = { kit: 'other' };
    expect(t.tracks[0].keys[0].transform.position[0]).toBe(1);
    expect(t.strips[0].source).toEqual({ kit: 'walk' });
    expect(sameTimeline(t, copy)).toBe(false);
  });
});

describe('ids', () => {
  it('accepts safe identifiers and rejects the rest', () => {
    expect(validId('abc-123_x.y:z')).toBe(true);
    expect(validId('')).toBe(false);
    expect(validId('a b')).toBe(false);
    expect(validId('../x')).toBe(false);
    expect(validId('a'.repeat(81))).toBe(false);
    expect(validId('a'.repeat(80))).toBe(true);
    expect(validId(5)).toBe(false);
    expect(validId(null)).toBe(false);
    expect(ID_PATTERN.test('x/y')).toBe(false);
  });

  it('generates distinct valid ids', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = newId();
      expect(validId(id)).toBe(true);
      seen.add(id);
    }
    expect(seen.size).toBe(200);
  });
});

describe('cleanTransform', () => {
  it('returns the neutral transform for junk input', () => {
    const neutral = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    expect(cleanTransform(null)).toEqual(neutral);
    expect(cleanTransform('x')).toEqual(neutral);
    expect(cleanTransform([1, 2, 3])).toEqual(neutral);
    expect(cleanTransform({ position: [1, 2], scale: 'big' })).toEqual(neutral);
  });

  it('keeps good values and replaces bad components individually', () => {
    const t = cleanTransform({ position: [1, 'x', 3], rotation: [NaN, 2, Infinity], scale: [2, 2, 2] });
    expect(t.position).toEqual([1, 0, 3]);
    expect(t.rotation).toEqual([0, 2, 0]);
    expect(t.scale).toEqual([2, 2, 2]);
  });

  it('clamps huge values', () => {
    const t = cleanTransform({ position: [1e9, -1e9, 0], rotation: [1e9, 0, 0], scale: [1e9, 1, 1] });
    expect(t.position).toEqual([1e6, -1e6, 0]);
    expect(t.rotation[0]).toBe(1e4);
    expect(t.scale[0]).toBe(1e6);
  });

  it('keeps scale away from zero while preserving its sign', () => {
    const t = cleanTransform({ scale: [0, -0.00001, 0.00005] });
    expect(t.scale).toEqual([1e-4, -1e-4, 1e-4]);
  });
});

describe('parseTimeline', () => {
  it('gives a blank timeline without issues for empty input', () => {
    for (const raw of [null, undefined, '']) {
      const { tl, issues } = parse(raw);
      expect(tl).toEqual(blankTimeline());
      expect(issues).toEqual([]);
    }
  });

  it('resets and reports a non object', () => {
    for (const raw of [5, 'x', [1], true]) {
      const { tl, issues } = parse(raw);
      expect(tl).toEqual(blankTimeline());
      expect(issues).toHaveLength(1);
    }
  });

  it('clamps duration and validates fps', () => {
    expect(parse({ duration: 500 }).tl.duration).toBe(60);
    expect(parse({ duration: 0.2 }).tl.duration).toBe(1);
    expect(parse({ duration: 'x' }).tl.duration).toBe(10);
    expect(parse({ fps: 24 }).tl.fps).toBe(24);
    for (const fps of [0, 121, 29.5, -1, '30', null]) expect(parse({ fps }).tl.fps).toBe(30);
  });

  it('skips tracks for unknown objects and duplicates', () => {
    const { tl, issues } = parse({
      tracks: [
        { objectId: 'ghost', keys: [key(1)] },
        { objectId: 'o1', keys: [key(1)] },
        { objectId: 'o1', keys: [key(2)] },
        'junk',
      ],
    });
    expect(tl.tracks.map((t) => t.objectId)).toEqual(['o1']);
    expect(trackOf(tl, 'o1')!.keys).toHaveLength(1);
    expect(issues.length).toBe(3);
  });

  it('sorts keys, clamps their time and merges keys that coincide', () => {
    const { tl } = parse({ tracks: [{ objectId: 'o1', keys: [key(5), key(-3, { id: 'neg' }), key(5.0005, { id: 'dup' }), key(900, { id: 'far' })] }] });
    const times = trackOf(tl, 'o1')!.keys.map((k) => k.time);
    expect(times).toEqual([0, 5, 60]);
  });

  it('drops keys with non numeric times and tracks left with no keys', () => {
    const { tl } = parse({ tracks: [{ objectId: 'o1', keys: [{ time: 'x' }, { time: NaN }, null] }, { objectId: 'o2', keys: [key(1)] }] });
    expect(tl.tracks.map((t) => t.objectId)).toEqual(['o2']);
  });

  it('replaces invalid and duplicate key ids with fresh valid ones', () => {
    const { tl } = parse({ tracks: [{ objectId: 'o1', keys: [key(1, { id: 'a b' }), key(2, { id: 'same' }), key(3, { id: 'same' })] }, { objectId: 'o2', keys: [key(1, { id: 'same' })] }] });
    const ids = tl.tracks.flatMap((t) => t.keys.map((k) => k.id));
    expect(new Set(ids).size).toBe(4);
    expect(ids.every(validId)).toBe(true);
    expect(ids).toContain('same');
  });

  it('normalises key eases and transforms', () => {
    const { tl } = parse({ tracks: [{ objectId: 'o1', keys: [{ id: 'k', time: 1, ease: [5, 5, 5, 5], transform: { scale: [0, 1, 1] } }] }] });
    const k = trackOf(tl, 'o1')!.keys[0];
    expect(k.ease).toEqual([1, 1, 1, 1]);
    expect(k.transform.scale[0]).toBe(1e-4);
  });

  it('keeps well formed strips and fills defaults', () => {
    const { tl, issues } = parse({ strips: [{ id: 's1', objectId: 'o1', source: { kit: 'walk' }, start: 1, length: 2 }] });
    expect(issues).toEqual([]);
    expect(tl.strips[0]).toMatchObject({ id: 's1', name: '', start: 1, length: 2, loop: true, fitted: false, blend: null, source: { kit: 'walk' } });
  });

  it('skips strips for unknown objects and without a usable source', () => {
    const { tl, issues } = parse({
      strips: [
        { id: 'a', objectId: 'ghost', source: { kit: 'x' } },
        { id: 'b', objectId: 'o1', source: {} },
        { id: 'c', objectId: 'o1', source: { kit: '' } },
        { id: 'd', objectId: 'o1', source: { kit: 'k'.repeat(201) } },
        { id: 'e', objectId: 'o1', source: { embedded: -1 } },
        { id: 'f', objectId: 'o1', source: { embedded: 1.5 } },
        { id: 'g', objectId: 'o1', source: { embedded: 1000 } },
      ],
    });
    expect(tl.strips).toEqual([]);
    expect(issues).toHaveLength(7);
  });

  it('accepts media and embedded sources and validates the clip index', () => {
    const { tl } = parse({
      strips: [
        { id: 'a', objectId: 'o1', start: 0, length: 1, source: { $media: 'm1', clip: 2 } },
        { id: 'b', objectId: 'o1', start: 1, length: 1, source: { $media: 'm1', clip: -1 } },
        { id: 'c', objectId: 'o1', start: 2, length: 1, source: { embedded: 3 } },
      ],
    });
    expect(tl.strips.map((s) => s.source)).toEqual([{ $media: 'm1', clip: 2 }, { $media: 'm1' }, { embedded: 3 }]);
  });

  it('drops a strip that overlaps an earlier one on the same row but not on another row', () => {
    const { tl, issues } = parse({
      strips: [
        { id: 'a', objectId: 'o1', start: 0, length: 2, source: { kit: 'x' } },
        { id: 'b', objectId: 'o1', start: 1, length: 2, source: { kit: 'x' } },
        { id: 'c', objectId: 'o2', start: 1, length: 2, source: { kit: 'x' } },
      ],
    });
    expect(tl.strips.map((s) => s.id).sort()).toEqual(['a', 'c']);
    expect(issues).toContain('timeline: overlapping clip dropped');
  });

  it('allows strips that touch end to start', () => {
    const { tl } = parse({
      strips: [
        { id: 'a', objectId: 'o1', start: 0, length: 2, source: { kit: 'x' } },
        { id: 'b', objectId: 'o1', start: 2, length: 2, source: { kit: 'x' } },
      ],
    });
    expect(tl.strips).toHaveLength(2);
  });

  it('truncates long names and regenerates duplicate strip ids', () => {
    const { tl } = parse({
      strips: [
        { id: 'a', objectId: 'o1', start: 0, length: 1, name: 'n'.repeat(500), source: { kit: 'x' } },
        { id: 'a', objectId: 'o1', start: 2, length: 1, source: { kit: 'x' } },
      ],
    });
    expect(tl.strips[0].name).toHaveLength(120);
    expect(tl.strips[0].id).not.toBe(tl.strips[1].id);
  });

  it('pulls strips back inside the duration and reports ones that cannot fit', () => {
    const { tl, issues } = parse({
      duration: 5,
      strips: [
        { id: 'a', objectId: 'o1', start: 0, length: 5, source: { kit: 'x' } },
        { id: 'b', objectId: 'o1', start: 5, length: 5, source: { kit: 'x' } },
      ],
    });
    expect(tl.strips.map((s) => s.id)).toEqual(['b']);
    expect(tl.strips[0].start).toBe(0);
    expect(tl.strips[0].length).toBe(5);
    expect(issues).toContain('timeline: clips outside the duration dropped');
  });

  it('survives a round trip through JSON unchanged', () => {
    const first = parse({
      duration: 8,
      tracks: [{ objectId: 'o1', keys: [key(1), key(3)] }],
      strips: [{ id: 's', objectId: 'o2', start: 1, length: 2, source: { kit: 'x' }, blend: 'out' }],
    }).tl;
    const again = parse(JSON.parse(JSON.stringify(first))).tl;
    expect(sameTimeline(first, again)).toBe(true);
  });
});

describe('setDuration', () => {
  function sample(): Timeline {
    let t = blankTimeline();
    for (const time of [1, 5, 9]) {
      const r = addKey(t, 'o1', { position: [time, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, time);
      if (!r.ok) throw new Error('x');
      t = r.timeline;
    }
    const s = addStrip(t, 'o1', { kit: 'x' }, 'S', { start: 6, length: 3 });
    if (!s.ok) throw new Error('x');
    return s.timeline;
  }

  it('rejects a non finite value', () => {
    const r = setDuration(sample(), NaN);
    expect(r.ok === false && r.code).toBe('invalid');
  });

  it('clamps the requested duration', () => {
    const r = setDuration(sample(), 500);
    expect(r.ok && r.value).toBe(60);
    const r2 = setDuration(sample(), 0);
    expect(r2.ok && r2.value).toBe(1);
  });

  it('removes keys beyond the new end and keeps the rest', () => {
    const r = setDuration(sample(), 6);
    if (!r.ok) throw new Error('x');
    expect(trackOf(r.timeline, 'o1')!.keys.map((k) => k.time)).toEqual([1, 5]);
  });

  it('pulls strips inside the shorter duration', () => {
    const r = setDuration(sample(), 5);
    if (!r.ok) throw new Error('x');
    const s = r.timeline.strips[0];
    expect(s.start + s.length).toBeLessThanOrEqual(5 + 1e-9);
    expect(s.length).toBe(3);
  });

  it('does not change the original timeline', () => {
    const t = sample();
    setDuration(t, 2);
    expect(t.duration).toBe(10);
    expect(trackOf(t, 'o1')!.keys).toHaveLength(3);
  });
});
