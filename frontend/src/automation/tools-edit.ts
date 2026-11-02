import { listEffects } from '../engine/edit/effects';
import { defaultMask, makeText } from '../engine/edit/elements';
import { hexToLinear } from '../engine/edit/paths';
import { isColorParam, paramSpec } from '../engine/edit/params';
import { allElements } from '../engine/edit/tracks';
import { formatTimecode, secondsToTicks, ticksToSeconds } from '../engine/edit/time';
import type { EditElement, MaskKind } from '../engine/edit/types';
import { TICKS_PER_SECOND } from '../engine/edit/types';
import type { ExportSettings } from '../ui/edit/export/types';
import { editHandle, type EditHandle } from './access';
import {
  ADDS,
  CHANGES,
  DESTROYS,
  READ_ONLY,
  TIME_NOTE,
  ToolError,
  arr,
  bool,
  defineTools,
  int,
  json,
  num,
  obj,
  oneOf,
  readTime,
  round,
  str,
  timeProps,
  type Args,
} from './tool';

const MAX_CLIPS = 300;
const MASKS: readonly MaskKind[] = ['split', 'bars', 'rectangle', 'ellipse', 'heart', 'diamond', 'star', 'text', 'pen'];
const TEXT_STRINGS = ['text.content', 'text.fontFamily', 'text.align', 'blend'];

const secs = (t: number): number => round(ticksToSeconds(t), 3);

function clipRow(el: EditElement): Record<string, unknown> {
  const row: Record<string, unknown> = {
    id: el.id,
    kind: el.kind,
    name: el.name,
    start: el.start,
    duration: el.duration,
    startSec: secs(el.start),
    durationSec: secs(el.duration),
  };
  if (el.hidden) row.hidden = true;
  if (el.muted) row.muted = true;
  if ('media' in el) row.media = el.media.$media;
  if (el.kind === 'text') row.text = el.text.content.slice(0, 120);
  if ('speed' in el && el.speed !== 1) row.speed = el.speed;
  if (el.effects.length) row.effects = el.effects.map((e) => `${e.id}:${e.type}`);
  if (el.mask) row.mask = el.mask.kind;
  const keyed = Object.keys(el.anim);
  if (keyed.length) row.keyed = keyed;
  return row;
}

function summary(h: EditHandle, detail?: string): Record<string, unknown> {
  const { store, studio } = h;
  const doc = store.doc;
  const scene = store.scene;
  const playhead = studio.ctx().transport.playhead;
  const fps = doc.fps.num / doc.fps.den;
  if (detail) {
    const found = store.elementById(detail);
    if (!found) throw new ToolError('unknown_clip', `No clip with id "${detail}" in the current scene.`);
    return { clip: found.el, track: found.track.id };
  }
  let count = 0;
  const tracks = scene.tracks.map((t) => ({
    id: t.id,
    type: t.type,
    group: t.group,
    name: t.name,
    ...(t.muted ? { muted: true } : {}),
    ...(t.hidden ? { hidden: true } : {}),
    clips: t.elements.filter(() => ++count <= MAX_CLIPS).map(clipRow),
  }));
  return {
    timeUnits: `Ticks are 1/${TICKS_PER_SECOND} second. Fields ending Sec are seconds.`,
    fps: round(fps, 3),
    canvas: { width: doc.canvas.width, height: doc.canvas.height },
    durationSec: secs(store.duration()),
    durationTicks: store.duration(),
    timecodeEnd: formatTimecode(store.duration(), doc.fps),
    playheadSec: secs(playhead),
    playheadTicks: playhead,
    scene: { id: scene.id, name: scene.name },
    scenes: doc.scenes.map((s) => ({ id: s.id, name: s.name, main: s.main })),
    snapping: doc.view.snapping,
    ripple: doc.view.ripple,
    background: doc.background,
    tracks,
    clipCount: count,
    ...(count > MAX_CLIPS ? { truncated: `Only the first ${MAX_CLIPS} clips are listed. Pass clipId for one clip in full.` } : {}),
    bookmarks: scene.bookmarks.map((b) => ({ id: b.id, atSec: secs(b.t), note: b.note })),
    selection: store.selection.clips,
    canUndo: store.canUndo,
    canRedo: store.canRedo,
    undoLabel: store.undoLabel,
    redoLabel: store.redoLabel,
    exporting: studio.exporting(),
  };
}

