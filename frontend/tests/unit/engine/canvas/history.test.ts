import { describe, expect, it } from 'vitest';
import { SnapshotHistory } from '@src/engine/canvas/history';
import { CANVAS_HISTORY_LIMIT, type CanvasScene } from '@src/engine/canvas/types';

const scene = (tag: string): CanvasScene => ({ nodes: [], mask: [{ id: tag, points: [], size: 1, mode: 'add' }] });
const tagOf = (s: CanvasScene | null): string | undefined => s?.mask[0].id;

describe('SnapshotHistory', () => {
  it('starts empty with nothing to undo or redo', () => {
    const h = new SnapshotHistory();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undoLabel).toBeNull();
    expect(h.redoLabel).toBeNull();
    expect(h.size).toBe(0);
    expect(h.redoSize).toBe(0);
    expect(h.undo(scene('x'))).toBeNull();
    expect(h.redo(scene('x'))).toBeNull();
  });

  it('undo returns the scene saved before the change and labels the step', () => {
    const h = new SnapshotHistory();
    h.push('Add shape', scene('before'));
    expect(h.canUndo).toBe(true);
    expect(h.undoLabel).toBe('Add shape');
    expect(tagOf(h.undo(scene('after')))).toBe('before');
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
    expect(h.redoLabel).toBe('Add shape');
  });

  it('redo returns the scene that was current when undo ran', () => {
    const h = new SnapshotHistory();
    h.push('Move', scene('v0'));
    h.undo(scene('v1'));
    expect(tagOf(h.redo(scene('v0')))).toBe('v1');
    expect(h.canRedo).toBe(false);
    expect(h.undoLabel).toBe('Move');
  });

  it('unwinds several steps in reverse order and replays them forward', () => {
    const h = new SnapshotHistory();
    h.push('one', scene('v0'));
    h.push('two', scene('v1'));
    h.push('three', scene('v2'));
    expect(h.undoLabel).toBe('three');
    expect(tagOf(h.undo(scene('v3')))).toBe('v2');
    expect(tagOf(h.undo(scene('v2')))).toBe('v1');
    expect(h.size).toBe(1);
    expect(h.redoSize).toBe(2);
    expect(h.redoLabel).toBe('two');
    expect(tagOf(h.redo(scene('v1')))).toBe('v2');
    expect(tagOf(h.redo(scene('v2')))).toBe('v3');
    expect(h.size).toBe(3);
  });

  it('a new change clears the redo stack', () => {
    const h = new SnapshotHistory();
    h.push('a', scene('v0'));
    h.undo(scene('v1'));
    expect(h.canRedo).toBe(true);
    h.push('b', scene('v0'));
    expect(h.canRedo).toBe(false);
    expect(h.redoSize).toBe(0);
    expect(h.redo(scene('v0'))).toBeNull();
  });

  it('drops the oldest steps beyond the limit', () => {
    const h = new SnapshotHistory(3);
    for (let i = 0; i < 5; i++) h.push(`s${i}`, scene(`v${i}`));
    expect(h.size).toBe(3);
    expect(tagOf(h.undo(scene('now')))).toBe('v4');
    expect(tagOf(h.undo(scene('now')))).toBe('v3');
    expect(tagOf(h.undo(scene('now')))).toBe('v2');
    expect(h.undo(scene('now'))).toBeNull();
  });

  it('defaults to the canvas history limit', () => {
    const h = new SnapshotHistory();
    for (let i = 0; i < CANVAS_HISTORY_LIMIT + 10; i++) h.push('s', scene(`v${i}`));
    expect(h.size).toBe(CANVAS_HISTORY_LIMIT);
  });

  it('clear reports whether anything was dropped', () => {
    const h = new SnapshotHistory();
    expect(h.clear()).toBe(false);
    h.push('a', scene('v0'));
    expect(h.clear()).toBe(true);
    expect(h.canUndo).toBe(false);
    h.push('a', scene('v0'));
    h.undo(scene('v1'));
    expect(h.clear()).toBe(true);
    expect(h.canRedo).toBe(false);
  });
});
