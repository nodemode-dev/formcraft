import { clampRectToCanvas, unionBounds, type Rect } from '../../../engine/canvas/geometry';
import { t } from '../../i18n';
import { saveBlob } from '../../save-media';
import type { CanvasContext } from '../context';

export type ExportFormat = 'png' | 'jpeg' | 'webp';

export interface ExportOptions {
  scale?: number;
  selection?: boolean;
}

const MIME: Record<ExportFormat, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT: Record<ExportFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const KEY = 'canvas-export';

function selectionRect(ctx: CanvasContext): Rect | null {
  const box = unionBounds(ctx.store.selectedNodes());
  if (!box) return null;
  const s = ctx.store.size;
  const r = clampRectToCanvas(box, s.width, s.height);
  return r.width >= 1 && r.height >= 1 ? r : null;
}

export async function renderCanvas(ctx: CanvasContext, format: ExportFormat, opts: ExportOptions = {}): Promise<Blob> {
  const { composite } = await ctx.bake();
  const bitmap = await createImageBitmap(composite);
  try {
    const crop = opts.selection ? selectionRect(ctx) : null;
    const src = crop ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    const scale = Math.max(0.05, Math.min(4, opts.scale ?? 1));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    if (format === 'png' && scale === 1 && !crop) return composite;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new Error(t('The canvas could not be encoded.'));
    if (format === 'jpeg') {
      g.fillStyle = ctx.store.background || '#ffffff';
      g.fillRect(0, 0, w, h);
    }
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, src.x, src.y, src.width, src.height, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, MIME[format], 0.92));
    c.width = 0;
    c.height = 0;
    if (!blob) throw new Error(t('The canvas could not be encoded.'));
    return blob;
  } finally {
    bitmap.close();
  }
}

export async function exportCanvas(ctx: CanvasContext, format: ExportFormat, opts: ExportOptions = {}): Promise<void> {
  if (!ctx.store.base) return;
  if (opts.selection && !selectionRect(ctx)) {
    ctx.toast(t('Select something on the canvas first.'), 'info', { key: KEY });
    return;
  }
  try {
    const blob = await renderCanvas(ctx, format, opts);
    await saveBlob(blob, `canvas.${EXT[format]}`, 'Export canvas');
  } catch (err) {
    ctx.toast(err instanceof Error && err.message ? err.message : t('The canvas could not be exported.'), 'error', { key: KEY });
  }
}

export async function copyCanvas(ctx: CanvasContext, opts: ExportOptions = {}): Promise<void> {
  if (!ctx.store.base) return;
  try {
    const blob = await renderCanvas(ctx, 'png', opts);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    ctx.toast(t('Copied the canvas as a picture.'), 'success', { key: KEY });
  } catch {
    ctx.toast(t('The picture could not be copied.'), 'error', { key: KEY });
  }
}
