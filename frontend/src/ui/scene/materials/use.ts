import type { MapRole, MaterialPatch, MediaRef, ObjectMaterial } from '../../../engine/scene/material';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

const ROLE_OF: Record<string, MapRole> = { color: 'colorMap', normal: 'normalMap', roughness: 'roughnessMap', metalness: 'metalnessMap' };

export function mapsOfMedia(m: Media): MaterialPatch {
  const credit = (m as Media & { meta?: { credit?: { maps?: Record<string, unknown> } } }).meta?.credit;
  const out: MaterialPatch = {};
  const maps = credit?.maps;
  if (maps && typeof maps === 'object') {
    for (const [role, id] of Object.entries(maps)) {
      const key = ROLE_OF[role];
      if (key && typeof id === 'string' && id) out[key] = { $media: id };
    }
  }
  if (!out.colorMap) out.colorMap = { $media: m.id };
  return out;
}

export const takesMaterial = (kind: string | undefined): boolean => kind === 'shape' || kind === 'model';

export function applyMaterial(ctx: SceneContext, patch: MaterialPatch, label = 'Change material'): boolean {
  const id = ctx.store.selected;
  const o = id ? ctx.store.object(id) : undefined;
  if (!o || !takesMaterial(o.kind)) {
    ctx.toast(t('Select a shape or a model first to give it a material.'), 'info', { key: 'scene-material' });
    return false;
  }
  if (o.locked) {
    ctx.toast(t('This object is locked.'), 'info', { key: 'scene-material' });
    return false;
  }
  const white = (patch.colorMap as MediaRef | null | undefined) && o.kind === 'shape' && !o.material?.colorMap;
  return ctx.store.update(o.id, { material: patch, ...(white ? { color: '#ffffff' } : {}) }, { label });
}

/** A whole material in place of the one before: its maps, the others cleared, and metalness and roughness that let a
 * map speak for itself. */
export function wholeMaterial(m: Media, before?: Readonly<ObjectMaterial>): MaterialPatch {
  const maps = mapsOfMedia(m);
  const metal = maps.metalnessMap ? { metalness: 1, roughness: 1 } : before?.metalnessMap ? { metalness: 0 } : {};
  return { colorMap: null, normalMap: null, roughnessMap: null, metalnessMap: null, ...metal, ...maps };
}

export function applyMaterialMedia(ctx: SceneContext, m: Media, extra: MaterialPatch = {}): boolean {
  const before = ctx.store.selected ? ctx.store.object(ctx.store.selected)?.material : undefined;
  return applyMaterial(ctx, { ...wholeMaterial(m, before), ...extra }, 'Apply material');
}
