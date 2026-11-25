import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOTS_MAX, blankShot, type Shot } from '@src/ui/tools/storyboard/model';
import { Store } from '@src/ui/tools/storyboard/store';

const shot = (id: string, duration = 2): Shot => ({ id, title: '', dialogue: '', action: '', notes: '', duration, image: null });

function loaded(selected: string | null = null): Store {
  const store = new Store();
  store.load([shot('a', 2), shot('b', 3), shot('c', 1)], selected);
  return store;
}

describe('Store load', () => {
  it('lays out shots and selects the first when nothing is selected', () => {
    const store = loaded();
    expect(store.total).toBe(6);
    expect(store.selectedId).toBe('a');
    expect(store.playhead).toBe(0);
    expect(store.index).toBe(0);
    expect(store.version).toBe(0);
  });

  it('puts the playhead at the start of the selected shot', () => {
    const store = loaded('b');
    expect(store.playhead).toBe(2);
    expect(store.selected?.id).toBe('b');
  });

  it('falls back to the first shot for an unknown selection', () => {
    expect(loaded('nope').selectedId).toBe('a');
  });

  it('has no selection for an empty list', () => {
    const store = new Store();
    store.load([], null);
    expect(store.selectedId).toBeNull();
    expect(store.selected).toBeNull();
    expect(store.index).toBe(-1);
    expect(store.total).toBe(0);
  });

  it('emits reset, select and head in order', () => {
    const store = new Store();
    const seen: string[] = [];
    store.on('reset', () => seen.push('reset'));
    store.on('select', (id) => seen.push(`select:${id}`));
    store.on('head', () => seen.push('head'));
    store.load([shot('a')], null);
    expect(seen).toEqual(['reset', 'select:a', 'head']);
  });

  it('does not mark the document dirty on load', () => {
    const store = new Store();
    const dirty = vi.fn();
    store.on('dirty', dirty);
    store.load([shot('a'), shot('b')], 'b');
    expect(dirty).not.toHaveBeenCalled();
  });
});

