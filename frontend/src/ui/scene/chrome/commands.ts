import type { Command } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { registerOnce, sceneCommand } from '../view/commands';
import type { SceneFiles } from './files';
import type { Sheet } from './sheet';

interface Extra {
  enabled?: () => boolean;
  checked?: () => boolean;
}

export function registerChromeCommands(ctx: SceneContext, files: SceneFiles, sheet: Sheet): () => void {
  const { editor, store } = ctx;
  const parts = { store, editor };
  const idle = (): boolean => !files.busy;
  const make = (id: string, run: () => void, extra: Extra = {}): Command => sceneCommand(parts, id, run, extra);
  const own = (id: string, label: string, group: string, run: () => void, extra: Extra = {}): Command => {
    const command: Command = {
      id,
      label: () => t(label),
      group,
      run,
      enabled: () => !editor.busy && (extra.enabled ? extra.enabled() : true),
    };
    if (extra.checked) command.checked = extra.checked;
    if (!shortcuts.has(id)) shortcuts.define({ action: id, surface: 'scene', keys: [], group });
    return command;
  };
  return registerOnce([
    make('scene.mode', () => void editor.toggleMode(), { checked: () => editor.mode === 'record' }),
    make('scene.save', () => void ctx.commands.run('save'), { enabled: idle }),
    make('scene.saveCopy', () => void files.saveCopy(), { enabled: idle }),
    own('scene.new', 'New scene', 'File', () => void files.newScene(), { enabled: idle }),
    own('scene.open', 'Open a scene...', 'File', () => void files.openScene(), { enabled: idle }),
    own('scene.revert', 'Revert to saved', 'File', () => void files.revert(), { enabled: () => files.revertible }),
    own('scene.export', 'Export as .fcrft...', 'File', () => void files.exportFile(), { enabled: idle }),
    own('scene.exportGlb', 'Export character as GLB', 'File', () => void import('../output/glb').then((m) => m.exportSelected(ctx)), {
      enabled: () => {
        const id = store.selected;
        return !!id && !!ctx.view.builtFor(id)?.skinned;
      },
    }),
    own('scene.formshot', 'Send scene to FormShot', 'File', () => void import('../output/formshot').then((m) => m.sendFromWindow(ctx, null)), { enabled: () => store.doc.objects.length > 0 }),
    own('scene.outliner','Show or hide the outliner', 'View', () => void editor.setOutlinerOpen(!editor.outlinerOpen), {
      enabled: () => editor.mode === 'build',
      checked: () => editor.outlinerOpen,
    }),
    own('scene.shortcuts', 'Show the scene shortcuts', 'View', () => sheet.toggle(), { checked: () => sheet.isOpen }),
  ]);
}
