import { extractPalette, PALETTE_MAX, SAMPLE } from '../../../engine/board/palette';
import { mediaThumbUrl } from '../../../io/api';

const cache = new Map<string, string[] | null>();

export async function paletteOf(mediaId: string, count: number = PALETTE_MAX): Promise<string[] | null> {
  if (cache.has(mediaId)) return cache.get(mediaId) ?? null;
  let result: string[] | null = null;
  try {
    const res = await fetch(mediaThumbUrl(mediaId, 256));
    if (!res.ok) throw new Error('thumb');
    const bitmap = await createImageBitmap(await res.blob(), { resizeWidth: SAMPLE, resizeHeight: SAMPLE, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('canvas');
    g.drawImage(bitmap, 0, 0, SAMPLE, SAMPLE);
    bitmap.close();
    const data = g.getImageData(0, 0, SAMPLE, SAMPLE).data;
    const found = extractPalette(data, count);
    result = found.length ? found : null;
  } catch {
    result = null;
  }
  cache.set(mediaId, result);
  return result;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
