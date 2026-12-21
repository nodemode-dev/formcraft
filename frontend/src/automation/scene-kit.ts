import { attachOf } from '../engine/scene/character';
import { MODEL_ROLES } from '../engine/scene/objects';
import type { AssetRef, ModelRole, SceneObject } from '../engine/scene/types';
import { roleOf, type MetaMedia } from '../io/api-media-meta';
import type { SceneContext } from '../ui/scene/context';
import type { KitCategory, KitItem, SkinnedInfo } from '../ui/scene/contract';
import { ToolError, oneOf, round, str, type Args, type Schema } from './tool';

export const KIT_CATEGORIES: readonly KitCategory[] = ['characters', 'creatures', 'objects', 'sets', 'animations', 'poses', 'shapes', 'skybox'];
const PLACEABLE: ReadonlySet<KitCategory> = new Set<KitCategory>(['characters', 'creatures', 'objects', 'sets']);

export const KIT_PROPS: Record<string, Schema> = {
  kitId: str('For kind model, instead of mediaId: a mannequin, starter pack character, creature, prop or set by its id from scene_kit_list.'),
  role: oneOf(MODEL_ROLES, "For kind model: what it is (default: the kit item's role, or the library item's)."),
};

export async function kitItems(ctx: SceneContext): Promise<readonly KitItem[]> {
  const { packStore } = await import('../ui/scene/pack/state');
  await packStore.whenLoaded();
  return ctx.kit.items;
}

export async function kitModel(ctx: SceneContext, args: Args, at = ''): Promise<{ asset: AssetRef; role: ModelRole; name: string } | null> {
  if (typeof args.kitId !== 'string') return null;
  const where = at ? `${at}: ` : '';
  if (args.kind !== 'model') throw new ToolError('invalid_arguments', `${where}kitId goes with kind model.`);
  if (typeof args.mediaId === 'string') throw new ToolError('invalid_arguments', `${where}give kitId or mediaId, not both.`);
  const id = args.kitId;
  const item = (await kitItems(ctx)).find((i) => i.id === id);
  if (!item) throw new ToolError('not_found', `${where}nothing in the kit has the id "${id}". Call scene_kit_list for the ids; characters and sets of the starter pack appear there once it is installed (starter_pack_install).`);
  if (!PLACEABLE.has(item.category)) {
    const how = item.category === 'animations' ? 'a motion: use scene_character_clip' : item.category === 'poses' ? 'a pose: use scene_character_pose' : item.category === 'skybox' ? 'a sky: use skybox in scene_update' : 'a shape: use kind shape';
    throw new ToolError('invalid_arguments', `${where}"${id}" is ${how}.`);
  }
  return { asset: { kit: item.id }, role: item.role ?? 'object', name: item.name };
}

export function mediaRole(media: MetaMedia): ModelRole | undefined {
  const role = roleOf(media);
  return MODEL_ROLES.find((r) => r === role);
}

export async function findRole(ctx: SceneContext, ids: readonly string[]): Promise<void> {
  const { knowCharacter } = await import('../ui/scene/presets/place');
  await Promise.all(ids.map((id) => knowCharacter(ctx, id)));
}

export const rigRow = (info: SkinnedInfo | null | undefined): Record<string, unknown> | null =>
  info ? { kind: info.humanoid ? 'humanoid' : 'custom', skeleton: info.rig?.id ?? 'by bone names', bones: info.bones.length } : null;

export function figureRow(ctx: SceneContext, o: Readonly<SceneObject>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (o.kind === 'model') {
    const built = ctx.view.builtFor(o.id);
    const rig = rigRow(built?.skinned);
    if (rig) out.rig = rig;
    if (o.pose) out.posed = true;
    if ((built?.parts?.length ?? 0) > 1) out.parts = built?.parts?.length;
    const box = ctx.view.boundsOf(o.id);
    if (rig && box) out.heightM = round(box.max.y - box.min.y);
  }
  const attach = attachOf(o);
  const hand = o.data?.hand as { of?: unknown; side?: unknown } | null | undefined;
  if (attach) out.attachedTo = { id: attach.of, bone: attach.bone };
  else if (hand && typeof hand.of === 'string') out.attachedTo = { id: hand.of, bone: hand.side === 'left' ? 'LeftHand' : 'RightHand' };
  return out;
}
