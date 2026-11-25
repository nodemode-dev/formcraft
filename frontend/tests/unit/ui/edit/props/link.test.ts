import { describe, expect, it } from 'vitest';
import { applyParam, insideClip, keyAt, keyValueOf, localTick, mapElement, sceneOf } from '@src/ui/edit/props/link';
import { hexToLinear } from '@src/engine/edit/paths';
import { clip, doc, key, SEC, track } from '../../../_support/CF03';

const withAnim = (keys: ReturnType<typeof key>[]) => ({ x: { keys, pre: 'hold' as const, post: 'hold' as const } });

describe('sceneOf', () => {
  it('returns the current scene', () => {
    const d = doc([track('v', 'main', 'video')]);
    expect(sceneOf(d)?.id).toBe('s1');
  });

  it('returns undefined when the current scene id is unknown', () => {
    expect(sceneOf({ ...doc([]), currentScene: 'gone' })).toBeUndefined();
  });
});

describe('mapElement', () => {
  const d = () => doc([track('v', 'main', 'video', [clip('a', 0, 100), clip('b', 100, 100)])]);

  it('replaces only the matching element', () => {
    const out = mapElement(d(), 'b', (e) => ({ ...e, name: 'new' }));
    const els = out.scenes[0].tracks[0].elements;
    expect(els.map((e) => e.name)).toEqual(['a', 'new']);
  });

  it('keeps unrelated tracks and elements by identity', () => {
    const input = doc([track('v', 'main', 'video', [clip('a', 0, 100)]), track('o', 'overlay', 'video', [clip('b', 0, 100)])]);
    const out = mapElement(input, 'b', (e) => ({ ...e, name: 'x' }));
    expect(out.scenes[0].tracks[0]).toBe(input.scenes[0].tracks[0]);
    expect(out.scenes[0].tracks[0].elements[0]).toBe(input.scenes[0].tracks[0].elements[0]);
  });

  it('returns the same document when the callback returns the same element', () => {
    const input = d();
    expect(mapElement(input, 'a', (e) => e)).toBe(input);
  });

  it('returns the same document for an unknown id', () => {
    const input = d();
    let called = false;
    const out = mapElement(input, 'zz', (e) => {
      called = true;
      return e;
    });
    expect(out).toBe(input);
    expect(called).toBe(false);
  });

  it('does not touch other scenes', () => {
    const input = d();
    const other = { ...input.scenes[0], id: 's2', main: false, tracks: [track('v2', 'main', 'video', [clip('a', 0, 100)])] };
    const multi = { ...input, scenes: [input.scenes[0], other] };
    const out = mapElement(multi, 'a', (e) => ({ ...e, name: 'changed' }));
    expect(out.scenes[0].tracks[0].elements[0].name).toBe('changed');
    expect(out.scenes[1]).toBe(other);
  });
});

describe('localTick', () => {
  const el = clip('a', 1000, 500);

  it('is the offset from the clip start', () => {
    expect(localTick(el, 1200)).toBe(200);
  });

  it('clamps to the clip range', () => {
    expect(localTick(el, 0)).toBe(0);
    expect(localTick(el, 99999)).toBe(500);
  });
});

describe('insideClip', () => {
  const el = clip('a', 1000, 500);

  it('includes both ends of the clip', () => {
    expect(insideClip(el, 1000)).toBe(true);
    expect(insideClip(el, 1500)).toBe(true);
  });

  it('excludes times outside', () => {
    expect(insideClip(el, 999)).toBe(false);
    expect(insideClip(el, 1501)).toBe(false);
  });
});

describe('keyAt', () => {
  const fps = { num: 30, den: 1 };
  const el = clip('a', 1000, 10 * SEC, { anim: withAnim([key('k1', 0, 1), key('k2', 40000, 2), key('k3', 80000, 3)]) });

  it('finds a key at the playhead', () => {
    expect(keyAt(el, 'x', 1000 + 40000, fps)?.id).toBe('k2');
  });

  it('allows a tolerance of half a frame', () => {
    expect(keyAt(el, 'x', 1000 + 40000 + 2000, fps)?.id).toBe('k2');
    expect(keyAt(el, 'x', 1000 + 40000 - 2000, fps)?.id).toBe('k2');
  });

  it('finds nothing beyond the tolerance', () => {
    expect(keyAt(el, 'x', 1000 + 40000 + 2001, fps)).toBeNull();
    expect(keyAt(el, 'x', 1000 + 60000, fps)).toBeNull();
  });

  it('returns null for a property without a curve', () => {
    expect(keyAt(el, 'y', 1000, fps)).toBeNull();
  });

  it('keeps at least one tick of tolerance at very high frame rates', () => {
    expect(keyAt(el, 'x', 1000, { num: 240000, den: 1 })?.id).toBe('k1');
    expect(keyAt(el, 'x', 1002, { num: 240000, den: 1 })).toBeNull();
  });
});

describe('keyValueOf', () => {
  it('passes numbers through', () => {
    expect(keyValueOf(-4.5)).toBe(-4.5);
    expect(keyValueOf(0)).toBe(0);
  });

  it('converts a hex colour to linear rgba', () => {
    expect(keyValueOf('#ff0000')).toEqual(hexToLinear('#ff0000'));
    const v = keyValueOf('#ffffff') as number[];
    expect(v[0]).toBeCloseTo(1, 9);
    expect(v[3]).toBe(1);
  });

  it('returns null for text that is not a colour', () => {
    expect(keyValueOf('red')).toBeNull();
    expect(keyValueOf('')).toBeNull();
    expect(keyValueOf('#12')).toBeNull();
  });
});

describe('applyParam', () => {
  const d = () => doc([track('o', 'overlay', 'video', [clip('a', 0, 5 * SEC)])]);
  const el = (out: ReturnType<typeof d>) => out.scenes[0].tracks[0].elements[0];

  it('writes a numeric value to the base transform', () => {
    expect(el(applyParam(d(), 'a', 'x', 42, 0)).transform.x).toBe(42);
  });

  it('writes a colour string to a colour property', () => {
    const input = doc([track('o', 'overlay', 'text', [clip('t', 0, SEC, { kind: 'text', text: { color: '#000000' } })])]);
    const out = applyParam(input, 't', 'text.color', '#ff0000', 0);
    expect((out.scenes[0].tracks[0].elements[0] as unknown as { text: { color: string } }).text.color).toBe('#ff0000');
  });

  it('returns the same document for an invalid colour string', () => {
    const input = d();
    expect(applyParam(input, 'a', 'x', 'not-a-colour', 0)).toBe(input);
  });

  it('adds a key at the playhead when the property is animated', () => {
    const input = doc([track('o', 'overlay', 'video', [clip('a', 0, 5 * SEC, { anim: withAnim([key('k1', 0, 0)]) })])]);
    const out = applyParam(input, 'a', 'x', 9, SEC);
    const keys = out.scenes[0].tracks[0].elements[0].anim.x.keys;
    expect(keys.map((k) => k.t)).toEqual([0, SEC]);
    expect(keys[1].v).toBe(9);
  });

  it('returns the same document for an unknown element', () => {
    const input = d();
    expect(applyParam(input, 'zz', 'x', 1, 0)).toBe(input);
  });
});
