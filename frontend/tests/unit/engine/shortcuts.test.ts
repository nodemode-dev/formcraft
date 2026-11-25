import { beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@src/engine/shortcuts');

const key = (code: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
});

async function fresh(): Promise<Mod> {
  vi.resetModules();
  const mod = await import('@src/engine/shortcuts');
  mod.shortcuts.setPlatform(false);
  return mod;
}

beforeEach(() => {
  localStorage.clear();
});

describe('normalize', () => {
  it('orders modifiers canonically and accepts any case', async () => {
    const { shortcuts } = await fresh();
    expect(shortcuts.normalize('shift+mod+KeyZ')).toBe('Mod+Shift+KeyZ');
    expect(shortcuts.normalize('Alt+Ctrl+Mod+Shift+Tab')).toBe('Mod+Ctrl+Alt+Shift+Tab');
    expect(shortcuts.normalize(' Mod + KeyS ')).toBe('Mod+KeyS');
    expect(shortcuts.normalize('KeyA')).toBe('KeyA');
  });

  it('rejects an unknown modifier and an empty binding', async () => {
    const { shortcuts } = await fresh();
    expect(() => shortcuts.normalize('Hyper+KeyA')).toThrow(/unknown modifier/);
    expect(() => shortcuts.normalize('')).toThrow(/empty/);
    expect(() => shortcuts.normalize('+ +')).toThrow(/empty/);
  });
});

describe('parse', () => {
  it('maps ctrl to Mod on a non mac platform and meta to Ctrl', async () => {
    const { shortcuts } = await fresh();
    expect(shortcuts.parse(key('KeyZ', { ctrlKey: true }))).toBe('Mod+KeyZ');
    expect(shortcuts.parse(key('KeyZ', { metaKey: true }))).toBe('Ctrl+KeyZ');
    expect(shortcuts.parse(key('KeyZ', { ctrlKey: true, altKey: true, shiftKey: true }))).toBe('Mod+Alt+Shift+KeyZ');
  });

  it('maps meta to Mod on a mac and ctrl to Ctrl', async () => {
    const { shortcuts } = await fresh();
    shortcuts.setPlatform(true);
    expect(shortcuts.parse(key('KeyZ', { metaKey: true }))).toBe('Mod+KeyZ');
    expect(shortcuts.parse(key('KeyZ', { ctrlKey: true }))).toBe('Ctrl+KeyZ');
    expect(shortcuts.isMac).toBe(true);
  });

  it('ignores bare modifier keys and unidentified codes', async () => {
    const { shortcuts } = await fresh();
    for (const code of ['ShiftLeft', 'ControlRight', 'AltLeft', 'MetaLeft', 'OSRight', 'Unidentified', '']) {
      expect(shortcuts.parse(key(code, { shiftKey: true }))).toBeNull();
    }
  });
});

