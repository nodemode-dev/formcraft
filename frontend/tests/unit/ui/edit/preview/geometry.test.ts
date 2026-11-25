import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  corners,
  distToSegment,
  geoList,
  geoOf,
  inverse,
  isHittable,
  localPoint,
  patchEl,
  pick,
  setProps,
  unitScale,
  withMask,
  type Geo,
} from '@src/ui/edit/preview/geometry';
import { composeMat, defaultMask, type Mat } from '@src/engine/edit/masks';
import { currentScene } from '@src/engine/edit/tracks';
import { clip, doc, key, SEC, track } from '../../../_support/CF03';

const sticker = (id: string, extra: Record<string, unknown> = {}) =>
  clip(id, 0, SEC, { kind: 'sticker', sticker: 's', width: 200, height: 100, ...extra });

const withTransform = (patch: Record<string, number>) => ({ transform: { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, ...patch } });

describe('isHittable', () => {
  it('accepts visual kinds and refuses audio and effects', () => {
    for (const kind of ['video', 'image', 'text', 'sticker', 'graphic']) expect(isHittable(clip('a', 0, 10, { kind }))).toBe(true);
    for (const kind of ['audio', 'effect']) expect(isHittable(clip('a', 0, 10, { kind }))).toBe(false);
  });
});

describe('geoOf', () => {
  const d = doc([track('o', 'overlay', 'graphic')]);

  it('centres a sticker and uses its own size', () => {
    const g = geoOf(d, sticker('a'), 0, null);
    expect(g?.place.bw).toBe(200);
    expect(g?.place.bh).toBe(100);
    expect(g?.place.m[4]).toBe(960);
    expect(g?.place.m[5]).toBe(540);
  });

  it('applies the element transform offset', () => {
    const g = geoOf(d, sticker('a', withTransform({ x: 100, y: -40 })), 0, null);
    expect(g?.place.m[4]).toBe(1060);
    expect(g?.place.m[5]).toBe(500);
  });

  it('is null outside the clip time range, with the end exclusive', () => {
    const el = sticker('a');
    expect(geoOf(d, el, 0, null)).not.toBeNull();
    expect(geoOf(d, el, SEC - 1, null)).not.toBeNull();
    expect(geoOf(d, el, SEC, null)).toBeNull();
    expect(geoOf(d, el, -1, null)).toBeNull();
  });

  it('is null for a hidden element', () => {
    expect(geoOf(d, sticker('a', { hidden: true }), 0, null)).toBeNull();
  });

  it('is null for audio and effect elements', () => {
    expect(geoOf(d, clip('a', 0, SEC, { kind: 'audio' }), 0, null)).toBeNull();
    expect(geoOf(d, clip('a', 0, SEC, { kind: 'effect' }), 0, null)).toBeNull();
  });

  it('is null for text without a drawing host', () => {
    const text = clip('a', 0, SEC, { kind: 'text', text: { content: 'hi' } });
    expect(geoOf(d, text, 0, null)).toBeNull();
  });

  it('fits a video to the canvas keeping its aspect ratio', () => {
    const g = geoOf(d, clip('a', 0, SEC, { width: 960, height: 540 }), 0, null);
    expect(g?.place.bw).toBe(1920);
    expect(g?.place.bh).toBe(1080);
    const tall = geoOf(d, clip('b', 0, SEC, { width: 1000, height: 2000 }), 0, null);
    expect(tall?.place.bh).toBe(1080);
    expect(tall?.place.bw).toBe(540);
  });

  it('falls back to the canvas size for a video with no dimensions', () => {
    const g = geoOf(d, clip('a', 0, SEC, { width: 0, height: 0 }), 0, null);
    expect(g?.place.bw).toBe(1920);
    expect(g?.place.bh).toBe(1080);
  });

  it('is null for a sticker with a zero size', () => {
    expect(geoOf(d, sticker('a', { width: 0 }), 0, null)).toBeNull();
  });
});

