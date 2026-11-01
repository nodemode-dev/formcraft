import { studios } from '../../engine/studios';
import type { Media } from '../../io/api';
import { t } from '../i18n';
import { toast } from '../toasts';
import type { SceneContext } from './context';

type Listener = (ctx: SceneContext) => void;

let current: SceneContext | null = null;
let loader: (() => Promise<SceneContext>) | null = null;
const waiting = new Set<Listener>();

export function bindScene(load: () => Promise<SceneContext>): void {
  loader = load;
}

export function announceScene(ctx: SceneContext): void {
  current = ctx;
  for (const fn of Array.from(waiting)) {
    waiting.delete(fn);
    try {
      fn(ctx);
    } catch (err) {
      console.error('[scene] ready', err);
    }
  }
}

export function sceneLoaded(): boolean {
  return current !== null;
}

export function onSceneReady(fn: Listener): () => void {
  if (current) {
    fn(current);
    return () => undefined;
  }
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
  };
}

export function sceneApi(): Promise<SceneContext> {
  if (current) return Promise.resolve(current);
  if (!loader) return Promise.reject(new Error('The Scene studio is not mounted.'));
  return loader();
}

export async function openInScene(media: Media): Promise<string | null> {
  studios.activate('scene');
  try {
    const ctx = await sceneApi();
    const { placeMedia } = await import('./view/place');
    return placeMedia(ctx, media);
  } catch (err) {
    console.error('[scene] open', err);
    toast(t('The Scene studio could not be opened.'), 'error', { key: 'scene-open' });
    return null;
  }
}
