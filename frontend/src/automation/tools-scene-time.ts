import { easeNameOf } from '../engine/scene/ease';
import { addKeys, removeKeys, setRate, type KeyRange, type KeySpec } from '../engine/scene/tl-batch';
import { frameTime, totalFrames } from '../engine/scene/tl-core';
import { sampleAt } from '../engine/scene/tl-keys';
import { setDuration } from '../engine/scene/timeline';
import { EASE, MAX_DURATION, MIN_DURATION, type Bezier, type SceneMode, type Timeline, type Transform } from '../engine/scene/types';
import type { SceneContext } from '../ui/scene/context';
import { sceneHandle } from './access';
import { CHANGES, DESTROYS, READ_ONLY, ToolError, arr, asArgs, bool, defineTools, int, json, num, obj, oneOf, round, str, type Args } from './tool';
import { readVec, toDegrees, vec } from './tools-scene';

const EASES = Object.keys(EASE);
const KEYS_MAX = 5000;

export async function switchMode(ctx: SceneContext, mode: SceneMode): Promise<boolean> {
  const { store, editor } = ctx;
  if (editor.mode === mode) return false;
  if (editor.busy) throw new ToolError('busy', 'A capture or recording is running, so the mode cannot change. Wait with scene_record_status (waitSec), or stop it with scene_record_stop.');
  const keep = store.selected;
  if (!editor.setMode(mode)) throw new ToolError('not_changed', `The Scene studio could not switch to ${mode === 'record' ? 'Record' : 'Build'} mode.`);
  if (keep && store.selected !== keep && store.object(keep)) store.select(keep);
  ctx.commands.refresh();
  return true;
}

const keyRow = (k: { id: string; time: number; transform: Transform; ease: Bezier }): Record<string, unknown> => ({
  id: k.id,
  time: round(k.time, 4),
  position: k.transform.position.map((n) => round(n)),
  rotation: toDegrees(k.transform.rotation),
  scale: k.transform.scale.map((n) => round(n)),
  ease: easeNameOf(k.ease) ?? k.ease,
});

function timelineInfo(ctx: SceneContext, a: Args): Record<string, unknown> {
  const { store, editor } = ctx;
  const tl = store.doc.timeline;
  const only = typeof a.objectId === 'string' ? a.objectId : null;
  const withKeys = a.includeKeys !== false;
  return {
    durationSec: tl.duration,
    fps: tl.fps,
    frames: totalFrames(tl),
    playheadSec: round(editor.playhead, 4),
    playing: editor.playing,
    mode: editor.mode,
    unsavedTimelineEdits: store.tl.modified,
    tracks: tl.tracks
      .filter((t) => !only || t.objectId === only)
      .map((t) => ({ objectId: t.objectId, name: store.object(t.objectId)?.name ?? null, keyCount: t.keys.length, ...(withKeys ? { keys: t.keys.map(keyRow) } : {}) })),
    strips: tl.strips.filter((s) => !only || s.objectId === only).map((s) => ({ id: s.id, objectId: s.objectId, name: s.name, start: s.start, length: s.length, loop: s.loop })),
  };
}

function readEase(v: unknown, at: string): Bezier | string | undefined {
  if (v === undefined) return undefined;
  if (typeof v === 'string') {
    if (!EASES.includes(v)) throw new ToolError('invalid_arguments', `${at}.ease must be one of ${EASES.join(', ')}, or four numbers [x1, y1, x2, y2].`);
    return v;
  }
  if (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) return [v[0], v[1], v[2], v[3]] as Bezier;
  throw new ToolError('invalid_arguments', `${at}.ease must be one of ${EASES.join(', ')}, or four numbers [x1, y1, x2, y2].`);
}

function readTimeOf(a: Args, tl: Timeline, at: string): number {
  if (typeof a.time === 'number' && typeof a.frame === 'number') throw new ToolError('invalid_arguments', `${at}: give time or frame, not both.`);
  if (typeof a.frame === 'number') return a.frame / (tl.fps || 30);
  if (typeof a.time === 'number') return a.time;
  throw new ToolError('invalid_arguments', `${at} needs time (seconds) or frame.`);
}

function commitTimeline(ctx: SceneContext, label: string, next: Timeline): boolean {
  const { store } = ctx;
  const clean = !store.tl.modified;
  store.begin(label);
  const changed = store.commitTimeline(label, next);
  if (clean) store.saveBaseline();
  store.commit();
  return changed;
}