describe('define and lookup', () => {
  it('stores normalised bindings with defaults for surface and group', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'save', keys: ['mod+KeyS'] });
    expect(shortcuts.has('save')).toBe(true);
    expect(shortcuts.entry('save')).toMatchObject({ action: 'save', surface: 'global', group: '', bindings: ['Mod+KeyS'], defaults: ['Mod+KeyS'], customised: false, allowWhileTyping: false });
  });

  it('refuses a duplicate action', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'save', keys: ['Mod+KeyS'] });
    expect(() => shortcuts.define({ action: 'save', keys: ['Mod+KeyW'] })).toThrow(/duplicate/);
  });

  it('defines a list at once and lists actions by surface', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'a', keys: ['KeyA'] },
      { action: 'b', keys: ['KeyB'], surface: 'scene' },
      { action: 'c', keys: ['KeyC'], surface: 'scene' },
    ]);
    expect(shortcuts.actions().map((e) => e.action)).toEqual(['a', 'b', 'c']);
    expect(shortcuts.actions('scene').map((e) => e.action)).toEqual(['b', 'c']);
    expect(shortcuts.actions('board')).toEqual([]);
  });

  it('returns empty answers for unknown actions', async () => {
    const { shortcuts } = await fresh();
    expect(shortcuts.entry('nope')).toBeUndefined();
    expect(shortcuts.bindings('nope')).toEqual([]);
    expect(shortcuts.defaults('nope')).toEqual([]);
    expect(shortcuts.label('nope')).toBe('');
  });

  it('notifies listeners when something is defined and stops after unsubscribe', async () => {
    const { shortcuts } = await fresh();
    const fn = vi.fn();
    const off = shortcuts.on('change', fn);
    shortcuts.define({ action: 'a', keys: ['KeyA'] });
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    shortcuts.define({ action: 'b', keys: ['KeyB'] });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('presets', () => {
  it('uses blender bindings when the preset is blender and the action has them', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'move', keys: ['KeyW'], blender: ['KeyG'] },
      { action: 'plain', keys: ['KeyP'] },
    ]);
    expect(shortcuts.bindings('move')).toEqual(['KeyW']);
    shortcuts.setPreset('blender');
    expect(shortcuts.preset).toBe('blender');
    expect(shortcuts.bindings('move')).toEqual(['KeyG']);
    expect(shortcuts.bindings('plain')).toEqual(['KeyP']);
  });

  it('persists the preset and restores it in a new instance', async () => {
    const first = await fresh();
    first.shortcuts.setPreset('blender');
    const second = await fresh();
    expect(second.shortcuts.preset).toBe('blender');
  });

  it('does not notify when the preset is unchanged', async () => {
    const { shortcuts } = await fresh();
    const fn = vi.fn();
    shortcuts.on('change', fn);
    shortcuts.setPreset('standard');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('customising bindings', () => {
  it('stores an override, marks it customised and removes it when set back to the default', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'save', keys: ['Mod+KeyS'] });
    shortcuts.set('save', ['mod+KeyD']);
    expect(shortcuts.bindings('save')).toEqual(['Mod+KeyD']);
    expect(shortcuts.isCustomised('save')).toBe(true);
    shortcuts.set('save', ['Mod+KeyS']);
    expect(shortcuts.isCustomised('save')).toBe(false);
    expect(JSON.parse(localStorage.getItem('formcraft.shortcuts') as string).overrides).toEqual({});
  });

  it('ignores set for an unknown action', async () => {
    const { shortcuts } = await fresh();
    shortcuts.set('ghost', ['KeyA']);
    expect(shortcuts.bindings('ghost')).toEqual([]);
  });

  it('allows clearing all bindings of an action', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'a', keys: ['KeyA'] });
    shortcuts.set('a', []);
    expect(shortcuts.bindings('a')).toEqual([]);
    expect(shortcuts.label('a')).toBe('');
  });

  it('reverts one action, one surface or everything', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'a', keys: ['KeyA'], surface: 'scene' },
      { action: 'b', keys: ['KeyB'], surface: 'scene' },
      { action: 'c', keys: ['KeyC'], surface: 'board' },
    ]);
    for (const a of ['a', 'b', 'c']) shortcuts.set(a, ['KeyQ']);
    shortcuts.revert('a');
    expect(shortcuts.isCustomised('a')).toBe(false);
    shortcuts.resetSurface('scene');
    expect(shortcuts.isCustomised('b')).toBe(false);
    expect(shortcuts.isCustomised('c')).toBe(true);
    shortcuts.resetAll();
    expect(shortcuts.isCustomised('c')).toBe(false);
  });

  it('does not notify for a revert or surface reset that changes nothing', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'a', keys: ['KeyA'], surface: 'scene' });
    const fn = vi.fn();
    shortcuts.on('change', fn);
    shortcuts.revert('a');
    shortcuts.resetSurface('scene');
    expect(fn).not.toHaveBeenCalled();
  });

  it('restores overrides in a new instance and drops invalid saved ones', async () => {
    localStorage.setItem('formcraft.shortcuts', JSON.stringify({ preset: 'standard', overrides: { good: ['mod+KeyJ'], badmod: ['Hyper+KeyJ'], badtype: [1], notlist: 'x' } }));
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'good', keys: ['KeyA'] },
      { action: 'badmod', keys: ['KeyB'] },
      { action: 'badtype', keys: ['KeyC'] },
      { action: 'notlist', keys: ['KeyD'] },
    ]);
    expect(shortcuts.bindings('good')).toEqual(['Mod+KeyJ']);
    expect(shortcuts.bindings('badmod')).toEqual(['KeyB']);
    expect(shortcuts.bindings('badtype')).toEqual(['KeyC']);
    expect(shortcuts.bindings('notlist')).toEqual(['KeyD']);
  });

  it('starts from defaults when the saved data is corrupt', async () => {
    localStorage.setItem('formcraft.shortcuts', '{not json');
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'a', keys: ['KeyA'] });
    expect(shortcuts.preset).toBe('standard');
    expect(shortcuts.bindings('a')).toEqual(['KeyA']);
  });

  it('ignores an unknown saved preset', async () => {
    localStorage.setItem('formcraft.shortcuts', JSON.stringify({ preset: 'emacs', overrides: {} }));
    const { shortcuts } = await fresh();
    expect(shortcuts.preset).toBe('standard');
  });
});

