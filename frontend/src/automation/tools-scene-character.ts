import * as THREE from 'three';
import { characterOf, morphsOf, partsOf, type PartLook } from '../engine/scene/character';
import { MODEL_ROLES } from '../engine/scene/objects';
import type { ClipSource, ModelRole, Quat, SceneObject } from '../engine/scene/types';
import { getMedia } from '../io/api';
import type { SceneContext } from '../ui/scene/context';
import type { SkinnedInfo } from '../ui/scene/contract';
import type { OptionalBuilt } from '../ui/scene/view';
import { sceneHandle } from './access';
import { KIT_CATEGORIES, kitItems, rigRow } from './scene-kit';
import { ADDS, CHANGES, READ_ONLY, ToolError, arr, asArgs, bool, defineTools, int, json, num, obj, oneOf, round, str, type Args } from './tool';
import { row } from './tools-scene';

const DEG = Math.PI / 180;

function modelOf(ctx: SceneContext, id: unknown, at = 'id'): Readonly<SceneObject> {
  const o = ctx.store.object(String(id));
  if (!o) throw new ToolError('unknown_object', `${at}: no object with id "${String(id)}". Call scene_list_objects for the ids.`);
  if (o.kind !== 'model') throw new ToolError('invalid_arguments', `${at}: "${o.name}" is a ${o.kind}, not a model.`);
  return o;
}

async function builtOf(ctx: SceneContext, o: Readonly<SceneObject>): Promise<OptionalBuilt> {
  const built = await ctx.view.whenBuilt(o.id);
  if (!built) throw new ToolError('not_ready', `"${o.name}" did not finish loading. The window shows why; try again.`);
  return built;
}

async function riggedOf(ctx: SceneContext, o: Readonly<SceneObject>): Promise<SkinnedInfo> {
  const info = (await builtOf(ctx, o)).skinned;
  if (!info) throw new ToolError('no_skeleton', `"${o.name}" has no skeleton, so it cannot be posed, animated or carry things on a bone.`);
  return info;
}

const unlocked = (o: Readonly<SceneObject>): void => {
  if (o.locked) throw new ToolError('locked', `"${o.name}" is locked. Unlock it with scene_update first.`);
};

async function describe(ctx: SceneContext, o: Readonly<SceneObject>): Promise<Record<string, unknown>> {
  const [{ boneChoices }, { holderOf }, { baseColour }] = await Promise.all([import('../ui/scene/rig/bones'), import('../ui/scene/hand'), import('../ui/scene/objects/parts')]);
  const built = await builtOf(ctx, o);
  const info = built.skinned ?? null;
  const looks = partsOf(o);
  const names = built.morphs?.names ?? [];
  const box = ctx.view.boundsOf(o.id);
  return {
    ...row(o),
    rig: rigRow(info),
    heightM: box ? round(box.max.y - box.min.y) : null,
    bones: info ? boneChoices(info).map((b) => b.name) : [],
    clips: (info?.clips ?? []).map((c, index) => ({ index, name: c.name, seconds: round(c.duration) })),
    strips: ctx.store.tl.strips(o.id).map((s) => ({ id: s.id, name: s.name, start: round(s.start), length: round(s.length), loop: s.loop })),
    parts: (built.parts ?? []).map((p) => ({ part: p.key, name: p.label, visible: looks[p.key]?.visible !== false, color: looks[p.key]?.color ?? baseColour(p), ...looks[p.key] })),
    shapes: { names, set: morphsOf(o) },
    posed: !!o.pose,
    character: characterOf(o),
    attachedTo: holderOf(o),
    carries: ctx.store.doc.objects.filter((x) => holderOf(x)?.of === o.id).map((x) => ({ id: x.id, name: x.name, bone: holderOf(x)?.bone })),
  };
}

const PART = obj(
  {
    part: str('Part key from scene_character_get.'),
    visible: bool('Show or hide the part.'),
    color: str('Hex colour such as #aa8866.'),
    roughness: num('0 to 1.', { minimum: 0, maximum: 1 }),
    metalness: num('0 to 1.', { minimum: 0, maximum: 1 }),
    opacity: num('0 to 1.', { minimum: 0, maximum: 1 }),
    reset: bool("Go back to the file's own look first."),
  },
  ['part'],
);