async function live(): Promise<EditHandle> {
  const h = await editHandle();
  if (h.studio.exporting()) throw new ToolError('busy', 'An export is running. Wait for it to finish or cancel it first.');
  return h;
}

function clipIds(h: EditHandle, args: Args, key = 'ids'): string[] {
  const raw = args[key];
  const ids = Array.isArray(raw) ? raw.map(String) : [];
  if (!ids.length) throw new ToolError('invalid_arguments', `${key} needs at least one clip id.`);
  const missing = ids.filter((id) => !h.store.elementById(id));
  if (missing.length) throw new ToolError('unknown_clip', `No clip with id: ${missing.join(', ')}. Call edit_state for the current ids.`);
  return ids;
}

function oneClip(h: EditHandle, args: Args): EditElement {
  const found = h.store.elementById(String(args.id));
  if (!found) throw new ToolError('unknown_clip', `No clip with id "${String(args.id)}". Call edit_state for the current ids.`);
  return found.el;
}

const before = (h: EditHandle): Set<string> => new Set(allElements(h.store.scene).map((e) => e.id));

const created = (h: EditHandle, known: Set<string>): string[] => allElements(h.store.scene).filter((e) => !known.has(e.id)).map((e) => e.id);

function atOrPlayhead(h: EditHandle, args: Args, key = 'at'): number {
  return Math.max(0, readTime(args, key) ?? h.studio.ctx().transport.playhead);
}