describe('Store editing', () => {
  it('adds a blank shot at the end and selects it', () => {
    const store = loaded();
    const dirty = vi.fn();
    store.on('dirty', dirty);
    const added = store.addShot();
    expect(added).not.toBeNull();
    expect(store.shots).toHaveLength(4);
    expect(store.shots[3].id).toBe(added!.id);
    expect(store.selectedId).toBe(added!.id);
    expect(store.playhead).toBe(6);
    expect(store.version).toBeGreaterThan(0);
    expect(dirty).toHaveBeenCalled();
  });

  it('refuses to add past the shot limit', () => {
    const store = new Store();
    store.load(Array.from({ length: SHOTS_MAX }, (_, i) => shot(`s${i}`, 0.5)), null);
    expect(store.hasRoom).toBe(false);
    expect(store.addShot()).toBeNull();
    expect(store.shots).toHaveLength(SHOTS_MAX);
    expect(store.restoreShot(blankShot(), 0)).toBeUndefined();
    expect(store.shots).toHaveLength(SHOTS_MAX);
  });

  it('restores a deleted shot at its old index and selects it', () => {
    const store = loaded('b');
    const gone = store.deleteShot('b')!;
    expect(store.shots.map((s) => s.id)).toEqual(['a', 'c']);
    store.restoreShot(gone.shot, gone.index);
    expect(store.shots.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(store.selectedId).toBe('b');
  });

  it('ignores a restore of a shot that is already present and clamps the index', () => {
    const store = loaded();
    store.restoreShot(shot('a'), 0);
    expect(store.shots).toHaveLength(3);
    store.restoreShot(shot('z'), 99);
    expect(store.shots.map((s) => s.id)).toEqual(['a', 'b', 'c', 'z']);
    store.restoreShot(shot('y'), -5);
    expect(store.shots[0].id).toBe('y');
  });

  it('deletes the active shot and moves to the one that takes its place', () => {
    const store = loaded('b');
    const res = store.deleteShot('b');
    expect(res?.index).toBe(1);
    expect(store.selectedId).toBe('c');
    expect(store.playhead).toBe(2);
    expect(store.total).toBe(3);
  });

  it('moves to the previous shot when the last shot is deleted', () => {
    const store = loaded('c');
    store.deleteShot('c');
    expect(store.selectedId).toBe('b');
    expect(store.playhead).toBe(2);
  });

  it('empties out when the only shot is deleted', () => {
    const store = new Store();
    store.load([shot('a')], null);
    store.deleteShot('a');
    expect(store.selectedId).toBeNull();
    expect(store.playhead).toBe(0);
    expect(store.total).toBe(0);
  });

  it('keeps the playhead on the same moment when a shot before it is deleted', () => {
    const store = loaded('c');
    store.seek(5.5);
    store.deleteShot('a');
    expect(store.selectedId).toBe('c');
    expect(store.playhead).toBe(3.5);
  });

  it('returns null when deleting an unknown shot', () => {
    const store = loaded();
    expect(store.deleteShot('zzz')).toBeNull();
    expect(store.version).toBe(0);
  });

  it('moves a shot and keeps the playhead on the same shot', () => {
    const store = loaded('a');
    store.seek(1);
    store.moveShot(0, 2);
    expect(store.shots.map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(store.selectedId).toBe('a');
    expect(store.playhead).toBe(5);
  });

  it('ignores moves that do nothing', () => {
    const store = loaded();
    store.moveShot(1, 1);
    store.moveShot(-1, 0);
    store.moveShot(3, 0);
    expect(store.shots.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(store.version).toBe(0);
  });

  it('changes text only when it differs', () => {
    const store = loaded();
    const events: string[] = [];
    store.on('shots', (kind, id) => events.push(`${kind}:${id}`));
    store.setText('a', 'title', 'Hello');
    store.setText('a', 'title', 'Hello');
    store.setText('missing', 'notes', 'x');
    expect(events).toEqual(['text:a']);
    expect(store.shots[0].title).toBe('Hello');
    expect(store.version).toBe(1);
  });

  it('clamps and rounds a duration and relays out following shots', () => {
    const store = loaded();
    store.setDuration('a', 4.26);
    expect(store.shots[0].duration).toBe(4.3);
    expect(store.slotOf('b')?.start).toBe(4.3);
    store.setDuration('a', 0);
    expect(store.shots[0].duration).toBe(0.5);
    store.setDuration('a', 100000);
    expect(store.shots[0].duration).toBe(600);
  });

  it('does nothing when the clamped duration is unchanged', () => {
    const store = loaded();
    store.setDuration('a', 2.01);
    store.setDuration('missing', 4);
    expect(store.version).toBe(0);
  });

  it('keeps the playhead at the same offset into its shot when durations change', () => {
    const store = loaded('b');
    store.seek(3);
    store.setDuration('a', 5);
    expect(store.selectedId).toBe('b');
    expect(store.playhead).toBe(6);
  });

  it('sets and clears an image and emits an image change', () => {
    const store = loaded();
    const kinds: string[] = [];
    store.on('shots', (kind) => kinds.push(kind));
    store.setImage('a', 'm1');
    store.setImage('a', 'm1');
    store.setImage('a', null);
    expect(kinds).toEqual(['image', 'image']);
    expect(store.shots[0].image).toBeNull();
    expect(store.version).toBe(2);
  });
});

describe('Store navigation', () => {
  it('selects a shot by moving the playhead to its start', () => {
    const store = loaded();
    store.select('c');
    expect(store.playhead).toBe(5);
    expect(store.selectedId).toBe('c');
    store.select('missing');
    expect(store.selectedId).toBe('c');
  });

  it('clamps a seek into the timeline', () => {
    const store = loaded();
    store.seek(-4);
    expect(store.playhead).toBe(0);
    store.seek(99);
    expect(store.playhead).toBe(6);
    expect(store.selectedId).toBe('c');
  });

  it('steps to the previous and next shot starts', () => {
    const store = loaded();
    store.seek(2.5);
    store.next();
    expect(store.playhead).toBe(5);
    store.next();
    expect(store.playhead).toBe(5);
    store.seek(5.5);
    store.previous();
    expect(store.playhead).toBe(5);
    store.previous();
    expect(store.playhead).toBe(2);
    store.toStart();
    expect(store.playhead).toBe(0);
    store.toEnd();
    expect(store.playhead).toBe(6);
  });

  it('marks the document dirty when a seek changes the selection while paused', () => {
    const store = loaded();
    const dirty = vi.fn();
    store.on('dirty', dirty);
    store.seek(0.5);
    expect(dirty).not.toHaveBeenCalled();
    store.seek(3);
    expect(dirty).toHaveBeenCalledTimes(1);
    expect(store.version).toBe(1);
  });

  it('emits head only when the playhead moved', () => {
    const store = loaded();
    const head = vi.fn();
    store.on('head', head);
    store.seek(1);
    store.seek(1);
    expect(head).toHaveBeenCalledTimes(1);
  });
});

describe('Store playback', () => {
  let now = 0;
  let frames: Array<() => void> = [];

  beforeEach(() => {
    now = 0;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
      frames.push(fn);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const step = (ms: number): void => {
    now += ms;
    const run = frames;
    frames = [];
    run.forEach((f) => f());
  };

  it('does not play an empty storyboard', () => {
    const store = new Store();
    store.load([], null);
    store.play();
    expect(store.playing).toBe(false);
  });

  it('advances the playhead with elapsed time and switches shots', () => {
    const store = loaded();
    const plays: boolean[] = [];
    store.on('play', (p) => plays.push(p));
    store.play();
    expect(store.playing).toBe(true);
    step(1000);
    expect(store.playhead).toBe(1);
    step(1500);
    expect(store.playhead).toBe(2.5);
    expect(store.selectedId).toBe('b');
    expect(plays).toEqual([true]);
  });

  it('stops at the end and reports not playing', () => {
    const store = loaded();
    const plays: boolean[] = [];
    store.on('play', (p) => plays.push(p));
    store.play();
    step(10000);
    expect(store.playing).toBe(false);
    expect(store.playhead).toBe(6);
    expect(plays).toEqual([true, false]);
  });

  it('restarts from zero when played at the end', () => {
    const store = loaded();
    store.toEnd();
    store.play();
    expect(store.playhead).toBe(0);
    expect(store.playing).toBe(true);
  });

  it('pauses and keeps the playhead, and toggle flips the state', () => {
    const store = loaded();
    store.play();
    step(2500);
    store.pause();
    expect(store.playing).toBe(false);
    expect(store.playhead).toBe(2.5);
    step(1000);
    expect(store.playhead).toBe(2.5);
    store.toggle();
    expect(store.playing).toBe(true);
    store.toggle();
    expect(store.playing).toBe(false);
  });

  it('marks the document dirty once on pause when playback changed the selection', () => {
    const store = loaded();
    const dirty = vi.fn();
    store.on('dirty', dirty);
    store.play();
    step(2500);
    expect(dirty).not.toHaveBeenCalled();
    store.pause();
    expect(dirty).toHaveBeenCalledTimes(1);
    expect(store.version).toBe(1);
  });

  it('keeps the timing base when seeking during playback', () => {
    const store = loaded();
    store.play();
    step(500);
    store.seek(4);
    step(500);
    expect(store.playhead).toBe(4.5);
  });

  it('stops playing when a new document is loaded', () => {
    const store = loaded();
    store.play();
    store.load([shot('x')], null);
    expect(store.playing).toBe(false);
  });
});
