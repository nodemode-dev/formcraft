import { newId, validId } from '../scene/ids';
import { defaultGraphic, defaultMask, defaultText, defaultTransform, DEFAULT_CLIP_TICKS } from './elements';
import { clampSpeed } from './speed';
import { DEFAULT_FPS, normaliseFps } from './time';
import { makeTrack, trackAccepts, TRACK_H_MAX, TRACK_H_MIN } from './tracks';
import {
  EDIT_DOC_VERSION,
  type AnimCurve,
  type AnimMap,
  type BlendMode,
  type Bookmark,
  type EditDoc,
  type EditElement,
  type EditScene,
  type EditTrack,
  type EffectInstance,
  type ElementBase,
  type ElementKind,
  type Keyframe,
  type KeyValue,
  type Mask,
  type MaskKind,
  type TrackGroup,
  type TrackType,
} from './types';

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOr = (v: unknown, d: number, lo = -Infinity, hi = Infinity): number => (isNum(v) ? Math.min(hi, Math.max(lo, v)) : d);
const intOr = (v: unknown, d: number, lo = 0): number => (isNum(v) ? Math.max(lo, Math.round(v)) : d);
const strOr = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
const boolOr = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

const BLENDS: readonly BlendMode[] = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light',
  'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add',
];
const KINDS: readonly ElementKind[] = ['video', 'image', 'audio', 'text', 'sticker', 'graphic', 'effect'];
const MASKS: readonly MaskKind[] = ['split', 'bars', 'rectangle', 'ellipse', 'heart', 'diamond', 'star', 'text', 'pen'];
const GROUPS: readonly TrackGroup[] = ['overlay', 'main', 'audio'];
const TYPES: readonly TrackType[] = ['video', 'audio', 'text', 'graphic', 'effect'];
const GROUP_RANK: Record<TrackGroup, number> = { overlay: 0, main: 1, audio: 2 };

export function blankScene(name = 'Main', main = true): EditScene {
  return { id: newId(), name, main, tracks: [makeTrack('main', 'video')], bookmarks: [] };
}

export function blankEdit(): EditDoc {
  const scene = blankScene();
  return {
    version: EDIT_DOC_VERSION,
    kind: 'edit',
    fps: { ...DEFAULT_FPS },
    canvas: { width: 1920, height: 1080, mode: 'preset', lastCustom: null, original: null },
    background: { kind: 'color', color: '#000000', gradient: '', blur: 0 },
    guides: { kind: 'none', cols: 3, rows: 3 },
    scenes: [scene],
    currentScene: scene.id,
    view: { zoom: 1, scrollX: 0, scrollY: 0, snapping: true, ripple: false, playhead: 0 },
  };
}

class Ids {
  private readonly seen = new Set<string>();

  take(v: unknown): string {
    const id = validId(v) && !this.seen.has(v) ? v : newId();
    this.seen.add(id);
    return id;
  }
}

function keyValue(v: unknown): KeyValue | null {
  if (isNum(v)) return v;
  if (Array.isArray(v) && v.length === 4 && v.every(isNum)) return [v[0], v[1], v[2], v[3]];
  return null;
}

function normAnim(raw: unknown, ids: Ids): AnimMap {
  const out: AnimMap = {};
  if (!isObj(raw)) return out;
  for (const [prop, c] of Object.entries(raw)) {
    if (!isObj(c) || !Array.isArray(c.keys)) continue;
    const keys: Keyframe[] = [];
    for (const k of c.keys) {
      if (!isObj(k) || !isNum(k.t)) continue;
      const v = keyValue(k.v);
      if (v === null) continue;
      const key: Keyframe = {
        id: ids.take(k.id),
        t: Math.round(k.t),
        v,
        seg: k.seg === 'step' || k.seg === 'bezier' ? k.seg : 'linear',
        tangent: k.tangent === 'aligned' || k.tangent === 'broken' || k.tangent === 'flat' ? k.tangent : 'auto',
      };
      if (Array.isArray(k.curve) && k.curve.length === 4 && k.curve.every(isNum)) key.curve = [k.curve[0], k.curve[1], k.curve[2], k.curve[3]];
      keys.push(key);
    }
    if (!keys.length) continue;
    keys.sort((a, b) => a.t - b.t);
    const curve: AnimCurve = { keys, pre: c.pre === 'linear' ? 'linear' : 'hold', post: c.post === 'linear' ? 'linear' : 'hold' };
    out[prop] = curve;
  }
  return out;
}

