import type { EditorState } from '../../../engine/scene/editor-state';
import type { SceneStore } from '../../../engine/scene/store';
import type { ViewPort } from './port';

export function createStorePort(store: SceneStore, editor: EditorState): ViewPort {
  let last: string | null = null;
  return {
    begin(label) {
      last = null;
      store.begin(label);
    },
    preview(id, transform) {
      last = id;
      store.preview(id, { transform });
    },
    commit() {
      const id = last;
      last = null;
      if (id && !editor.playing && store.tl.hasKeys(id)) store.tl.autoKey(id, editor.playhead);
      store.commit();
    },
    cancel() {
      last = null;
      store.cancel();
    },
    select(id) {
      store.select(id);
    },
    persistView(pose) {
      store.setView(pose);
    },
    cameraView(on) {
      editor.setCameraView(on);
    },
  };
}
