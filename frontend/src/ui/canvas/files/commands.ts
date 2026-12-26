import { commands, type Command } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { bridge } from '../../android';
import { confirmAction } from '../../dialogs';
import { t } from '../../i18n';
import { addFromLibrary, pickAndAdd } from '../base/place';
import type { CanvasContext } from '../context';
import type { CanvasFiles } from './files';

export const FILE_ROWS: readonly string[] = ['canvas.new', 'canvas.open', '-', 'canvas.save', 'saveAs', 'canvas.saveCopy', 'canvas.revert', '-', 'canvas.export', ...(bridge() ? [] : ['revealProject']), '-', 'canvas.addFromLibrary', 'canvas.addFromStarter', 'canvas.resetCanvas'];

export async function resetCanvasAsk(ctx: CanvasContext): Promise<boolean> {
  if (!ctx.store.base) return false;
  const ok = await confirmAction('Reset canvas', t('This removes every shape, picture, stroke and mask on this page. The base picture stays. You can undo it.'), 'Reset canvas', true);
  if (!ok) return false;
  return ctx.store.resetCanvas();
}

export function registerFileCommands(ctx: CanvasContext, files: CanvasFiles): void {
  const idle = (): boolean => !files.busy;
  const own = (id: string, label: string, group: string, run: () => void, keys: string[], extra: { enabled?: () => boolean; typing?: boolean } = {}): Command => {
    if (!shortcuts.has(id)) shortcuts.define({ action: id, surface: 'canvas', keys, group, allowWhileTyping: extra.typing === true });
    return { id, label: () => t(label), group, run, enabled: extra.enabled ?? idle };
  };
  const list: Command[] = [
    own('canvas.new', 'New canvas', 'File', () => void files.newCanvas(), []),
    own('canvas.open', 'Open a canvas...', 'File', () => void files.openCanvas(), []),
    own('canvas.save', 'Save canvas', 'File', () => void commands.run('save'), ['Mod+KeyS'], { typing: true }),
    own('canvas.saveCopy', 'Save a copy', 'File', () => void commands.run('saveCopy'), []),
    own('canvas.revert', 'Revert to saved', 'File', () => void files.revert(), [], { enabled: () => files.revertible }),
    own('canvas.export', 'Export as .fcrft...', 'File', () => void files.exportFile(), []),
    own('canvas.addFromLibrary', 'Add from library...', 'Edit', () => void addFromLibrary(ctx), [], { enabled: () => ctx.store.base !== null }),
    own('canvas.resetCanvas', 'Reset canvas', 'Edit', () => void resetCanvasAsk(ctx), [], { enabled: () => ctx.store.base !== null }),
  ];
  const fresh = list.filter((c) => !commands.get(c.id));
  if (fresh.length) commands.register(fresh);
  ctx.resetCanvas = () => void resetCanvasAsk(ctx);
  ctx.uploadImages = () => {
    if (ctx.store.base) pickAndAdd(ctx);
  };
}