function normEffects(raw: unknown, ids: Ids): EffectInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: EffectInstance[] = [];
  for (const e of raw) {
    if (!isObj(e) || typeof e.type !== 'string' || !e.type) continue;
    const params: Record<string, number> = {};
    if (isObj(e.params)) for (const [k, v] of Object.entries(e.params)) if (isNum(v)) params[k] = v;
    out.push({ id: ids.take(e.id), type: e.type, enabled: boolOr(e.enabled, true), params });
  }
  return out;
}

function normMask(raw: unknown): Mask | null {
  if (!isObj(raw) || !MASKS.includes(raw.kind as MaskKind)) return null;
  const m = defaultMask(raw.kind as MaskKind);
  const out: Mask = {
    ...m,
    x: numOr(raw.x, m.x),
    y: numOr(raw.y, m.y),
    width: numOr(raw.width, m.width, 0),
    height: numOr(raw.height, m.height, 0),
    rotation: numOr(raw.rotation, m.rotation),
    scale: numOr(raw.scale, m.scale, 1, 500),
    feather: numOr(raw.feather, m.feather, 0, 100),
    invert: boolOr(raw.invert, m.invert),
    stroke: numOr(raw.stroke, m.stroke, 0, 100),
    strokeColor: strOr(raw.strokeColor, m.strokeColor),
    strokeAlign: raw.strokeAlign === 'inside' || raw.strokeAlign === 'outside' ? raw.strokeAlign : 'center',
  };
  if (m.kind === 'star') out.innerRatio = numOr(raw.innerRatio, 0.45, 0, 1);
  if (m.kind === 'text') {
    out.text = strOr(raw.text, 'Mask');
    out.fontFamily = strOr(raw.fontFamily, 'Inter');
    out.fontSize = numOr(raw.fontSize, 100, 5, 300);
  }
  if (m.kind === 'pen') {
    out.points = Array.isArray(raw.points)
      ? raw.points.filter((p): p is { x: number; y: number } => isObj(p) && isNum(p.x) && isNum(p.y)).map((p) => ({ x: p.x, y: p.y }))
      : [];
    out.closed = boolOr(raw.closed, false) && out.points.length >= 3;
  }
  return out;
}

function mergeDefaults<T extends object>(defaults: T, raw: unknown): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (!isObj(raw)) return out as T;
  for (const [k, d] of Object.entries(defaults)) {
    if (typeof raw[k] === typeof d && (typeof d !== 'number' || isNum(raw[k]))) out[k] = raw[k];
  }
  return out as T;
}

function mediaRef(raw: unknown): { $media: string } | null {
  return isObj(raw) && typeof raw.$media === 'string' && raw.$media ? { $media: raw.$media } : null;
}

