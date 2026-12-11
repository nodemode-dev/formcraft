import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APPEARANCE,
  DEFAULT_ACCENT,
  DEFAULT_INTENSITY,
  DEFAULT_THEME,
  MENU_THEMES,
  STORAGE_KEY,
  THEMES,
  applyTheme,
  isLightTheme,
  onThemeChange,
  readChoice,
  saveChoice,
  setAccent,
  setIntensity,
  setTheme,
  themeSwatchesHtml,
} from '@src/ui/themes';

const style = (name: string): string => document.documentElement.style.getPropertyValue(name);

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('style');
  document.documentElement.className = '';
  document.body.className = '';
});

describe('theme table', () => {
  it('contains the default theme and gives every theme the core variables', () => {
    expect(THEMES[DEFAULT_THEME]).toBeDefined();
    for (const [id, th] of Object.entries(THEMES)) {
      expect(th.label, id).not.toBe('');
      for (const key of ['--bg-primary', '--bg-secondary', '--border-color', '--text-primary', '--canvas-bg']) {
        expect(th.vars[key], `${id} ${key}`).toMatch(/^(#[0-9a-f]{3,8}|rgba?\()/i);
      }
    }
  });

  it('reports light themes through isLightTheme', () => {
    expect(isLightTheme('light')).toBe(true);
    expect(isLightTheme('studio')).toBe(false);
    expect(isLightTheme('does-not-exist')).toBe(false);
  });
});

describe('readChoice', () => {
  it('returns defaults when nothing is stored', () => {
    expect(readChoice()).toEqual({ theme: DEFAULT_THEME, accentColor: DEFAULT_ACCENT, intensity: DEFAULT_INTENSITY });
  });

  it('returns defaults for corrupt storage', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(readChoice().theme).toBe(DEFAULT_THEME);
  });

  it('reads a current-version choice and clamps intensity', () => {
    const save = (intensity: unknown): void =>
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance: APPEARANCE, theme: 'forest', accentColor: '#112233', intensity }));
    save(0.5);
    expect(readChoice()).toEqual({ theme: 'forest', accentColor: '#112233', intensity: 0.5 });
    save(9);
    expect(readChoice().intensity).toBe(1.5);
    save(-2);
    expect(readChoice().intensity).toBe(0);
    save('loud');
    expect(readChoice().intensity).toBe(DEFAULT_INTENSITY);
  });

  it('falls back to the default theme and accent for unknown values', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance: APPEARANCE, theme: 'gone', accentColor: '' }));
    const c = readChoice();
    expect(c.theme).toBe(DEFAULT_THEME);
    expect(c.accentColor).toBe(DEFAULT_ACCENT);
  });

  it('migrates the previous appearance, replacing the old default accent with the one it has shown since', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance: 2, theme: 'ocean', accentColor: '#aba0d3', intensity: 0.2 }));
    expect(readChoice()).toEqual({ theme: 'ocean', accentColor: '#7a64f2', intensity: DEFAULT_INTENSITY });
  });

  it('migrates the previous appearance keeping a custom accent', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance: 2, theme: 'rose', accentColor: '#ff0000' }));
    expect(readChoice().accentColor).toBe('#ff0000');
  });

  it('ignores stored settings from an unknown appearance version', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance: 1, theme: 'ocean', accentColor: '#ff0000' }));
    expect(readChoice()).toEqual({ theme: DEFAULT_THEME, accentColor: DEFAULT_ACCENT, intensity: DEFAULT_INTENSITY });
  });
});

describe('saveChoice', () => {
  it('stores the choice with the appearance version and keeps unrelated keys', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ other: 'keep' }));
    saveChoice({ theme: 'slate', accentColor: '#abcdef', intensity: 1.2 });
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    expect(raw).toEqual({ other: 'keep', theme: 'slate', accentColor: '#abcdef', intensity: 1.2, appearance: APPEARANCE });
  });

  it('round trips through readChoice', () => {
    saveChoice({ theme: 'midnight', accentColor: '#010203', intensity: 0.75 });
    expect(readChoice()).toEqual({ theme: 'midnight', accentColor: '#010203', intensity: 0.75 });
  });

  it('does not throw when storage is unavailable', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => saveChoice({ theme: 'slate', accentColor: '#000000' })).not.toThrow();
  });
});

