import type * as THREE from 'three';
import type { KitItem } from '../contract';
import { missingModel, packModel } from './model';
import { packStore } from './state';
import { kitItemOf, packThumb } from './thumbs';
import { isPackId, itemIdOf, type PackKind } from './types';

export interface PackKit {
  model(id: string): Promise<THREE.Object3D>;
  thumb(id: string): Promise<string>;
  has(id: string): boolean;
}

export function packKit(items: KitItem[], byId: Map<string, KitItem>): PackKit {
  const sync = (): void => {
    const info = packStore.snapshot.info;
    if (!info) return;
    for (const item of info.items) {
      const row = kitItemOf(item);
      const have = byId.get(row.id);
      if (item.installed && !have) {
        items.push(row);
        byId.set(row.id, row);
      } else if (!item.installed && have) {
        items.splice(items.indexOf(have), 1);
        byId.delete(row.id);
      }
    }
  };
  packStore.on(sync);
  packStore.start();
  return {
    has: (id) => isPackId(id),
    async model(id) {
      await packStore.whenLoaded();
      const item = packStore.item(itemIdOf(id));
      if (!item || !item.installed || item.kind === 'sky') {
        const kind: PackKind = item?.kind === 'character' ? 'character' : 'set';
        return missingModel(kind, item?.name ?? itemIdOf(id));
      }
      return packModel(item);
    },
    thumb: packThumb,
  };
}