function normElement(raw: unknown, ids: Ids): EditElement | null {
  if (!isObj(raw) || !KINDS.includes(raw.kind as ElementKind)) return null;
  const kind = raw.kind as ElementKind;
  const t = isObj(raw.transform) ? raw.transform : {};
  const d = defaultTransform();
  const base: ElementBase = {
    id: ids.take(raw.id),
    kind,
    name: strOr(raw.name, kind),
    start: intOr(raw.start, 0),
    duration: intOr(raw.duration, DEFAULT_CLIP_TICKS, 1),
    hidden: boolOr(raw.hidden, false),
    muted: boolOr(raw.muted, false),
    transform: {
      x: numOr(t.x, d.x),
      y: numOr(t.y, d.y),
      scale: numOr(t.scale, d.scale),
      scaleX: numOr(t.scaleX, d.scaleX),
      scaleY: numOr(t.scaleY, d.scaleY),
      rotation: numOr(t.rotation, d.rotation),
      opacity: numOr(t.opacity, d.opacity, 0, 1),
    },
    blend: BLENDS.includes(raw.blend as BlendMode) ? (raw.blend as BlendMode) : 'normal',
    anim: normAnim(raw.anim, ids),
    effects: normEffects(raw.effects, ids),
    mask: normMask(raw.mask),
  };
  if (isNum(raw.fadeIn) && raw.fadeIn > 0) base.fadeIn = Math.round(raw.fadeIn);
  if (isNum(raw.fadeOut) && raw.fadeOut > 0) base.fadeOut = Math.round(raw.fadeOut);
  if (isNum(raw.dissolveIn) && raw.dissolveIn > 0) base.dissolveIn = Math.round(raw.dissolveIn);
  const size ={ width: intOr(raw.width, 1, 1), height: intOr(raw.height, 1, 1) };
  switch (kind) {
    case 'video':
    case 'audio': {
      const media = mediaRef(raw.media);
      if (!media) return null;
      const fields = {
        media,
        sourceDuration: intOr(raw.sourceDuration, base.duration, 1),
        trimStart: intOr(raw.trimStart, 0),
        trimEnd: intOr(raw.trimEnd, 0),
        speed: clampSpeed(numOr(raw.speed, 1)),
        keepPitch: boolOr(raw.keepPitch, true),
        volumeDb: numOr(raw.volumeDb, 0, -100, 20),
        ...size,
        ...(raw.reverse === true ? { reverse: true } : {}),
      };
      if (kind === 'audio') {
        fields.width = intOr(raw.width, 0);
        fields.height = intOr(raw.height, 0);
        const extractedFrom = typeof raw.extractedFrom === 'string' && raw.extractedFrom ? raw.extractedFrom : undefined;
        return { ...base, kind, ...fields, ...(extractedFrom ? { extractedFrom } : {}) };
      }
      return { ...base, kind, ...fields, hasAudio: boolOr(raw.hasAudio, true), audioExtracted: boolOr(raw.audioExtracted, false), ...(raw.freeze === true ? { freeze: true } : {}) };
    }
    case 'image': {
      const media = mediaRef(raw.media);
      return media ? { ...base, kind, media, ...size } : null;
    }
    case 'text': {
      const style = mergeDefaults(defaultText(), raw.text);
      return { ...base, kind, text: { ...style, align: style.align === 'left' || style.align === 'right' ? style.align : 'center' } };
    }
    case 'sticker':
      return typeof raw.sticker === 'string' && raw.sticker ? { ...base, kind, sticker: raw.sticker, ...size } : null;
    case 'graphic': {
      const g = mergeDefaults(defaultGraphic(), raw.graphic);
      const shape = g.shape === 'ellipse' || g.shape === 'polygon' || g.shape === 'star' ? g.shape : 'rectangle';
      return { ...base, kind, graphic: { ...g, shape }, ...size };
    }
    case 'effect':
      return { ...base, kind };
  }
}

function normTrack(raw: unknown, ids: Ids): EditTrack | null {
  if (!isObj(raw)) return null;
  const group = GROUPS.includes(raw.group as TrackGroup) ? (raw.group as TrackGroup) : 'overlay';
  let type = TYPES.includes(raw.type as TrackType) ? (raw.type as TrackType) : 'video';
  if (group === 'main') type = 'video';
  if (group === 'audio') type = 'audio';
  const track: EditTrack = {
    id: ids.take(raw.id),
    group,
    type,
    name: strOr(raw.name, group === 'main' ? 'Main' : type),
    muted: boolOr(raw.muted, false),
    hidden: boolOr(raw.hidden, false),
    elements: [],
  };
  if (raw.locked === true) track.locked = true;
  if (raw.solo === true) track.solo = true;
  if (isNum(raw.height)) track.height = Math.round(Math.min(TRACK_H_MAX, Math.max(TRACK_H_MIN, raw.height)));
  const list = Array.isArray(raw.elements) ? raw.elements : [];
  for (const r of list) {
    const el = normElement(r, ids);
    if (el && trackAccepts(track, el)) track.elements.push(el);
  }
  track.elements.sort((a, b) => a.start - b.start);
  return track;
}

function normBookmarks(raw: unknown, ids: Ids): Bookmark[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: Bookmark[] = [];
  for (const b of raw) {
    if (!isObj(b) || !isNum(b.t)) continue;
    const t = Math.max(0, Math.round(b.t));
    if (seen.has(t)) continue;
    seen.add(t);
    out.push({ id: ids.take(b.id), t, note: strOr(b.note, ''), color: strOr(b.color, '#ff9f1a'), duration: intOr(b.duration, 0) });
  }
  return out.sort((a, b) => a.t - b.t);
}

function normScene(raw: unknown, ids: Ids): EditScene | null {
  if (!isObj(raw)) return null;
  const tracks: EditTrack[] = [];
  for (const t of Array.isArray(raw.tracks) ? raw.tracks : []) {
    const track = normTrack(t, ids);
    if (track) tracks.push(track);
  }
  let seenMain = false;
  for (const t of tracks) {
    if (t.group !== 'main') continue;
    if (seenMain) t.group = 'overlay';
    seenMain = true;
  }
  if (!seenMain) tracks.push(makeTrack('main', 'video'));
  const ordered = tracks.map((t, i) => ({ t, i })).sort((a, b) => GROUP_RANK[a.t.group] - GROUP_RANK[b.t.group] || a.i - b.i).map((x) => x.t);
  return {
    id: ids.take(raw.id),
    name: strOr(raw.name, 'Scene'),
    main: raw.main === true,
    tracks: ordered,
    bookmarks: normBookmarks(raw.bookmarks, ids),
  };
}

