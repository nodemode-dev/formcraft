import { Emitter } from '../emitter';
import { HISTORY_LIMIT } from './types';

export interface HistoryStep {
  label: string;
  undo(): void | Promise<void>;
  redo(): void | Promise<void>;
}

export class History {
  private readonly past: HistoryStep[] = [];
  private readonly future: HistoryStep[] = [];
  private readonly emitter = new Emitter<{ change: [] }>();
  private chain: Promise<unknown> = Promise.resolve();
  private replaying = false;

  constructor(private readonly limit: number = HISTORY_LIMIT) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoLabel(): string | null {
    return this.past.length ? this.past[this.past.length - 1].label : null;
  }

  get redoLabel(): string | null {
    return this.future.length ? this.future[this.future.length - 1].label : null;
  }

  get size(): number {
    return this.past.length;
  }

  get redoSize(): number {
    return this.future.length;
  }

  get busy(): boolean {
    return this.replaying;
  }

  labels(): string[] {
    return this.past.map((s) => s.label);
  }

  push(step: HistoryStep): boolean {
    if (this.replaying) return false;
    this.past.push(step);
    if (this.past.length > this.limit) this.past.splice(0, this.past.length - this.limit);
    this.future.length = 0;
    this.emitter.emit('change');
    return true;
  }

  clear(): void {
    if (!this.past.length && !this.future.length) return;
    this.past.length = 0;
    this.future.length = 0;
    this.emitter.emit('change');
  }

  undo(): Promise<boolean> {
    return this.enqueue(() => this.step('undo'));
  }

  redo(): Promise<boolean> {
    return this.enqueue(() => this.step('redo'));
  }

  on(event: 'change', fn: () => void): () => void {
    return this.emitter.on(event, fn);
  }

  private enqueue(run: () => Promise<boolean>): Promise<boolean> {
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => false);
    return next;
  }

  private async step(direction: 'undo' | 'redo'): Promise<boolean> {
    const from = direction === 'undo' ? this.past : this.future;
    const to = direction === 'undo' ? this.future : this.past;
    const step = from[from.length - 1];
    if (!step) return false;
    this.replaying = true;
    try {
      await step[direction]();
    } catch (err) {
      console.error('[scene-history]', direction, step.label, err);
      return false;
    } finally {
      this.replaying = false;
    }
    from.pop();
    to.push(step);
    this.emitter.emit('change');
    return true;
  }
}
