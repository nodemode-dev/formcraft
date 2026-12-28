import { ASPECTS, SKYBOXES, type ModelRole, type ObjectKind, type SceneObject, type ShapeKey, type Vec3 } from '../engine/scene/types';
import { OBJECT_KINDS, SHAPE_KEYS, type NewObjectOptions, type ObjectPatch } from '../engine/scene/objects';
import { getMedia } from '../io/api';
import { importBlob } from '../ui/tools/hidden-import';
import { captureFrame, frameName } from '../ui/scene/generate/frame';
import { sceneHandle } from './access';
import { KIT_PROPS, figureRow, findRole, kitModel, mediaRole } from './scene-kit';
import { ENV_MAP_PROPS, MATERIAL_PROPS, applyEnvMapArgs, materialArgs } from './tools-scene-material';
import { ADDS, CHANGES, READ_ONLY, ToolError, arr, bool, defineTools, json, num, obj, oneOf, result, round, str, type Args } from './tool';

const NEEDS_MEDIA: readonly ObjectKind[] = ['image', 'video', 'model', 'splat'];
const MAX_IMAGE_EDGE = 1024;

export const vec = (description: string): Record<string, unknown> => arr({ type: 'number' }, description, { minItems: 3, maxItems: 3 });

const DEG = 180 / Math.PI;

export const toDegrees = (v: readonly number[]): Vec3 => [round(v[0] * DEG), round(v[1] * DEG), round(v[2] * DEG)];

export function readVec(args: Args, key: string): Vec3 | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new ToolError('invalid_arguments', `${key} must be three numbers [x, y, z].`);
  const out = [v[0], v[1], v[2]] as Vec3;
  return key === 'rotation' ? [out[0] / DEG, out[1] / DEG, out[2] / DEG] : out;
}

export function row(o: Readonly<SceneObject>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: o.id,
    kind: o.kind,
    name: o.name,
    position: o.transform.position.map((n) => round(n)),
    rotation: toDegrees(o.transform.rotation),
    scale: o.transform.scale.map((n) => round(n)),
    color: o.color,
  };
  if (o.parent) out.parent = o.parent;
  if (!o.visible) out.visible = false;
  if (o.locked) out.locked = true;
  if (o.asset) out.asset = o.asset;
  if (o.kind === 'shape') out.shape = o.shape;
  if (o.material) out.material = o.material;
  if (o.kind === 'model') out.role = o.role;
  if (o.kind === 'light' && o.light) out.light = o.light;
  if (o.kind === 'camera' && o.camera) out.focalMm = o.camera.focal;
  return out;
}

async function downscaled(blob: Blob): Promise<{ mime: string; base64: string } | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, MAX_IMAGE_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * k));
    canvas.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const url = canvas.toDataURL('image/jpeg', 0.85);
    return { mime: 'image/jpeg', base64: url.slice(url.indexOf(',') + 1) };
  } catch {
    return null;
  }
}

