import type { EditDoc, Selection } from './types';

export interface HistoryStep {
  label: string;
  before: EditDoc;
  after: EditDoc;
  selBefore: Selection | null;
  selAfter: Selection | null;
}

export class EditHistory {
  private readonly past: HistoryStep[] = [];
  private readonly future: HistoryStep[] = [];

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

  push(step: HistoryStep): void {
    this.past.push(step);
    this.future.length = 0;
  }

  undo(): HistoryStep | null {
    const step = this.past.pop();
    if (!step) return null;
    this.future.push(step);
    return step;
  }

  redo(): HistoryStep | null {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push(step);
    return step;
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
  }
}
