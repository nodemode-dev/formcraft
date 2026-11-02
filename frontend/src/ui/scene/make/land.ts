import * as THREE from 'three';
import type { Media } from '../../../io/api';
import type { ModelRole } from '../../../engine/scene/types';
import { disposeTree } from '../../viewers/stage';
import type { SceneContext } from '../context';
import { fitFactor, loadGlb, measure } from './glb';
import type { Spot } from './types';

const DROP_FROM = 2.2;
const LEVEL = 1e-3;
const SCALE_MIN = 1e-3;
const SCALE_MAX = 1e3;

export function surfaceUnder(ctx: SceneContext, spot: Spot): number {
  const ray = new THREE.Raycaster(new THREE.Vector3(spot.x, spot.y + DROP_FROM, spot.z), new THREE.Vector3(0, -1, 0), 0, DROP_FROM + 0.5);
  let top = spot.y;
  for (const obj of ctx.store.doc.objects) {
    if (obj.kind !== 'model' && obj.kind !== 'shape') continue;
    if (!obj.visible) continue;
    const built = ctx.view.builtFor(obj.id);
    if (!built) continue;
    const targets = built.pickTargets && built.pickTargets.length ? built.pickTargets : [built.root];
    for (const target of targets) {
      const hit = ray.intersectObject(target, true)[0];
      if (hit && hit.point.y > top + LEVEL) top = hit.point.y;
    }
  }
  return top;
}

function facing(ctx: SceneContext, at: Spot): number {
  const eye = ctx.view.camera.position;
  return Math.atan2(eye.x - at.x, eye.z - at.z);
}

export interface LandOptions {
  spot: Spot;
  target: number;
  by: 'longest' | 'height';
  role: ModelRole;
  name: string;
  signal: AbortSignal;
}

export interface Landed {
  id: string;
  scale: number;
  size: THREE.Vector3;
}

export async function landModel(ctx: SceneContext, media: Media, opts: LandOptions): Promise<Landed | null> {
  const loaded = await loadGlb(media, opts.signal);
  let box: THREE.Box3;
  try {
    box = measure(loaded);
  } finally {
    disposeTree(loaded.scene);
  }
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const fit = fitFactor(Math.max(size.x, size.y, size.z));
  const have = (opts.by === 'height' ? size.y : Math.max(size.x, size.y, size.z)) * fit;
  if (!(have > 0)) return null;
  const scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, opts.target / have));
  const floor = surfaceUnder(ctx, opts.spot);
  const at: Spot = { x: opts.spot.x, y: floor, z: opts.spot.z };
  const lift = floor - box.min.y * fit * scale;
  const made = ctx.store.create('model', {
    name: opts.name,
    asset: { $media: media.id },
    role: opts.role,
    transform: { position: [at.x, lift, at.z], rotation: [0, facing(ctx, at), 0], scale: [scale, scale, scale] },
  });
  if (!made) return null;
  return { id: made.id, scale, size: size.clone().multiplyScalar(fit * scale) };
}
