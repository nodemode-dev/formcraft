import { sceneCommand, registerOnce, type CommandParts } from './commands';

export function registerEditCommands(parts: Pick<CommandParts, 'store' | 'editor'>): () => void {
  const { store } = parts;
  const make = (id: string, run: () => void, enabled?: () => boolean) => sceneCommand(parts, id, run, enabled ? { enabled } : {});
  const picked = (): string | null => store.selected;
  return registerOnce([
    make('scene.undo', () => void store.undo(), () => store.canUndo),
    make('scene.redo', () => void store.redo(), () => store.canRedo),
    make('scene.copy', () => void store.copy(), () => {
      const id = picked();
      return !!id && store.canCopy(id);
    }),
    make('scene.paste', () => void store.paste(), () => store.canPaste),
    make('scene.duplicate', () => void store.duplicate(), () => {
      const id = picked();
      return !!id && store.canCopy(id);
    }),
    make('scene.delete', () => void store.remove(), () => {
      const id = picked();
      return !!id && store.canRemove(id);
    }),
    make('scene.group', () => void store.group(), () => {
      const id = picked();
      return !!id && store.object(id)?.kind !== 'camera';
    }),
    make('scene.ungroup', () => void store.ungroup(), () => {
      const id = picked();
      return !!id && store.object(id)?.kind === 'group';
    }),
  ]);
}