export function registerSceneTools(): void {
  defineTools([
    {
      name: 'scene_state',
      title: 'Read the 3D scene',
      description:
        'Summarise the open 3D scene in the Scene studio: every object (id, kind, name, position, rotation in degrees, scale, colour, asset, and for characters the role, rig, height and what they are attached to), the selection, the active camera, aspect, skybox, sun, the animation timeline size and whether there are unsaved changes. Opens the Scene studio when it is not open.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async () => {
        const ctx = await sceneHandle();
        const { store } = ctx;
        const d = store.doc;
        return json({
          objects: d.objects.map((o) => ({ ...row(o), ...figureRow(ctx, o) })),
          selected: store.selected,
          activeCamera: d.activeCamera,
          aspect: d.aspect,
          skybox: d.skybox,
          sun: d.sun,
          prompt: d.prompt,
          environment: d.environment ? d.environment.name : null,
          envMap: d.envMap ?? null,
          timeline: { durationSec: d.timeline.duration, fps: d.timeline.fps, tracks: d.timeline.tracks.length, strips: d.timeline.strips.length },
          unsaved: store.dirty,
          canUndo: store.canUndo,
          canRedo: store.canRedo,
        });
      },
    },
    {
      name: 'scene_add',
      title: 'Add an object to the scene',
      description:
        'Add one object to the 3D scene: a primitive shape, a point light, water, a group, another camera (up to six), or a library item placed as an image or video plane, a 3D model or a world splat (give mediaId), or a mannequin, character, creature, prop or set of the kit (kind model with kitId from scene_kit_list), with its transform, colour, material and parent in the same call. Units are metres, rotation is degrees. The new object is selected. One undo step. For many objects use scene_add_many.',
      inputSchema: obj(
        {
          kind: oneOf(OBJECT_KINDS, 'What to add.'),
          shape: oneOf(SHAPE_KEYS, 'For kind shape: which primitive (default cube).'),
          mediaId: str('Library item id, required for image, video, model (unless kitId is given) and splat.'),
          ...KIT_PROPS,
          name: str('Name for the object.', { maxLength: 80 }),
          position: vec('[x, y, z] in metres.'),
          rotation: vec('[x, y, z] in degrees.'),
          scale: vec('[x, y, z] factors.'),
          color: str('Hex colour such as #ffaa00.'),
          parent: str('Id of a group to put it in.'),
          ...MATERIAL_PROPS,
          lightIntensity: num('For kind light: intensity (default 1).', { minimum: 0, maximum: 1000 }),
          lightDistance: num('For kind light: reach in metres (default 100).', { minimum: 0, maximum: 10000 }),
          focalMm: num('For kind camera: focal length in mm, 10 to 200.', { minimum: 10, maximum: 200 }),
        },
        ['kind'],
      ),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const { store } = ctx;
        const kind = args.kind as ObjectKind;
        const opts: NewObjectOptions = { name: typeof args.name === 'string' ? args.name : undefined, color: typeof args.color === 'string' ? args.color : undefined };
        if (kind === 'shape') opts.shape = (args.shape as ShapeKey | undefined) ?? 'cube';
        const material = await materialArgs(args);
        if (material) opts.material = material;
        if (typeof args.lightIntensity === 'number' || typeof args.lightDistance === 'number') opts.light = { ...(typeof args.lightIntensity === 'number' ? { intensity: args.lightIntensity } : {}), ...(typeof args.lightDistance === 'number' ? { distance: args.lightDistance } : {}) };
        if (typeof args.focalMm === 'number') opts.camera = { focal: args.focalMm };
        if (typeof args.parent === 'string') {
          if (store.object(args.parent)?.kind !== 'group') throw new ToolError('invalid_arguments', 'parent must be the id of a group in the scene. Make one with scene_add kind group or scene_group, and read ids with scene_list_objects.');
          opts.parent = args.parent;
        }
        const transform: NonNullable<NewObjectOptions['transform']> = {};
        const position = readVec(args, 'position');
        const rotation = readVec(args, 'rotation');
        const scale = readVec(args, 'scale');
        if (position) transform.position = position;
        if (rotation) transform.rotation = rotation;
        if (scale) transform.scale = scale;
        if (position || rotation || scale) opts.transform = transform;
        const fromKit = await kitModel(ctx, args);
        if (fromKit) {
          opts.asset = fromKit.asset;
          opts.role = fromKit.role;
          opts.name ??= fromKit.name;
        } else if (NEEDS_MEDIA.includes(kind)) {
          if (typeof args.mediaId !== 'string') throw new ToolError('invalid_arguments', `A ${kind} object needs mediaId from the library${kind === 'model' ? ', or kitId from scene_kit_list' : ''}.`);
          let media;
          try {
            media = await getMedia(args.mediaId);
          } catch {
            throw new ToolError('not_found', `No library item with id "${args.mediaId}".`);
          }
          const fits = kind === 'image' ? media.kind === 'image' : kind === 'video' ? media.kind === 'video' : kind === 'model' ? media.kind === 'model' : media.kind === 'splat';
          if (!fits) throw new ToolError('invalid_arguments', `A ${kind} object needs a library item of that kind, but this one is ${media.kind}.`);
          opts.asset = { $media: media.id };
          opts.role = mediaRole(media);
        }
        if (typeof args.role === 'string' && kind === 'model') opts.role = args.role as ModelRole;
        const made = store.create(kind, opts, 'user');
        if (!made) throw new ToolError('not_added', kind === 'camera' ? 'The scene already has the most cameras (6).' : 'The object could not be added.');
        if (kind === 'model' && !opts.role) await findRole(ctx, [made.id]);
        return json({ added: row(store.object(made.id) ?? made) }, `Added ${made.name}.`);
      },
    },
    {
      name: 'scene_update',
      title: 'Change an object or the scene setup',
      description:
        'Change one object (name, colour, visibility, lock, position, rotation in degrees, scale, light intensity, camera focal length in mm, and for shapes and models the material: metalness, roughness, colour, normal and roughness maps from the library, tiling, glow and opacity) with one undo step, and/or the scene setup (aspect, skybox, sun, prompt, active camera, and the saved environment image with its light strength, turn and background setting). Only the fields given change. A locked object only accepts name, visible and locked changes.',
      inputSchema: obj({
        id: str('Object id from scene_state. Leave out to change only the scene setup.'),
        name: str('New name.', { maxLength: 80 }),
        color: str('Hex colour.'),
        visible: bool('Show or hide.'),
        locked: bool('Lock or unlock.'),
        position: vec('[x, y, z] metres.'),
        rotation: vec('[x, y, z] degrees.'),
        scale: vec('[x, y, z] factors.'),
        lightIntensity: num('Point light intensity.', { minimum: 0 }),
        focalMm: num('Camera focal length in mm, 10 to 200.', { minimum: 10, maximum: 200 }),
        ...MATERIAL_PROPS,
        ...ENV_MAP_PROPS,
        parent: { type: ['string', 'null'], description: 'Id of a group to move the object into, or null for the top level. The object keeps its place in the world.' },
        aspect: oneOf(ASPECTS, 'Frame aspect ratio of the scene.'),
        skybox: str(`Skybox: ${SKYBOXES.join(', ')} or a pack sky id like pack:name.`),
        sunIntensity: num('Sun intensity.', { minimum: 0 }),
        sunColor: str('Sun colour as hex.'),
        prompt: str('The scene prompt text used when generating from the frame.', { maxLength: 4000 }),
        activeCamera: str('Id of the camera to look through.'),
      }),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const changed: string[] = [];
        if (typeof args.id === 'string') {
          const o = store.object(args.id);
          if (!o) throw new ToolError('unknown_object', `No object with id "${args.id}". Call scene_state for the ids.`);
          const patch: ObjectPatch = {};
          for (const key of ['name', 'color', 'visible', 'locked'] as const) if (args[key] !== undefined) (patch as Record<string, unknown>)[key] = args[key];
          const position = readVec(args, 'position');
          const rotation = readVec(args, 'rotation');
          const scale = readVec(args, 'scale');
          if (position || rotation || scale) patch.transform = { ...(position ? { position } : {}), ...(rotation ? { rotation } : {}), ...(scale ? { scale } : {}) };
          if (typeof args.lightIntensity === 'number') {
            if (o.kind !== 'light') throw new ToolError('invalid_arguments', 'lightIntensity applies to lights only.');
            patch.light = { intensity: args.lightIntensity };
          }
          if (typeof args.focalMm === 'number') {
            if (o.kind !== 'camera') throw new ToolError('invalid_arguments', 'focalMm applies to cameras only.');
            patch.camera = { focal: args.focalMm };
          }
          const material = await materialArgs(args, o.material);
          if (material) {
            if (o.kind !== 'shape' && o.kind !== 'model') throw new ToolError('invalid_arguments', 'Material fields apply to shapes and models only.');
            patch.material = material;
          }
          if (args.parent !== undefined && (args.parent ?? null) !== o.parent) {
            const to = typeof args.parent === 'string' ? args.parent : null;
            if (to !== null && store.object(to)?.kind !== 'group') throw new ToolError('invalid_arguments', 'parent must be the id of a group, or null. Read ids with scene_list_objects.');
            if (!store.reparent(args.id, to)) throw new ToolError('not_changed', 'The object could not move there (a camera stays at the top level, and a group cannot go inside itself).');
            changed.push('parent');
          }
          if (Object.keys(patch).length) {
            if (!store.update(args.id, patch, { label: 'Edit' })) throw new ToolError('not_changed', o.locked ? 'The object is locked, so only name, visible and locked can change.' : 'Nothing changed: the values already match, or they were not valid.');
            changed.push('object');
          }
        }
        if (typeof args.aspect === 'string' && store.setAspect(args.aspect as (typeof ASPECTS)[number])) changed.push('aspect');
        if (typeof args.skybox === 'string' && store.setSkybox(args.skybox as (typeof SKYBOXES)[number])) changed.push('skybox');
        if ((typeof args.sunIntensity === 'number' || typeof args.sunColor === 'string') && store.setSun({ ...(typeof args.sunIntensity === 'number' ? { intensity: args.sunIntensity } : {}), ...(typeof args.sunColor === 'string' ? { color: args.sunColor } : {}) })) changed.push('sun');
        if (typeof args.prompt === 'string' && store.setPrompt(args.prompt)) changed.push('prompt');
        if (await applyEnvMapArgs(await sceneHandle(), args)) changed.push('envMap');
        if (typeof args.activeCamera === 'string') {
          if (!store.setActiveCamera(args.activeCamera)) throw new ToolError('invalid_arguments', 'activeCamera must be the id of a camera that is not already active.');
          changed.push('activeCamera');
        }
        if (!changed.length) throw new ToolError('not_changed', 'Nothing changed: give a field to set, and an id for object fields.');
        return json({ changed, object: typeof args.id === 'string' && store.object(args.id) ? row(store.object(args.id) as SceneObject) : null });
      },
    },
    {
      name: 'scene_capture',
      title: 'Capture a still from the scene camera',
      description:
        'Render a still from the active camera at the size of the scene aspect (for example 1280 by 720) and keep it in the library, or return it without keeping it. Optionally returns the picture itself, scaled to at most 1024 pixels.',
      inputSchema: obj({ save: bool('Keep the capture in the library (default true).'), includeImage: bool('Return the picture in the result (default false).') }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        let blob: Blob;
        try {
          blob = await captureFrame(ctx);
        } catch (err) {
          throw new ToolError('capture_failed', err instanceof Error ? err.message : 'The frame could not be captured.');
        }
        const save = args.save !== false;
        const [width, height] = ctx.view.stillSize();
        let mediaId: string | null = null;
        if (save) {
          const media = await importBlob(blob, frameName(), { hidden: false });
          mediaId = media.id;
        }
        const image = args.includeImage === true ? await downscaled(blob) : null;
        const info = { width, height, mediaId, saved: save, bytes: blob.size };
        return result(JSON.stringify(info), info, image ? [image] : undefined);
      },
    },
  ]);
}
