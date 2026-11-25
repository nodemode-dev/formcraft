import { describe, expect, it, vi } from 'vitest';
import { History, type HistoryStep } from '@src/engine/scene/history';

function step(label: string, log: string[]): HistoryStep {
  return { label, undo: () => void log.push(`undo ${label}`), redo: () => void log.push(`redo ${label}`) };
}

describe('History', () => {
  it('starts empty with nothing to undo or redo', async () => {
    const h = new History();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undoLabel).toBeNull();
    expect(h.redoLabel).toBeNull();
    expect(await h.undo()).toBe(false);
    expect(await h.redo()).toBe(false);
  });

  it('undoes the latest step first and redoes it again', async () => {
    const log: string[] = [];
    const h = new History();
    h.push(step('a', log));
    h.push(step('b', log));
    expect(h.undoLabel).toBe('b');
    expect(await h.undo()).toBe(true);
    expect(log).toEqual(['undo b']);
    expect(h.redoLabel).toBe('b');
    expect(h.undoLabel).toBe('a');
    expect(await h.redo()).toBe(true);
    expect(log).toEqual(['undo b', 'redo b']);
    expect(h.size).toBe(2);
    expect(h.redoSize).toBe(0);
  });

  it('drops the redo stack when a new step is pushed', async () => {
    const log: string[] = [];
    const h = new History();
    h.push(step('a', log));
    h.push(step('b', log));
    await h.undo();
    expect(h.canRedo).toBe(true);
    h.push(step('c', log));
    expect(h.canRedo).toBe(false);
    expect(h.labels()).toEqual(['a', 'c']);
  });

  it('keeps only the newest steps beyond the limit', () => {
    const h = new History(3);
    for (const l of ['a', 'b', 'c', 'd', 'e']) h.push(step(l, []));
    expect(h.labels()).toEqual(['c', 'd', 'e']);
    expect(h.size).toBe(3);
  });

  it('defaults to a limit of 64 steps', () => {
    const h = new History();
    for (let i = 0; i < 70; i++) h.push(step(`s${i}`, []));
    expect(h.size).toBe(64);
    expect(h.labels()[0]).toBe('s6');
  });

  it('refuses pushes made while a step is being replayed', async () => {
    const h = new History();
    let during: boolean | null = null;
    let busyDuring = false;
    h.push({
      label: 'x',
      undo: () => {
        busyDuring = h.busy;
        during = h.push(step('inner', []));
      },
      redo: () => undefined,
    });
    await h.undo();
    expect(busyDuring).toBe(true);
    expect(during).toBe(false);
    expect(h.busy).toBe(false);
    expect(h.labels()).toEqual([]);
    expect(h.redoLabel).toBe('x');
  });

  it('awaits asynchronous steps and serialises overlapping calls in order', async () => {
    const order: string[] = [];
    const h = new History();
    const slow = (label: string, ms: number): HistoryStep => ({
      label,
      undo: () => new Promise<void>((resolve) => setTimeout(() => (order.push(`done ${label}`), resolve()), ms)),
      redo: () => undefined,
    });
    vi.useFakeTimers();
    try {
      h.push(slow('a', 50));
      h.push(slow('b', 10));
      const first = h.undo();
      const second = h.undo();
      await vi.advanceTimersByTimeAsync(100);
      expect(await first).toBe(true);
      expect(await second).toBe(true);
      expect(order).toEqual(['done b', 'done a']);
      expect(h.size).toBe(0);
      expect(h.redoSize).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the step in place and reports false when undo throws', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = new History();
    h.push({ label: 'bad', undo: () => { throw new Error('boom'); }, redo: () => undefined });
    expect(await h.undo()).toBe(false);
    expect(err).toHaveBeenCalled();
    expect(h.canUndo).toBe(true);
    expect(h.canRedo).toBe(false);
    expect(h.busy).toBe(false);
  });

  it('keeps working after a failed step', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log: string[] = [];
    const h = new History();
    h.push({ label: 'bad', undo: () => Promise.reject(new Error('no')), redo: () => undefined });
    expect(await h.undo()).toBe(false);
    h.clear();
    h.push(step('ok', log));
    expect(await h.undo()).toBe(true);
    expect(log).toEqual(['undo ok']);
  });

  it('notifies change listeners on push, undo, redo and clear but not on empty clear', async () => {
    const h = new History();
    const fn = vi.fn();
    const off = h.on('change', fn);
    h.clear();
    expect(fn).not.toHaveBeenCalled();
    h.push(step('a', []));
    await h.undo();
    await h.redo();
    h.clear();
    expect(fn).toHaveBeenCalledTimes(4);
    off();
    h.push(step('b', []));
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it('does not notify when there is nothing to undo', async () => {
    const h = new History();
    const fn = vi.fn();
    h.on('change', fn);
    await h.undo();
    expect(fn).not.toHaveBeenCalled();
  });
});
