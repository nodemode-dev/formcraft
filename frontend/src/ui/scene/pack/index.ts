import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { mountSky } from './sky';
import { packStore } from './state';
import { isPackId, itemIdOf } from './types';

export { placePackSet } from './place';
export { packStore } from './state';

type Parts = Pick<SceneContext, 'store' | 'view'>;

export function packRefs(ctx: Pick<SceneContext, 'store'>): string[] {
  const ids = new Set<string>();
  for (const o of ctx.store.doc.objects) {
    if (o.asset && 'kit' in o.asset && isPackId(o.asset.kit)) ids.add(itemIdOf(o.asset.kit));
  }
  const sky = ctx.store.doc.skybox as string;
  if (isPackId(sky)) ids.add(itemIdOf(sky));
  return [...ids];
}

export function packNote(ctx: Pick<SceneContext, 'store'>): string | null {
  const ids = packRefs(ctx);
  if (ids.length === 0) return null;
  const names = ids.map((id) => packStore.item(id)?.name ?? id);
  return t('This scene uses starter pack items ({names}). They are not copied into the file; install the starter pack on the other computer to see them.').replace('{names}', () => names.join(', '));
}

function isMissing(ctx: Parts, id: string): boolean {
  const root = ctx.view.builtFor(id)?.root;
  let found = false;
  root?.traverse((n) => {
    if (n.userData.packMissing === true) found = true;
  });
  return found;
}

function rebuildInstalled(ctx: Parts): void {
  for (const o of ctx.store.doc.objects) {
    if (!o.asset || !('kit' in o.asset) || !isPackId(o.asset.kit)) continue;
    if (!packStore.item(itemIdOf(o.asset.kit))?.installed || !isMissing(ctx, o.id)) continue;
    const keep = o.asset;
    ctx.store.update(o.id, { asset: null }, { history: false });
    ctx.store.update(o.id, { asset: keep }, { history: false });
  }
}

export function mountPack(ctx: SceneContext): void {
  packStore.start();
  mountSky(ctx);
  packStore.on(() => rebuildInstalled(ctx));
}
