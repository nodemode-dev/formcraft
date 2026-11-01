import { commands } from '../../engine/commands';
import { blankScene } from '../../engine/scene/doc';
import { defineSceneShortcuts } from '../../engine/scene/actions';
import { EditorState } from '../../engine/scene/editor-state';
import { SceneStore } from '../../engine/scene/store';
import { shortcuts } from '../../engine/shortcuts';
import { mediaFileUrl } from '../../io/api';
import { toast } from '../toasts';
import type { SceneContext, SceneShell } from './context';
import { kit } from './kit';
import { BUILDERS } from './objects';
import { SceneView, registerEditCommands, registerViewCommands } from './view';
import { createStorePort } from './view/store-port';

function mountParts(ctx: SceneContext): void {
  // wave 2: one call per part, e.g. mountChrome(ctx);
  ctx.commands.refresh();
}

export function startStudio(shell: SceneShell): SceneContext {
  defineSceneShortcuts(shortcuts);
  const store = new SceneStore(blankScene());
  const editor = new EditorState(store);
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
