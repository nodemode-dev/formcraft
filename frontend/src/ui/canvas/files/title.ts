import { studios } from '../../../engine/studios';
import { onLanguage } from '../../i18n';
import { onSaveState, saveStateOf } from '../../projects/disk';
import { titleBar } from '../../titlebar';
import type { CanvasContext } from '../context';
import type { CanvasFiles } from './files';

const inCanvas = (): boolean => studios.activeRoot === 'canvas';

export function bindTitle(ctx: CanvasContext, files: CanvasFiles): void {
  const paint = (): void => {
    const bar = titleBar();
    if (!bar || !inCanvas()) return;
    bar.setDocument(files.name, saveStateOf(files.id, ctx.store.dirty) !== 'saved');
    bar.setRenamer((name) => files.rename(name));
  };
  const release = (): void => {
    const bar = titleBar();
    if (!bar) return;
    bar.setDocument(null, false);
    bar.setRenamer(null);
  };
  ctx.store.on('dirty', paint);
  files.on(paint);
  onSaveState(paint);
  onLanguage(paint);
  studios.on('active', (id, previous) => {
    const now = studios.rootOf(id) === 'canvas';
    const was = studios.rootOf(previous) === 'canvas';
    if (now) queueMicrotask(paint);
    else if (was) release();
  });
  paint();
}
