import { CANVAS_HISTORY_LIMIT, type CanvasScene } from './types';

interface Entry {
  label: string;
  scene: CanvasScene;
}

export class SnapshotHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];

  constructor(private readonly limit: number = CANVAS_HISTORY_LIMIT) {}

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

  push(label: string, before: CanvasScene): void {
    this.past.push({ label, scene: before });
    if (this.past.length > this.limit) this.past.splice(0, this.past.length - this.limit);
    this.future.length = 0;
  }

  undo(current: CanvasScene): CanvasScene | null {
    const e = this.past.pop();
    if (!e) return null;
    this.future.push({ label: e.label, scene: current });
    return e.scene;
  }

  redo(current: CanvasScene): CanvasScene | null {
    const e = this.future.pop();
    if (!e) return null;
    this.past.push({ label: e.label, scene: current });
    if (this.past.length > this.limit) this.past.splice(0, this.past.length - this.limit);
    return e.scene;
  }

  clear(): boolean {
    const had = this.past.length > 0 || this.future.length > 0;
    this.past = [];
    this.future = [];
    return had;
  }
}
