import type * as THREE from 'three';
import type { SceneEnvironment } from '../../../engine/scene/types';
import { ApiError, type Media } from '../../../io/api';
import { confirmAction } from '../../dialogs';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { completeWorld } from './api';
import { openLibraryPicker } from '../../library/library-modal';
import { isWorld, lacking, worldMetaOf, type WorldMeta } from './meta';
import { mountRow, type EnvRow } from './row';
import { createRuntime, placeCameras, runtimeOf, sync } from './state';

export { isWorld, worldMetaOf } from './meta';

type WorldParts = Pick<SceneContext, 'store' | 'editor' | 'view' | 'toast'>;

const nameOf = (media: Media): string => media.name.replace(/\.[a-z0-9]{1,8}$/i, '').trim() || media.id;

function describe(media: Media, meta: WorldMeta): SceneEnvironment {
  return {
    asset: { $media: media.id },
    collider: meta.collider ? { $media: meta.collider } : null,
    pano: meta.pano ? { $media: meta.pano } : null,
    scale: meta.scale !== null && meta.scale > 0 ? meta.scale : 1,
    groundOffset: meta.groundOffset ?? 0,
    name: nameOf(media).slice(0, 80),
  };
}

function reason(err: unknown): string {
  return err instanceof ApiError && err.message ? err.message : t('The world could not be completed.');
}

async function complete(ctx: WorldParts, media: Media): Promise<Media> {
  try {
    const next = await completeWorld(media.id);
    return worldMetaOf(next) ? next : media;
  } catch (err) {
    ctx.toast(reason(err), 'error', { key: 'scene-world-complete' });
    return media;
  }
}

async function offer(ctx: WorldParts, media: Media, meta: WorldMeta): Promise<Media> {
  const gaps = lacking(meta);
  if (!meta.worldId || (!gaps.scale && !gaps.collider)) return media;
  const what = gaps.scale && gaps.collider ? t('its true size and floor mesh') : gaps.scale ? t('its true size') : t('its floor mesh');
  const text = t('This world is missing {what}. World Labs can supply them, so the world sits at the right size and things can stand on its floor.').replace('{what}', () => what);
  const yes = await confirmAction('Complete this world', text, 'Complete from World Labs', false, 'Use as it is');
  return yes ? complete(ctx, media) : media;
}

export async function setEnvironment(ctx: WorldParts, media: Media): Promise<boolean> {
  const first = worldMetaOf(media);
  const rt = runtimeOf(ctx);
  if (!first || !rt) return false;
  if (ctx.editor.busy) {
    ctx.toast(t('A capture is running. Try again when it finishes.'), 'warning', { key: 'scene-place' });
    return false;
  }
  const had = ctx.store.doc.environment;
  if (had && had.asset.$media !== media.id) {
    const text = t('This scene already has "{name}" as its environment. Replace it with "{next}"?').replace('{name}', () => had.name).replace('{next}', () => nameOf(media));
    if (!(await confirmAction('Replace the environment', text, 'Replace', false, 'Keep it'))) return false;
  }
  const done = await offer(ctx, media, first);
  const meta = worldMetaOf(done) ?? first;
  if (ctx.editor.mode === 'record') ctx.editor.setMode('build');
  ctx.store.setEnvironment(describe(done, meta));
  const ok = await sync(rt);
  if (ok) placeCameras(rt);
  return ok;
}

export function clearEnvironment(ctx: Pick<SceneContext, 'store'>): boolean {
  return ctx.store.setEnvironment(null);
}

export function whenEnvironmentReady(ctx: Pick<SceneContext, 'store'>): Promise<boolean> {
  return runtimeOf(ctx)?.ready ?? Promise.resolve(true);
}

export function environmentTexture(ctx: Pick<SceneContext, 'store'>): THREE.Texture | null {
  return runtimeOf(ctx)?.loaded?.light ?? null;
}

function notes(env: SceneEnvironment | null): string[] {
  if (!env) return [];
  const out: string[] = [];
  if (!env.collider) out.push(t('no floor mesh'));
  if (env.scale === 1 && env.groundOffset === 0) out.push(t('size unknown'));
  return out;
}

export function mountWorld(ctx: SceneContext): void {
  const rt = createRuntime(ctx);
  let row: EnvRow | null = null;
  const paint = (): void => {
    const env = ctx.store.doc.environment;
    row?.fill(env ? env.name : null, notes(env));
  };
  const mend = async (): Promise<void> => {
    const env = ctx.store.doc.environment;
    if (!env) return;
    const media = { id: env.asset.$media, name: env.name, kind: 'splat' } as Media;
    const gotten = await completeWorld(media.id).catch((err: unknown) => {
      ctx.toast(reason(err), 'error', { key: 'scene-world-complete' });
      return null;
    });
    const meta = gotten ? worldMetaOf(gotten) : null;
    if (!gotten || !meta) return;
    ctx.store.setEnvironment({ ...describe(gotten, meta), name: env.name });
  };
  const choose = async (): Promise<void> => {
    const picked = await openLibraryPicker({ kinds: ['splat'], max: 1, title: t('Choose a world') });
    const media = picked[0];
    if (!media) return;
    if (!isWorld(media)) ctx.toast(t('This file is not a world. Make one on the World page, or add it as an object.'), 'warning', { key: 'scene-world-pick' });
    else void setEnvironment(ctx, media);
  };
  row = mountRow(ctx, { add: () => void choose(), remove: () => void clearEnvironment(ctx), complete: () => void mend() });
  ctx.store.on('reset', () => {
    paint();
    void sync(rt);
  });
  ctx.store.on('env', (keys) => {
    if (!keys.includes('environment')) return;
    paint();
    void sync(rt);
  });
  paint();
  void sync(rt);
}
