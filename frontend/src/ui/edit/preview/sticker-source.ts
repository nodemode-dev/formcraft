import { stickerRaster } from '../../../engine/edit/stickers';

export const STICKER_PREVIEW_SIZE = 512;

export function stickerSource(key: string): CanvasImageSource | null {
  return stickerRaster(key, STICKER_PREVIEW_SIZE)?.canvas ?? null;
}
