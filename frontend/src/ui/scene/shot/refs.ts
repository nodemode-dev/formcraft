import * as THREE from 'three';
import { characters } from '../../../engine/characters';
import { getMedia } from '../../../io/api';
import { metaOf, type MetaMedia } from '../../../io/api-media-meta';
import type { SceneObject } from '../../../engine/scene/types';
import type { SceneContext } from '../context';
import { portraitFor } from '../make/portrait';
import { aspectValue, fovFromFocal } from '../view/framing';

export interface CharacterRef {
  objectId: string;
  name: string;
  imageId: string;
}

const cache = new Map<string, MetaMedia | null>();

async function metaFor(id: string): Promise<MetaMedia | null> {
  if (cache.has(id)) return cache.get(id) ?? null;
  try {
    const m = (await getMedia(id)) as MetaMedia;
    cache.set(id, m);
    return m;
  } catch {
    cache.set(id, null);
    return null;
  }
}

export async function alive(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    const m = (await getMedia(id)) as MetaMedia;
    cache.set(id, m);
    return true;
  } catch {
    cache.set(id, null);
    return false;
  }
}

async function usable(id: string): Promise<string> {
  return id && (await alive(id)) ? id : '';
}

function frustum(ctx: SceneContext): THREE.Frustum | null {
  const { store, view } = ctx;
  const cam = store.object(store.doc.activeCamera);
  const node = view.objectFor(store.doc.activeCamera);
  if (!cam || !node) return null;
  node.updateWorldMatrix(true, false);
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  node.matrixWorld.decompose(p, q, new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(fovFromFocal(cam.camera?.focal ?? 17), aspectValue(store.doc.aspect), 0.05, 2000);
  camera.position.copy(p);
  camera.quaternion.copy(q);
  camera.updateMatrixWorld(true);
  const f = new THREE.Frustum();
  f.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return f;
}

function shown(ctx: SceneContext, o: Readonly<SceneObject>): boolean {
  for (let at: Readonly<SceneObject> | undefined = o; at; at = at.parent ? ctx.store.object(at.parent) : undefined) if (!at.visible) return false;
  return true;
}

export function charactersInFrame(ctx: SceneContext): SceneObject[] {
  const f = frustum(ctx);
  if (!f) return [];
  const out: SceneObject[] = [];
  for (const o of ctx.store.doc.objects) {
    if (o.kind !== 'model' || o.role !== 'character' || !shown(ctx, o)) continue;
    const box = ctx.view.boundsOf(o.id);
    const hit = box ? f.intersectsBox(box) : f.containsPoint(new THREE.Vector3(...o.transform.position));
    if (hit) out.push(o);
  }
  return out;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

async function imageFor(ctx: SceneContext, o: SceneObject): Promise<string> {
  const d = o.data ?? {};
  const direct = text(d.referenceImageId) || text(d.referenceId);
  const hold = await usable(direct);
  if (hold) return hold;
  const saved = text(d.characterId);
  if (saved) return await usable(characters.get(saved)?.imageId ?? '');
  const asset = o.asset && '$media' in o.asset ? o.asset.$media : '';
  if (!asset) return o.asset ? await portraitFor(ctx, o.id) : '';
  const media = await metaFor(asset);
  if (!media) return '';
  const meta = metaOf(media);
  const named = await usable(text(meta.referenceImageId) || text(meta.referenceId));
  if (named) return named;
  const link = text(meta.characterId);
  if (link) return await usable(characters.get(link)?.imageId ?? '');
  const source = text(meta.sourceId);
  if (source) {
    const hit = characters.list().find((c) => c.imageId === source);
    if (hit) return hit.imageId;
    if (await alive(source)) {
      const from = await metaFor(source);
      if (from && from.kind === 'image') return source;
    }
  }
  return await portraitFor(ctx, o.id);
}

export async function characterRefs(ctx: SceneContext, lost?: string[]): Promise<CharacterRef[]> {
  const out: CharacterRef[] = [];
  const seen = new Set<string>();
  for (const o of charactersInFrame(ctx)) {
    const imageId = await usable(await imageFor(ctx, o));
    if (!imageId) {
      lost?.push(o.name);
      continue;
    }
    if (seen.has(imageId)) continue;
    seen.add(imageId);
    out.push({ objectId: o.id, name: o.name, imageId });
  }
  return out;
}
