import * as THREE from 'three';
import { MAX_CAMERAS, type ModelRole, type PackSkyId, type ShapeKey } from '../../../engine/scene/types';
import { placePackSet } from '../pack/place';
import { isPackId } from '../pack/types';
import type { Media } from '../../../io/api';
import { roleOf } from '../../../io/api-media-meta';
import { t } from '../../i18n';
import { modelFormat } from '../../viewers/kinds';
import type { SceneContext } from '../context';
import { isWorld, setEnvironment } from '../world';
import type { PresetCard } from './catalogue';

export type PlaceParts = Pick<SceneContext, 'store' | 'editor' | 'view' | 'toast'>;

export interface Spot {
  x: number;
  y: number;
  z: number;
}

const PLACE_DISTANCE = 4;
const PLANE_LIFT = 0.5;
const LIGHT_LIFT = 2.5;
const CLEAR = 0.5;
const REACH_MAX = 3;
const SPREAD = 0.85;
const TRIES = 14;
const SHAPE_REST: Record<ShapeKey, number> = { cube: 0.5, sphere: 0.5, cylinder: 1, torus: 0.75, cone: 0.5, capsule: 1 };
const CROWDING = new Set(['shape', 'model', 'image', 'video', 'splat', 'group']);
const SPLAT_FORMATS = new Set(['spz', 'ply', 'splat', 'ksplat', 'sog']);
const MODEL_ROLES = new Set<string>(['object', 'character', 'creature', 'set']);

function crowded(ctx: PlaceParts, spot: Spot): boolean {
  return ctx.store.doc.objects.some((o) => {
    if (o.parent || !CROWDING.has(o.kind)) return false;
    const box = ctx.view.boundsOf(o.id);
    const extent = box ? Math.max(box.max.x - box.min.x, box.max.z - box.min.z) : 0;
    const reach = box && extent <= REACH_MAX * 2 ? extent / 2 + CLEAR / 2 : CLEAR;
    const centre = box ? box.getCenter(new THREE.Vector3()) : null;
    const dx = (centre ? centre.x : o.transform.position[0]) - spot.x;
    const dz = (centre ? centre.z : o.transform.position[2]) - spot.z;
    return Math.hypot(dx, dz) < Math.max(CLEAR, reach);
  });
}

export function clearSpot(ctx: PlaceParts, spot: Spot): Spot {
  const e = ctx.view.camera.matrixWorld.elements;
  const len = Math.hypot(e[0], e[2]) || 1;
  const rx = e[0] / len;
  const rz = e[2] / len;
  let step = 0;
  let at = spot;
  while (step < TRIES && crowded(ctx, at)) {
    step++;
    const side = step % 2 === 1 ? 1 : -1;
    const reach = Math.ceil(step / 2) * SPREAD * side;
    at = { x: spot.x + rx * reach, y: spot.y, z: spot.z + rz * reach };
  }
  return step >= TRIES ? spot : at;
}

export function spotInFront(ctx: PlaceParts): Spot {
  const p = ctx.view.floorInFront(PLACE_DISTANCE);
  return clearSpot(ctx, { x: p.x, y: p.y, z: p.z });
}

export function spotUnder(ctx: PlaceParts, clientX: number, clientY: number): Spot {
  const hit = ctx.view.hitAt(clientX, clientY);
  return { x: hit.point.x, y: hit.point.y, z: hit.point.z };
}

export function turnToCamera(ctx: PlaceParts, at: Spot): number {
  const eye = ctx.view.camera.position;
  return Math.atan2(eye.x - at.x, eye.z - at.z);
}

function ready(ctx: PlaceParts): boolean {
  if (ctx.editor.busy) {
    ctx.toast(t('A capture is running. Try again when it finishes.'), 'warning', { key: 'scene-place' });
    return false;
  }
  if (ctx.editor.mode === 'record') ctx.editor.setMode('build');
  return true;
}

export interface Placed {
  ok: boolean;
  id: string | null;
}

const NOT_PLACED: Placed = { ok: false, id: null };
const made = (object: { id: string } | null): Placed => (object ? { ok: true, id: object.id } : NOT_PLACED);

const putWater = (ctx: PlaceParts, at: Spot): Placed => made(ctx.store.create('water', { transform: { position: [at.x, at.y, at.z] } }));

const putLight = (ctx: PlaceParts, at: Spot): Placed =>
  made(ctx.store.create('light', { transform: { position: [at.x, at.y + LIGHT_LIFT, at.z] }, light: { intensity: 10, distance: 30 } }));

export function addExtra(ctx: PlaceParts, what: 'camera' | 'light' | 'water'): Placed {
  if (!ready(ctx)) return NOT_PLACED;
  if (what === 'camera') {
    const camera = ctx.store.create('camera');
    if (!camera) ctx.toast(t('A scene holds at most {n} cameras.').replace('{n}', String(MAX_CAMERAS)), 'warning', { key: 'scene-place' });
    return made(camera);
  }
  const at = spotInFront(ctx);
  return what === 'water' ? putWater(ctx, at) : putLight(ctx, at);
}