describe('geoList', () => {
  it('draws the main track first and overlay tracks bottom up', () => {
    const d = doc([
      track('o1', 'overlay', 'graphic', [sticker('top')]),
      track('o2', 'overlay', 'graphic', [sticker('mid')]),
      track('v', 'main', 'video', [clip('base', 0, SEC)]),
    ]);
    const list = geoList(d, currentScene(d), 0, null);
    expect(list.map((g) => g.el.id)).toEqual(['base', 'mid', 'top']);
  });

  it('skips hidden tracks, hidden clips and clips not active at the time', () => {
    const hiddenTrack = { ...track('o1', 'overlay', 'graphic', [sticker('a')]), hidden: true };
    const d = doc([
      hiddenTrack,
      track('o2', 'overlay', 'graphic', [sticker('b', { hidden: true }), sticker('c', { start: 2 * SEC }), sticker('d')]),
      track('v', 'main', 'video', []),
    ]);
    expect(geoList(d, currentScene(d), 0, null).map((g) => g.el.id)).toEqual(['d']);
  });

  it('is empty for an empty scene', () => {
    const d = doc([track('v', 'main', 'video')]);
    expect(geoList(d, currentScene(d), 0, null)).toEqual([]);
  });
});

describe('inverse and localPoint', () => {
  it('inverts a transform so a round trip returns the point', () => {
    const m = composeMat(30, -10, 33, 2, 0.5);
    const inv = inverse(m);
    const x = m[0] * 7 + m[2] * 9 + m[4];
    const y = m[1] * 7 + m[3] * 9 + m[5];
    expect(inv[0] * x + inv[2] * y + inv[4]).toBeCloseTo(7, 9);
    expect(inv[1] * x + inv[3] * y + inv[5]).toBeCloseTo(9, 9);
  });

  it('returns the identity for a singular matrix', () => {
    expect(inverse([0, 0, 0, 0, 5, 5])).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('maps a point into the local space of a rotated element', () => {
    const d = doc([]);
    const g = geoOf(d, sticker('a', withTransform({ rotation: 90 })), 0, null) as Geo;
    const local = localPoint(g, { x: 960, y: 550 });
    expect(local.x).toBeCloseTo(10, 9);
    expect(local.y).toBeCloseTo(0, 9);
  });
});

describe('pick', () => {
  const d = doc([]);
  const at = (el: ReturnType<typeof sticker>): Geo => geoOf(d, el, 0, null) as Geo;

  it('hits inside the box and misses outside it', () => {
    const list = [at(sticker('a'))];
    expect(pick(list, { x: 960, y: 540 })?.el.id).toBe('a');
    expect(pick(list, { x: 960 + 99, y: 540 + 49 })?.el.id).toBe('a');
    expect(pick(list, { x: 960 + 101, y: 540 })).toBeNull();
    expect(pick(list, { x: 960, y: 540 + 51 })).toBeNull();
  });

  it('prefers the topmost element, which is the last in the list', () => {
    const list = [at(sticker('under')), at(sticker('over'))];
    expect(pick(list, { x: 960, y: 540 })?.el.id).toBe('over');
  });

  it('falls through to the element below where the top one does not reach', () => {
    const small = sticker('small', { width: 20, height: 20 });
    const list = [at(sticker('big')), at(small)];
    expect(pick(list, { x: 960 + 50, y: 540 })?.el.id).toBe('big');
  });

  it('respects rotation when hit testing', () => {
    const list = [at(sticker('a', withTransform({ rotation: 90 })))];
    expect(pick(list, { x: 960, y: 540 + 99 })?.el.id).toBe('a');
    expect(pick(list, { x: 960 + 99, y: 540 })).toBeNull();
  });

  it('returns null for an empty list', () => {
    expect(pick([], { x: 0, y: 0 })).toBeNull();
  });
});

describe('corners, boundsOf and unitScale', () => {
  it('lists the corners clockwise from the top left', () => {
    const m: Mat = [1, 0, 0, 1, 10, 20];
    expect(corners(m, 4, 2)).toEqual([
      { x: 6, y: 18 },
      { x: 14, y: 18 },
      { x: 14, y: 22 },
      { x: 6, y: 22 },
    ]);
  });

  it('bounds a rotated box by its extreme corners', () => {
    const b = boundsOf(corners(composeMat(0, 0, 90, 1, 1), 4, 2));
    expect(b.l).toBeCloseTo(-2, 9);
    expect(b.r).toBeCloseTo(2, 9);
    expect(b.t).toBeCloseTo(-4, 9);
    expect(b.b).toBeCloseTo(4, 9);
  });

  it('bounds a single point as a zero size box', () => {
    expect(boundsOf([{ x: 3, y: 4 }])).toEqual({ l: 3, t: 4, r: 3, b: 4 });
  });

  it('gives infinite inverted bounds for no points', () => {
    const b = boundsOf([]);
    expect(b.l).toBe(Infinity);
    expect(b.r).toBe(-Infinity);
  });

  it('measures the uniform scale of a matrix regardless of rotation', () => {
    expect(unitScale(composeMat(5, 5, 0, 2, 2))).toBeCloseTo(2, 9);
    expect(unitScale(composeMat(5, 5, 47, 2, 2))).toBeCloseTo(2, 9);
    expect(unitScale(composeMat(0, 0, 0, 4, 1))).toBeCloseTo(2, 9);
  });

  it('falls back to one for a flat matrix', () => {
    expect(unitScale([0, 0, 0, 0, 0, 0])).toBe(1);
  });
});

describe('distToSegment', () => {
  it('measures the perpendicular distance to the middle of a segment', () => {
    const r = distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(r.d).toBeCloseTo(3, 9);
    expect(r.k).toBeCloseTo(0.5, 9);
  });

  it('clamps to the end points', () => {
    const before = distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(before.k).toBe(0);
    expect(before.d).toBeCloseTo(5, 9);
    const after = distToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(after.k).toBe(1);
    expect(after.d).toBeCloseTo(5, 9);
  });

  it('handles a zero length segment', () => {
    const r = distToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 });
    expect(r.k).toBe(0);
    expect(r.d).toBeCloseTo(5, 9);
  });

  it('is zero on the segment itself', () => {
    expect(distToSegment({ x: 2, y: 2 }, { x: 0, y: 0 }, { x: 4, y: 4 }).d).toBeCloseTo(0, 9);
  });
});

