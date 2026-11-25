import { describe, expect, it } from 'vitest';
import { placeAbsolute, placeBookmark, placeKeys, setTrack } from '@src/ui/edit/timeline/ops';
import { currentScene } from '@src/engine/edit/tracks';
import { clip, doc, key, track } from '../../../_support/CF03';

const tracksOf = (d: ReturnType<typeof doc>) => currentScene(d).tracks;
const idsOf = (d: ReturnType<typeof doc>, trackId: string) => tracksOf(d).find((t) => t.id === trackId)?.elements.map((e) => e.id);

describe('placeAbsolute', () => {
  const base = () => doc([track('v', 'main', 'video', [clip('a', 0, 100), clip('b', 100, 100)]), track('o', 'overlay', 'video', [clip('c', 50, 40)])]);

  it('moves a clip in time and keeps the track sorted', () => {
    const out = placeAbsolute(base(), new Map([['a', { start: 500 }]]));
    expect(idsOf(out, 'v')).toEqual(['b', 'a']);
    expect(tracksOf(out)[0].elements[1].start).toBe(500);
  });

  it('moves a clip to another track', () => {
    const out = placeAbsolute(base(), new Map([['b', { trackId: 'o' }]]));
    expect(idsOf(out, 'v')).toEqual(['a']);
    expect(idsOf(out, 'o')).toEqual(['c', 'b']);
  });

  it('changes the start and the track together', () => {
    const out = placeAbsolute(base(), new Map([['a', { start: 10, trackId: 'o' }]]));
    expect(idsOf(out, 'o')).toEqual(['a', 'c']);
    expect(tracksOf(out)[1].elements[0].start).toBe(10);
  });

  it('applies duration and trims to media clips', () => {
    const out = placeAbsolute(base(), new Map([['a', { duration: 60, trimStart: 5, trimEnd: 7 }]]));
    const a = tracksOf(out)[0].elements.find((e) => e.id === 'a') as unknown as Record<string, number>;
    expect(a.duration).toBe(60);
    expect(a.trimStart).toBe(5);
    expect(a.trimEnd).toBe(7);
  });

  it('ignores trim values on elements that have no trim fields', () => {
    const text = clip('t', 0, 100) as unknown as Record<string, unknown>;
    delete text.trimStart;
    delete text.trimEnd;
    const d = doc([track('x', 'overlay', 'text', [text as never])]);
    const out = placeAbsolute(d, new Map([['t', { trimStart: 9, trimEnd: 9, duration: 30 }]]));
    const el = tracksOf(out)[0].elements[0] as unknown as Record<string, unknown>;
    expect('trimStart' in el).toBe(false);
    expect('trimEnd' in el).toBe(false);
    expect(el.duration).toBe(30);
  });

  it('moves several clips at once', () => {
    const out = placeAbsolute(base(), new Map([['a', { start: 1000 }], ['b', { start: 900 }]]));
    expect(idsOf(out, 'v')).toEqual(['b', 'a']);
  });

  it('does not mutate the input document', () => {
    const d = base();
    const snapshot = JSON.stringify(d);
    placeAbsolute(d, new Map([['a', { start: 77, trackId: 'o' }]]));
    expect(JSON.stringify(d)).toBe(snapshot);
  });

  it('keeps untouched tracks and clips by identity', () => {
    const d = base();
    const out = placeAbsolute(d, new Map([['c', { start: 60 }]]));
    expect(tracksOf(out)[0]).toBe(tracksOf(d)[0]);
  });

  it('leaves the document content unchanged for unknown ids', () => {
    const d = base();
    const out = placeAbsolute(d, new Map([['nope', { start: 5 }]]));
    expect(tracksOf(out)).toEqual(tracksOf(d));
  });

  it('keeps a clip on its home track when the target track does not exist', () => {
    const out = placeAbsolute(base(), new Map([['a', { start: 300, trackId: 'gone' }]]));
    expect(idsOf(out, 'v')).toEqual(['b', 'a']);
    expect(tracksOf(out)[0].elements[1].start).toBe(300);
    expect(idsOf(out, 'o')).toEqual(['c']);
  });

  it('ignores an unknown target track for a clip that does not move', () => {
    const d = base();
    const out = placeAbsolute(d, new Map([['nope', { start: 5, trackId: 'gone' }]]));
    expect(tracksOf(out)).toEqual(tracksOf(d));
  });

  it('puts an empty item map through unchanged', () => {
    const d = base();
    expect(tracksOf(placeAbsolute(d, new Map()))).toEqual(tracksOf(d));
  });
});

