import { commands } from '../engine/commands';
import { EASE, MAX_CAMERAS, MAX_DURATION, MAX_FOCAL_MM, MIN_DURATION, MIN_FOCAL_MM, SCENE_FPS, ASPECTS, SKYBOXES, OUTPUT_SIZES, type AspectId } from '../engine/scene/types';
import { OBJECT_KINDS, SHAPE_KEYS, MODEL_ROLES } from '../engine/scene/objects';
import { ApiError, listMedia } from '../io/api';
import { createProject, exportProject, getProject, importProjectPath, type ProjectDoc } from '../io/api-projects';
import { t } from '../ui/i18n';
import { projectStore } from '../ui/projects/store';
import { filesFor } from '../ui/scene/chrome';
import { DEFAULT_NAME } from '../ui/scene/chrome/files';
import type { SceneContext } from '../ui/scene/context';
import { findSupport, unavailableReason, usable } from '../ui/scene/output/support';
import { shotIds } from '../ui/scene/shot';
import { sceneHandle } from './access';
import { ADDS, CHANGES, READ_ONLY, ToolError, bool, defineTools, json, num, obj, oneOf, round, str } from './tool';
import { switchMode } from './tools-scene-time';

const START_WAIT_MS = 20000;
const STOP_WAIT_MS = 10000;
const WAIT_MAX_SEC = 80;
const NAME_MAX = 120;

let recording: { at: number; durationSec: number } | null = null;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

const outputRunning = (): boolean => {
  const cmd = commands.get('scene.cancelOutput');
  return !!cmd && commands.enabled(cmd);
};

async function lastRecording(): Promise<Record<string, unknown> | null> {
  if (!recording) return null;
  try {
    const page = await listMedia({ kind: 'video', sort: 'new', limit: 5 });
    const hit = page.items.find((m) => Date.parse(m.createdAt) >= recording!.at - 2000 && !/-(depth|mask)\.mp4$/i.test(m.name));
    return hit ? { mediaId: hit.id, name: hit.name, createdAt: hit.createdAt } : null;
  } catch {
    return null;
  }
}

async function recordStatus(ctx: SceneContext): Promise<Record<string, unknown>> {
  const running = ctx.editor.busy && outputRunning();
  const out: Record<string, unknown> = { running, mode: ctx.editor.mode, busy: ctx.editor.busy };
  if (recording) {
    out.startedAt = new Date(recording.at).toISOString();
    out.elapsedSec = round((Date.now() - recording.at) / 1000, 1);
    out.timelineSec = recording.durationSec;
    if (!running) out.result = await lastRecording();
  }
  if (!running && recording && !out.result) out.note = 'The last recording did not reach the library: it was stopped, or it failed (the window shows why).';
  return out;
}

async function saveScene(ctx: SceneContext, name?: string): Promise<{ projectId: string; name: string }> {
  const files = filesFor(ctx);
  if (files.busy || ctx.editor.busy) throw new ToolError('busy', 'The scene is busy (saving, opening, capturing or recording). Wait with scene_record_status, then call again.');
  const wanted = name?.trim().slice(0, NAME_MAX) || '';
  if (files.id === null) {
    const untitled = files.name === DEFAULT_NAME || files.name === t(DEFAULT_NAME);
    const chosen = wanted || (untitled ? '' : files.name);
    if (!chosen) throw new ToolError('name_required', 'This scene has never been saved, so it needs a name. Call scene_save again with name.');
    const doc = { ...ctx.store.snapshot(), shots: shotIds(ctx) } as unknown as ProjectDoc;
    const project = await createProject({ kind: 'scene', name: chosen, doc });
    projectStore.upsert(project);
    files.id = project.id;
    files.name = project.name || chosen;
  } else if (wanted && wanted !== files.name && !(await files.rename(wanted))) {
    throw new ToolError('save_failed', 'The scene could not be renamed. The window shows why.');
  }
  if (!(await files.save())) throw new ToolError('save_failed', 'The scene could not be saved. The window shows why; call scene_save again once it is fixed.');
  return { projectId: files.id as string, name: files.name };
}

async function exportScene(ctx: SceneContext, path: string | null, name?: string): Promise<string> {
  const files = filesFor(ctx);
  const id = files.id === null || ctx.store.dirty ? (await saveScene(ctx, name)).projectId : files.id;
  try {
    return (await exportProject(id, path, false)).path;
  } catch (err) {
    const why = err instanceof ApiError && err.message ? err.message : 'The scene could not be exported.';
    throw new ToolError('export_failed', `${why} Give another path, or call projects_export with id ${id} and overwrite true to replace a file (the owner is asked).`);
  }
}

