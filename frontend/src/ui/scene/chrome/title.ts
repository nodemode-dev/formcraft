import { studios } from '../../../engine/studios';
import { onLanguage } from '../../i18n';
import { titleBar } from '../../titlebar';
import type { SceneContext } from '../context';
import type { SceneFiles } from './files';

const inScene = (): boolean => studios.activeRoot === 'scene';

export function bindTitle(ctx: SceneContext, files: SceneFiles): void {
  const rename = (name: string): Promise<boolean> => files.rename(name);

  const paint = (): void => {
    const bar = titleBar();
    if (!bar) return;
    if (inScene()) {
      bar.setDocument(files.name, ctx.store.dirty);
      bar.setRenamer(rename);
    }
  };

  const release = (): void => {
    const bar = titleBar();
    if (!bar) return;
    bar.setDocument(null, false);
    bar.setRenamer(null);
  };

  ctx.store.on('dirty', paint);
  files.on(paint);
  onLanguage(paint);
  studios.on('active', (id, previous) => {
    const now = studios.rootOf(id) === 'scene';
    const was = studios.rootOf(previous) === 'scene';
    if (now) queueMicrotask(paint);
    else if (was) release();
  });
  paint();
}