describe('setTrack', () => {
  const d = () => doc([track('v', 'main', 'video'), track('o', 'overlay', 'text')]);

  it('patches the flags of one track only', () => {
    const out = setTrack(d(), 'o', { muted: true, hidden: true });
    expect(tracksOf(out)[1]).toMatchObject({ muted: true, hidden: true });
    expect(tracksOf(out)[0]).toMatchObject({ muted: false, hidden: false });
  });

  it('renames a track', () => {
    expect(tracksOf(setTrack(d(), 'v', { name: 'Main reel' }))[0].name).toBe('Main reel');
  });

  it('ignores an unknown track id', () => {
    expect(tracksOf(setTrack(d(), 'zzz', { muted: true }))).toEqual(tracksOf(d()));
  });
});

describe('placeKeys', () => {
  const anim = () => ({ x: { keys: [key('k1', 0, 1), key('k2', 100, 2), key('k3', 200, 3)], pre: 'hold', post: 'hold' } });
  const d = () => doc([track('o', 'overlay', 'video', [clip('a', 0, 500, { anim: anim() }), clip('b', 600, 100, { anim: anim() })])]);
  const keysOf = (out: ReturnType<typeof doc>, el: string) => (tracksOf(out)[0].elements.find((e) => e.id === el) as { anim: Record<string, { keys: { id: string; t: number }[] }> }).anim.x.keys;

  it('retimes the named keys', () => {
    const out = placeKeys(d(), 'a', new Map([['k2', 150]]));
    expect(keysOf(out, 'a').map((k) => [k.id, k.t])).toEqual([['k1', 0], ['k2', 150], ['k3', 200]]);
  });

  it('keeps keys sorted by time after a move', () => {
    const out = placeKeys(d(), 'a', new Map([['k1', 300]]));
    expect(keysOf(out, 'a').map((k) => k.id)).toEqual(['k2', 'k3', 'k1']);
  });

  it('moves several keys together', () => {
    const out = placeKeys(d(), 'a', new Map([['k1', 10], ['k3', 20]]));
    expect(keysOf(out, 'a').map((k) => [k.id, k.t])).toEqual([['k1', 10], ['k3', 20], ['k2', 100]]);
  });

  it('only touches the requested element', () => {
    const out = placeKeys(d(), 'a', new Map([['k2', 150]]));
    expect(keysOf(out, 'b').map((k) => k.t)).toEqual([0, 100, 200]);
  });

  it('ignores key ids that do not belong to the element', () => {
    const out = placeKeys(d(), 'a', new Map([['zz', 5]]));
    expect(keysOf(out, 'a').map((k) => k.t)).toEqual([0, 100, 200]);
  });

  it('does not mutate the input document', () => {
    const input = d();
    const snapshot = JSON.stringify(input);
    placeKeys(input, 'a', new Map([['k1', 300]]));
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('placeBookmark', () => {
  const marks = [
    { id: 'b1', t: 100, note: '', color: '#fff', duration: 0 },
    { id: 'b2', t: 200, note: '', color: '#fff', duration: 0 },
  ];

  it('moves the named bookmark', () => {
    const out = placeBookmark(doc([track('v', 'main', 'video')], marks), 'b2', 999);
    expect(currentScene(out).bookmarks.map((b) => b.t)).toEqual([100, 999]);
  });

  it('keeps the other fields of the bookmark', () => {
    const out = placeBookmark(doc([track('v', 'main', 'video')], marks), 'b1', 5);
    expect(currentScene(out).bookmarks[0]).toEqual({ ...marks[0], t: 5 });
  });

  it('ignores an unknown id', () => {
    const out = placeBookmark(doc([track('v', 'main', 'video')], marks), 'zz', 5);
    expect(currentScene(out).bookmarks).toEqual(marks);
  });
});
