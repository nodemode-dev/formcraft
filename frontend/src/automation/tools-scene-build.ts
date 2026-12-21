import { lookAtEuler } from '../engine/scene/matrix';
import { OBJECT_KINDS, SHAPE_KEYS, newObject, type NewObjectOptions, type ObjectPatch } from '../engine/scene/objects';
import type { SceneStore } from '../engine/scene/store';
import { worldMatrix } from '../engine/scene/tree';
import { MAX_CAMERAS, type ModelRole, type ObjectKind, type SceneObject, type ShapeKey, type Vec3 } from '../engine/scene/types';
import { getMedia, type Media } from '../io/api';
import type { SceneContext } from '../ui/scene/context';
import { sceneHandle } from './access';
import { KIT_PROPS, figureRow, findRole, kitModel, mediaRole } from './scene-kit';
import { ADDS, CHANGES, DESTROYS, READ_ONLY, ToolError, arr, asArgs, bool, defineTools, json, num, obj, oneOf, str, type Args } from './tool';
import { readVec, row, vec } from './tools-scene';
import { MATERIAL_PROPS, materialArgs } from './tools-scene-material';

const NEEDS_MEDIA: readonly ObjectKind[] = ['image', 'video', 'model', 'splat'];
const BATCH_MAX = 500;
type Ref = { id: string; group: boolean };
const ids = (description: string): Record<string, unknown> => arr({ type: 'string' }, description, { minItems: 1, maxItems: BATCH_MAX });

const ITEM = obj(
  {
    ref: str('Your own short label for this item, so later items in the same call can use it as parent.', { maxLength: 80 }),
    kind: oneOf(OBJECT_KINDS, 'What to add.'),
    shape: oneOf(SHAPE_KEYS, 'For kind shape: which primitive (default cube).'),
    mediaId: str('Library item id, required for image, video, model (unless kitId is given) and splat.'),
    ...KIT_PROPS,
    name: str('Name for the object.', { maxLength: 80 }),
    position: vec('[x, y, z] in metres.'),
    rotation: vec('[x, y, z] in degrees.'),
    scale: vec('[x, y, z] factors.'),
    color: str('Hex colour such as #ffaa00.'),
    parent: str('Id of a group already in the scene, or the ref of a group earlier in this list.'),
    ...MATERIAL_PROPS,
    lightIntensity: num('For kind light: intensity (default 1).', { minimum: 0, maximum: 1000 }),
    lightDistance: num('For kind light: reach in metres (default 100).', { minimum: 0, maximum: 10000 }),
    focalMm: num('For kind camera: focal length in mm, 10 to 200.', { minimum: 10, maximum: 200 }),
    visible: bool('Show the object (default true).'),
    locked: bool('Lock the object (default false).'),
  },
  ['kind'],
);

function mediaFits(kind: ObjectKind, media: Media): boolean {
  return kind === 'image' ? media.kind === 'image' : kind === 'video' ? media.kind === 'video' : kind === 'model' ? media.kind === 'model' : media.kind === 'splat';
}

