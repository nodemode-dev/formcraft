import * as THREE from 'three';
import { matchingBones } from '../../../engine/scene/bones';
import { DEFAULT_STRIP_SEC, type ClipSource } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import type { ClipInfo } from './inspect';

export type Added = { ok: true; start: number } | { ok: false; reason: string };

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
  return info.keys === null || matchingBones(names, info.keys) > 0;
}

export const MISMATCH = (): string => t('This animation does not fit the character\'s skeleton.');
export const NO_SELECTION = (): string => t('Select a character or rigged model in the scene, then click an animation to add it.');

export function addClip(ctx: SceneContext, id: string, source: ClipSource, name: string, info: ClipInfo, at?: number): Added {
  const { store, editor } = ctx;
  const tl = store.timeline;
  const frame = 1 / (tl.fps || 30);
  const real = info.seconds > 0 ? info.seconds : DEFAULT_STRIP_SEC;
  const length = Math.min(Math.max(real, frame), tl.duration);
  const own = !store.gesturing;
  if (own) store.begin(`${t('Add')} ${name}`);
  let r = store.tl.addStrip(id, source, name, { start: at, length, loop: info.loop });
  if (!r.ok && r.code === 'no-room' && length > DEFAULT_STRIP_SEC) r = store.tl.addStrip(id, source, name, { start: at, length: DEFAULT_STRIP_SEC, loop: info.loop });
  if (r.ok && r.id && info.seconds > 0 && Math.abs(length - info.seconds) < frame) store.tl.fitStrip(r.id, info.seconds);
  if (own) {
    if (r.ok) store.commit();
    else store.cancel();
  }
  if (!r.ok) return { ok: false, reason: r.code === 'no-room' ? t('There is no room left on this character\'s timeline for that animation.') : t(r.reason) };
  if (store.selected !== id) store.select(id);
  editor.setTimelineOpen(true);
  if (r.id) editor.setTimelinePick({ kind: 'strip', objectId: id, id: r.id });
  ctx.view.requestRender();
  return { ok: true, start: r.value ?? 0 };
}
