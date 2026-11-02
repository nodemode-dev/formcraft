import * as THREE from 'three';
import { lookAtEuler } from '../../../engine/scene/matrix';
import type { Vec3 } from '../../../engine/scene/types';
import type { SceneContext } from '../context';
import { packStore } from './state';
import { itemIdOf } from './types';

type Parts = Pick<SceneContext, 'store' | 'view'>;

export interface PlacedSet {
  ok: boolean;
  id: string | null;
}

const EYE = 1.6;
const SMALL = 4;

async function frameInside(ctx: Parts, id: string, walk: Vec3 | null): Promise<void> {
  if (!(await ctx.view.whenBuilt(id))) return;
  const box = ctx.view.boundsOf(id);
  if (!box || box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const floor = Math.max(0, box.min.y);
  const wide = Math.max(size.x, size.z);
  let eye: Vec3;
  let target: Vec3;
  if (walk) {
    eye = [walk[0], floor + walk[1] + EYE, walk[2]];
    const ahead = Math.hypot(centre.x - walk[0], centre.z - walk[2]) > 0.5;
    target = ahead ? [centre.x, floor + EYE * 0.9, centre.z] : [walk[0], floor + EYE * 0.9, walk[2] - 3];
  } else if (wide < SMALL) {
    eye = [centre.x, floor + EYE, centre.z + wide * 1.4 + 1.5];
    target = [centre.x, floor + Math.min(size.y * 0.5, EYE), centre.z];
  } else {
    const back = Math.min(size.z * 0.3, 8);
    eye = [centre.x, floor + EYE, centre.z + back];
    target = [centre.x, floor + EYE * 0.9, centre.z - Math.min(size.z * 0.25, 6)];
  }
  const rotation = lookAtEuler(eye, target);
  ctx.store.setView({ position: eye, rotation });
  const cameras = ctx.store.cameras;
  if (cameras.length === 1 && ctx.store.doc.objects.filter((o) => o.kind !== 'camera').length === 1) {
    ctx.store.update(cameras[0].id, { transform: { position: eye, rotation, scale: [1, 1, 1] } }, { history: false, label: 'Place camera' });
  }
  ctx.view.requestRender();
}

export function placePackSet(ctx: Parts, kitId: string, name: string): PlacedSet {
  const made = ctx.store.create('model', { name, asset: { kit: kitId }, role: 'set', transform: { position: [0, 0, 0] } });
  if (!made) return { ok: false, id: null };
  void frameInside(ctx, made.id, packStore.item(itemIdOf(kitId))?.walk ?? null);
  return { ok: true, id: made.id };
}
