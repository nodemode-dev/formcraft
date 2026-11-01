import { blankBase } from '../../../engine/canvas/doc';
import { t } from '../../i18n';
import type { CanvasContext } from '../context';
import { preload, reason } from './util';

export async function setBaseMedia(ctx: CanvasContext, mediaId: string): Promise<boolean> {
  const token = ctx.store.nextLoad();
  try {
    const size = await preload(mediaId);
    if (!ctx.store.isCurrentLoad(token)) return false;
    return ctx.store.setBase({ kind: 'media', $media: mediaId, width: size.width, height: size.height }, token);
  } catch (err) {
    if (ctx.store.isCurrentLoad(token)) ctx.toast(reason(err, t('The picture could not be loaded.')), 'error', { key: 'canvas-base-failed' });
    return false;
  }
}

export function setBlankBase(ctx: CanvasContext, width: number, height: number): boolean {
  return ctx.store.setBase(blankBase(width, height));
}
