import { queueForEdit } from '../../../engine/edit-handoff';
import { studios } from '../../../engine/studios';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { addStarterItem, type StarterItem } from './api-starter';

let last = '';

export function trackStudios(): void {
  const note = (id: string): void => {
    const root = studios.rootOf(id);
    if (root && studios.get(root)?.kind !== 'library') last = root;
  };
  note(studios.active);
  studios.on('active', (id) => note(id));
}

export function targetStudio(): string {
  const root = studios.activeRoot;
  return root && studios.get(root)?.kind !== 'library' ? root : last;
}

export async function addToLibrary(item: StarterItem, quiet = false): Promise<Media | null> {
  try {
    const m = await addStarterItem(item.uid);
    if (!quiet) toast(t('Added to your library.'), 'success', { key: 'starter-added' });
    return m;
  } catch (err) {
    toast(err instanceof Error ? err.message : t('Could not add this to your library.'), 'error', { key: 'starter-add-failed' });
    return null;
  }
}

async function inScene(item: StarterItem, m: Media): Promise<boolean> {
  if (item.kind === 'hdri' || item.kind === 'texture') {
    studios.activate('scene');
    const [{ sceneApi }, mats, env] = await Promise.all([import('../../scene/bridge'), import('../../scene/materials/use'), import('../../scene/materials/env-map')]);
    const ctx = await sceneApi();
    if (item.kind === 'texture') return mats.applyMaterialMedia(ctx, m) || true;
    if (!(await env.setSceneEnvMap(ctx, m.id, item.file.slice(item.file.lastIndexOf('/') + 1)))) return false;
    toast(t('Set as the scene environment. It is saved with the project.'), 'success', { key: 'starter-used' });
    return true;
  }
  if (m.kind !== 'model' && m.kind !== 'image' && m.kind !== 'video') return false;
  studios.activate('scene');
  const [{ sceneApi }, { addMedia }] = await Promise.all([import('../../scene/bridge'), import('../../scene/presets/sources')]);
  return addMedia(await sceneApi(), [m]).length > 0;
}

async function inCanvas(m: Media): Promise<boolean> {
  if (m.kind !== 'image') return false;
  studios.activate('canvas');
  const [{ canvasApi }, place] = await Promise.all([import('../../canvas/base/bridge'), import('../../canvas/base/place')]);
  const ctx = await canvasApi();
  if (!ctx.store.base) {
    toast(t('Start a canvas page first.'), 'info', { key: 'canvas-drawer-empty' });
    return true;
  }
  await place.addCentred(ctx, [m]);
  return true;
}

async function inBoard(m: Media): Promise<boolean> {
  if (m.kind !== 'image' && m.kind !== 'video') return false;
  studios.activate('board');
  const { dropMediaOnBoard } = await import('../../board');
  return dropMediaOnBoard([m], window.innerWidth / 2, window.innerHeight / 2);
}

function inEdit(m: Media): boolean {
  if (m.kind !== 'video' && m.kind !== 'audio' && m.kind !== 'image') return false;
  queueForEdit([m.id]);
  studios.activate('edit');
  return true;
}

const WHERE: Record<string, string> = { scene: 'Scene', canvas: 'Canvas', board: 'Board', edit: 'Edit' };

export async function useInStudio(item: StarterItem, into?: string): Promise<void> {
  const m = await addToLibrary(item, true);
  if (!m) return;
  const target = into ?? targetStudio();
  let used = false;
  try {
    if (target === 'scene') used = await inScene(item, m);
    else if (target === 'canvas') used = await inCanvas(m);
    else if (target === 'board') used = await inBoard(m);
    else if (target === 'edit') used = inEdit(m);
  } catch (err) {
    console.error('[starter] use', err);
    used = false;
  }
  if (used) return;
  const name = WHERE[target];
  toast(name ? `${t('Added to your library.')} ${t(name)} ${t('cannot use this kind of item yet.')}` : t('Added to your library. Open a studio first to use it there.'), 'info', { key: 'starter-used' });
}
