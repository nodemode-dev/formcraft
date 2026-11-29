import type { MaterialPatch, MediaRef } from '../../../engine/scene/material';
import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

const ROLE_OF: Record<string, 'colorMap' | 'normalMap' | 'roughnessMap'> = { color: 'colorMap', normal: 'normalMap', roughness: 'roughnessMap' };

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

export function applyMaterialMedia(ctx: SceneContext, m: Media): boolean {
  const maps = mapsOfMedia(m);
  return applyMaterial(ctx, { colorMap: null, normalMap: null, roughnessMap: null, ...maps }, 'Apply material');
}