async function buildItem(ctx: SceneContext, a: Args, at: string, refs: Map<string, Ref>, names: Set<string>, media: Map<string, Media>): Promise<SceneObject> {
  const { store } = ctx;
  const kind = a.kind as ObjectKind;
  const opts: NewObjectOptions = { names };
  if (typeof a.name === 'string') opts.name = a.name;
  if (typeof a.color === 'string') opts.color = a.color;
  if (kind === 'shape') opts.shape = (a.shape as ShapeKey | undefined) ?? 'cube';
  if (typeof a.visible === 'boolean') opts.visible = a.visible;
  if (typeof a.locked === 'boolean') opts.locked = a.locked;
  const material = await materialArgs(a);
  if (material) opts.material = material;
  if (typeof a.lightIntensity === 'number' || typeof a.lightDistance === 'number') opts.light = { ...(typeof a.lightIntensity === 'number' ? { intensity: a.lightIntensity } : {}), ...(typeof a.lightDistance === 'number' ? { distance: a.lightDistance } : {}) };
  if (typeof a.focalMm === 'number') opts.camera = { focal: a.focalMm };
  if (typeof a.parent === 'string') {
    const ref = refs.get(a.parent);
    const id = ref ? ref.id : a.parent;
    if (ref ? !ref.group : store.object(id)?.kind !== 'group') throw new ToolError('invalid_arguments', `${at}.parent "${a.parent}" is neither the id of a group in the scene nor the ref of a group earlier in this list.`);
    if (kind === 'camera') throw new ToolError('invalid_arguments', `${at}: a camera stays at the top level, so it takes no parent.`);
    opts.parent = id;
  }
  const position = readVec(a, 'position');
  const rotation = readVec(a, 'rotation');
  const scale = readVec(a, 'scale');
  if (position || rotation || scale) opts.transform = { ...(position ? { position } : {}), ...(rotation ? { rotation } : {}), ...(scale ? { scale } : {}) };
  else if (kind === 'camera') opts.transform = { position: [...store.doc.view.position], rotation: [...store.doc.view.rotation], scale: [1, 1, 1] };
  const fromKit = await kitModel(ctx, a, at);
  if (fromKit) {
    opts.asset = fromKit.asset;
    opts.role = fromKit.role;
    opts.name ??= fromKit.name;
  } else if (NEEDS_MEDIA.includes(kind)) {
    if (typeof a.mediaId !== 'string') throw new ToolError('invalid_arguments', `${at}: a ${kind} object needs mediaId from the library (library_search)${kind === 'model' ? ', or kitId from scene_kit_list' : ''}.`);
    let item = media.get(a.mediaId);
    if (!item) {
      try {
        item = await getMedia(a.mediaId);
      } catch {
        throw new ToolError('not_found', `${at}: no library item with id "${a.mediaId}". Use library_search for ids.`);
      }
      media.set(a.mediaId, item);
    }
    if (!mediaFits(kind, item)) throw new ToolError('invalid_arguments', `${at}: a ${kind} object needs a library item of that kind, but "${a.mediaId}" is ${item.kind}.`);
    opts.asset = { $media: item.id };
    opts.role = mediaRole(item);
  }
  if (typeof a.role === 'string' && kind === 'model') opts.role = a.role as ModelRole;
  const made = newObject(kind, opts);
  names.add(made.name);
  if (typeof a.ref === 'string') {
    if (refs.has(a.ref)) throw new ToolError('invalid_arguments', `${at}.ref "${a.ref}" is used twice in this list.`);
    refs.set(a.ref, { id: made.id, group: kind === 'group' });
  }
  return made;
}

function worldPosition(store: SceneStore, id: string): Vec3 {
  const m = worldMatrix((i) => store.object(i), id);
  return [m[12], m[13], m[14]];
}

function listObjects(ctx: SceneContext, a: Args): Record<string, unknown> {
  const { store } = ctx;
  const kind = typeof a.kind === 'string' ? a.kind : '';
  const parent = typeof a.parent === 'string' ? a.parent : undefined;
  const query = typeof a.query === 'string' ? a.query.toLowerCase() : '';
  const rows = [];
  for (const o of store.doc.objects) {
    if (kind && o.kind !== kind) continue;
    if (parent !== undefined && (parent === 'root' ? o.parent !== null : o.parent !== parent)) continue;
    if (query && !o.name.toLowerCase().includes(query)) continue;
    const r = { ...row(o), ...figureRow(ctx, o) } as Record<string, unknown>;
    if (o.kind === 'group') r.children = store.children(o.id).map((c) => c.id);
    if (store.tl.hasKeys(o.id)) r.keyed = true;
    rows.push(r);
  }
  return { total: rows.length, objects: rows, selected: store.selected, activeCamera: store.doc.activeCamera };
}