describe('conflicts and assign', () => {
  async function setup() {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'save', keys: ['Mod+KeyS'] },
      { action: 'scene.move', keys: ['KeyG'], surface: 'scene' },
      { action: 'board.pin', keys: ['KeyG'], surface: 'board' },
      { action: 'scene.zoom', keys: ['KeyZ'], surface: 'scene' },
    ]);
    return shortcuts;
  }

  it('finds actions on the same surface or global with the same binding', async () => {
    const s = await setup();
    expect(s.conflicts('Mod+KeyS', 'scene').map((e) => e.action)).toEqual(['save']);
    expect(s.conflicts('KeyG', 'scene').map((e) => e.action)).toEqual(['scene.move']);
    expect(s.conflicts('KeyG', 'board').map((e) => e.action)).toEqual(['board.pin']);
    expect(s.conflicts('KeyG', 'edit')).toEqual([]);
  });

  it('excludes the action being edited', async () => {
    const s = await setup();
    expect(s.conflicts('KeyG', 'scene', 'scene.move')).toEqual([]);
  });

  it('does not treat a scoped override of a global action as a conflict', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'undo', keys: ['Mod+KeyZ'] },
      { action: 'scene.undo', keys: ['Mod+KeyZ'], surface: 'scene' },
    ]);
    expect(shortcuts.conflicts('Mod+KeyZ', 'scene', 'scene.undo')).toEqual([]);
    expect(shortcuts.conflicts('Mod+KeyZ', 'scene', 'undo')).toEqual([]);
  });

  it('returns the clashing actions and changes nothing without steal', async () => {
    const s = await setup();
    const clash = s.assign('scene.zoom', 'KeyG');
    expect(clash.map((e) => e.action)).toEqual(['scene.move']);
    expect(s.bindings('scene.zoom')).toEqual(['KeyZ']);
    expect(s.bindings('scene.move')).toEqual(['KeyG']);
  });

  it('takes the binding from the other action when stealing', async () => {
    const s = await setup();
    expect(s.assign('scene.zoom', 'KeyG', true)).toEqual([]);
    expect(s.bindings('scene.zoom')).toEqual(['KeyG']);
    expect(s.bindings('scene.move')).toEqual([]);
  });

  it('assigns freely when there is no clash and normalises the binding', async () => {
    const s = await setup();
    expect(s.assign('scene.zoom', 'shift+mod+KeyQ')).toEqual([]);
    expect(s.bindings('scene.zoom')).toEqual(['Mod+Shift+KeyQ']);
  });

  it('does nothing for an unknown action', async () => {
    const s = await setup();
    expect(s.assign('ghost', 'KeyG')).toEqual([]);
    expect(s.has('ghost')).toBe(false);
  });
});