const SCHEMA = {
  units: { position: 'metres, [x, y, z], y is up', rotationInTools: 'degrees, [x, y, z] Euler order XYZ', rotationInDocument: 'radians (project.json and .fcrft store radians; the tools convert)', scale: 'factors', time: 'seconds; frame = round(time * fps)' },
  object: {
    fields: {
      id: 'string, made by the app',
      kind: OBJECT_KINDS,
      name: 'string, at most 80 characters, unique in the scene',
      parent: 'id of a group, or null for the top level; transforms are relative to the parent',
      transform: '{ position: [x,y,z], rotation: [x,y,z], scale: [x,y,z] }',
      color: '#rrggbb',
      visible: 'boolean',
      locked: 'boolean; a locked object only takes name, visible and locked changes',
      asset: '{ $media: libraryId } for image, video, model and splat, or { kit: kitId } for a model of the kit (scene_kit_list); null otherwise',
      shape: `for kind shape: ${SHAPE_KEYS.join(', ')}`,
      material: 'for shape and model: { metalness 0..1, roughness 0..1, and optional colorMap, normalMap, roughnessMap, metalnessMap { $media: library id }, repeat [x, y] 0.01..100, emissive hex with emissiveStrength 0..20, opacity 0..1 }; tool fields: colorMapId, normalMapId, roughnessMapId (null clears), materialMediaId (a starter material sets all three), tiling, emissive, emissiveStrength, opacity',
      light: 'for kind light: { intensity 0..1000, distance 0..10000 metres }',
      camera: `for kind camera: { focal ${MIN_FOCAL_MM}..${MAX_FOCAL_MM} mm }; a camera is always top level, at most ${MAX_CAMERAS} per scene, the first one cannot be deleted`,
      role: `for kind model: ${MODEL_ROLES.join(', ')}`,
      pose: 'for kind model: { rig, bones: { boneName: [x, y, z, w] local quaternion }, hips: [x, y, z] } or null for the rest pose; set it with scene_character_pose',
      data: 'free fields kept with the object, at most 64 KB; the ones the app reads are under objectData',
    },
    objectData: {
      parts: '{ partKey: { visible, color, roughness, metalness, opacity } }: looks laid over the parts of a model; scene_character_set',
      morphs: '{ shapeName: -1..1 }: face and body shape weights; scene_character_set',
      attach: '{ of: objectId, bone, p: [x,y,z], q: [x,y,z,w], s: [x,y,z] }: this object follows a bone of that character, placed in the bone\'s space; scene_character_attach',
      character: '{ schema: 2, base, sliders: { id: -100..100, height in cm, age in years from 18 }, head: "body" or "gnm", face: { seed: 0..99999, kind: "feminine" or "masculine" }, eyes: colour id, hair: { style, brows, lashes, depth, red, grey: 0..100 }, wear: [garment ids], look: { skin slider id: 0..100 }, strike: the library pose an MHR pose correction was made for, or null }: how a character made here or in a Form app was made; scene_character_shape',
    },
  },
  timeline: {
    fields: { duration: `seconds, ${MIN_DURATION} to ${MAX_DURATION}`, fps: `whole number 1 to 120, default ${SCENE_FPS}`, tracks: 'one per keyed object: { objectId, keys: [Keyframe] }', strips: 'animation clips on models: { id, objectId, source, name, start, length, loop, fitted, blend }' },
    keyframe: { id: 'string', time: 'seconds', transform: 'the whole transform at that time', ease: 'cubic bezier [x1, y1, x2, y2] from this key to the next' },
    eases: EASE,
    rules: [
      'Between two keys every transform field is interpolated with the first key\'s ease; before the first key and after the last the object holds still.',
      'Two keys of one object closer than 1 ms are one key: setting a key there replaces it.',
      'Keys past the duration are dropped when the timeline gets shorter.',
    ],
  },
  scene: { fields: { format: 1, objects: '[Object] in outliner order', activeCamera: 'camera id used by stills and recordings', aspect: ASPECTS, skybox: `${SKYBOXES.join(', ')} or pack:<id>`, sun: '{ direction [x,y,z], color, intensity }', prompt: 'text used when generating from the frame', environment: 'a placed world or null', envMap: 'optional saved environment image { image { $media }, name, hdr, intensity 0..10, rotation degrees, background }; .hdr and .exr light correctly, tone-mapped images light approximately; set with scene_update envMapId, envIntensity, envRotation, envBackground', view: 'the editor viewpoint { position, rotation }', timeline: 'Timeline', shots: 'library ids of the shot strip' } },
  outputSizes: OUTPUT_SIZES,
  recording: { fps: SCENE_FPS, covers: 'the whole timeline from 0 to duration through the active camera, at the aspect size in outputSizes.video', result: 'a video in the library; scene_record_status gives its mediaId' },
  file: { extension: '.fcrft', layout: 'a zip holding manifest.json ({ format: "fcrft", version, app, appVersion, kind, name, createdAt, updatedAt, coverId, media: [{ id, name, source, hidden }] }), project.json (the scene document above) and media/<id>.<ext>' },
  tools: {
    read: ['scene_list_objects', 'scene_state', 'scene_timeline_get', 'scene_record_status', 'scene_schema'],
    build: ['scene_add', 'scene_add_many', 'scene_update', 'scene_delete', 'scene_select', 'scene_group', 'scene_ungroup', 'scene_camera'],
    characters: ['scene_character_create', 'scene_character_shape', 'scene_base_mesh_add', 'scene_kit_list', 'scene_character_get', 'scene_character_set', 'scene_character_pose', 'scene_character_clip', 'scene_character_attach', 'scene_character_export'],
    animate: ['scene_keys_set', 'scene_keys_delete', 'scene_timeline_set', 'scene_mode'],
    output: ['scene_capture', 'scene_record_start', 'scene_record_status', 'scene_record_stop', 'scene_send_formshot'],
    files: ['scene_save', 'scene_export', 'scene_open'],
    note: 'No scene tool needs a selection, an open panel or a mode: edit through these tools instead of editing exported files.',
  },
};

