import type { ObjectPatch } from '../../../engine/scene/objects';
import type { SceneContext } from '../context';

type Parts = Pick<SceneContext, 'store' | 'editor'>;

interface Open {
  id: string;
  label: string;
  moved: boolean;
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

  close(): boolean {
    const { store, editor } = this.parts;
    const c = this.current;
    this.current = null;
    if (!c || !store.gesturing) return false;
    if (c.moved && !editor.playing && store.has(c.id) && store.tl.hasKeys(c.id)) store.tl.autoKey(c.id, editor.playhead);
    return store.commit();
  }

  cancel(): void {
    const c = this.current;
    this.current = null;
    if (c && this.parts.store.gesturing) this.parts.store.cancel();
  }
}
