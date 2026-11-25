import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands } from '@src/engine/commands';
import { shortcuts } from '@src/engine/shortcuts';
import {
  capLabels,
  holdSuspend,
  isHoldSuspended,
  keycapsHtml,
  liveActions,
  liveLabel,
  surfaceNote,
  surfaceTitle,
} from '@src/ui/keyview';

const offs: Array<() => void> = [];
const wasMac = shortcuts.isMac;

beforeEach(() => {
  shortcuts.setPlatform(false);
});

afterEach(() => {
  while (offs.length) offs.pop()?.();
  shortcuts.setPlatform(wasMac);
});

describe('key caps', () => {
  it('orders modifiers and names them for other systems', () => {
    expect(capLabels('Shift+Alt+Mod+KeyS')).toEqual(['Ctrl', 'Alt', 'Shift', 'S']);
    expect(capLabels('Ctrl+Digit4')).toEqual(['Meta', '4']);
    expect(capLabels('F2')).toEqual(['F2']);
  });

  it('orders modifiers and uses symbols on macOS', () => {
    shortcuts.setPlatform(true);
    expect(capLabels('Mod+Shift+Alt+Ctrl+KeyZ')).toEqual([String.fromCharCode(0x2303), String.fromCharCode(0x2325), String.fromCharCode(0x21e7), String.fromCharCode(0x2318), 'Z']);
    expect(capLabels('Mod+Enter')).toEqual([String.fromCharCode(0x2318), String.fromCharCode(0x21a9)]);
  });

  it('ignores unknown modifier names', () => {
    expect(capLabels('Hyper+KeyA')).toEqual(['A']);
  });

  it('wraps each cap in a key element and escapes the text', () => {
    const html = keycapsHtml('Mod+<x>');
    expect(html).toBe('<kbd class="fc-cap">Ctrl</kbd><kbd class="fc-cap">&lt;x&gt;</kbd>');
  });
});

describe('surfaces', () => {
  it('gives each surface its own title and note', () => {
    const titles = new Set(['global', 'create', 'canvas', 'scene', 'board', 'edit'].map((s) => surfaceTitle(s as never)));
    expect(titles.size).toBe(6);
    expect(surfaceNote('canvas')).not.toBe(surfaceNote('scene'));
  });
});

describe('live commands', () => {
  it('labels a registered command and returns nothing for an unknown one', () => {
    offs.push(commands.register({ id: 'cf04.plain', label: 'Plain label', run: () => undefined }));
    offs.push(commands.register({ id: 'cf04.fn', label: () => 'Made label', run: () => undefined }));
    expect(liveLabel('cf04.plain')).toBe('Plain label');
    expect(liveLabel('cf04.fn')).toBe('Made label');
    expect(liveLabel('cf04.none')).toBeNull();
  });

  it('falls back to the action id when the label function throws', () => {
    offs.push(
      commands.register({
        id: 'cf04.bad',
        label: () => {
          throw new Error('x');
        },
        run: () => undefined,
      }),
    );
    expect(liveLabel('cf04.bad')).toBe('cf04.bad');
  });

  it('lists only shortcut actions whose command is registered, filtered by surface', () => {
    if (!shortcuts.has('cf04.act.one')) {
      shortcuts.define([
        { action: 'cf04.act.one', surface: 'board', keys: ['Mod+F11'], group: 'Test' },
        { action: 'cf04.act.two', surface: 'board', keys: ['Mod+F12'], group: 'Test' },
        { action: 'cf04.act.three', surface: 'edit', keys: ['Alt+F12'], group: 'Test' },
      ]);
    }
    offs.push(commands.register({ id: 'cf04.act.one', label: 'One', run: () => undefined }));
    offs.push(commands.register({ id: 'cf04.act.three', label: 'Three', run: () => undefined }));
    const board = liveActions('board').map((a) => a.action).filter((a) => a.startsWith('cf04.'));
    expect(board).toEqual(['cf04.act.one']);
    const all = liveActions().map((a) => a.action).filter((a) => a.startsWith('cf04.'));
    expect(all.sort()).toEqual(['cf04.act.one', 'cf04.act.three']);
  });
});

describe('hold suspension', () => {
  it('stays suspended until every hold is released, and a second release is ignored', () => {
    expect(isHoldSuspended()).toBe(false);
    const a = holdSuspend();
    const b = holdSuspend();
    expect(isHoldSuspended()).toBe(true);
    a();
    a();
    expect(isHoldSuspended()).toBe(true);
    b();
    expect(isHoldSuspended()).toBe(false);
  });

  it('never drops below zero holds', () => {
    const a = holdSuspend();
    a();
    a();
    const b = holdSuspend();
    expect(isHoldSuspended()).toBe(true);
    b();
    expect(isHoldSuspended()).toBe(false);
  });
});