export function addPreset(ctx: PlaceParts, card: PresetCard, at: Spot): Placed {
  if (!ready(ctx)) return NOT_PLACED;
  const item = card.kit;
  if (card.kind === 'sky') {
    if (item && isPackId(item.id)) {
      ctx.store.setSkybox(item.id as PackSkyId);
      return { ok: true, id: null };
    }
    if (!item?.skybox) return NOT_PLACED;
    ctx.store.setSkybox(item.skybox);
    return { ok: true, id: null };
  }
  const position = (y = at.y): [number, number, number] => [at.x, y, at.z];
  if (card.kind === 'water') return putWater(ctx, at);
  if (card.kind === 'light') return putLight(ctx, at);
  if (card.kind === 'shape' && item?.shape) {
    return made(ctx.store.create('shape', { name: card.name, shape: item.shape, transform: { position: position(at.y + SHAPE_REST[item.shape]) } }));
  }
  if (card.kind === 'model' && item) {
    if (isPackId(item.id) && item.role === 'set') return placePackSet(ctx, item.id, card.name);
    const turns = item.role === 'character' || item.role === 'creature';
    const placed = made(
      ctx.store.create('model', {
        name: card.name,
        asset: { kit: item.id },
        role: item.role ?? 'object',
        transform: { position: position(), rotation: [0, turns ? turnToCamera(ctx, at) : 0, 0] },
      }),
    );
    const { id } = placed;
    if (id && item.role === 'character') void ctx.view.whenBuilt(id).then((built) => void (built && ctx.view.frameClear(id)));
    return placed;
  }
  return NOT_PLACED;
}

function nameOf(media: Media): string {
  const base = media.name.replace(/\.[a-z0-9]{1,8}$/i, '').trim();
  return base || media.id;
}

function extension(name: string): string {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
}

const SAME = 1e-6;
const LIFT_MIN = 1e-4;

async function restOnFloor(ctx: PlaceParts, id: string, at: Spot): Promise<void> {
  if (!(await ctx.view.whenBuilt(id))) return;
  const object = ctx.store.object(id);
  const box = ctx.view.boundsOf(id);
  if (!object || !box) return;
  const [x, y, z] = object.transform.position;
  if (Math.abs(x - at.x) > SAME || Math.abs(y - at.y) > SAME || Math.abs(z - at.z) > SAME) return;
  const lift = at.y - box.min.y;
  if (!Number.isFinite(lift) || Math.abs(lift) < LIFT_MIN) return;
  ctx.store.setTransform(id, { position: [x, y + lift, z] }, { history: false });
}

const rested = new WeakMap<object, Map<string, Spot>>();

function keepResting(ctx: PlaceParts, id: string, at: Spot): void {
  let spots = rested.get(ctx.store);
  if (!spots) {
    const fresh = new Map<string, Spot>();
    spots = fresh;
    rested.set(ctx.store, fresh);
    ctx.store.on('added', (added, reason) => {
      const again = reason === 'redo' ? fresh.get(added) : undefined;
      if (again) void restOnFloor(ctx, added, again);
    });
    ctx.store.on('reset', () => fresh.clear());
  }
  spots.set(id, at);
  void restOnFloor(ctx, id, at);
}

export async function knowCharacter(ctx: PlaceParts, id: string): Promise<void> {
  const built = await ctx.view.whenBuilt(id);
  if (built?.skinned?.humanoid && ctx.store.object(id)?.role === 'object') ctx.store.update(id, { role: 'character' }, { history: false });
}

export function placeMedia(ctx: PlaceParts, media: Media, spot?: Spot): string | null {
  if (!ready(ctx)) return null;
  const at = spot ?? spotInFront(ctx);
  const asset = { $media: media.id };
  const name = nameOf(media);
  if (media.kind === 'model') {
    const format = modelFormat(media);
    if (format === 'obj' || format === 'stl') {
      const dismiss = ctx.toast(t('Loading the 3D model'), 'info', { key: 'scene-place', ms: 60000 });
      void import('../../viewers/library-glb')
        .then(({ libraryGlb }) => libraryGlb(media, format))
        .then((glb) => {
          dismiss();
          placeMedia(ctx, glb, at);
        })
        .catch((err: unknown) => ctx.toast(err instanceof Error ? t(err.message) : t('Could not load this 3D model.'), 'error', { key: 'scene-place' }));
      return null;
    }
    const role = roleOf(media);
    if (role === 'animation') {
      ctx.toast(t('This file holds animations. Add it from the Animations library.'), 'warning', { key: 'scene-place' });
      return null;
    }
    const known = role && MODEL_ROLES.has(role) ? (role as ModelRole) : 'object';
    const made = ctx.store.create('model', { name, asset, role: known, transform: { position: [at.x, at.y, at.z], rotation: [0, known === 'character' || known === 'creature' ? turnToCamera(ctx, at) : 0, 0] } });
    if (!made) return null;
    keepResting(ctx, made.id, at);
    if (!role) void knowCharacter(ctx, made.id);
    return made.id;
  }
  if (media.kind === 'splat') {
    if (isWorld(media)) {
      void setEnvironment(ctx, media);
      return null;
    }
    const ext = extension(media.name);
    const data = SPLAT_FORMATS.has(ext) ? { format: ext, fileName: media.name } : { fileName: media.name };
    return ctx.store.create('splat', { name, asset, data, transform: { position: [at.x, at.y, at.z] } })?.id ?? null;
  }
  if (media.kind === 'image' || media.kind === 'video') {
    const aspect = media.width && media.height ? Math.min(20, Math.max(0.05, media.width / media.height)) : 1;
    return ctx.store.create(media.kind, { name, asset, plane: { aspect }, transform: { position: [at.x, at.y + PLANE_LIFT, at.z], rotation: [0, turnToCamera(ctx, at), 0] } })?.id ?? null;
  }
  ctx.toast(t('This kind of file cannot be placed in a scene.'), 'warning', { key: 'scene-place' });
  return null;
}

export function placeAll(ctx: PlaceParts, items: readonly Media[], first?: Spot): string[] {
  const ids: string[] = [];
  items.forEach((media, index) => {
    const spot = first ? (index === 0 ? first : clearSpot(ctx, first)) : undefined;
    const id = placeMedia(ctx, media, spot);
    if (id) ids.push(id);
  });
  return ids;
}
