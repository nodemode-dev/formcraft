import * as THREE from 'three';
import { matchingBones } from '../../../engine/scene/bones';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { BONE_NAMES } from '../kit/rig';
import type { ClipInfo } from './inspect';

const ray = new THREE.Raycaster();

export function boneNames(ctx: SceneContext, id: string): string[] | null {
  const bones = ctx.view.builtFor(id)?.skinned?.bones;
  return bones && bones.length > 0 ? bones.map((b) => b.name) : null;
}

export const isTarget = (ctx: SceneContext, id: string): boolean => ctx.store.object(id)?.kind === 'model' && boneNames(ctx, id) !== null;

function nearest(ctx: SceneContext, ids: readonly string[], x: number, y: number): string | null {
  const { view } = ctx;
  const rect = view.canvas.getBoundingClientRect();
  view.camera.updateMatrixWorld();
  ray.layers.mask = view.camera.layers.mask;
  ray.setFromCamera(new THREE.Vector2(((x - rect.left) / Math.max(1, rect.width)) * 2 - 1, -((y - rect.top) / Math.max(1, rect.height)) * 2 + 1), view.camera);
  let best: { id: string; distance: number } | null = null;
  for (const id of ids) {
    const built = view.builtFor(id);
    if (!built) continue;
    const hit = ray.intersectObjects(built.pickTargets?.length ? built.pickTargets : [built.root], true)[0];
    if (hit && (!best || hit.distance < best.distance)) best = { id, distance: hit.distance };
  }
  return best?.id ?? null;
}

export function resolveTarget(ctx: SceneContext, id: string | null, x?: number, y?: number): string | null {
  if (!id) return null;
  const { store } = ctx;
  if (isTarget(ctx, id)) return id;
  if (store.object(id)?.kind !== 'group') return null;
  const inside = store.descendants(id).filter((o) => isTarget(ctx, o.id)).map((o) => o.id);
  if (inside.length <= 1) return inside[0] ?? null;
  if (store.selected && inside.includes(store.selected)) return store.selected;
  return x === undefined || y === undefined ? null : nearest(ctx, inside, x, y);
}

export function fits(ctx: SceneContext, id: string, info: ClipInfo): boolean {
  const names = boneNames(ctx, id);
  if (!names) return false;
  if (info.keys === null || matchingBones(names, info.keys) > 0) return true;
  return ctx.view.builtFor(id)?.skinned?.rig != null && matchingBones(BONE_NAMES, info.keys) > 0;
}

export const MISMATCH = (): string => t('This animation does not fit the character\'s skeleton.');
export const NO_SELECTION = (): string => t('Select a character or rigged model in the scene, then click an animation to add it.');