describe('resolve', () => {
  async function setup() {
    const { shortcuts } = await fresh();
    shortcuts.define([
      { action: 'save', keys: ['Mod+KeyS'], allowWhileTyping: true },
      { action: 'tool', keys: ['KeyV'] },
      { action: 'scene.tool', keys: ['KeyV'], surface: 'scene' },
      { action: 'scene.only', keys: ['KeyX'], surface: 'scene' },
    ]);
    return shortcuts;
  }

  it('resolves a key on the given surface before global', async () => {
    const s = await setup();
    expect(s.resolve(key('KeyV'), 'scene')).toBe('scene.tool');
    expect(s.resolve(key('KeyV'), 'board')).toBe('tool');
    expect(s.resolve(key('KeyV'), 'global')).toBe('tool');
  });

  it('does not resolve a surface action from another surface', async () => {
    const s = await setup();
    expect(s.resolve(key('KeyX'), 'board')).toBeNull();
    expect(s.resolve(key('KeyX'), 'scene')).toBe('scene.only');
  });

  it('returns null for unbound keys and modifier presses', async () => {
    const s = await setup();
    expect(s.resolve(key('KeyQ'), 'scene')).toBeNull();
    expect(s.resolve(key('ShiftLeft', { shiftKey: true }), 'scene')).toBeNull();
  });

  it('only fires allow while typing actions when typing', async () => {
    const s = await setup();
    expect(s.resolve(key('KeyV'), 'board', { typing: true })).toBeNull();
    expect(s.resolve(key('KeyS', { ctrlKey: true }), 'board', { typing: true })).toBe('save');
    expect(s.resolve(key('KeyS', { ctrlKey: true }), 'board')).toBe('save');
  });

  it('skips actions the caller says are disabled and falls through to global', async () => {
    const s = await setup();
    expect(s.resolve(key('KeyV'), 'scene', { enabled: (a) => a !== 'scene.tool' })).toBe('tool');
    expect(s.resolve(key('KeyV'), 'scene', { enabled: () => false })).toBeNull();
  });

  it('follows a custom binding and ignores the old one', async () => {
    const s = await setup();
    s.set('scene.only', ['KeyY']);
    expect(s.resolve(key('KeyX'), 'scene')).toBeNull();
    expect(s.resolve(key('KeyY'), 'scene')).toBe('scene.only');
  });
});

describe('adopt', () => {
  it('registers commands that have keys and skips known and keyless ones', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'known', keys: ['KeyK'] });
    shortcuts.adopt([
      { id: 'known', keys: ['KeyZ'] },
      { id: 'nokeys' },
      { id: 'empty', keys: [] },
      { id: 'fresh', keys: ['KeyF'], group: 'G' },
    ], 'canvas');
    expect(shortcuts.bindings('known')).toEqual(['KeyK']);
    expect(shortcuts.has('nokeys')).toBe(false);
    expect(shortcuts.has('empty')).toBe(false);
    expect(shortcuts.entry('fresh')).toMatchObject({ surface: 'canvas', group: 'G', bindings: ['KeyF'] });
  });

  it('allows chorded shortcuts while typing except the text editing ones', async () => {
    const { shortcuts } = await fresh();
    shortcuts.adopt([
      { id: 'save', keys: ['Mod+KeyS'] },
      { id: 'copy', keys: ['Mod+KeyC'] },
      { id: 'undo', keys: ['Mod+KeyZ'] },
      { id: 'plain', keys: ['KeyP'] },
      { id: 'mixed', keys: ['Mod+KeyS', 'KeyM'] },
    ]);
    expect(shortcuts.entry('save')?.allowWhileTyping).toBe(true);
    expect(shortcuts.entry('copy')?.allowWhileTyping).toBe(false);
    expect(shortcuts.entry('undo')?.allowWhileTyping).toBe(false);
    expect(shortcuts.entry('plain')?.allowWhileTyping).toBe(false);
    expect(shortcuts.entry('mixed')?.allowWhileTyping).toBe(false);
  });
});

describe('format and label', () => {
  it('formats readable names on a non mac platform', async () => {
    const { shortcuts } = await fresh();
    expect(shortcuts.format('Mod+Shift+KeyZ')).toBe('Ctrl+Shift+Z');
    expect(shortcuts.format('Ctrl+Alt+Digit5')).toBe('Meta+Alt+5');
    expect(shortcuts.format('ArrowLeft')).toBe('Left');
    expect(shortcuts.format('Escape')).toBe('Esc');
    expect(shortcuts.format('Numpad7')).toBe('Num 7');
    expect(shortcuts.format('NumpadAdd')).toBe('Num +');
    expect(shortcuts.format('F5')).toBe('F5');
  });

  it('uses glyphs on a mac platform', async () => {
    const { shortcuts } = await fresh();
    shortcuts.setPlatform(true);
    expect(shortcuts.format('Mod+KeyS')).toBe('\u2318S');
    expect(shortcuts.format('Mod+Shift+KeyZ')).toBe('\u21e7\u2318Z');
    expect(shortcuts.format('Backspace')).toBe('\u232b');
  });

  it('labels an action by its first binding', async () => {
    const { shortcuts } = await fresh();
    shortcuts.define({ action: 'save', keys: ['Mod+KeyS', 'Mod+KeyW'] });
    expect(shortcuts.label('save')).toBe('Ctrl+S');
  });
});