const KEY_ITEM = obj(
  {
    objectId: str('Object id from scene_list_objects. Any object can be keyed, cameras included.'),
    time: num('Time in seconds from the start.', { minimum: 0 }),
    frame: int('Frame number instead of time.', { minimum: 0 }),
    position: vec('[x, y, z] in metres.'),
    rotation: vec('[x, y, z] in degrees.'),
    scale: vec('[x, y, z] factors.'),
    ease: { type: ['string', 'array'], description: `Easing from this key to the next: ${EASES.join(', ')} (default inOut), or a cubic bezier [x1, y1, x2, y2].` },
  },
  ['objectId'],
);

const RANGE_ITEM = obj(
  {
    objectId: str('Object id.'),
    keyIds: arr({ type: 'string' }, 'Only these key ids (from scene_timeline_get).'),
    fromSec: num('Only keys at or after this time.', { minimum: 0 }),
    toSec: num('Only keys at or before this time.', { minimum: 0 }),
  },
  ['objectId'],
);

export function registerSceneTimeTools(): void {
  defineTools([
    {
      name: 'scene_mode',
      title: 'Switch Build or Record mode',
      description:
        'Switch the Scene studio between Build (edit) and Record (look through the active camera). The selection is kept. No scene tool needs a particular mode: keying works in either, and scene_record_start switches to Record by itself.',
      inputSchema: obj({ mode: oneOf(['build', 'record'], 'The mode to switch to.') }, ['mode']),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const changed = await switchMode(ctx, args.mode as SceneMode);
        return json({ mode: ctx.editor.mode, changed, selected: ctx.store.selected });
      },
    },
    {
      name: 'scene_timeline_get',
      title: 'Read the scene timeline',
      description:
        'Read the animation timeline of the 3D scene: duration, fps, frame count, playhead, mode, and every track with its keys (id, time in seconds, position, rotation in degrees, scale, ease) and animation clips. Filter to one object with objectId.',
      inputSchema: obj({ objectId: str('Only this object.'), includeKeys: bool('Include each key (default true); false gives key counts only.') }),
      annotations: READ_ONLY,
      studio: 'scene',
      run: async (args) => json(timelineInfo(await sceneHandle(), args)),
    },
    {
      name: 'scene_keys_set',
      title: 'Set keyframes',
      description:
        `Set up to ${KEYS_MAX} transform keyframes in one call and one undo step, for any objects and times. Needs no mode, no selection and no open timeline. A key on a frame that already has one replaces it. Fields left out of a key come from the object's animated value at that time before this call (or its current transform when it has no keys). Times snap to whole frames. A key past the end of the timeline is refused unless extendDuration is true (up to ${MAX_DURATION} seconds).`,
      inputSchema: obj({ keys: arr(KEY_ITEM, 'The keys to set.', { minItems: 1, maxItems: KEYS_MAX }), extendDuration: bool('Lengthen the timeline to fit the last key.') }, ['keys']),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const { store } = ctx;
        let tl = store.doc.timeline;
        const items = (args.keys as unknown[]).map(asArgs);
        const times = items.map((a, i) => readTimeOf(a, tl, `keys[${i}]`));
        const last = Math.max(...times);
        if (last > tl.duration + 1e-6) {
          if (args.extendDuration !== true) throw new ToolError('past_end', `A key at ${round(last, 3)} s is past the end of the timeline (${tl.duration} s). Call again with extendDuration true, or set durationSec with scene_timeline_set first.`);
          if (last > MAX_DURATION) throw new ToolError('past_end', `A key at ${round(last, 3)} s is past the longest timeline (${MAX_DURATION} s).`);
          const longer = setDuration(tl, Math.max(MIN_DURATION, last));
          if (!longer.ok) throw new ToolError('invalid_arguments', longer.reason);
          tl = longer.timeline;
        }
        const specs: KeySpec[] = items.map((a, i) => {
          const at = `keys[${i}]`;
          const o = store.object(String(a.objectId));
          if (!o) throw new ToolError('unknown_object', `${at}: no object with id "${String(a.objectId)}". Call scene_list_objects for the ids.`);
          const time = frameTime(tl, times[i]);
          const base = sampleAt(store.doc.timeline, o.id, time) ?? o.transform;
          const transform: Transform = {
            position: readVec(a, 'position') ?? [...base.position],
            rotation: readVec(a, 'rotation') ?? [...base.rotation],
            scale: o.kind === 'camera' ? [1, 1, 1] : (readVec(a, 'scale') ?? [...base.scale]),
          };
          return { objectId: o.id, time, transform, ease: readEase(a.ease, at) };
        });
        const out = addKeys(tl, specs);
        if (!out.ok) throw new ToolError('invalid_arguments', out.reason);
        commitTimeline(ctx, specs.length === 1 ? 'Add keyframe' : `Add ${specs.length} keyframes`, out.timeline);
        return json(
          { set: specs.length, replaced: out.replaced, durationSec: store.doc.timeline.duration, keys: specs.map((s, i) => ({ objectId: s.objectId, id: out.ids[i], time: round(s.time, 4) })) },
          `Set ${specs.length} keyframes.`,
        );
      },
    },
    {
      name: 'scene_keys_delete',
      title: 'Delete keyframes',
      description: 'Delete keyframes in one undo step: for each object, the listed key ids, the keys between fromSec and toSec, or all of its keys when neither is given.',
      inputSchema: obj({ items: arr(RANGE_ITEM, 'Which keys to delete.', { minItems: 1, maxItems: KEYS_MAX }) }, ['items']),
      annotations: DESTROYS,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const ranges: KeyRange[] = (args.items as unknown[]).map(asArgs).map((a) => ({
          objectId: String(a.objectId),
          ...(Array.isArray(a.keyIds) ? { keyIds: a.keyIds as string[] } : {}),
          ...(typeof a.fromSec === 'number' ? { from: a.fromSec } : {}),
          ...(typeof a.toSec === 'number' ? { to: a.toSec } : {}),
        }));
        const out = removeKeys(ctx.store.doc.timeline, ranges);
        if (!out.removed.length) throw new ToolError('not_found', 'No keys matched. Call scene_timeline_get for the key ids and times.');
        commitTimeline(ctx, out.removed.length === 1 ? 'Delete keyframe' : `Delete ${out.removed.length} keyframes`, out.timeline);
        return json({ deleted: out.removed.length, keyIds: out.removed });
      },
    },
    {
      name: 'scene_timeline_set',
      title: 'Set timeline length, fps or playhead',
      description: `Set the timeline duration (${MIN_DURATION} to ${MAX_DURATION} seconds; a shorter timeline drops the keys past the new end), its frames per second (1 to 120), and/or move the playhead, which poses every keyed object at that time. Playback stops when the playhead moves.`,
      inputSchema: obj({
        durationSec: num('Timeline length in seconds.', { minimum: MIN_DURATION, maximum: MAX_DURATION }),
        fps: int('Frames per second.', { minimum: 1, maximum: 120 }),
        playheadSec: num('Move the playhead to this time in seconds.', { minimum: 0 }),
        playheadFrame: int('Move the playhead to this frame instead.', { minimum: 0 }),
      }),
      annotations: CHANGES,
      studio: 'scene',
      run: async (args) => {
        const ctx = await sceneHandle();
        const { store, editor } = ctx;
        const changed: string[] = [];
        let tl = store.doc.timeline;
        const keysBefore = tl.tracks.reduce((n, t) => n + t.keys.length, 0);
        if (typeof args.durationSec === 'number' && args.durationSec !== tl.duration) {
          const out = setDuration(tl, args.durationSec);
          if (!out.ok) throw new ToolError('invalid_arguments', out.reason);
          tl = out.timeline;
          changed.push('duration');
        }
        if (typeof args.fps === 'number' && args.fps !== tl.fps) {
          const out = setRate(tl, args.fps);
          if (!out.ok) throw new ToolError('invalid_arguments', 'fps must be a whole number from 1 to 120.');
          tl = out.timeline;
          changed.push('fps');
        }
        if (tl !== store.doc.timeline) commitTimeline(ctx, 'Set timeline', tl);
        if (typeof args.playheadSec === 'number' && typeof args.playheadFrame === 'number') throw new ToolError('invalid_arguments', 'Give playheadSec or playheadFrame, not both.');
        const head = typeof args.playheadFrame === 'number' ? args.playheadFrame / store.doc.timeline.fps : typeof args.playheadSec === 'number' ? args.playheadSec : null;
        if (head !== null) {
          editor.setPlaying(false);
          editor.setPlayhead(head);
          changed.push('playhead');
        }
        if (!changed.length) throw new ToolError('not_changed', 'Nothing changed: give durationSec, fps, playheadSec or playheadFrame with a new value.');
        const keysAfter = store.doc.timeline.tracks.reduce((n, t) => n + t.keys.length, 0);
        return json({ changed, durationSec: store.doc.timeline.duration, fps: store.doc.timeline.fps, playheadSec: round(editor.playhead, 4), ...(keysAfter < keysBefore ? { keysDropped: keysBefore - keysAfter } : {}) });
      },
    },
  ]);
}