export function registerSceneOutputTools(): void {
  defineTools([
    {
      name: 'scene_schema',
      title: 'Scene and keyframe formats',
      description: 'The 3D scene document, object, timeline and keyframe formats, units, limits, the .fcrft file layout and which scene tool does what. Read this instead of the app\'s code.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async () => {
        const { editor } = await sceneHandle();
        return json({ ...SCHEMA, recording: { ...SCHEMA.recording, fps: editor.fps || SCENE_FPS, note: 'the recorder uses the timeline fps' } });
      },
    },
    {
      name: 'scene_record_start',
      title: 'Start recording the timeline',
      description:
        'Record the scene timeline to a video through the active camera, the same as the Record button. Switches to Record mode by itself (the selection is kept). Optionally sets the aspect, the camera and the timeline length first. Returns once the recording has started; follow it with scene_record_status (waitSec) and stop it with scene_record_stop. The finished video lands in the library.',
      inputSchema: obj({
        aspect: oneOf(ASPECTS, 'Frame aspect to record at.'),
        cameraId: str('Camera to record through; becomes the active camera.'),
        durationSec: num('Set the timeline length first (a shorter one drops keys past the end).', { minimum: MIN_DURATION, maximum: MAX_DURATION }),
      }),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const { store, editor, view } = ctx;
        if (editor.busy) throw new ToolError('busy', 'A capture or recording is already running. Call scene_record_status, or scene_record_stop to end it.');
        if (typeof args.cameraId === 'string') {
          if (store.object(args.cameraId)?.kind !== 'camera') throw new ToolError('invalid_arguments', `"${args.cameraId}" is not a camera. Call scene_list_objects with kind camera.`);
          if (store.doc.activeCamera !== args.cameraId) store.setActiveCamera(args.cameraId);
        }
        if (typeof args.aspect === 'string') store.setAspect(args.aspect as AspectId);
        if (typeof args.durationSec === 'number' && args.durationSec !== store.doc.timeline.duration) store.tl.setDuration(args.durationSec);
        await switchMode(ctx, 'record');
        const cmd = commands.get('scene.record');
        if (!cmd) throw new ToolError('recorder_unavailable', 'The recorder is not loaded in this window. Call studio_open with studio "scene", then try again.');
        const until = Date.now() + START_WAIT_MS;
        while (!commands.enabled(cmd) && Date.now() < until) await sleep(100);
        if (!commands.enabled(cmd)) throw new ToolError('recorder_busy', 'The recorder is not ready (another output is running, or the window is still preparing it). Call scene_record_status, then try again.');
        recording = { at: Date.now(), durationSec: store.doc.timeline.duration };
        await commands.run('scene.record');
        while (!editor.busy && Date.now() < until) {
          await sleep(100);
          if (!editor.busy && commands.enabled(cmd)) break;
        }
        if (!editor.busy) {
          recording = null;
          const [w, h] = view.videoSize();
          const support = await findSupport(w, h, editor.fps || SCENE_FPS).catch(() => null);
          const why = support && !usable(support) ? unavailableReason(support) : 'The window did not start it; a message there says why.';
          throw new ToolError('record_failed', `The recording did not start. ${why} A still works without an encoder: call scene_capture.`);
        }
        return json({ started: true, ...(await recordStatus(ctx)) }, 'Recording started.');
      },
    },
    {
      name: 'scene_record_status',
      title: 'Recording status',
      description: `Whether a recording or capture is running, how long it has run and, once it is done, the library id of the video. Give waitSec (up to ${WAIT_MAX_SEC}) to wait for it to finish.`,
      inputSchema: obj({ waitSec: num('Wait up to this many seconds for the recording to finish.', { minimum: 0, maximum: WAIT_MAX_SEC }) }),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const until = Date.now() + (typeof args.waitSec === 'number' ? args.waitSec * 1000 : 0);
        while (ctx.editor.busy && Date.now() < until) await sleep(250);
        return json(await recordStatus(ctx));
      },
    },
    {
      name: 'scene_record_stop',
      title: 'Stop the recording',
      description: 'Stop the running recording or capture, the same as pressing Escape. What was recorded so far is discarded.',
      inputSchema: obj({}),
      annotations: CHANGES,
      studio: 'scene',
      run: async () => {
        const ctx = await sceneHandle();
        if (!outputRunning()) throw new ToolError('not_running', 'Nothing is recording. Call scene_record_start to start.');
        await commands.run('scene.cancelOutput');
        const until = Date.now() + STOP_WAIT_MS;
        while (ctx.editor.busy && Date.now() < until) await sleep(100);
        return json({ stopped: !ctx.editor.busy, ...(ctx.editor.busy ? { note: 'Still stopping. Call scene_record_status with waitSec.' } : {}) });
      },
    },
    {
      name: 'scene_save',
      title: 'Save the scene',
      description:
        'Save the open scene as a project (the same as File, Save). A scene that was never saved needs name; giving name to a saved scene renames it. Give path to also write a .fcrft file there (inside the folders agents may write to). Returns the project id.',
      inputSchema: obj({ name: str('Project name.', { maxLength: NAME_MAX }), path: str('Also export a .fcrft file to this full path.') }),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const saved = await saveScene(ctx, typeof args.name === 'string' ? args.name : undefined);
        const exported = typeof args.path === 'string' ? await exportScene(ctx, args.path) : null;
        return json({ ...saved, unsaved: ctx.store.dirty, ...(exported ? { exportedTo: exported } : {}) }, `Saved "${saved.name}".`);
      },
    },
    {
      name: 'scene_export',
      title: 'Export the scene to .fcrft',
      description:
        'Write the open scene and its media to a .fcrft file, saving it first when it has changes. Without path it goes beside the saved file, or the app\'s projects folder. A path must be inside the folders agents may write to; an existing file is not replaced (use projects_export with overwrite for that).',
      inputSchema: obj({ path: str('Full file path ending in .fcrft.'), name: str('Project name, needed when the scene was never saved.', { maxLength: NAME_MAX }) }),
      annotations: ADDS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const path = await exportScene(ctx, typeof args.path === 'string' ? args.path : null, typeof args.name === 'string' ? args.name : undefined);
        return json({ path, projectId: filesFor(ctx).id }, `Exported to ${path}.`);
      },
    },
    {
      name: 'scene_open',
      title: 'Open a scene project',
      description:
        'Open a saved scene project by id (projects_list), or import a .fcrft file from a full path and open it, in the Scene studio. When the open scene has unsaved changes, pass saveFirst or discardChanges.',
      inputSchema: obj({
        projectId: str('Project id of a scene.'),
        path: str('Full path of a .fcrft file to import and open.'),
        saveFirst: bool('Save the open scene first.'),
        discardChanges: bool('Drop the open scene\'s unsaved changes.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      studio: 'scene',
      run: async (args) => {
        if ((typeof args.projectId === 'string') === (typeof args.path === 'string')) throw new ToolError('invalid_arguments', 'Give projectId or path, one of them.');
        const ctx = await sceneHandle();
        const files = filesFor(ctx);
        let id = typeof args.projectId === 'string' ? args.projectId : '';
        if (typeof args.path === 'string') {
          const project = await importProjectPath(args.path);
          projectStore.upsert(project);
          id = project.id;
        }
        let kind: string;
        try {
          kind = (await getProject(id)).kind;
        } catch {
          throw new ToolError('not_found', `No project with id "${id}". Call projects_list with kind scene.`);
        }
        if (kind !== 'scene') throw new ToolError('invalid_arguments', `That project is a ${kind}, not a scene. Use studio_open with projectId for other kinds.`);
        if (ctx.store.dirty && files.id !== id) {
          if (args.saveFirst === true) await saveScene(ctx);
          else if (args.discardChanges === true) ctx.store.markSaved();
          else throw new ToolError('unsaved_changes', 'The open scene has unsaved changes. Call scene_open again with saveFirst true (or call scene_save first), or with discardChanges true.');
        }
        if (!(await files.openId(id, true))) throw new ToolError('open_failed', 'The scene could not be opened. The window shows why.');
        return json({ opened: id, name: files.name, objects: ctx.store.doc.objects.length }, `Opened "${files.name}".`);
      },
    },
  ]);
}
