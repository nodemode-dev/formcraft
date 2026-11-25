import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands } from '@src/engine/commands';
import { itemsOf, resolveItems, type MenuItem } from '@src/ui/menu';

let off: () => void = () => undefined;

beforeEach(() => {
  off = commands.register(['cf04.a', 'cf04.b', 'cf04.c'].map((id) => ({ id, label: id, run: vi.fn() })));
});

afterEach(() => {
  off();
});

describe('resolveItems', () => {
  it('keeps registered commands in order and drops unknown ones', () => {
    expect(resolveItems(['cf04.b', 'cf04.zz', 'cf04.a'])).toEqual(['cf04.b', 'cf04.a']);
  });

  it('collapses repeated separators and trims them at both ends', () => {
    expect(resolveItems(['-', 'cf04.a', '-', '-', 'cf04.zz', '-', 'cf04.b', '-', '-'])).toEqual(['cf04.a', '-', 'cf04.b']);
  });

  it('collapses separators left around a dropped command', () => {
    expect(resolveItems(['cf04.a', '-', 'cf04.zz', '-', 'cf04.c'])).toEqual(['cf04.a', '-', 'cf04.c']);
  });

  it('keeps a submenu with live items and resolves inside it', () => {
    const items: MenuItem[] = ['cf04.a', { label: 'More', items: ['-', 'cf04.zz', 'cf04.c', '-'] }];
    expect(resolveItems(items)).toEqual(['cf04.a', { label: 'More', items: ['cf04.c'] }]);
  });

  it('drops a submenu whose items are all gone, at any depth', () => {
    const items: MenuItem[] = [
      { label: 'Empty', items: ['-', 'cf04.zz', '-'] },
      { label: 'Outer', items: [{ label: 'Inner', items: ['cf04.zz'] }] },
      '-',
      'cf04.b',
    ];
    expect(resolveItems(items)).toEqual(['cf04.b']);
  });

  it('returns nothing for an empty or separator only list', () => {
    expect(resolveItems([])).toEqual([]);
    expect(resolveItems(['-', '-'])).toEqual([]);
  });

  it('follows commands as they are registered and removed', () => {
    expect(resolveItems(['cf04.late'])).toEqual([]);
    const stop = commands.register({ id: 'cf04.late', label: 'Late', run: () => undefined });
    expect(resolveItems(['cf04.late'])).toEqual(['cf04.late']);
    stop();
    expect(resolveItems(['cf04.late'])).toEqual([]);
  });
});

describe('itemsOf', () => {
  it('resolves both fixed and computed item lists', () => {
    expect(itemsOf({ label: 'File', items: ['cf04.a', 'cf04.zz'] })).toEqual(['cf04.a']);
    let n = 0;
    const def = { label: 'Dyn', items: () => (++n === 1 ? ['cf04.a'] : ['cf04.b', '-', 'cf04.c']) };
    expect(itemsOf(def)).toEqual(['cf04.a']);
    expect(itemsOf(def)).toEqual(['cf04.b', '-', 'cf04.c']);
  });
});
