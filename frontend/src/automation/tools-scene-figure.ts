import { characterOf } from '../engine/scene/character';
import type { SceneObject } from '../engine/scene/types';
import type { SceneContext } from '../ui/scene/context';
import { sceneHandle } from './access';
import { ADDS, CHANGES, ToolError, arr, asArgs, bool, defineTools, json, num, obj, round, str, type Args } from './tool';

const SLIDERS = { type: 'object', description: 'Body slider values by id from body_sliders, in shown units: { "height": 180, "age": 40, "muscle": 30, "forearms.left": 20 }.' };

const LOOK = { type: 'object', description: 'Skin values by id from body_sliders looks, 0 to 100: { "tone": 60, "warmth": 40, "flush": 35, "sun": 20, "freckles": 0, "shine": 35 }.' };

const WEAR = arr(str('Garment id from garments_list.'), 'Everything the character wears, from the skin outwards; an empty list takes all of it off.', { maxItems: 12 });

async function garments(v: unknown): Promise<string[] | undefined> {
  if (!Array.isArray(v)) return undefined;
  const { figureStore } = await import('../ui/scene/figure/state');
  await figureStore.refresh();
  const have = new Set((figureStore.snapshot.status?.garments ?? []).map((g) => g.id));
  for (const id of v) if (!have.has(String(id))) throw new ToolError('invalid_arguments', `No garment "${String(id)}". garments_list lists them.`);
  return v.map(String);
}

function numbers(v: unknown, field = 'sliders'): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, value] of Object.entries(asArgs(v) as Args)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new ToolError('invalid_arguments', `${field}.${id} must be a number.`);
    out[id] = value;
  }
  return out;
}

async function known(sliders: Record<string, number>, look: Record<string, number>, base: string | undefined): Promise<void> {
  const { figureStore } = await import('../ui/scene/figure/state');
  const { status, sliders: table } = await figureStore.ready();
  if (!status) throw new ToolError('not_ready', 'The character bases could not be read. Try again.');
  if (!status.available) throw new ToolError('unavailable', status.reason ?? 'Characters cannot be made here.');
  if (base !== undefined && !figureStore.base(base)) throw new ToolError('invalid_arguments', `No character base "${base}". body_status lists them.`);
  for (const id of Object.keys(sliders)) {
    const [name, side] = id.split('.');
    const row = table?.sliders.find((s) => s.id === name);
    if (!row || (side && !row.sides)) throw new ToolError('invalid_arguments', `No body slider "${id}". body_sliders lists them.`);
  }
  for (const id of Object.keys(look)) if (!table?.looks.sliders.some((s) => s.id === id)) throw new ToolError('invalid_arguments', `No skin slider "${id}". body_sliders lists them under looks.`);
}

function summary(ctx: SceneContext, o: Readonly<SceneObject>): Record<string, unknown> {
  const box = ctx.view.boundsOf(o.id);
  return { id: o.id, name: o.name, character: characterOf(o), heightM: box ? round(box.max.y - box.min.y) : null };
}

