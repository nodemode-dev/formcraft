import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reserveName, setSceneNameSource, slug } from '@src/ui/scene/output/names';

const KEY = 'formcraft.sceneOutputs';

beforeEach(() => {
  localStorage.clear();
  setSceneNameSource(() => null);
});

describe('slug', () => {
  it('lowercases and joins words with single hyphens', () => {
    expect(slug('My Great Scene')).toBe('my-great-scene');
    expect(slug('a   b___c')).toBe('a-b-c');
  });

  it('trims leading and trailing separators', () => {
    expect(slug('  --Hello!!  ')).toBe('hello');
  });

  it('keeps letters and digits from other scripts', () => {
    expect(slug('Cafe 2')).toBe('cafe-2');
    expect(slug('Caf\u00e9 \u30b7\u30fc\u30f3')).toBe('caf\u00e9-\u30b7\u30fc\u30f3');
  });

  it('normalises compatibility forms', () => {
    expect(slug('\uff21\uff22\uff23')).toBe('abc');
  });

  it('truncates to forty characters without a trailing hyphen', () => {
    const out = slug(`${'a'.repeat(39)} bbbb`);
    expect(out).toBe('a'.repeat(39));
    expect(slug('x'.repeat(100))).toHaveLength(40);
  });

  it('returns an empty string for text with no letters or digits', () => {
    expect(slug('')).toBe('');
    expect(slug('!!! ---')).toBe('');
  });
});

describe('reserveName', () => {
  it('names the first output from the scene label', () => {
    setSceneNameSource(() => 'Sunset Beach');
    const r = reserveName('png');
    expect(r.name).toBe('scene-sunset-beach-1.png');
    expect(r.stem).toBe('scene-sunset-beach');
    expect(r.number).toBe(1);
  });

  it('uses the bare stem when there is no label', () => {
    expect(reserveName('mp4').name).toBe('scene-1.mp4');
  });

  it('falls back to the bare stem when the source throws or gives a symbol-only label', () => {
    setSceneNameSource(() => {
      throw new Error('boom');
    });
    expect(reserveName('png').name).toBe('scene-1.png');
    setSceneNameSource(() => '***');
    expect(reserveName('png').name).toBe('scene-1.png');
  });

  it('does not consume a number until committed', () => {
    const a = reserveName('png');
    const b = reserveName('png');
    expect(a.name).toBe(b.name);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('counts up after each commit', () => {
    setSceneNameSource(() => 'Shot');
    reserveName('png').commit();
    const second = reserveName('png');
    expect(second.name).toBe('scene-shot-2.png');
    second.commit();
    expect(reserveName('png').name).toBe('scene-shot-3.png');
  });

  it('counts each extension and each scene label separately', () => {
    setSceneNameSource(() => 'One');
    reserveName('png').commit();
    expect(reserveName('mp4').name).toBe('scene-one-1.mp4');
    setSceneNameSource(() => 'Two');
    expect(reserveName('png').name).toBe('scene-two-1.png');
  });

  it('never lowers a stored counter when an older reservation commits late', () => {
    const early = reserveName('png');
    localStorage.setItem(KEY, JSON.stringify({ 'scene.png': 5 }));
    early.commit();
    expect(reserveName('png').name).toBe('scene-6.png');
  });

  it('ignores stored counters that are not usable numbers', () => {
    localStorage.setItem(KEY, JSON.stringify({ 'scene.png': 'x', 'scene.mp4': -3 }));
    expect(reserveName('png').number).toBe(1);
    expect(reserveName('mp4').number).toBe(1);
  });

  it('floors a fractional stored counter', () => {
    localStorage.setItem(KEY, JSON.stringify({ 'scene.png': 2.9 }));
    expect(reserveName('png').number).toBe(3);
  });

  it('recovers from corrupt stored data', () => {
    localStorage.setItem(KEY, '{not json');
    const r = reserveName('png');
    expect(r.number).toBe(1);
    r.commit();
    expect(reserveName('png').number).toBe(2);
  });

  it('survives storage that refuses writes', () => {
    const r = reserveName('png');
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => r.commit()).not.toThrow();
    spy.mockRestore();
  });
});
