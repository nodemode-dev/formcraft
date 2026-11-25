import { beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@src/ui/feed/prefs');

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import('@src/ui/feed/prefs');
}

beforeEach(() => {
  localStorage.clear();
});

describe('feed view and autoplay', () => {
  it('starts in grid with autoplay on when nothing is stored', async () => {
    const m = await fresh();
    expect(m.feedPrefs).toEqual({ view: 'grid', autoplay: true });
  });

  it('reads a stored list view and autoplay off', async () => {
    localStorage.setItem('formcraft.feedView', 'list');
    localStorage.setItem('formcraft.feedAutoplay', '0');
    const m = await fresh();
    expect(m.feedPrefs).toEqual({ view: 'list', autoplay: false });
  });

  it('treats an unknown stored view as grid', async () => {
    localStorage.setItem('formcraft.feedView', 'mosaic');
    const m = await fresh();
    expect(m.feedPrefs.view).toBe('grid');
  });

  it('stores a new view and announces it once', async () => {
    const m = await fresh();
    const fn = vi.fn();
    m.onFeedPrefs(fn);
    m.setFeedView('list');
    m.setFeedView('list');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('formcraft.feedView')).toBe('list');
    const again = await fresh();
    expect(again.feedPrefs.view).toBe('list');
  });

  it('stores autoplay as one or zero and stops announcing after unsubscribe', async () => {
    const m = await fresh();
    const fn = vi.fn();
    const off = m.onFeedPrefs(fn);
    m.setFeedAutoplay(false);
    expect(localStorage.getItem('formcraft.feedAutoplay')).toBe('0');
    off();
    m.setFeedAutoplay(true);
    expect(localStorage.getItem('formcraft.feedAutoplay')).toBe('1');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(m.feedPrefs.autoplay).toBe(true);
  });

  it('keeps working in memory when storage refuses writes', async () => {
    const m = await fresh();
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const fn = vi.fn();
    m.onFeedPrefs(fn);
    expect(() => m.setFeedView('list')).not.toThrow();
    expect(m.feedPrefs.view).toBe('list');
    expect(fn).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('last viewed item per page', () => {
  it('remembers an id per page independently', async () => {
    const m = await fresh();
    m.rememberViewed('library', 'a');
    m.rememberViewed('outputs', 'b');
    m.rememberViewed('library', 'c');
    expect(m.lastViewed('library')).toBe('c');
    expect(m.lastViewed('outputs')).toBe('b');
    expect(m.lastViewed('recent')).toBe('');
  });

  it('returns nothing for broken or non string stored values', async () => {
    const m = await fresh();
    localStorage.setItem('formcraft.feedViewed', '{not json');
    expect(m.lastViewed('library')).toBe('');
    localStorage.setItem('formcraft.feedViewed', 'null');
    expect(m.lastViewed('library')).toBe('');
    localStorage.setItem('formcraft.feedViewed', JSON.stringify({ library: 7 }));
    expect(m.lastViewed('library')).toBe('');
  });

  it('recovers from a broken stored map when remembering', async () => {
    const m = await fresh();
    localStorage.setItem('formcraft.feedViewed', '{not json');
    m.rememberViewed('library', 'x');
    expect(m.lastViewed('library')).toBe('x');
    localStorage.setItem('formcraft.feedViewed', '"text"');
    m.rememberViewed('outputs', 'y');
    expect(m.lastViewed('outputs')).toBe('y');
  });

  it('replaces a stored array with a fresh map when remembering', async () => {
    const m = await fresh();
    localStorage.setItem('formcraft.feedViewed', JSON.stringify(['a', 'b']));
    m.rememberViewed('library', 'z');
    expect(m.lastViewed('library')).toBe('z');
    expect(JSON.parse(localStorage.getItem('formcraft.feedViewed') as string)).toEqual({ library: 'z' });
  });
});
