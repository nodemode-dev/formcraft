import type { MaterialPatch, ObjectMaterial } from '../engine/scene/material';
import { MAX_ENV_INTENSITY } from '../engine/scene/env-map';
import type { SceneContext } from '../ui/scene/context';
import { ToolError, arr, bool, num, str, type Args } from './tool';

const mapArg = (what: string): Record<string, unknown> => ({ type: ['string', 'null'], description: `Library image id for the ${what} map (library_search), or null to clear it.` });

export const MATERIAL_PROPS: Record<string, Record<string, unknown>> = {
  metalness: num('Shape or model material metalness, 0 to 1 (multiplies a metalness map).', { minimum: 0, maximum: 1 }),
  roughness: num('Shape or model material roughness, 0 to 1 (multiplies a roughness map).', { minimum: 0, maximum: 1 }),
  colorMapId: mapArg('colour (albedo)'),
  normalMapId: mapArg('normal'),
  roughnessMapId: mapArg('roughness'),
  metalnessMapId: mapArg('metalness'),
  materialMediaId: str('Library id of a material added from the starter library or with formmaterials_add: sets all its maps together.'),
  tiling: arr({ type: 'number' }, 'Map repeat [x, y], 0.01 to 100 (default [1, 1]).', { minItems: 2, maxItems: 2 }),
  emissive: str('Glow colour as hex.'),
  emissiveStrength: num('Glow strength, 0 (off) to 20.', { minimum: 0, maximum: 20 }),
  opacity: num('Material opacity, 0 to 1 (default 1).', { minimum: 0, maximum: 1 }),
};

export const ENV_MAP_PROPS: Record<string, Record<string, unknown>> = {
  envMapId: { type: ['string', 'null'], description: 'Library id of an HDRI (.hdr or .exr lights correctly) or an equirectangular image (tone-mapped, lights approximately) to use as the saved scene environment, or null to remove it.' },
  envIntensity: num(`Environment light strength, 0 to ${MAX_ENV_INTENSITY} (default 1).`, { minimum: 0, maximum: MAX_ENV_INTENSITY }),
  envRotation: num('Environment turn in degrees, 0 to 360.', { minimum: -360, maximum: 360 }),
  envBackground: bool('Show the environment image as the background (default true); false keeps the skybox and only lights with it.'),
};

const mapRef = (v: unknown, key: string): { $media: string } | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string' || !v) throw new ToolError('invalid_arguments', `${key} must be a library id or null.`);
  return { $media: v };
};

export async function applyEnvMapArgs(ctx: SceneContext, a: Args): Promise<boolean> {
  const env = await import('../ui/scene/materials/env-map');
  let changed = false;
  if (a.envMapId === null) changed = ctx.store.setEnvMap(null);
  else if (typeof a.envMapId === 'string') {
    const { getMedia } = await import('../io/api');
    let m;
    try {
      m = await getMedia(a.envMapId);
    } catch {
      throw new ToolError('not_found', `No library item with id "${a.envMapId}". Use library_search for ids.`);
    }
    const before = JSON.stringify(ctx.store.doc.envMap ?? null);
    await env.setSceneEnvMap(ctx, m.id, m.name);
    changed = JSON.stringify(ctx.store.doc.envMap ?? null) !== before;
  }
  const patch: { intensity?: number; rotation?: number; background?: boolean } = {};
  if (typeof a.envIntensity === 'number') patch.intensity = a.envIntensity;
  if (typeof a.envRotation === 'number') patch.rotation = a.envRotation;
  if (typeof a.envBackground === 'boolean') patch.background = a.envBackground;
  if (Object.keys(patch).length) {
    if (!ctx.store.doc.envMap) throw new ToolError('invalid_arguments', 'envIntensity, envRotation and envBackground need an environment image: give envMapId first.');
    if (env.patchSceneEnvMap(ctx, patch)) changed = true;
  }
  return changed;
}

export async function materialArgs(a: Args, before?: Readonly<ObjectMaterial>): Promise<MaterialPatch | null> {
  const out: MaterialPatch = {};
  if (typeof a.materialMediaId === 'string') {
    const { getMedia } = await import('../io/api');
    const { wholeMaterial } = await import('../ui/scene/materials/use');
    let m;
    try {
      m = await getMedia(a.materialMediaId);
    } catch {
      throw new ToolError('not_found', `No library item with id "${a.materialMediaId}". Use library_search for ids.`);
    }
    Object.assign(out, wholeMaterial(m, before));
  }
  for (const [key, role] of [['colorMapId', 'colorMap'], ['normalMapId', 'normalMap'], ['roughnessMapId', 'roughnessMap'], ['metalnessMapId', 'metalnessMap']] as const) {
    const ref = mapRef(a[key], key);
    if (ref !== undefined) out[role] = ref;
  }
  if (typeof a.metalness === 'number') out.metalness = a.metalness;
  if (typeof a.roughness === 'number') out.roughness = a.roughness;
  if (Array.isArray(a.tiling)) {
    if (a.tiling.length !== 2 || a.tiling.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new ToolError('invalid_arguments', 'tiling must be two numbers [x, y].');
    out.repeat = [a.tiling[0] as number, a.tiling[1] as number];
  }
  if (typeof a.emissive === 'string') out.emissive = a.emissive;
  if (typeof a.emissiveStrength === 'number') out.emissiveStrength = a.emissiveStrength;
  if (typeof a.opacity === 'number') out.opacity = a.opacity;
  return Object.keys(out).length ? out : null;
}
