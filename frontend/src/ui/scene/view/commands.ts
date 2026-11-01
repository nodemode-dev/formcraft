import { commands, type Command } from '../../../engine/commands';
import { actionOpen, gateFacts, sceneAction } from '../../../engine/scene/actions';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

export type CommandParts = Pick<SceneContext, 'store' | 'editor' | 'view'>;

interface Extra {
  enabled?: () => boolean;
  checked?: () => boolean;
}

export function sceneCommand(parts: Pick<CommandParts, 'store' | 'editor'>, id: string, run: () => void, extra: Extra = {}): Command {
  const def = sceneAction(id);
  const command: Command = {
    id,
    label: () => t(def?.label ?? id),
    group: def?.group ?? 'Scene',
    run,
    enabled: () => actionOpen(id, gateFacts(parts.store, parts.editor)) && (extra.enabled ? extra.enabled() : true),
  };
  if (extra.checked) command.checked = extra.checked;
  return command;
}

export function registerOnce(list: readonly Command[]): () => void {
  const fresh = list.filter((c) => !commands.get(c.id));
  return fresh.length ? commands.register(fresh) : () => undefined;
}

export function registerViewCommands(parts: CommandParts): () => void {
  const { store, editor, view } = parts;
  const make = (id: string, run: () => void, extra?: Extra): Command => sceneCommand(parts, id, run, extra);
  return registerOnce([
    make('scene.gizmoMove', () => editor.setGizmoMode('move'), { checked: () => editor.gizmoMode === 'move' }),
    make('scene.gizmoRotate', () => editor.setGizmoMode('rotate'), { checked: () => editor.gizmoMode === 'rotate' }),
    make('scene.gizmoScale', () => editor.setGizmoMode('scale'), { checked: () => editor.gizmoMode === 'scale' }),
    make('scene.toggleSpace', () => editor.toggleSpace(), { checked: () => editor.gizmoSpace === 'local' }),
    make('scene.toggleSnapping', () => editor.toggleSnapping(), { checked: () => editor.snapping }),
    make('scene.grab', () => view.beginGrab(), { enabled: () => view.running && !view.inCameraView && !view.grabbing }),
    make('scene.focus', () => view.focus(), { enabled: () => view.running }),
    make('scene.cameraView', () => view.toggleCameraView(), { checked: () => editor.cameraView }),
    make('scene.stats', () => view.toggleStats(), { checked: () => editor.stats }),
    make('scene.grid', () => editor.toggleGrid(), { checked: () => editor.grid }),
    make('scene.escape', () => editor.escape(store)),
    make('scene.deselect', () => store.select(null)),
  ]);
}
