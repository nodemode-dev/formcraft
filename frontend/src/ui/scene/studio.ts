import { commands } from '../../engine/commands';
import { blankScene } from '../../engine/scene/doc';
import { defineSceneShortcuts } from '../../engine/scene/actions';
import { EditorState } from '../../engine/scene/editor-state';
import { SceneStore } from '../../engine/scene/store';
import { shortcuts } from '../../engine/shortcuts';
import { mediaFileUrl } from '../../io/api';
import { toast } from '../toasts';
import { mountChrome } from './chrome';
import type { SceneContext, SceneShell } from './context';
import { kit } from './kit';
import { BUILDERS } from './objects';
import { mountOutput } from './output';
import { mountPanels } from './panels';
import { mountPose } from './pose';
import { mountPresets } from './presets';
import { mountShot } from './shot';
import { mountTimeline } from './timeline';
import { mountWorld } from './world';
import { mountPack } from './pack';
import { mountEnvMap } from './materials/env-map';
import { SceneView, registerEditCommands, registerViewCommands } from './view';
import { createStorePort } from './view/store-port';

function mountParts(ctx: SceneContext): void {
  mountChrome(ctx);
  mountOutput(ctx);
  mountPanels(ctx);
  mountPresets(ctx);
  mountWorld(ctx);
  mountPack(ctx);
  mountEnvMap(ctx);
  mountPose(ctx);
  mountTimeline(ctx);
  mountShot(ctx);
  ctx.commands.refresh();
}

function bindEditorPrefs(store: SceneStore, editor: EditorState): void {
  let applying = false;
  const apply = (): void => {
    const p = store.doc.editorPrefs;
    if (!p) return;
    applying = true;
    editor.viewport.restore(p);
    if (typeof p.overlays?.grid === 'boolean') editor.setGrid(p.overlays.grid);
    if (typeof p.snapping === 'boolean') editor.setSnapping(p.snapping);
    if (p.snap) editor.setSnapSteps(p.snap);
    applying = false;
  };
  const save = (): void => {
    if (applying) return;
    const shown = editor.viewport.saved();
    store.setEditorPrefs({ ...shown, overlays: { ...shown.overlays, grid: editor.grid }, snapping: editor.snapping, snap: { ...editor.snapSteps } });
  };
  store.on('reset', apply);
  editor.viewport.on('display', save);
  editor.on('gizmo', save);
  editor.on('grid', save);
  apply();
}

export function startStudio(shell: SceneShell): SceneContext {
  defineSceneShortcuts(shortcuts);
  const store = new SceneStore(blankScene());
  const editor = new EditorState(store);
  bindEditorPrefs(store, editor);
  const view = new SceneView({
    stage: shell.stage,
    frame: shell.slots.frame,
    overlay: shell.slots.overlay,
    top: shell.top,
    source: store,
    editor,
    port: createStorePort(store, editor),
    builders: BUILDERS,
    kit,
    mediaUrl: mediaFileUrl,
  });
  const ctx: SceneContext = { store, editor, view, kit, slots: shell.slots, host: shell.host, toast, commands };
  registerViewCommands(ctx);
  registerEditCommands(ctx);
  mountParts(ctx);
  return ctx;
}
