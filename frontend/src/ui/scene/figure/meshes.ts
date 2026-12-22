import { makeBaseMesh, readBaseMeshes, type BaseMesh } from '../../../io/api-bodies';
import { t } from '../../i18n';
import { spotInFront, turnToCamera, type Spot } from '../presets/place';
import type { FigureParts } from './bake';

const CHEST_M = 1.1;
const FULL_M = 1;

let held: { pack: string; rows: BaseMesh[] } | null = null;

export async function baseMeshes(pack: string): Promise<BaseMesh[]> {
  if (held?.pack !== pack) held = { pack, rows: await readBaseMeshes() };
  return held.rows;
}

export function aboutMesh(mesh: BaseMesh): string {
  const tall = mesh.heightM >= 1 ? `${mesh.heightM.toFixed(2)} m` : `${Math.round(mesh.heightM * 100)} cm`;
  const shapes = mesh.shapes.length ? ` ${t('Holds {n} head shapes, under Shapes.').replace('{n}', String(mesh.shapes.length))}` : '';
  const alone = mesh.children.length ? ` ${t('The child heads stand alone: they are never joined to a body.')}` : '';
  return `${t('A sculpting mesh by Blender Studio')}, ${tall}.${shapes}${alone}`;
}

export async function placeBaseMesh(ctx: FigureParts, id: string, at?: Spot): Promise<{ id: string | null; error: string | null }> {
  try {
    const { media, mesh } = await makeBaseMesh(id);
    const spot = at ?? spotInFront(ctx);
    const lift = mesh.heightM < FULL_M ? CHEST_M : 0;
    const made = ctx.store.create('model', {
      name: mesh.name, asset: { $media: media.id }, role: 'object',
      transform: { position: [spot.x, spot.y + lift, spot.z], rotation: [0, turnToCamera(ctx, spot), 0] },
    });
    if (made) void ctx.view.whenBuilt(made.id).then((built) => void (built && ctx.view.frameClear(made.id)));
    return { id: made?.id ?? null, error: made ? null : t('The mesh could not be added.') };
  } catch (err) {
    const error = err instanceof Error ? err.message : t('The mesh could not be added.');
    ctx.toast(error, 'error', { key: 'base-mesh' });
    return { id: null, error };
  }
}