export function registerEditTools(): void {
  const ids = arr(str('A clip id from edit_state.'), 'Clip ids from edit_state.', { minItems: 1, maxItems: 200 });
  defineTools([
    {
      name: 'edit_state',
      title: 'Read the video edit',
      description: `Summarise the open edit in the Edit studio: frame rate, canvas, length, scenes, tracks with their clips (id, kind, start and duration in seconds and ticks, media, text, speed, effects, keyframed properties), bookmarks, the selection and undo state. Opens the Edit studio when it is not open. ${TIME_NOTE}`,
      inputSchema: obj({ clipId: str('Return one clip in full (every property) instead of the summary.') }),
      annotations: READ_ONLY,
      studio: 'edit',
      run: async (args) => json(summary(await editHandle(), typeof args.clipId === 'string' ? args.clipId : undefined)),
    },
    {
      name: 'edit_add_media',
      title: 'Add library media to the edit',
      description: `Add library items (video, image, audio) to the edit one after another, starting at a time (default: the playhead). Same placement and probing as dragging them in. ${TIME_NOTE}`,
      inputSchema: obj(
        { mediaIds: arr(str('A library item id.'), 'Library item ids, for example from library_search.', { minItems: 1, maxItems: 50 }), ...timeProps('at', 'Where the first item starts') },
        ['mediaIds'],
      ),
      annotations: ADDS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const known = before(h);
        await h.studio.addMedia((args.mediaIds as string[]).map(String), readTime(args, 'at'));
        const made = created(h, known);
        if (!made.length) throw new ToolError('nothing_added', 'No clip was added. Check the ids, and that the files are video, image or audio the window can play.');
        return json({ added: made, state: h.store.undoLabel }, `Added ${made.length} clip(s).`);
      },
    },
    {
      name: 'edit_add_text',
      title: 'Add a text clip',
      description: `Add a text clip. It lands on the first text track that is free at that time, or a new one. ${TIME_NOTE}`,
      inputSchema: obj(
        { text: str('The words to show.', { maxLength: 2000 }), ...timeProps('at', 'Where the clip starts (default: the playhead)'), ...timeProps('duration', 'How long it stays (default 5 seconds)'), trackId: str('Put it on this track.') },
        ['text'],
      ),
      annotations: ADDS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const dur = readTime(args, 'duration') ?? secondsToTicks(5);
        if (dur <= 0) throw new ToolError('invalid_arguments', 'duration must be above zero.');
        const id = h.store.addElement(makeText(String(args.text), dur), atOrPlayhead(h, args), typeof args.trackId === 'string' ? 'explicit' : 'first-available', typeof args.trackId === 'string' ? args.trackId : undefined);
        if (!id) throw new ToolError('nothing_added', 'The text clip could not be placed.');
        return json({ added: [id] }, 'Added a text clip.');
      },
    },
    {
      name: 'edit_move',
      title: 'Move clips',
      description: `Move clips later or earlier in time and optionally up or down in the track stack. Moves that would overlap are settled the way dragging settles them. ${TIME_NOTE}`,
      inputSchema: obj({ ids, ...timeProps('by', 'How far to move (negative moves earlier)'), tracks: int('Tracks to move across (positive is down the stack).') }, ['ids']),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const picked = clipIds(h, args);
        const dt = readTime(args, 'by') ?? 0;
        const dTrack = typeof args.tracks === 'number' ? Math.round(args.tracks) : 0;
        if (!dt && !dTrack) throw new ToolError('invalid_arguments', 'Give by (or byTicks) and/or tracks.');
        h.store.moveElements(picked, dt, dTrack);
        return json({ moved: picked, undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_trim',
      title: 'Trim clips',
      description: `Trim the start or end edge of clips by an amount (positive moves the edge later). ${TIME_NOTE}`,
      inputSchema: obj({ ids, edge: oneOf(['start', 'end'], 'Which edge to move.'), ...timeProps('by', 'How far to move the edge') }, ['ids', 'edge']),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const picked = clipIds(h, args);
        const dt = readTime(args, 'by');
        if (dt === undefined || dt === 0) throw new ToolError('invalid_arguments', 'Give by (or byTicks), not zero.');
        h.store.trim(picked, args.edge as 'start' | 'end', dt);
        return json({ trimmed: picked, undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_split',
      title: 'Split clips at a time',
      description: `Cut clips at a time. With no ids, every clip under that time is cut. side left or right also deletes the part before or after the cut. ${TIME_NOTE}`,
      inputSchema: obj({ ids: arr(str('A clip id.'), 'Clips to cut; omit for all clips at that time.'), ...timeProps('at', 'Where to cut (default: the playhead)'), side: oneOf(['both', 'left', 'right'], 'Keep both parts (default), or remove the left or right part.') }),
      annotations: DESTROYS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const picked = Array.isArray(args.ids) && args.ids.length ? clipIds(h, args) : null;
        const known = before(h);
        h.store.split(picked, atOrPlayhead(h, args), (args.side as 'both' | 'left' | 'right' | undefined) ?? 'both');
        return json({ created: created(h, known), undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_remove',
      title: 'Delete clips',
      description: 'Delete clips from the edit. Undo with edit_undo.',
      inputSchema: obj({ ids }, ['ids']),
      annotations: DESTROYS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const picked = clipIds(h, args);
        h.store.remove(picked);
        return json({ removed: picked, undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_set_param',
      title: 'Set a clip property',
      description:
        'Set one property of a clip: transform (x, y, scale, scaleX, scaleY, rotation, opacity), volumeDb, text sizing (text.fontSize, text.letterSpacing, text.lineHeight, text.plateRadius, text.strokeWidth), graphic values (graphic.stroke, sides, points, depth, radius), colours as hex strings (text.color, text.plateColor, text.strokeColor, graphic.fill, graphic.strokeColor), and the strings text.content, text.fontFamily, text.align and blend. If the property already has keyframes, the value is keyed at the time given (default: the playhead); otherwise it sets the base value.' +
        ` ${TIME_NOTE}`,
      inputSchema: obj(
        { id: str('The clip id.'), prop: str('Property name as listed above.'), value: { description: 'A number, a hex colour string for colour properties, or a string for the text properties.', type: ['number', 'string'] }, ...timeProps('at', 'When, for a keyed property') },
        ['id', 'prop', 'value'],
      ),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const el = oneClip(h, args);
        const prop = String(args.prop);
        const value = args.value;
        if (TEXT_STRINGS.includes(prop)) {
          if (typeof value !== 'string') throw new ToolError('invalid_arguments', `${prop} takes a string.`);
          if (prop === 'blend') h.store.patchElement(el.id, { blend: value as EditElement['blend'] });
          else if (el.kind === 'text') h.store.patchElement(el.id, { text: { ...el.text, [prop.slice(5)]: value } } as Partial<EditElement>);
          else throw new ToolError('invalid_arguments', `${prop} applies to text clips only.`);
        } else if (isColorParam(el.kind, prop)) {
          const rgba = typeof value === 'string' ? hexToLinear(value) : null;
          if (!rgba) throw new ToolError('invalid_arguments', `${prop} takes a hex colour such as #ff8800.`);
          h.store.setParam(el.id, prop, rgba, readTime(args, 'at'));
        } else {
          if (typeof value !== 'number' || !Number.isFinite(value)) throw new ToolError('invalid_arguments', `${prop} takes a number.`);
          const spec = paramSpec(el.kind, prop);
          if (!spec && !prop.startsWith('fx.')) throw new ToolError('invalid_arguments', `A ${el.kind} clip has no property "${prop}".`);
          const clamped = spec ? Math.min(spec.max, Math.max(spec.min, value)) : value;
          h.store.setParam(el.id, prop, clamped, readTime(args, 'at'));
        }
        return json({ id: el.id, prop, undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_toggle_key',
      title: 'Add or remove a keyframe',
      description: `Add a keyframe at a time (holding the property's current value there), or remove the one that is already there. Then use edit_set_param at that time to change the value. ${TIME_NOTE}`,
      inputSchema: obj({ id: str('The clip id.'), prop: str('An animatable property, for example opacity, x, scale, volumeDb, text.color.'), ...timeProps('at', 'When (default: the playhead)') }, ['id', 'prop']),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const el = oneClip(h, args);
        h.store.toggleKey(el.id, String(args.prop), atOrPlayhead(h, args));
        return json({ id: el.id, keyed: Object.keys(h.store.elementById(el.id)?.el.anim ?? {}), undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_set_speed',
      title: 'Change clip speed',
      description: 'Set the playback speed of a video or audio clip (1 is normal). The clip gets shorter or longer to match.',
      inputSchema: obj({ id: str('The clip id.'), speed: num('Speed factor, 0.1 to 10.', { minimum: 0.1, maximum: 10 }), keepPitch: bool('Keep the pitch of the sound.') }, ['id', 'speed']),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const el = oneClip(h, args);
        h.store.setSpeed(el.id, Number(args.speed), typeof args.keepPitch === 'boolean' ? args.keepPitch : undefined);
        const now = h.store.elementById(el.id)?.el;
        return json({ id: el.id, durationSec: now ? secs(now.duration) : null, undoLabel: h.store.undoLabel });
      },
    },
    {
      name: 'edit_add_effect',
      title: 'Add an effect to a clip',
      description: `Add a visual effect to a video, image, text or graphic clip. Effects available: ${
        listEffects()
          .map((e) => e.id)
          .join(', ') || 'blur'
      }.`,
      inputSchema: obj({ id: str('The clip id.'), type: str('Effect id.') }, ['id', 'type']),
      annotations: ADDS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const el = oneClip(h, args);
        const known = listEffects().map((e) => e.id);
        if (!known.includes(String(args.type))) throw new ToolError('unknown_effect', `Unknown effect "${String(args.type)}". Available: ${known.join(', ')}.`);
        h.store.addEffect(el.id, String(args.type));
        const now = h.store.elementById(el.id)?.el;
        return json({ id: el.id, effects: now?.effects.map((e) => ({ id: e.id, type: e.type, params: e.params })) ?? [] });
      },
    },
    {
      name: 'edit_set_mask',
      title: 'Set or remove a clip mask',
      description: 'Give a video, image or graphic clip a mask shape, or remove its mask. Size and position are percentages of the clip; feather softens the edge.',
      inputSchema: obj(
        {
          id: str('The clip id.'),
          kind: { type: ['string', 'null'], enum: [...MASKS, null], description: 'Mask shape, or null to remove the mask.' },
          x: num('Horizontal offset, percent.'),
          y: num('Vertical offset, percent.'),
          width: num('Width, percent.'),
          height: num('Height, percent.'),
          rotation: num('Rotation in degrees.'),
          feather: num('Edge softness.', { minimum: 0 }),
          invert: bool('Show outside the shape instead of inside.'),
        },
        ['id', 'kind'],
      ),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const el = oneClip(h, args);
        if (args.kind === null) {
          h.store.setMask(el.id, null);
          return json({ id: el.id, mask: null });
        }
        const next = { ...defaultMask(args.kind as MaskKind), ...(el.mask?.kind === args.kind ? el.mask : {}) };
        for (const key of ['x', 'y', 'width', 'height', 'rotation', 'feather'] as const) if (typeof args[key] === 'number') next[key] = args[key] as number;
        if (typeof args.invert === 'boolean') next.invert = args.invert;
        h.store.setMask(el.id, next);
        if (!h.store.elementById(el.id)?.el.mask) throw new ToolError('not_maskable', `A ${el.kind} clip cannot have a mask.`);
        return json({ id: el.id, mask: next.kind });
      },
    },
    {
      name: 'edit_bookmark',
      title: 'Add, change or remove bookmarks',
      description: `Manage timeline bookmarks. add puts one at a time, remove deletes one by id or at a time, update changes the note or colour of one by id. ${TIME_NOTE}`,
      inputSchema: obj({ action: oneOf(['add', 'remove', 'update'], 'What to do.'), id: str('Bookmark id from edit_state (remove, update).'), ...timeProps('at', 'Time (add; or remove by time; default: the playhead)'), note: str('Note text (update or add).', { maxLength: 500 }), color: str('Colour as hex (update).') }, ['action']),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const { store } = h;
        const action = String(args.action);
        if (action === 'add') {
          const at = atOrPlayhead(h, args);
          store.addBookmark(at);
          const mark = store.scene.bookmarks.find((b) => b.t === Math.round(at));
          const hit = mark ?? store.scene.bookmarks.slice().sort((a, b) => Math.abs(a.t - at) - Math.abs(b.t - at))[0];
          if (hit && typeof args.note === 'string') store.patchBookmark(hit.id, { note: args.note });
          return json({ bookmarks: store.scene.bookmarks.map((b) => ({ id: b.id, atSec: secs(b.t), note: b.note })) });
        }
        const target = typeof args.id === 'string' ? store.scene.bookmarks.find((b) => b.id === args.id) : store.scene.bookmarks.find((b) => b.t === atOrPlayhead(h, args));
        if (!target) throw new ToolError('unknown_bookmark', 'No such bookmark. Call edit_state for the ids.');
        if (action === 'remove') store.removeBookmark(target.id);
        else store.patchBookmark(target.id, { ...(typeof args.note === 'string' ? { note: args.note } : {}), ...(typeof args.color === 'string' ? { color: args.color } : {}) });
        return json({ bookmarks: store.scene.bookmarks.map((b) => ({ id: b.id, atSec: secs(b.t), note: b.note })) });
      },
    },
    {
      name: 'edit_settings',
      title: 'Change edit settings',
      description: 'Change the frame rate, canvas size, background colour, snapping or ripple of the open edit. Only the fields given change. Width and height are rounded to even numbers.',
      inputSchema: obj({
        fps: num('Frames per second: 24, 25, 30, 48, 50, 60, 120, 23.976, 29.97 or 59.94.'),
        width: int('Canvas width in pixels.', { minimum: 2, maximum: 8192 }),
        height: int('Canvas height in pixels.', { minimum: 2, maximum: 8192 }),
        backgroundColor: str('Background colour as hex.'),
        snapping: bool('Timeline snapping.'),
        ripple: bool('Ripple editing.'),
      }),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const { store } = h;
        if (typeof args.fps === 'number') {
          const known = [24, 25, 30, 48, 50, 60, 120, 23.976, 29.97, 59.94];
          if (!known.some((k) => Math.abs(k - (args.fps as number)) < 0.01)) throw new ToolError('invalid_arguments', `fps must be one of ${known.join(', ')}.`);
          store.setFps(args.fps === 23.976 ? { num: 24000, den: 1001 } : args.fps === 29.97 ? { num: 30000, den: 1001 } : args.fps === 59.94 ? { num: 60000, den: 1001 } : { num: Math.round(args.fps as number), den: 1 });
        }
        if (typeof args.width === 'number' || typeof args.height === 'number') {
          store.setCanvas({ ...(typeof args.width === 'number' ? { width: args.width } : {}), ...(typeof args.height === 'number' ? { height: args.height } : {}) });
        }
        if (typeof args.backgroundColor === 'string') store.setBackground({ kind: 'color', color: args.backgroundColor });
        if (typeof args.snapping === 'boolean' || typeof args.ripple === 'boolean') {
          store.setView({ ...(typeof args.snapping === 'boolean' ? { snapping: args.snapping } : {}), ...(typeof args.ripple === 'boolean' ? { ripple: args.ripple } : {}) });
        }
        const d = store.doc;
        return json({ fps: round(d.fps.num / d.fps.den, 3), canvas: { width: d.canvas.width, height: d.canvas.height }, background: d.background, snapping: d.view.snapping, ripple: d.view.ripple });
      },
    },
    {
      name: 'edit_undo',
      title: 'Undo edit steps',
      description: 'Undo the last steps of the edit, the same history the Undo button uses.',
      inputSchema: obj({ steps: int('How many steps (default 1).', { minimum: 1, maximum: 50 }) }),
      annotations: DESTROYS,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const n = typeof args.steps === 'number' ? args.steps : 1;
        let done = 0;
        while (done < n && h.store.canUndo) {
          h.store.undo();
          done++;
        }
        return json({ undone: done, canUndo: h.store.canUndo, canRedo: h.store.canRedo });
      },
    },
    {
      name: 'edit_redo',
      title: 'Redo edit steps',
      description: 'Redo steps that were undone.',
      inputSchema: obj({ steps: int('How many steps (default 1).', { minimum: 1, maximum: 50 }) }),
      annotations: CHANGES,
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const n = typeof args.steps === 'number' ? args.steps : 1;
        let done = 0;
        while (done < n && h.store.canRedo) {
          h.store.redo();
          done++;
        }
        return json({ redone: done, canUndo: h.store.canUndo, canRedo: h.store.canRedo });
      },
    },
    {
      name: 'edit_export',
      title: 'Export the edit as a video',
      description:
        'Render the open edit to a video file with the same exporter as the Export panel. The window shows the export and is locked until it ends. Saves to the downloads folder and/or the library. Can take a long time for long edits; the call returns when the export ends.',
      inputSchema: obj({
        format: oneOf(['mp4', 'webm'], 'Container (default: the last one used in the panel).'),
        quality: oneOf(['low', 'medium', 'high', 'veryhigh'], 'Quality (default high).'),
        audio: bool('Include sound (default true).'),
        disk: bool('Save a file to disk (default true).'),
        library: bool('Add the result to the library (default true).'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      studio: 'edit',
      run: async (args) => {
        const h = await live();
        const over: Partial<ExportSettings> = {};
        if (args.format === 'mp4' || args.format === 'webm') over.format = args.format;
        if (typeof args.quality === 'string') over.quality = args.quality as ExportSettings['quality'];
        for (const key of ['audio', 'disk', 'library'] as const) if (typeof args[key] === 'boolean') over[key] = args[key] as boolean;
        if (over.disk === false && over.library === false) throw new ToolError('invalid_arguments', 'Pick at least one destination: disk or library.');
        const out = await h.studio.export.runWith(over);
        if (!out.ok) throw new ToolError('export_failed', out.message);
        return json({ ...out }, out.message);
      },
    },
  ]);
}