export function registerSceneFigureTools(): void {
  defineTools([
    {
      name: 'scene_character_create',
      title: 'Make a scene character',
      description:
        'Make a new adult human character in the 3D scene from one of the bases in body_status, with body sliders from body_sliders, one undo step. It stands on the floor in front of the camera, or at position. Needs the character pack: see body_status and body_pack_install. Then use scene_character_set for its look and face, scene_character_pose, scene_character_clip and scene_character_attach.',
      inputSchema: obj({
        base: str('Base id from body_status; without it, the default base.'),
        sliders: SLIDERS,
        look: LOOK,
        wear: { ...WEAR, description: `${WEAR.description as string} Without it, the starter outfit.` },
        name: str('Name in the outliner.'),
        position: arr(num('Metres.'), 'Where it stands: [x, y, z].', { minItems: 3, maxItems: 3 }),
      }),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const base = typeof args.base === 'string' ? args.base : undefined;
        const sliders = args.sliders === undefined ? {} : numbers(args.sliders);
        const look = args.look === undefined ? {} : numbers(args.look, 'look');
        await known(sliders, look, base);
        const { createCharacter } = await import('../ui/scene/figure/bake');
        const p = args.position as number[] | undefined;
        const wear = await garments(args.wear);
        const made = await createCharacter(ctx, { base, sliders, look, ...(wear ? { wear } : {}), ...(typeof args.name === 'string' && args.name.trim() ? { name: args.name.trim() } : {}), ...(p ? { at: { x: p[0], y: p[1], z: p[2] } } : {}) });
        const o = made.id ? ctx.store.object(made.id) : undefined;
        if (!o) throw new ToolError('not_added', made.error ?? 'The character could not be made.');
        await ctx.view.whenBuilt(o.id);
        return json({ made: summary(ctx, o) }, `Added ${o.name}.`);
      },
    },
    {
      name: 'scene_character_shape',
      title: 'Shape a scene character',
      description:
        'Change the body of a character made in formcraft, one undo step: its base, any body sliders by id, its skin (look), and what it wears. Sliders not named keep their value; reset true starts again from the defaults. Garments follow the new body. Pose, parts, clips and attached things stay. Characters that came as a file have no body sliders.',
      inputSchema: obj({ id: str('Object id of the character.'), base: str('Another base id from body_status.'), sliders: SLIDERS, look: LOOK, wear: WEAR, reset: bool('Put every body slider back to its default first.') }, ['id']),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = ctx.store.object(String(args.id));
        if (!o) throw new ToolError('unknown_object', `No object with id "${String(args.id)}". Call scene_list_objects for the ids.`);
        if (o.locked) throw new ToolError('locked', `"${o.name}" is locked. Unlock it with scene_update first.`);
        const now = characterOf(o);
        if (!now) throw new ToolError('invalid_arguments', `"${o.name}" was not made in formcraft, so it has no body sliders. Make one with scene_character_create.`);
        const base = typeof args.base === 'string' ? args.base : undefined;
        const sliders = args.sliders === undefined ? {} : numbers(args.sliders);
        const wear = await garments(args.wear);
        const look = args.look === undefined ? null : numbers(args.look, 'look');
        if (base === undefined && args.sliders === undefined && !look && !wear && args.reset !== true) throw new ToolError('invalid_arguments', 'Give base, sliders, look, wear or reset.');
        await known(sliders, look ?? {}, base);
        const { shapeCharacter } = await import('../ui/scene/figure/bake');
        const error = await shapeCharacter(ctx, o.id, { ...(base ? { base } : {}), ...(wear ? { wear } : {}), ...(look ? { look: { ...now.look, ...look } } : {}), sliders: { ...(args.reset === true ? {} : now.sliders), ...sliders } }, 'Shape body');
        if (error) throw new ToolError('not_changed', error);
        await ctx.view.settled();
        return json({ changed: summary(ctx, ctx.store.object(o.id) as SceneObject) });
      },
    },
    {
      name: 'scene_character_export',
      title: 'Export a scene character as GLB',
      description:
        'Write one character of the 3D scene to a new GLB in the library, the same as Export GLB: its skeleton, skins, clothes, face shapes, part looks and what it carries, at its rest or posed, with each clip on its timeline row as an animation plus one named Timeline that plays the row as arranged. Hidden parts and keyframes of the whole object are left out. Returns the mediaId; media_download writes it to a file.',
      inputSchema: obj({ id: str('Object id of the character.') }, ['id']),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const o = ctx.store.object(String(args.id));
        if (!o) throw new ToolError('unknown_object', `No object with id "${String(args.id)}". Call scene_list_objects for the ids.`);
        const { exportCharacter } = await import('../ui/scene/output/glb');
        const made = await exportCharacter(ctx, o.id).catch((err: unknown) => {
          throw new ToolError('not_exported', err instanceof Error ? err.message : 'The character could not be exported.');
        });
        return json({ mediaId: made.media.id, name: made.media.name, bytes: made.media.bytes, bones: made.bones, clips: made.clips.map((c) => ({ name: c.name, seconds: round(c.seconds) })) }, `Exported ${o.name}.`);
      },
    },
    {
      name: 'scene_send_formshot',
      title: 'Send the scene to FormShot',
      description:
        'Send the 3D scene as it looks now (visible models and shapes, posed, with colours, base colour pictures and the view) to FormShot, open on this computer, for photoreal rendering. Sending again updates the same parts there. id sends only one object and what it carries. FormShot asks the person there before the first change.',
      inputSchema: obj({ id: str('Only this object, with what is inside or attached to it.') }),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const only = typeof args.id === 'string' ? args.id : null;
        if (only && !ctx.store.object(only)) throw new ToolError('unknown_object', `No object with id "${only}". Call scene_list_objects for the ids.`);
        const { sendScene } = await import('../ui/scene/output/formshot');
        const report = await sendScene(ctx, only).catch((err: unknown) => {
          throw new ToolError('not_sent', err instanceof Error ? err.message : 'The scene could not be sent.');
        });
        return json({ ...report }, 'Sent to FormShot.');
      },
    },
  ]);
}
