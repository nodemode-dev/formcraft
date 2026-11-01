import { studios } from '../../../engine/studios';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import type { CanvasContext } from '../context';
import { askAboutUnsaved, startFromMedia } from '../files/files';

type Listener = (ctx: CanvasContext) => void;

let current: CanvasContext | null = null;
const waiting = new Set<Listener>();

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

export function canvasApi(waitMs = 4000): Promise<CanvasContext> {
  if (current) return Promise.resolve(current);
  return new Promise<CanvasContext>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      off();
      reject(new Error('The Canvas studio is not mounted.'));
    }, waitMs);
    const off = onCanvasReady((ctx) => {
      window.clearTimeout(timer);
      resolve(ctx);
    });
  });
}

export async function canvasReadyToClose(): Promise<boolean> {
  if (!current || !current.store.dirty) return true;
  return askAboutUnsaved(current, 'close');
}

export async function editInCanvas(media: Media): Promise<boolean> {
  if (media.kind !== 'image') return false;
  studios.activate('canvas');
  try {
    const ctx = await canvasApi();
    return await startFromMedia(ctx, media);
  } catch (err) {
    console.error('[canvas] edit', err);
    toast(t('The Canvas studio could not be opened.'), 'error', { key: 'canvas-open' });
    return false;
  }
}
