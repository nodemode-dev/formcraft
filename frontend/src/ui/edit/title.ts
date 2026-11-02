import { studios } from '../../engine/studios';
import { onLanguage } from '../i18n';
import { titleBar } from '../titlebar';
import type { EditFiles } from './files';

const inEdit = (): boolean => studios.activeRoot === 'edit';

export function bindTitle(files: EditFiles): void {
  const paint = (): void => {
    const bar = titleBar();
    if (!bar || !inEdit()) return;
    bar.setDocument(files.name, files.dirty);
    bar.setRenamer((name) => files.rename(name));
  };

  const release = (): void => {
    const bar = titleBar();
    if (!bar) return;
    bar.setDocument(null, false);
    bar.setRenamer(null);
  };

  files.on(paint);
  onLanguage(paint);
  studios.on('active', (id, previous) => {
    const now = studios.rootOf(id) === 'edit';
    const was = studios.rootOf(previous) === 'edit';
    if (now) queueMicrotask(paint);
    else if (was) release();
  });
  paint();
}
