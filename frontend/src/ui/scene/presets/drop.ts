import { t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import type { SceneContext } from '../context';
import { spotInFront, spotUnder } from './place';
import { addMedia, placeable } from './sources';

export async function dropFiles(ctx: SceneContext, files: File[], clientX: number, clientY: number): Promise<string[]> {
  if (!files.length) return [];
  const over = document.elementFromPoint(clientX, clientY) === ctx.view.canvas;
  const spot = over ? spotUnder(ctx, clientX, clientY) : spotInFront(ctx);
  const items = await importMediaFiles(files);
  if (items.length && !placeable(items).length) {
    ctx.toast(t('Only 3D models, worlds, images and videos can be placed in a scene.'), 'warning', { key: 'scene-drop' });
    return [];
  }
  return addMedia(ctx, items, spot);
}