export function registerSceneBuildTools(): void {
  defineTools([
    {
      name: 'scene_list_objects',
      title: 'List scene objects',
      description:
        'List the objects of the open 3D scene with id, name, kind, parent, position (metres), rotation (degrees), scale, colour, material, the children of each group, whether it has keyframes, and for characters the role, rig, height and what they are attached to. Filter by kind, parent ("root" for the top level) or name. Opens the Scene studio when it is not open.',
      inputSchema: obj({
        kind: oneOf(OBJECT_KINDS, 'Only objects of this kind.'),
        parent: str('Only the direct children of this group id, or "root" for the top level.'),
        query: str('Only objects whose name contains this text.'),
      }),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async (args) => {
        return json(listObjects(await sceneHandle(), args));
      },
    },
    {
      name: 'scene_add_many',
      title: 'Add many objects to the scene',
      description: `Add up to ${BATCH_MAX} objects in one call and one undo step, each with the same fields as scene_add (kind, shape, mediaId, kitId, role, name, position, rotation in degrees, scale, colour, material, light and camera settings). Give a group a ref and later items can use that ref as their parent, so a whole set (for example a corridor of walls, lights and props inside one group) is one call. Nothing is added when any item is wrong; the error names the item. The selection does not change.`,
      inputSchema: obj({ objects: arr(ITEM, 'The objects to add, in order.', { minItems: 1, maxItems: BATCH_MAX }) }, ['objects']),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const { store } = ctx;
        const items = (args.objects as unknown[]).map(asArgs);
        const cameras = items.filter((a) => a.kind === 'camera').length;
        if (store.cameras.length + cameras > MAX_CAMERAS) throw new ToolError('too_many_cameras', `A scene holds at most ${MAX_CAMERAS} cameras; it has ${store.cameras.length} and this list adds ${cameras}.`);
        const refs = new Map<string, Ref>();
        const names = new Set(store.names());
        const media = new Map<string, Media>();
        const made: SceneObject[] = [];
        for (let i = 0; i < items.length; i++) made.push(await buildItem(ctx, items[i], `objects[${i}]`, refs, names, media));
        const added = store.add(made, 'user', { select: false, label: made.length === 1 ? `Add ${made[0].name}` : `Add ${made.length} objects` });
        if (added.length !== made.length) throw new ToolError('not_added', `Only ${added.length} of ${made.length} objects could be added. Call scene_list_objects to see the scene.`);
        const unknown = made.filter((o, i) => o.kind === 'model' && o.role === 'object' && typeof items[i].role !== 'string' && o.asset && '$media' in o.asset && !mediaRole(media.get(o.asset.$media) as Media));
        if (unknown.length) void findRole(ctx, unknown.map((o) => o.id));
        return json(
          { count: added.length, added: made.map((o, i) => ({ ...(typeof items[i].ref === 'string' ? { ref: items[i].ref } : {}), id: added[i], name: o.name, kind: o.kind, ...(o.parent ? { parent: o.parent } : {}) })) },
          `Added ${added.length} objects.`,
        );
      },
    },
    {
      name: 'scene_delete',
      title: 'Delete scene objects',
      description: 'Delete objects by id, with everything inside a deleted group and their keyframes, in one undo step. The first camera cannot be deleted.',
      inputSchema: obj({ ids: ids('Ids from scene_list_objects.') }, ['ids']),
      annotations: DESTROYS,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const asked = args.ids as string[];
        const missing = asked.filter((id) => !store.object(id));
        if (missing.length) throw new ToolError('unknown_object', `No object with id ${missing.map((m) => `"${m}"`).join(', ')}. Call scene_list_objects for the ids.`);
        const removed = store.remove(asked);
        if (!removed.length) throw new ToolError('not_deleted', 'Nothing was deleted: the first camera of a scene always stays.');
        return json({ deleted: removed }, `Deleted ${removed.length} objects.`);
      },
    },
    {
      name: 'scene_select',
      title: 'Select a scene object',
      description: 'Select one object (as if it were clicked in the outliner), or clear the selection with id null. No other scene tool needs a selection; this is for showing the person something.',
      inputSchema: obj({ id: { type: ['string', 'null'], description: 'Object id, or null to clear.' } }, ['id']),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const id = typeof args.id === 'string' ? args.id : null;
        if (id && !store.object(id)) throw new ToolError('unknown_object', `No object with id "${id}". Call scene_list_objects for the ids.`);
        store.select(id);
        return json({ selected: store.selected });
      },
    },
    {
      name: 'scene_group',
      title: 'Group scene objects',
      description: 'Put objects into a new group placed at their centre, keeping where they are in the world. Cameras are left out. One undo step. Returns the group id.',
      inputSchema: obj({ ids: ids('Ids of the objects to group.'), name: str('Name for the group.', { maxLength: 80 }) }, ['ids']),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const asked = args.ids as string[];
        const missing = asked.filter((id) => !store.object(id));
        if (missing.length) throw new ToolError('unknown_object', `No object with id ${missing.map((m) => `"${m}"`).join(', ')}. Call scene_list_objects for the ids.`);
        const group = store.group(asked);
        if (!group) throw new ToolError('not_grouped', 'Nothing could be grouped: cameras cannot go in a group.');
        if (typeof args.name === 'string' && args.name.trim()) store.rename(group, args.name);
        const made = store.object(group);
        return json({ group: made ? row(made) : group, members: store.children(group).map((c) => c.id) });
      },
    },
    {
      name: 'scene_ungroup',
      title: 'Ungroup',
      description: 'Dissolve a group: its children move to the group\'s parent and keep their place in the world. One undo step.',
      inputSchema: obj({ id: str('Group id.') }, ['id']),
      annotations: DESTROYS,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const id = String(args.id);
        if (store.object(id)?.kind !== 'group') throw new ToolError('invalid_arguments', `"${id}" is not a group. Call scene_list_objects with kind group for the ids.`);
        const freed = store.ungroup(id);
        if (!freed) throw new ToolError('not_changed', 'The group could not be dissolved.');
        return json({ freed });
      },
    },
    {
      name: 'scene_camera',
      title: 'Set up a camera',
      description:
        'Aim and set up a camera in one call: make it the active camera (the one stills and recordings look through), set its focal length, move it, and point it at a point or at an object. Leave out id for the active camera. To animate a camera, key it with scene_keys_set like any object.',
      inputSchema: obj({
        id: str('Camera id. Default: the active camera.'),
        active: bool('Make this camera the active one.'),
        focalMm: num('Focal length in mm, 10 to 200 (lower is wider).', { minimum: 10, maximum: 200 }),
        position: vec('[x, y, z] in metres.'),
        rotation: vec('[x, y, z] in degrees. Ignored when lookAt or lookAtObject is given.'),
        lookAt: vec('Point the camera at this [x, y, z] in metres.'),
        lookAtObject: str('Point the camera at the centre of this object.'),
      }),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const { store } = await sceneHandle();
        const id = typeof args.id === 'string' ? args.id : store.doc.activeCamera;
        const cam = store.object(id);
        if (!cam || cam.kind !== 'camera') throw new ToolError('invalid_arguments', `"${id}" is not a camera. Call scene_list_objects with kind camera for the ids.`);
        if (args.lookAt !== undefined && args.lookAtObject !== undefined) throw new ToolError('invalid_arguments', 'Give lookAt or lookAtObject, not both.');
        const position = readVec(args, 'position');
        let rotation = readVec(args, 'rotation');
        let target = readVec(args, 'lookAt');
        if (typeof args.lookAtObject === 'string') {
          if (!store.object(args.lookAtObject)) throw new ToolError('unknown_object', `No object with id "${args.lookAtObject}". Call scene_list_objects for the ids.`);
          target = worldPosition(store, args.lookAtObject);
        }
        if (target) rotation = lookAtEuler(position ?? cam.transform.position, target);
        const patch: ObjectPatch = {};
        if (position || rotation) patch.transform = { ...(position ? { position } : {}), ...(rotation ? { rotation } : {}) };
        if (typeof args.focalMm === 'number') patch.camera = { focal: args.focalMm };
        const changed: string[] = [];
        if (Object.keys(patch).length && store.update(id, patch, { label: 'Edit camera' })) changed.push('camera');
        if (args.active === true && store.doc.activeCamera !== id && store.setActiveCamera(id)) changed.push('activeCamera');
        const now = store.object(id);
        return json({ changed, camera: now ? row(now) : null, active: store.doc.activeCamera === id });
      },
    },
  ]);
}