describe('document edits', () => {
  const base = () => doc([track('o', 'overlay', 'graphic', [sticker('a'), sticker('b')])]);
  const find = (d: ReturnType<typeof base>, id: string) => currentScene(d).tracks[0].elements.find((e) => e.id === id) as unknown as Record<string, any>;

  it('patchEl changes only the chosen element', () => {
    const out = patchEl(base(), 'a', (e) => ({ ...e, name: 'renamed' }));
    expect(find(out, 'a').name).toBe('renamed');
    expect(find(out, 'b').name).toBe('b');
  });

  it('patchEl returns the same document when the callback changes nothing', () => {
    const d = base();
    expect(patchEl(d, 'a', (e) => e)).toBe(d);
    expect(patchEl(d, 'missing', (e) => ({ ...e, name: 'x' }))).toBe(d);
  });

  it('withMask attaches a mask to the element', () => {
    const mask = defaultMask('ellipse');
    expect(find(withMask(base(), 'a', mask), 'a').mask).toEqual(mask);
    expect(find(withMask(base(), 'a', mask), 'b').mask).toBeNull();
  });

  it('setProps writes plain transform values when not animated', () => {
    const out = setProps(base(), 'a', { x: 25, rotation: 10 }, 0);
    expect(find(out, 'a').transform).toMatchObject({ x: 25, rotation: 10 });
  });

  it('setProps adds a key at the playhead for an animated property', () => {
    const anim = { x: { keys: [key('k1', 0, 0)], pre: 'hold', post: 'hold' } };
    const d = doc([track('o', 'overlay', 'graphic', [sticker('a', { anim, duration: 4 * SEC })])]);
    const out = setProps(d, 'a', { x: 50 }, SEC);
    const keys = find(out, 'a').anim.x.keys as { t: number; v: number }[];
    expect(keys.map((k) => k.t)).toEqual([0, SEC]);
    expect(keys[1].v).toBe(50);
    expect(find(out, 'a').transform.x).toBe(0);
  });

  it('setProps leaves the document alone for an unknown element', () => {
    const d = base();
    expect(setProps(d, 'nope', { x: 5 }, 0)).toBe(d);
  });
});
