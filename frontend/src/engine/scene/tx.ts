import type { SceneDoc, SceneObject, Timeline } from './types';
import { cloneObject } from './objects';
import { cloneTimeline, sameTimeline } from './tl-core';

export interface Delta {
  objects: Map<string, { before: SceneObject | null; after: SceneObject | null }>;
  order?: { before: string[]; after: string[] };
  timeline?: { before: Timeline; after: Timeline };
  baseline?: { before: Timeline; after: Timeline };
  selected?: { before: string | null; after: string | null };
  activeCamera?: { before: string; after: string };
}

export interface TxHost {
  readonly doc: Readonly<SceneDoc>;
  readonly baseline: Timeline;
  readonly selected: string | null;
  object(id: string): Readonly<SceneObject> | undefined;
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class Tx {
  private readonly objects = new Map<string, SceneObject | null>();
  private order?: string[];
  private timeline?: Timeline;
  private baseline?: Timeline;
  private selection?: string | null;
  private camera?: string;

  constructor(private readonly host: TxHost) {}

  touch(id: string): void {
    if (this.objects.has(id)) return;
    const o = this.host.object(id);
    this.objects.set(id, o ? cloneObject(o) : null);
  }

  touchOrder(): void {
    this.order ??= this.host.doc.objects.map((o) => o.id);
  }

  touchTimeline(): void {
    this.timeline ??= cloneTimeline(this.host.doc.timeline);
  }

  touchBaseline(): void {
    this.baseline ??= cloneTimeline(this.host.baseline);
  }

  touchSelection(): void {
    if (this.selection === undefined) this.selection = this.host.selected;
  }

  touchCamera(): void {
    this.camera ??= this.host.doc.activeCamera;
  }

  close(): Delta | null {
    const delta: Delta = { objects: new Map() };
    let changed = false;
    for (const [id, before] of this.objects) {
      const live = this.host.object(id);
      const after = live ? cloneObject(live) : null;
      if (sameJson(before, after)) continue;
      delta.objects.set(id, { before, after });
      changed = true;
    }
    if (this.order) {
      const after = this.host.doc.objects.map((o) => o.id);
      if (!sameJson(this.order, after)) {
        delta.order = { before: this.order, after };
        changed = true;
      }
    }
    if (this.timeline && !sameTimeline(this.timeline, this.host.doc.timeline)) {
      delta.timeline = { before: this.timeline, after: cloneTimeline(this.host.doc.timeline) };
      changed = true;
    }
    if (this.baseline && !sameTimeline(this.baseline, this.host.baseline)) {
      delta.baseline = { before: this.baseline, after: cloneTimeline(this.host.baseline) };
      changed = true;
    }
    if (this.camera !== undefined && this.camera !== this.host.doc.activeCamera) {
      delta.activeCamera = { before: this.camera, after: this.host.doc.activeCamera };
      changed = true;
    }
    if (!changed) return null;
    if (this.selection !== undefined && this.selection !== this.host.selected) delta.selected = { before: this.selection, after: this.host.selected };
    return delta;
  }
}
