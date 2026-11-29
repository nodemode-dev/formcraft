import type { EditorState } from '../../../engine/scene/editor-state';
import type { SceneStore } from '../../../engine/scene/store';
import type { ViewPort } from './port';

export function createStorePort(store: SceneStore, editor: EditorState): ViewPort {
  const moved = new Set<string>();
  return {
    begin(label) {
      moved.clear();
      store.begin(label);
    },
    preview(id, transform) {
      moved.add(id);
      store.preview(id, { transform });
    },
    commit() {
      const ids = [...moved];
      moved.clear();
      if (ids.length > 1 && !editor.playing) store.autoKeyMany(ids, editor.playhead);
      else if (ids[0] && !editor.playing && store.tl.hasKeys(ids[0])) store.tl.autoKey(ids[0], editor.playhead);
      store.commit();
    },
    cancel() {
      moved.clear();
      store.cancel();
    },
    select(id) {
      store.select(id);
    },
    selection() {
      return store.selection;
    },
    setSelection(ids, primary) {
      store.setSelection(ids, primary);
    },
    persistView(pose) {
      store.setView(pose);
    },
    cameraView(on) {
      editor.setCameraView(on);
    },
  };
}
