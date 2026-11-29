import type { ObjectPatch } from '../../../engine/scene/objects';
import type { SceneContext } from '../context';

type Parts = Pick<SceneContext, 'store' | 'editor'>;

interface Open {
  id: string;
  label: string;
  moved: boolean;
  others?: Set<string>;
}

export class EditRun {
  private current: Open | null = null;

  constructor(private readonly parts: Parts) {}

  get open(): boolean {
    return this.current !== null && this.parts.store.gesturing;
  }

  preview(id: string, label: string, patch: ObjectPatch): boolean {
    const { store } = this.parts;
    const c = this.current;
    if (!c || !store.gesturing || c.id !== id || c.label !== label) {
      this.close();
      store.begin(label);
      this.current = { id, label, moved: false };
    }
    if (patch.transform && this.current) this.current.moved = true;
    return store.preview(id, patch);
  }

  previewAll(label: string, entries: ReadonlyArray<readonly [string, ObjectPatch]>): void {
    if (!entries.length) return;
    this.preview(entries[0][0], label, entries[0][1]);
    const c = this.current;
    for (const [id, patch] of entries.slice(1)) {
      this.parts.store.preview(id, patch);
      if (c && patch.transform) (c.others ??= new Set()).add(id);
    }
  }

  close(): boolean {
    const { store, editor } = this.parts;
    const c = this.current;
    this.current = null;
    if (!c || !store.gesturing) return false;
    if (c.moved && !editor.playing) {
      if (c.others) store.autoKeyMany([c.id, ...c.others], editor.playhead);
      else if (store.has(c.id) && store.tl.hasKeys(c.id)) store.tl.autoKey(c.id, editor.playhead);
    }
    return store.commit();
  }

  cancel(): void {
    const c = this.current;
    this.current = null;
    if (c && this.parts.store.gesturing) this.parts.store.cancel();
  }
}
