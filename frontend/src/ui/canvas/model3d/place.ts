import { DEFAULT_MODEL_VIEW } from '../../../engine/canvas/doc';
import type { Point } from '../../../engine/canvas/geometry';
import { newModelNode } from '../../../engine/canvas/nodes';
import { mediaFileUrl, type Media } from '../../../io/api';
import { t } from '../../i18n';
import { importBlob } from '../../tools/hidden-import';
import type { CanvasContext } from '../context';
import { reason, stamp } from '../base/util';
import { NATIVE, renderModel } from './render';

export const MODEL_FRACTION = 0.25;

export function modelSide(canvasWidth: number, canvasHeight: number): number {
  return Math.max(16, Math.min(NATIVE, Math.round(Math.min(canvasWidth, canvasHeight) * MODEL_FRACTION)));
}

export async function placeModel(ctx: CanvasContext, media: Media, at: Point): Promise<boolean> {
  if (media.kind !== 'model' || !ctx.store.base) return false;
  const dismiss = ctx.toast(t('Loading the 3D model'), 'info', { key: 'canvas-model-load', ms: 60000 });
  try {
    const png = await renderModel(mediaFileUrl(media.id), DEFAULT_MODEL_VIEW);
    const render = await importBlob(png, `canvas-model-${stamp()}.png`, { hidden: true });
    const { width, height } = ctx.store.size;
    const side = modelSide(width, height);
    const node = newModelNode(media.id, render.id, { x: at.x - side / 2, y: at.y - side / 2, width: side, height: side }, DEFAULT_MODEL_VIEW);
    ctx.store.addNode(node, true);
    dismiss();
    ctx.toast(t('3D model added.'), 'success', { key: 'canvas-model-ok' });
    return true;
  } catch (err) {
    dismiss();
    ctx.toast(reason(err, t('The 3D model could not be drawn.')), 'error', { key: 'canvas-model-failed' });
    return false;
  }
}