const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {};

export type LoadResult = { doc: EditDoc } | { unreadable: string };

export function normaliseEdit(input: unknown): LoadResult {
  try {
    if (!isObj(input)) return { unreadable: 'This file is not an edit project.' };
    if (input.kind !== 'edit') return { unreadable: 'This file is not an edit project.' };
    if (!isNum(input.version)) return { unreadable: 'This edit project has no version.' };
    if (input.version > EDIT_DOC_VERSION) return { unreadable: 'This edit project was made by a newer version of formcraft.' };
    let raw: Raw = input;
    for (let v = Math.max(1, Math.floor(input.version)); v < EDIT_DOC_VERSION; v++) {
      const step = MIGRATIONS[v];
      if (step) raw = step(raw);
    }
    const ids = new Ids();
    const scenes: EditScene[] = [];
    for (const s of Array.isArray(raw.scenes) ? raw.scenes : []) {
      const scene = normScene(s, ids);
      if (scene) scenes.push(scene);
    }
    if (!scenes.length) return { unreadable: 'This edit project has no scenes.' };
    const firstMain = scenes.findIndex((s) => s.main);
    scenes.forEach((s, i) => {
      s.main = i === (firstMain < 0 ? 0 : firstMain);
    });
    const blank = blankEdit();
    const c = isObj(raw.canvas) ? raw.canvas : {};
    const size = (v: unknown): { width: number; height: number } | null =>
      isObj(v) && isNum(v.width) && isNum(v.height) ? { width: Math.round(v.width), height: Math.round(v.height) } : null;
    const evenClamp = (v: unknown, d: number): number => {
      const n = isNum(v) ? Math.min(8192, Math.max(2, Math.round(v))) : d;
      return n - (n % 2);
    };
    const bg = isObj(raw.background) ? raw.background : {};
    const g = isObj(raw.guides) ? raw.guides : {};
    const v = isObj(raw.view) ? raw.view : {};
    const fpsRaw = isObj(raw.fps) && isNum(raw.fps.num) && isNum(raw.fps.den) && raw.fps.den > 0 ? { num: raw.fps.num, den: raw.fps.den } : blank.fps;
    const current = scenes.find((s) => s.id === raw.currentScene) ?? scenes.find((s) => s.main) ?? scenes[0];
    const doc: EditDoc = {
      version: EDIT_DOC_VERSION,
      kind: 'edit',
      fps: normaliseFps(fpsRaw),
      canvas: {
        width: evenClamp(c.width, blank.canvas.width),
        height: evenClamp(c.height, blank.canvas.height),
        mode: c.mode === 'custom' || c.mode === 'original' ? c.mode : 'preset',
        lastCustom: size(c.lastCustom),
        original: size(c.original),
      },
      background: {
        kind: bg.kind === 'gradient' || bg.kind === 'blur' || bg.kind === 'transparent' ? bg.kind : 'color',
        color: strOr(bg.color, '#000000'),
        gradient: strOr(bg.gradient, ''),
        blur: numOr(bg.blur, 0, 0, 1000),
      },
      guides: {
        kind: g.kind === 'grid' || g.kind === 'safe' ? g.kind : 'none',
        cols: intOr(g.cols, 3, 1) > 24 ? 24 : intOr(g.cols, 3, 1),
        rows: intOr(g.rows, 3, 1) > 24 ? 24 : intOr(g.rows, 3, 1),
      },
      scenes,
      currentScene: current.id,
      view: {
        zoom: numOr(v.zoom, 1, 0.0001),
        scrollX: numOr(v.scrollX, 0, 0),
        scrollY: numOr(v.scrollY, 0, 0),
        snapping: boolOr(v.snapping, true),
        ripple: boolOr(v.ripple, false),
        playhead: intOr(v.playhead, 0),
        markIn: isNum(v.markIn) && v.markIn >= 0 ? Math.round(v.markIn) : undefined,
        markOut: isNum(v.markOut) && v.markOut >= 0 ? Math.round(v.markOut) : undefined,
      },
    };
    return { doc };
  } catch {
    return { unreadable: 'This edit project could not be read.' };
  }
}
