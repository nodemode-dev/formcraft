import { studios } from '../../../engine/studios';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import type { CanvasContext } from '../context';

type Listener = (ctx: CanvasContext) => void;

let current: CanvasContext | null = null;
let loader: (() => Promise<CanvasContext>) | null = null;
const waiting = new Set<Listener>();

export function bindCanvas(load: () => Promise<CanvasContext>): void {
  loader = load;
}

export function announceCanvas(ctx: CanvasContext): void {
  current = ctx;
  for (const fn of Array.from(waiting)) {
    waiting.delete(fn);
    try {
      fn(ctx);
    } catch (err) {
      console.error('[canvas] ready', err);
    }
  }
}

export const canvasLoaded = (): boolean => current !== null;

export const canvasUnsaved = (): boolean => current?.store.dirty ?? false;

export function onCanvasReady(fn: Listener): () => void {
  if (current) {
    fn(current);
    return () => undefined;
  }
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
  };
}

export function canvasApi(): Promise<CanvasContext> {
  if (current) return Promise.resolve(current);
  if (!loader) return Promise.reject(new Error('The Canvas studio is not mounted.'));
  return loader();
}

export async function canvasReadyToClose(): Promise<boolean> {
  if (!current || !current.store.dirty) return true;
  const { askAboutUnsaved } = await import('../files/files');
  return askAboutUnsaved(current, 'close');
}

export async function editInCanvas(media: Media): Promise<boolean> {
  if (media.kind !== 'image') return false;
  studios.activate('canvas');
  try {
    const ctx = await canvasApi();
    const { startFromMedia } = await import('../files/files');
    return await startFromMedia(ctx, media);
  } catch (err) {
    console.error('[canvas] edit', err);
    toast(t('The Canvas studio could not be opened.'), 'error', { key: 'canvas-open' });
    return false;
  }
}