function bonesArg(info: SkinnedInfo, find: (info: SkinnedInfo, name: string) => THREE.Bone | null, rest: (b: THREE.Bone) => THREE.Quaternion, given: Args): Record<string, Quat> {
  const out: Record<string, Quat> = {};
  for (const [name, v] of Object.entries(given)) {
    const bone = find(info, name);
    if (!bone) throw new ToolError('invalid_arguments', `bones: this character has no bone "${name}". scene_character_get lists the main ones.`);
    if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new ToolError('invalid_arguments', `bones.${name} must be three numbers [x, y, z] in degrees.`);
    const q = rest(bone).clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(v[0] * DEG, v[1] * DEG, v[2] * DEG, 'XYZ')));
    out[bone.name] = [q.x, q.y, q.z, q.w];
  }
  return out;
}

export function registerSceneCharacterTools(): void {
  defineTools([
    {
      name: 'scene_kit_list',
      title: 'List the scene kit',
      description:
        'List what can be placed or used in the 3D scene without a library item: mannequins and starter pack characters, creatures, props, sets, motions, poses, shapes and skies, with their ids. Use a character, creature, object or set id as kitId in scene_add or scene_add_many, a motion id in scene_character_clip and a pose id in scene_character_pose. Also lists the poses the person saved.',
      inputSchema: obj({ category: oneOf(KIT_CATEGORIES,'Only this category.'), query: str('Only items whose name or description contains this text.') }),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const [{ savedPoses }, items] = await Promise.all([import('../ui/scene/pose/saved'), kitItems(ctx)]);
        const text = typeof args.query === 'string' ? args.query.toLowerCase() : '';
        const found = items.filter((i) => (!args.category || i.category === args.category) && (!text || `${i.name} ${i.description}`.toLowerCase().includes(text)));
        return json({
          total: found.length,
          items: found.map((i) => ({ id: i.id, category: i.category, name: i.name, description: i.description, ...(i.role ? { role: i.role } : {}), ...(i.seconds ? { seconds: i.seconds } : {}) })),
          savedPoses: !args.category || args.category === 'poses' ? savedPoses().map((p) => ({ name: p.name })) : [],
        });
      },
    },
    {
      name: 'scene_character_get',
      title: 'Read a scene character',
      description:
        'Everything about one character or model in the 3D scene: its role, rig, height, main bones, the animation clips in its file, its clips on the timeline, its parts (skin, eyes, teeth, hair, garments and so on) with their look, its face or body shapes, whether it is posed, and what is attached to it. These are 3D figures in the scene; characters_list is about reference characters for image generation.',
      inputSchema: obj({ id: str('Object id from scene_list_objects.') }, ['id']),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        return json(await describe(ctx, modelOf(ctx, args.id)));
      },
    },
    {
      name: 'scene_character_set',
      title: 'Change a scene character',
      description:
        "Change a character or model in the 3D scene in one undo step: its role, whether its skeleton shows, the look of its parts (show or hide, colour, roughness, metalness, opacity) and its face or body shapes (0 to 1 by name; 0 clears one). Names come from scene_character_get. Parts keep the file's textures.",
      inputSchema: obj(
        {
          id: str('Object id.'),
          role: oneOf(MODEL_ROLES, 'What the model is.'),
          showSkeleton: bool('Draw the bones over the model while building.'),
          parts: arr(PART, 'Parts to change.', { minItems: 1, maxItems: 200 }),
          shapes: { type: 'object', description: 'Shape weights by name, 0 to 1.' },
          resetShapes: bool('Set every shape to 0 first.'),
        },
        ['id'],
      ),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = modelOf(ctx, args.id);
        unlocked(o);
        const built = await builtOf(ctx, o);
        const data: Record<string, unknown> = {};
        if (Array.isArray(args.parts)) {
          const looks = { ...partsOf(o) };
          const have = new Set((built.parts ?? []).map((p) => p.key));
          for (const a of args.parts.map(asArgs)) {
            const key = String(a.part);
            if (!have.has(key)) throw new ToolError('invalid_arguments', `"${o.name}" has no part "${key}". It has: ${Array.from(have).join(', ')}.`);
            const { part: _part, reset, ...look } = a;
            looks[key] = { ...(reset === true ? {} : looks[key]), ...(look as PartLook) };
          }
          data.parts = looks;
        }
        if (args.shapes !== undefined || args.resetShapes === true) {
          const names = new Set(built.morphs?.names ?? []);
          const weights = args.resetShapes === true ? {} : { ...morphsOf(o) };
          for (const [name, v] of Object.entries(asArgs(args.shapes))) {
            if (!names.has(name)) throw new ToolError('invalid_arguments', `"${o.name}" has no shape "${name}".${names.size ? ' scene_character_get lists them.' : ' It has no shapes at all.'}`);
            if (typeof v !== 'number' || v < 0 || v > 1) throw new ToolError('invalid_arguments', `shapes.${name} must be a number from 0 to 1.`);
            weights[name] = v;
          }
          data.morphs = weights;
        }
        const changed = ctx.store.update(
          o.id,
          {
            ...(typeof args.role === 'string' ? { role: args.role as ModelRole } : {}),
            ...(typeof args.showSkeleton === 'boolean' ? { skeleton: args.showSkeleton } : {}),
            ...(Object.keys(data).length ? { data } : {}),
          },
          { label: 'Change character' },
        );
        if (!changed) throw new ToolError('not_changed', 'Nothing changed: the values already match, or no field was given.');
        return json({ changed: await describe(ctx, ctx.store.object(o.id) as SceneObject) });
      },
    },
    {
      name: 'scene_character_pose',
      title: 'Pose a scene character',
      description:
        "Pose a character in the 3D scene, one undo step: a kit pose id from scene_kit_list, the name of a saved pose, or \"rest\" to clear it, and/or single bones turned from their rest by [x, y, z] degrees in the bone's own axes, or a pose of the pose library. Kit poses work on mannequins, starter pack characters and characters exported by the Form apps. Clips on the timeline play over the pose.",
      inputSchema: obj(
        {
          id: str('Object id of the character.'),
          pose: str('Kit pose id such as pose.sit, a saved pose name, or "rest".'),
          bones: { type: 'object', description: 'Bone name to [x, y, z] degrees from rest, for example { "Head": [0, 20, 0] }. Added to the pose the character has, or to the one given here.' },
          library: { type: 'object', description: 'A pose from poses_list for a character made in formcraft, on its own: { "id": "full_waving", "amount": 0.8, "mirrored": true, "hands": "left" }. amount is 0 to 1; hands (both, left or right) is for hand poses, which keep the rest of the pose. Face, eyes and mouth poses set face shapes.' },
        },
        ['id'],
      ),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = modelOf(ctx, args.id);
        unlocked(o);
        const info = await riggedOf(ctx, o);
        const [{ rigsOf }, { kitPoseFor, savedPoseFor }, { savedPoses }, { poseHips }, { boneNamed }] = await Promise.all([
          import('../ui/scene/pose'), import('../ui/scene/pose/rigs'), import('../ui/scene/pose/saved'), import('../ui/scene/kit'), import('../ui/scene/hand'),
        ]);
        if (ctx.editor.poseTarget === o.id) ctx.editor.setPoseTarget(null);
        const rigs = rigsOf(ctx);
        const rig = rigs.get(o.id);
        if (!rig) throw new ToolError('no_skeleton', `"${o.name}" cannot be posed.`);
        let next = o.pose ?? null;
        const want = typeof args.pose === 'string' ? args.pose.trim() : '';
        if (args.library !== undefined) {
          if (want || args.bones !== undefined) throw new ToolError('invalid_arguments', 'Give library on its own.');
          const { cleanStrike } = await import('../engine/scene/character');
          const pose = cleanStrike({ amount: 1, ...asArgs(args.library) });
          if (!pose) throw new ToolError('invalid_arguments', 'library needs the id of a pose from poses_list.');
          const { strike } = await import('../ui/scene/pose/strike');
          const error = await strike(ctx, rigs, o.id, pose);
          if (error) throw new ToolError('not_changed', error);
          return json({ id: o.id, library: pose });
        }
        if (want === 'rest') next = null;
        else if (want) {
          const kit = ctx.kit.pose(want);
          const saved = kit ? undefined : savedPoses().find((p) => p.name.toLowerCase() === want.toLowerCase());
          if (!kit && !saved) throw new ToolError('not_found', `No pose "${want}". Call scene_kit_list with category poses for the ids and saved names.`);
          if (kit && rig.kind !== 'humanoid') throw new ToolError('invalid_arguments', 'Kit poses are made for humanoid characters.');
          next = kit ? kitPoseFor(rig, kit.bones, poseHips(kit.id) ?? null) : savedPoseFor(rig, saved!);
          if (!next) throw new ToolError('invalid_arguments', `The saved pose "${want}" does not fit this skeleton.`);
        }
        if (args.bones !== undefined) {
          const turned = bonesArg(info, boneNamed, (b) => rig.restQuats[rig.bones.indexOf(b)], asArgs(args.bones));
          next = { rig: next?.rig ?? info.rig?.id ?? rig.kind, bones: { ...next?.bones, ...turned }, ...(next?.hips ? { hips: next.hips } : {}) };
        }
        if (!want && args.bones === undefined) throw new ToolError('invalid_arguments', 'Give pose, bones or both.');
        const ok = next ? rigs.apply(o.id, next) : rigs.reset(o.id);
        if (!ok) throw new ToolError('not_changed', 'The pose could not be applied.');
        return json({ id: o.id, posed: !!ctx.store.object(o.id)?.pose });
      },
    },
    {
      name: 'scene_character_clip',
      title: 'Put a motion on a scene character',
      description:
        "Add an animation clip to a character's row on the timeline, one undo step: a kit motion id from scene_kit_list, a clip in the character's own file (its index from scene_character_get), a clip in a library model (mediaId), or a motion from motions_list (motionId), which is made for the body of a character made in formcraft. Clips on one character do not overlap. Give removeStripId to take a clip off instead. Move the playhead with scene_timeline_set to see it.",
      inputSchema: obj(
        {
          id: str('Object id of the character.'),
          kitId: str('Kit motion id such as anim.walk.'),
          embedded: int("Index of a clip in the character's own file.", { minimum: 0 }),
          mediaId: str('Library id of a GLB with animations.'),
          mediaClip: int('Which clip of mediaId (default 0).', { minimum: 0 }),
          motionId: str('Motion id from motions_list, for a character made in formcraft.'),
          inPlace: bool('With motionId: keep the character on the spot instead of travelling.'),
          startSec: num('Where it starts; without it, the first free place.', { minimum: 0 }),
          lengthSec: num('How long the strip is; a looping clip repeats inside it.', { minimum: 0.01 }),
          loop: bool('Repeat the clip inside the strip.'),
          removeStripId: str("Remove this strip (from scene_character_get) instead of adding one."),
        },
        ['id'],
      ),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = modelOf(ctx, args.id);
        unlocked(o);
        if (typeof args.removeStripId === 'string') {
          if (!ctx.store.tl.strips(o.id).some((s) => s.id === args.removeStripId)) throw new ToolError('not_found', `"${o.name}" has no strip "${args.removeStripId}".`);
          ctx.store.tl.removeStrip(args.removeStripId);
          return json({ removed: args.removeStripId });
        }
        const info = await riggedOf(ctx, o);
        const [{ addClip }, { inspectClip }, { fits }] = await Promise.all([import('../ui/scene/timeline'), import('../ui/scene/anims/inspect'), import('../ui/scene/anims/place')]);
        const given = [args.kitId, args.embedded, args.mediaId, args.motionId].filter((v) => v !== undefined).length;
        if (given !== 1) throw new ToolError('invalid_arguments', 'Give one of kitId, embedded, mediaId or motionId.');
        let source: ClipSource;
        let name: string;
        if (typeof args.motionId === 'string') {
          const now = characterOf(o);
          if (!now) throw new ToolError('invalid_arguments', `"${o.name}" was not made in formcraft, so motions_list does not fit it. Use kitId, embedded or mediaId.`);
          const { makeMotion } = await import('../io/api-bodies');
          const made = await makeMotion({ base: now.base, sliders: now.sliders, motion: args.motionId, inPlace: args.inPlace === true }).catch((err: unknown) => {
            throw new ToolError('not_added', err instanceof Error ? err.message : 'The motion could not be made.');
          });
          source = { $media: made.media.id, clip: 0 };
          name = made.name;
        } else if (typeof args.kitId === 'string') {
          const item = ctx.kit.item(args.kitId);
          if (!item || item.category !== 'animations') throw new ToolError('not_found', `No motion "${args.kitId}". Call scene_kit_list with category animations.`);
          source = { kit: item.id };
          name = item.name;
        } else if (typeof args.embedded === 'number') {
          const clip = info.clips[args.embedded];
          if (!clip) throw new ToolError('not_found', `The file of "${o.name}" has ${info.clips.length} clips, so there is no clip ${args.embedded}.`);
          source = { embedded: args.embedded };
          name = clip.name || `Clip ${args.embedded + 1}`;
        } else {
          const media = await getMedia(String(args.mediaId)).catch(() => null);
          if (!media || media.kind !== 'model') throw new ToolError('not_found', `No library model with id "${String(args.mediaId)}".`);
          source = { $media: media.id, clip: typeof args.mediaClip === 'number' ? args.mediaClip : 0 };
          name = media.name.replace(/\.[a-z0-9]{1,8}$/i, '');
        }
        const about = await inspectClip(ctx.kit, source).catch(() => null);
        if (!about) throw new ToolError('not_found', 'That animation could not be read.');
        if (!fits(ctx, o.id, about)) throw new ToolError('invalid_arguments', `That animation does not fit the skeleton of "${o.name}".`);
        const done = await addClip(ctx, o.id, source, name, typeof args.startSec === 'number' ? { start: args.startSec } : {});
        if (!done.ok || !done.id) throw new ToolError('not_added', done.ok ? 'The clip could not be added.' : done.reason);
        if (typeof args.loop === 'boolean') ctx.store.tl.setLoop(done.id, args.loop);
        if (typeof args.lengthSec === 'number') ctx.store.tl.trimStrip(done.id, args.lengthSec);
        const strip = ctx.store.tl.strips(o.id).find((s) => s.id === done.id);
        return json({ strip: strip ? { id: strip.id, name: strip.name, start: round(strip.start), length: round(strip.length), loop: strip.loop } : done.id }, `Added ${name}.`);
      },
    },
    {
      name: 'scene_character_attach',
      title: 'Attach an object to a bone',
      description:
        'Attach any object (a prop, a hat, a light, a group) to a bone of a character so that it follows every pose and clip, or detach it with characterId null; one undo step. The object keeps its place relative to the bone from where it is now; snap true first moves its centre onto the bone.',
      inputSchema: obj(
        {
          objectId: str('Object to attach.'),
          characterId: { type: ['string', 'null'], description: 'Character to attach it to, or null to detach.' },
          bone: str('Bone name from scene_character_get, for example Head or RightHand.'),
          snap: bool('Move the centre of the object onto the bone first (default false).'),
        },
        ['objectId', 'characterId'],
      ),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = ctx.store.object(String(args.objectId));
        if (!o) throw new ToolError('unknown_object', `No object with id "${String(args.objectId)}". Call scene_list_objects for the ids.`);
        if (o.kind === 'camera') throw new ToolError('invalid_arguments', 'A camera cannot be attached to a bone. Key it with scene_keys_set instead.');
        unlocked(o);
        const { attachToBone, detach, holderOf } = await import('../ui/scene/hand');
        if (typeof args.characterId !== 'string') {
          if (!detach(ctx, o.id)) throw new ToolError('not_changed', `"${o.name}" is not attached to anything.`);
          return json({ objectId: o.id, attachedTo: null });
        }
        const who = modelOf(ctx, args.characterId, 'characterId');
        await riggedOf(ctx, who);
        if (typeof args.bone !== 'string') throw new ToolError('invalid_arguments', 'Give the bone to attach to. scene_character_get lists them.');
        const done = await attachToBone(ctx, o.id, who.id, args.bone, args.snap === true);
        if (done === 'no-bone') throw new ToolError('invalid_arguments', `"${who.name}" has no bone "${args.bone}". scene_character_get lists the main ones.`);
        if (done === 'inside-itself') throw new ToolError('invalid_arguments', 'An object cannot be attached to something it carries.');
        if (done !== 'done') throw new ToolError('not_ready', 'The object did not finish loading. Try again.');
        return json({ objectId: o.id, attachedTo: holderOf(ctx.store.object(o.id)) });
      },
    },
  ]);
}
