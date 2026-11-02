import { ASPECTS, SKYBOXES, type ObjectKind, type SceneObject, type ShapeKey, type Vec3 } from '../engine/scene/types';
import { OBJECT_KINDS, SHAPE_KEYS, type NewObjectOptions, type ObjectPatch } from '../engine/scene/objects';
import { getMedia } from '../io/api';
import { importBlob } from '../ui/tools/hidden-import';
import { captureFrame, frameName } from '../ui/scene/generate/frame';
import { sceneHandle } from './access';
import { ADDS, CHANGES, READ_ONLY, ToolError, arr, bool, defineTools, json, num, obj, oneOf, result, round, str, type Args } from './tool';

const NEEDS_MEDIA: readonly ObjectKind[] = ['image', 'video', 'model', 'splat'];
const MAX_IMAGE_EDGE = 1024;

const vec = (description: string): Record<string, unknown> => arr({ type: 'number' }, description, { minItems: 3, maxItems: 3 });

function readVec(args: Args, key: string): Vec3 | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new ToolError('invalid_arguments', `${key} must be three numbers [x, y, z].`);
  return [v[0], v[1], v[2]] as Vec3;
}

function row(o: Readonly<SceneObject>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: o.id,
    kind: o.kind,
    name: o.name,
    position: o.transform.position.map((n) => round(n)),
    rotation: o.transform.rotation.map((n) => round(n)),
    scale: o.transform.scale.map((n) => round(n)),
    color: o.color,
  };
  if (o.parent) out.parent = o.parent;
  if (!o.visible) out.visible = false;
  if (o.locked) out.locked = true;
  if (o.asset) out.asset = o.asset;
  if (o.kind === 'shape') out.shape = o.shape;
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
        'Summarise the open 3D scene in the Scene studio: every object (id, kind, name, position, rotation in degrees, scale, colour, asset), the selection, the active camera, aspect, skybox, sun, the animation timeline size and whether there are unsaved changes. Opens the Scene studio when it is not open.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async () => {
        const { store } = await sceneHandle();
        const d = store.doc;
        return json({
          objects: d.objects.map(row),
          selected: store.selected,
          activeCamera: d.activeCamera,
          aspect: d.aspect,
          skybox: d.skybox,
          sun: d.sun,
          prompt: d.prompt,
          environment: d.environment ? d.environment.name : null,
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
        'Add an object to the 3D scene: a primitive shape, a point light, water, a group, another camera (up to six), or a library item placed as an image or video plane, a 3D model or a world splat (give mediaId). Units are metres, rotation is degrees. The new object is selected. One undo step.',
      inputSchema: obj(
        {
          kind: oneOf(OBJECT_KINDS, 'What to add.'),
          shape: oneOf(SHAPE_KEYS, 'For kind shape: which primitive (default cube).'),
          mediaId: str('Library item id, required for image, video, model and splat.'),
          name: str('Name for the object.', { maxLength: 80 }),
          position: vec('[x, y, z] in metres.'),
          rotation: vec('[x, y, z] in degrees.'),
          scale: vec('[x, y, z] factors.'),
          color: str('Hex colour such as #ffaa00.'),
          parent: str('Id of a group to put it in.'),
        },
        ['kind'],
      ),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const kind = args.kind as ObjectKind;
        const opts: NewObjectOptions = { name: typeof args.name === 'string' ? args.name : undefined, color: typeof args.color === 'string' ? args.color : undefined };
        if (kind === 'shape') opts.shape = (args.shape as ShapeKey | undefined) ?? 'cube';
        if (typeof args.parent === 'string') {
          if (store.object(args.parent)?.kind !== 'group') throw new ToolError('invalid_arguments', 'parent must be the id of a group in the scene.');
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
        if (NEEDS_MEDIA.includes(kind)) {
          if (typeof args.mediaId !== 'string') throw new ToolError('invalid_arguments', `A ${kind} object needs mediaId from the library.`);
          let media;
          try {
            media = await getMedia(args.mediaId);
          } catch {
            throw new ToolError('not_found', `No library item with id "${args.mediaId}".`);
          }
          const fits = kind === 'image' ? media.kind === 'image' : kind === 'video' ? media.kind === 'video' : kind === 'model' ? media.kind === 'model' : media.kind === 'splat';
          if (!fits) throw new ToolError('invalid_arguments', `A ${kind} object needs a library item of that kind, but this one is ${media.kind}.`);
          opts.asset = { $media: media.id };
        }
        const made = store.create(kind, opts, 'user');
        if (!made) throw new ToolError('not_added', kind === 'camera' ? 'The scene already has the most cameras (6).' : 'The object could not be added.');
        return json({ added: row(made) }, `Added ${made.name}.`);
      },
    },
    {
      name: 'scene_update',
      title: 'Change an object or the scene setup',
      description:
        'Change one object (name, colour, visibility, lock, position, rotation in degrees, scale, light intensity, camera focal length in mm) with one undo step, and/or the scene setup (aspect, skybox, sun, prompt, active camera). Only the fields given change. A locked object only accepts name, visible and locked changes.',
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
          if (Object.keys(patch).length) {
            if (!store.update(args.id, patch, { label: 'Edit' })) throw new ToolError('not_changed', o.locked ? 'The object is locked, so only name, visible and locked can change.' : 'Nothing changed: the values already match, or they were not valid.');
            changed.push('object');
          }
        }
        if (typeof args.aspect === 'string' && store.setAspect(args.aspect as (typeof ASPECTS)[number])) changed.push('aspect');
        if (typeof args.skybox === 'string' && store.setSkybox(args.skybox as (typeof SKYBOXES)[number])) changed.push('skybox');
        if ((typeof args.sunIntensity === 'number' || typeof args.sunColor === 'string') && store.setSun({ ...(typeof args.sunIntensity === 'number' ? { intensity: args.sunIntensity } : {}), ...(typeof args.sunColor === 'string' ? { color: args.sunColor } : {}) })) changed.push('sun');
        if (typeof args.prompt === 'string' && store.setPrompt(args.prompt)) changed.push('prompt');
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
