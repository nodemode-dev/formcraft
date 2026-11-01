import { insideCanvas, placeAt, placeFit, type Point } from '../../../engine/canvas/geometry';
import { newImageNode } from '../../../engine/canvas/nodes';
import type { CanvasNode } from '../../../engine/canvas/types';
import { importMediaFiles, type Media } from '../../../io/api';
import { t } from '../../i18n';
import { openLibraryPicker } from '../../library/library-modal';
import type { CanvasContext } from '../context';
import { placeModel } from '../model3d/place';
import { setBaseMedia } from './base-image';
import { preload, reason } from './util';

const isImageFile = (f: File): boolean => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);

async function sizeOf(item: Media): Promise<{ width: number; height: number }> {
  if (item.width && item.height) return { width: item.width, height: item.height };
  try {
    return await preload(item.id);
  } catch {
    return { width: 200, height: 200 };
  }
}

export async function addCentred(ctx: CanvasContext, items: readonly Media[]): Promise<number> {
  if (!ctx.store.base) return 0;
  const { width, height } = ctx.store.size;
  const nodes: CanvasNode[] = [];
  for (const item of items) {
    if (item.kind !== 'image') continue;
    const n = await sizeOf(item);
    nodes.push(newImageNode(item.id, placeFit(n.width, n.height, width, height, 0.85)));
  }
  if (!nodes.length) return 0;
  return ctx.store.addNodes(nodes, true).length;
}

export async function uploadAndAdd(ctx: CanvasContext, files: File[]): Promise<void> {
  const images = files.filter(isImageFile);
  if (!images.length) {
    ctx.toast(t('Choose a picture file.'), 'warning', { key: 'canvas-add-none' });
    return;
  }
  try {
    const res = await importMediaFiles(images);
    const n = await addCentred(ctx, res.items);
    if (!n) ctx.toast(t('No picture could be added.'), 'warning', { key: 'canvas-add-none' });
  } catch (err) {
    ctx.toast(reason(err, t('Upload failed. Please try again.')), 'error', { key: 'canvas-upload-failed' });
  }
}

export function pickAndAdd(ctx: CanvasContext): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    if (files.length) void uploadAndAdd(ctx, files);
  });
  input.click();
}

export async function addFromLibrary(ctx: CanvasContext): Promise<void> {
  if (!ctx.store.base) return;
  const picked = await openLibraryPicker({ kinds: ['image', 'model'], max: 12, title: t('Add to the canvas') });
  if (!picked.length) {
    ctx.toast(t('No image selected.'), 'info', { key: 'canvas-pick-none' });
    return;
  }
  const { width, height } = ctx.store.size;
  const centre = { x: width / 2, y: height / 2 };
  const images = picked.filter((m) => m.kind === 'image');
  if (images.length) await addCentred(ctx, images);
  for (const m of picked.filter((x) => x.kind === 'model')) await placeModel(ctx, m, centre);
}

export async function dropMedia(ctx: CanvasContext, items: readonly Media[], clientX: number, clientY: number): Promise<number> {
  if (!ctx.store.base) return 0;
  const at: Point = ctx.stage.clientToCanvas(clientX, clientY);
  const { width, height } = ctx.store.size;
  if (!insideCanvas(at, width, height)) return 0;
  let placed = 0;
  const nodes: CanvasNode[] = [];
  for (const item of items) {
    if (item.kind === 'image') {
      const n = await sizeOf(item);
      nodes.push(newImageNode(item.id, placeAt(n.width, n.height, at, 512)));
    } else if (item.kind === 'model') {
      if (await placeModel(ctx, item, at)) placed++;
    }
  }
  if (nodes.length) placed += ctx.store.addNodes(nodes, true).length;
  return placed;
}

export async function dropFiles(ctx: CanvasContext, files: File[], clientX: number, clientY: number): Promise<void> {
  const images = files.filter(isImageFile);
  if (!images.length) return;
  if (!ctx.store.base) {
    try {
      const res = await importMediaFiles([images[0]]);
      if (res.items[0]) await setBaseMedia(ctx, res.items[0].id);
    } catch (err) {
      ctx.toast(reason(err, t('Upload failed. Please try again.')), 'error', { key: 'canvas-upload-failed' });
    }
    return;
  }
  try {
    const res = await importMediaFiles(images);
    await dropMedia(ctx, res.items, clientX, clientY);
  } catch (err) {
    ctx.toast(reason(err, t('Upload failed. Please try again.')), 'error', { key: 'canvas-upload-failed' });
  }
}

export const DROP_MIME = 'application/x-formcraft-media';
export const DROP_EVENT = 'fc-canvas-drop';
