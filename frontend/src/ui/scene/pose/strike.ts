import { characterOf, morphsOf, type StrikeData } from '../../../engine/scene/character';
import { readPoses, strikePose, type LibraryPose } from '../../../io/api-bodies';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { shapeCharacter } from '../figure/bake';
import { figureStore } from '../figure/state';
import { capturePoseOf, type Rigs } from './rigs';

export const CATEGORIES: ReadonlyArray<readonly [LibraryPose['category'], string]> = [['full', 'Full body'], ['hands', 'Hands'], ['face', 'Face'], ['eyes', 'Eyes'], ['mouth', 'Mouth']];
const ON_FACE: ReadonlySet<string> = new Set(['face', 'eyes', 'mouth']);
const FACE_SHAPE = 'jaw_open';

let held: { pack: string; poses: LibraryPose[]; credit: string; licenceUrl: string } | null = null;
let writing = 0;
const watched = new WeakSet<SceneContext>();

export async function libraryPoses(): Promise<{ poses: LibraryPose[]; credit: string; licenceUrl: string } | null> {
  const { status } = await figureStore.ready();
  const pack = status?.packs.find((p) => p.id === 'poses' && p.installed);
  if (!pack) return null;
  if (held?.pack !== pack.version) held = { pack: pack.version, ...(await readPoses()) };
  return held;
}

export function categoriesFor(ctx: SceneContext, id: string | null): ReadonlyArray<LibraryPose['category']> {
  const made = characterOf(id ? ctx.store.object(id) : undefined);
  if (!id || !made || figureStore.base(made.base)?.made === false) return [];
  const face = ctx.view.builtFor(id)?.morphs?.names.includes(FACE_SHAPE);
  return CATEGORIES.map((c) => c[0]).filter((c) => face || !ON_FACE.has(c));
}

/** Puts a pose of the library on a character made here: its bones as one undo step, or its face shapes. */
export async function strike(ctx: SceneContext, rigs: Rigs, id: string, want: StrikeData): Promise<string | null> {
  const made = characterOf(ctx.store.object(id));
  const rig = rigs.get(id);
  if (!made || !rig) return t('Library poses are for characters made in formcraft.');
  try {
    const found = await strikePose({ base: made.base, sliders: made.sliders, strike: want });
    if (!categoriesFor(ctx, id).includes(found.category)) return t('This character has no face shapes.');
    if (ON_FACE.has(found.category)) {
      const names = new Set(ctx.view.builtFor(id)?.morphs?.names ?? []);
      const kept = found.category === 'face' ? {} : morphsOf(ctx.store.object(id));
      const shapes = Object.fromEntries(Object.entries(found.shapes).filter(([name]) => names.has(name)));
      ctx.store.update(id, { data: { morphs: { ...kept, ...shapes } } }, { label: t('Apply pose') });
      return null;
    }
    const now = found.category === 'hands' ? capturePoseOf(rig, true) : null;
    const before = now?.ok ? now.pose : null;
    const hips = found.hips ?? before?.hips;
    writing++;
    try {
      rigs.apply(id, { rig: rig.built.skinned?.rig?.id ?? rig.kind, bones: { ...before?.bones, ...found.bones }, ...(hips ? { hips } : {}) });
    } finally {
      writing--;
    }
    const fixed = figureStore.snapshot.status?.correctives?.on === true && made.base === 'mhr' && made.head === 'body' && !ctx.store.tl.strips(id).length;
    if (found.category === 'full' && (fixed || made.strike)) return await shapeCharacter(ctx, id, { strike: fixed ? want : null }, t('Apply pose'));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : t('The pose could not be applied.');
  }
}

/** A pose correction belongs to one library pose, so it goes as soon as the pose does. */
export function watchStrikes(ctx: SceneContext): void {
  if (watched.has(ctx)) return;
  watched.add(ctx);
  ctx.store.on('changed', (id, keys) => {
    if (writing || !keys.includes('pose') || !characterOf(ctx.store.object(id))?.strike) return;
    void shapeCharacter(ctx, id, { strike: null }, 'Pose');
  });
}