describe('applyTheme', () => {
  it('writes the theme variables, accent and tints', () => {
    applyTheme({ theme: 'midnight', accentColor: '#ff8000', intensity: 0.4 });
    expect(style('--bg-primary')).toBe(THEMES.midnight.vars['--bg-primary']);
    expect(style('--accent-color')).toBe('#ff8000');
    expect(style('--accent-color-dim')).toBe('#ff800033');
    expect(style('--accent-intensity')).toBe('0.4');
    expect(style('--accent-tint')).toBe('rgba(255,128,0,0.06)');
    expect(style('--accent-tint-strong')).toBe('rgba(255,128,0,0.1)');
    expect(style('--accent-color-hover')).toContain('#ff8000');
  });

  it('expands three digit accents in the tints', () => {
    applyTheme({ theme: 'studio', accentColor: '#f80' });
    expect(style('--accent-tint')).toBe('rgba(255,136,0,0.06)');
  });

  it('uses the fallback tint for an accent that is not three or six hex digits', () => {
    for (const bad of ['banana', '#12zz34', '#abcd', '', '#ff80001']) {
      applyTheme({ theme: 'studio', accentColor: bad });
      expect(style('--accent-tint')).toBe('rgba(122,100,242,0.06)');
      expect(style('--accent-tint-strong')).toBe('rgba(122,100,242,0.1)');
    }
    applyTheme({ theme: 'studio', accentColor: 'FF8000' });
    expect(style('--accent-tint')).toBe('rgba(255,128,0,0.06)');
  });

  it('falls back to the default theme for an unknown id', () => {
    applyTheme({ theme: 'nope', accentColor: '#000000' });
    expect(style('--bg-primary')).toBe(THEMES[DEFAULT_THEME].vars['--bg-primary']);
  });

  it('toggles the light class on the body and clears the pending class', () => {
    document.documentElement.classList.add('theme-light-pending');
    applyTheme({ theme: 'light', accentColor: '#000000' });
    expect(document.body.classList.contains('theme-light')).toBe(true);
    expect(document.documentElement.classList.contains('theme-light-pending')).toBe(false);
    applyTheme({ theme: 'studio', accentColor: '#000000' });
    expect(document.body.classList.contains('theme-light')).toBe(false);
  });

  it('derives the node background from the secondary background when the theme has none', () => {
    applyTheme({ theme: 'midnight', accentColor: '#000000' });
    expect(style('--bg-node')).toBe(THEMES.midnight.vars['--bg-secondary']);
    applyTheme({ theme: 'light', accentColor: '#000000' });
    expect(style('--bg-node')).toBe(THEMES.light.vars['--bg-node']);
  });

  it('applies the stored choice when called without arguments', () => {
    saveChoice({ theme: 'forest', accentColor: '#00ff00', intensity: 1 });
    applyTheme();
    expect(style('--accent-color')).toBe('#00ff00');
    expect(style('--bg-primary')).toBe(THEMES.forest.vars['--bg-primary']);
  });
});

describe('theme setters', () => {
  it('setTheme saves, applies and notifies once', () => {
    const seen: string[] = [];
    const off = onThemeChange((k) => seen.push(k));
    setTheme('ember');
    expect(readChoice().theme).toBe('ember');
    expect(style('--bg-primary')).toBe(THEMES.ember.vars['--bg-primary']);
    expect(seen).toEqual(['theme']);
    off();
  });

  it('setAccent keeps the theme and notifies with the accent key', () => {
    setTheme('violet');
    const seen: string[] = [];
    onThemeChange((k) => seen.push(k));
    setAccent('#123456');
    expect(readChoice()).toMatchObject({ theme: 'violet', accentColor: '#123456' });
    expect(seen).toEqual(['accentColor']);
  });

  it('setIntensity clamps before saving', () => {
    setIntensity(5);
    expect(readChoice().intensity).toBe(1.5);
    expect(style('--accent-intensity')).toBe('1.5');
    setIntensity(Number.NaN);
    expect(readChoice().intensity).toBe(DEFAULT_INTENSITY);
  });

  it('stops notifying after unsubscribe', () => {
    const fn = vi.fn();
    const off = onThemeChange(fn);
    off();
    setTheme('mono');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('themeSwatchesHtml', () => {
  it('renders one button per offered theme, the saved one too when it left the menu, and marks only the active one', () => {
    const host = document.createElement('div');
    host.innerHTML = themeSwatchesHtml('ocean', '#ff0000');
    const buttons = host.querySelectorAll<HTMLElement>('button');
    expect(MENU_THEMES).toHaveLength(26);
    expect(MENU_THEMES.every((id) => THEMES[id])).toBe(true);
    expect(MENU_THEMES).not.toContain('ocean');
    expect(buttons).toHaveLength(MENU_THEMES.length + 1);
    const active = host.querySelectorAll('.is-active');
    expect(active).toHaveLength(1);
    expect((active[0] as HTMLElement).dataset.themeId).toBe('ocean');
    expect((active[0] as HTMLElement).style.borderColor).not.toBe('');
  });

  it('defaults to the stored theme', () => {
    setTheme('rose');
    const host = document.createElement('div');
    host.innerHTML = themeSwatchesHtml();
    expect((host.querySelector('.is-active') as HTMLElement).dataset.themeId).toBe('rose');
  });
});
