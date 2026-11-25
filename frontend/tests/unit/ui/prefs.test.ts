import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@src/ui/prefs');

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import('@src/ui/prefs');
}

function store(raw: unknown): void {
  localStorage.setItem('formcraft.prefs', typeof raw === 'string' ? raw : JSON.stringify(raw));
}

beforeEach(() => {
  localStorage.clear();
  document.body.className = '';
  document.documentElement.style.removeProperty('zoom');
  document.documentElement.style.removeProperty('--cv-zoom');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('cleanAddress', () => {
  it('accepts http and https addresses and drops trailing slashes', async () => {
    const { cleanAddress } = await fresh();
    expect(cleanAddress('http://127.0.0.1:8188/')).toBe('http://127.0.0.1:8188');
    expect(cleanAddress('  https://example.test/api//  ')).toBe('https://example.test/api');
  });

  it('returns an empty address for blank text', async () => {
    const { cleanAddress } = await fresh();
    expect(cleanAddress('')).toBe('');
    expect(cleanAddress('   ')).toBe('');
    expect(cleanAddress('///')).toBe('');
  });

  it('refuses other schemes, inner spaces, control characters, overlong text and non strings', async () => {
    const { cleanAddress } = await fresh();
    expect(cleanAddress('ftp://host')).toBeNull();
    expect(cleanAddress('file:///etc/passwd')).toBeNull();
    expect(cleanAddress('javascript:alert(1)')).toBeNull();
    expect(cleanAddress('http://a b')).toBeNull();
    expect(cleanAddress('http://host\u0000x')).toBeNull();
    expect(cleanAddress('http://host/\u007f')).toBeNull();
    expect(cleanAddress(`http://h/${'a'.repeat(200)}`)).toBeNull();
    expect(cleanAddress('not an address')).toBeNull();
    expect(cleanAddress('http://')).toBeNull();
    expect(cleanAddress(42)).toBeNull();
    expect(cleanAddress(null)).toBeNull();
  });
});

describe('loading preferences', () => {
  it('gives the defaults when nothing or garbage is stored', async () => {
    const m = await fresh();
    expect(m.loadPrefs()).toEqual(m.DEFAULT_PREFS);
    store('{broken');
    expect(m.loadPrefs()).toEqual(m.DEFAULT_PREFS);
    store([1, 2]);
    expect(m.loadPrefs()).toEqual(m.DEFAULT_PREFS);
  });

  it('returns a copy that cannot change the defaults', async () => {
    const m = await fresh();
    const p = m.loadPrefs();
    p.uiScale = 2;
    expect(m.DEFAULT_PREFS.uiScale).toBe(1);
  });

  it('keeps valid stored values and replaces wrong types with defaults', async () => {
    const m = await fresh();
    store({ enterToGenerate: true, reduceMotion: 'yes', openAsTabs: false, previewQuality: 'high', comfyuiUrl: 'http://h:1/' });
    const p = m.loadPrefs();
    expect(p.enterToGenerate).toBe(true);
    expect(p.reduceMotion).toBe(m.DEFAULT_PREFS.reduceMotion);
    expect(p.openAsTabs).toBe(false);
    expect(p.previewQuality).toBe('high');
    expect(p.comfyuiUrl).toBe('http://h:1');
  });

  it('snaps the interface scale to the nearest offered step within range', async () => {
    const m = await fresh();
    const cases: Array<[unknown, number]> = [[1.3, 1.25], [1.12, 1.1], [0.1, 0.8], [9, 2], [Number.NaN, 1], ['2', 1]];
    for (const [given, want] of cases) {
      store({ uiScale: given });
      expect(m.loadPrefs().uiScale).toBe(want);
    }
  });

  it('rounds and clamps the image count and the cheatsheet hold', async () => {
    const m = await fresh();
    store({ defaultImageCount: 2.6, cheatsheetHoldSec: 99 });
    expect(m.loadPrefs()).toMatchObject({ defaultImageCount: 3, cheatsheetHoldSec: m.HOLD_RANGE.max });
    store({ defaultImageCount: -4, cheatsheetHoldSec: 0 });
    expect(m.loadPrefs()).toMatchObject({ defaultImageCount: 1, cheatsheetHoldSec: m.HOLD_RANGE.min });
    store({ defaultImageCount: 40 });
    expect(m.loadPrefs().defaultImageCount).toBe(4);
  });

  it('only accepts a light theme for the light slot and a dark theme for the dark slot', async () => {
    const m = await fresh();
    store({ themeLight: 'sand', themeDark: 'midnight' });
    expect(m.loadPrefs()).toMatchObject({ themeLight: 'sand', themeDark: 'midnight' });
    store({ themeLight: 'midnight', themeDark: 'sand' });
    expect(m.loadPrefs()).toMatchObject({ themeLight: m.DEFAULT_PREFS.themeLight, themeDark: m.DEFAULT_PREFS.themeDark });
    store({ themeLight: 'no-such-theme' });
    expect(m.loadPrefs().themeLight).toBe(m.DEFAULT_PREFS.themeLight);
  });

  it('refuses an unsafe engine address and an unknown preview quality', async () => {
    const m = await fresh();
    store({ comfyuiUrl: 'file:///x', previewQuality: 'ultra' });
    const p = m.loadPrefs();
    expect(p.comfyuiUrl).toBe('');
    expect(p.previewQuality).toBe(m.DEFAULT_PREFS.previewQuality);
  });
});

describe('saving preferences', () => {
  it('round trips a cleaned value through storage', async () => {
    const m = await fresh();
    const out = m.updatePrefs({ uiScale: 1.3, enterToGenerate: true });
    expect(out.uiScale).toBe(1.25);
    const again = await fresh();
    expect(again.loadPrefs()).toMatchObject({ uiScale: 1.25, enterToGenerate: true });
  });

  it('tells listeners only when something changed', async () => {
    const m = await fresh();
    const fn = vi.fn();
    const off = m.onPrefs(fn);
    m.updatePrefs({ reduceMotion: true });
    m.updatePrefs({ reduceMotion: true });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0].reduceMotion).toBe(true);
    off();
    m.updatePrefs({ reduceMotion: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('keeps telling other listeners when one throws', async () => {
    const m = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const good = vi.fn();
    m.onPrefs(() => {
      throw new Error('bad');
    });
    m.onPrefs(good);
    m.updatePrefs({ confirmCostly: false });
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('gives listeners a copy they cannot use to change stored values', async () => {
    const m = await fresh();
    m.onPrefs((p) => {
      p.uiScale = 2;
    });
    m.updatePrefs({ matchSystem: false, openAsTabs: false });
    expect(m.loadPrefs().uiScale).toBe(1);
  });

  it('keeps preferences in memory when storage refuses writes', async () => {
    const m = await fresh();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const fn = vi.fn();
    m.onPrefs(fn);
    m.updatePrefs({ enterToGenerate: true });
    expect(m.loadPrefs().enterToGenerate).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('home and clearing', () => {
  it('shows home by default and hides it only after an explicit off', async () => {
    const m = await fresh();
    expect(m.homeAutoShow()).toBe(true);
    m.setHomeAutoShow(false);
    expect(m.homeAutoShow()).toBe(false);
    m.setHomeAutoShow(true);
    expect(m.homeAutoShow()).toBe(true);
  });

  it('clears only this app\'s stored keys and the theme key', async () => {
    const m = await fresh();
    const { STORAGE_KEY } = await import('@src/ui/themes');
    localStorage.setItem('formcraft.a', '1');
    localStorage.setItem(STORAGE_KEY, '{}');
    localStorage.setItem('other.app', 'keep');
    m.updatePrefs({ enterToGenerate: true });
    m.clearStoredPreferences();
    expect(localStorage.getItem('formcraft.a')).toBeNull();
    expect(localStorage.getItem('formcraft.prefs')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('other.app')).toBe('keep');
    expect(m.loadPrefs()).toEqual(m.DEFAULT_PREFS);
  });
});

describe('applying interface preferences', () => {
  it('turns animations off and sets the zoom, then clears the zoom at full size', async () => {
    const m = await fresh();
    const resize = vi.fn();
    window.addEventListener('resize', resize);
    m.applyUiPrefs({ ...m.DEFAULT_PREFS, reduceMotion: true, uiScale: 1.25 });
    expect(document.body.classList.contains('animations-disabled')).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--cv-zoom')).toBe('1.25');
    expect(resize).toHaveBeenCalledTimes(1);
    m.applyUiPrefs({ ...m.DEFAULT_PREFS, reduceMotion: true, uiScale: 1.25 });
    expect(resize).toHaveBeenCalledTimes(1);
    m.applyUiPrefs({ ...m.DEFAULT_PREFS });
    expect(document.body.classList.contains('animations-disabled')).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--cv-zoom')).toBe('');
    expect(resize).toHaveBeenCalledTimes(2);
    window.removeEventListener('resize', resize);
  });
});
