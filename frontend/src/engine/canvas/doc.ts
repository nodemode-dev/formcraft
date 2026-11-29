import {
  BLANK_SIZES, BLEND_MODES, CANVAS_FORMAT, FEATHER_MAX, SHAPE_COLOUR, TEXT_FONTS, TEXT_SIZE,
  type BlendMode, type CanvasAspect, type CanvasBase, type CanvasDoc, type CanvasFrame, type CanvasNode, type CanvasScene, type MaskStroke, type ModelView, type ResultBundle, type ShapeKind, type TextAlign,
} from './types';
import { newId, validId } from '../scene/ids';

export const NO_BASE_KEY = '~none';
export const MAX_NODES = 2000;
export const MAX_MASK_STROKES = 2000;
export const MAX_POINTS = 20000;
export const MAX_SCENES = 256;
export const MAX_BUNDLES = 200;
export const MAX_BUNDLE_MEDIA = 16;
export const MAX_PROMPT = 4000;
export const MAX_DIM = 16384;
export const MIN_DIM = 1;
export const DEFAULT_BACKGROUND = '#ffffff';
export const DEFAULT_ASPECT: CanvasAspect = '3:2';
export const DEFAULT_MODEL_VIEW: ModelView = { scale: 1, yaw: 0, pitch: 0, fov: 45 };
export const MODEL_SCALE = { min: 0.1, max: 3 } as const;
export const MODEL_FOV = { min: 20, max: 90 } as const;

export const ASPECT_SIZES: Readonly<Record<CanvasAspect, readonly [number, number]>> = {
  '3:2': [1024, 683],
  '2:3': [683, 1024],
  '1:1': [1024, 1024],
};

const COORD = 1e6;
const SHAPES: readonly ShapeKind[] = ['rect', 'circle', 'triangle', 'polygon'];
const ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];
export const MAX_TEXT = 4000;
const ASPECTS: readonly CanvasAspect[] = ['3:2', '2:3', '1:1'];
const STATUSES: readonly ResultBundle['status'][] = ['pending', 'done', 'failed'];
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

export function num(v: unknown, fallback: number, lo = -COORD, hi = COORD): number {
  return typeof v === 'number' && Number.isFinite(v) ? round6(clamp(v, lo, hi)) : fallback;
}

export function colour(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s.toLowerCase();
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+|1\.0+)\s*)?\)$/.test(s)) return s;
  return fallback;
}

function dim(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, MIN_DIM, MAX_DIM)) : fallback;
}

function mediaRef(v: unknown): { $media: string } | null {
  return isRecord(v) && validId(v.$media) ? { $media: v.$media } : null;
}

export function emptyScene(): CanvasScene {
  return { nodes: [], mask: [] };
}

export function blankCanvas(): CanvasDoc {
  return { format: CANVAS_FORMAT, base: null, scenes: {}, background: DEFAULT_BACKGROUND, aspect: DEFAULT_ASPECT, results: [] };
}

export function blankBase(width: number, height: number): CanvasBase {
  const w = dim(width, 1024);
  const h = dim(height, 1024);
  const salt = newId().replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
  return { kind: 'blank', key: `blank_canvas_${w}x${h}_${salt}`, width: w, height: h };
}

export const isBlankSize = (w: number, h: number): boolean => BLANK_SIZES.some(([bw, bh]) => bw === w && bh === h);

export function baseKey(base: CanvasBase | null): string {
  if (!base) return NO_BASE_KEY;
  return base.kind === 'media' ? base.$media : base.key;
}

export function canvasSizeOf(base: Readonly<CanvasBase> | null, aspect: CanvasAspect): { width: number; height: number } {
  if (base) return { width: base.width, height: base.height };
  const [width, height] = ASPECT_SIZES[aspect] ?? ASPECT_SIZES[DEFAULT_ASPECT];
  return { width, height };
}

export const canvasSize = (doc: Readonly<Pick<CanvasDoc, 'base' | 'aspect'>>): { width: number; height: number } => canvasSizeOf(doc.base, doc.aspect);

export function cloneNode<T extends CanvasNode>(node: T): T {
  return JSON.parse(JSON.stringify(node)) as T;
}

export function cloneScene(scene: Readonly<CanvasScene>): CanvasScene {
  return JSON.parse(JSON.stringify(scene)) as CanvasScene;
}

export function cleanView(v: unknown): ModelView {
  const r = isRecord(v) ? v : {};
  return {
    scale: num(r.scale, 1, MODEL_SCALE.min, MODEL_SCALE.max),
    yaw: num(r.yaw, 0, -1e4, 1e4),
    pitch: num(r.pitch, 0, -1e4, 1e4),
    fov: num(r.fov, DEFAULT_MODEL_VIEW.fov, MODEL_FOV.min, MODEL_FOV.max),
  };
}

function cleanPoints(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  const limit = Math.min(v.length, MAX_POINTS);
  for (let i = 0; i < limit; i++) {
    const n = v[i];
    if (typeof n !== 'number' || !Number.isFinite(n)) return out.length >= 4 ? out.slice(0, out.length - (out.length % 2)) : [];
    out.push(round6(clamp(n, -COORD, COORD)));
  }
  return out.length % 2 ? out.slice(0, out.length - 1) : out;
}

function scaleOf(v: unknown): number {
  const n = num(v, 1, -1000, 1000);
  return Math.abs(n) < 1e-6 ? 1 : n;
}

export function cleanNode(raw: unknown, seen: Set<string>): CanvasNode | null {
  if (!isRecord(raw)) return null;
  let id = validId(raw.id) ? raw.id : newId();
  while (seen.has(id)) id = newId();
  const common = {
    id,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    rotation: num(raw.rotation, 0, -1e5, 1e5),
    scaleX: scaleOf(raw.scaleX),
    scaleY: scaleOf(raw.scaleY),
    locked: raw.locked === true,
    ...(raw.hidden === true ? { hidden: true } : {}),
    ...(typeof raw.name === 'string' && raw.name.trim() ? { name: raw.name.trim().slice(0, 80) } : {}),
    ...(typeof raw.alpha === 'number' && Number.isFinite(raw.alpha) && raw.alpha < 1 ? { alpha: num(raw.alpha, 1, 0, 1) } : {}),
    ...(BLEND_MODES.includes(raw.blend as BlendMode) && raw.blend !== 'normal' ? { blend: raw.blend as BlendMode } : {}),
    ...(validId(raw.group) ? { group: raw.group } : {}),
  };
  let node: CanvasNode | null = null;
  if (raw.kind === 'image') {
    const asset = mediaRef(raw.asset);
    if (asset) node = { ...common, kind: 'image', asset, width: num(raw.width, 100, 0, MAX_DIM), height: num(raw.height, 100, 0, MAX_DIM) };
  } else if (raw.kind === 'line') {
    const points = cleanPoints(raw.points);
    if (points.length >= 4) {
      node = {
        ...common, kind: 'line', points, colour: colour(raw.colour, '#000000'), size: num(raw.size, 5, 1, 200),
        opacity: num(raw.opacity, 1, 0, 1), erase: raw.erase === true,
      };
    }
  } else if (raw.kind === 'shape') {
    if (SHAPES.includes(raw.shape as ShapeKind)) {
      node = {
        ...common, kind: 'shape', shape: raw.shape as ShapeKind, width: num(raw.width, 100, 0, MAX_DIM), height: num(raw.height, 100, 0, MAX_DIM),
        fill: colour(raw.fill, SHAPE_COLOUR),
      };
      if (raw.shape === 'polygon') {
        const points = cleanPoints(raw.points);
        if (points.length < 6) node = null;
        else {
          node.points = points;
          const feather = num(raw.feather, 0, 0, FEATHER_MAX);
          if (feather > 0) node.feather = feather;
          if (raw.invert === true) node.invert = true;
          if (raw.erase === true) node.erase = true;
        }
      }
    }
  } else if (raw.kind === 'text') {
    if (typeof raw.text === 'string') {
      const font = TEXT_FONTS.includes(raw.font as string) ? (raw.font as string) : TEXT_FONTS[0];
      node = {
        ...common, kind: 'text', text: raw.text.slice(0, MAX_TEXT), font, size: num(raw.size, TEXT_SIZE.initial, TEXT_SIZE.min, TEXT_SIZE.max),
        weight: Math.round(num(raw.weight, 400, 100, 900) / 100) * 100, colour: colour(raw.colour, '#000000'),
        align: ALIGNS.includes(raw.align as TextAlign) ? (raw.align as TextAlign) : 'left', lineHeight: num(raw.lineHeight, 1.2, 0.5, 4),
        width: num(raw.width, 1, 0, MAX_DIM), height: num(raw.height, 1, 0, MAX_DIM),
      };
    }
  } else if (raw.kind === 'model') {
    const model = mediaRef(raw.model);
    const render = mediaRef(raw.render);
    if (model && render) {
      node = { ...common, kind: 'model', model, render, view: cleanView(raw.view), width: num(raw.width, 100, 0, MAX_DIM), height: num(raw.height, 100, 0, MAX_DIM) };
    }
  }
  if (node) seen.add(id);
  return node;
}

function cleanMaskStroke(raw: unknown, seen: Set<string>): MaskStroke | null {
  if (!isRecord(raw)) return null;
  const points = cleanPoints(raw.points);
  if (points.length < 4) return null;
  let id = validId(raw.id) ? raw.id : newId();
  while (seen.has(id)) id = newId();
  seen.add(id);
  const out: MaskStroke = { id, points, size: num(raw.size, 30, 1, 100), mode: raw.mode === 'erase' ? 'erase' : 'add' };
  if (raw.fill === true && points.length >= 6) {
    out.fill = true;
    if (raw.invert === true) out.invert = true;
    const feather = num(raw.feather, 0, 0, FEATHER_MAX);
    if (feather > 0) out.feather = feather;
  }
  return out;
}

function cleanFrame(raw: unknown): CanvasFrame | undefined {
  if (!isRecord(raw) || !isRecord(raw.content)) return undefined;
  const c = raw.content;
  return {
    width: dim(raw.width, 1024),
    height: dim(raw.height, 1024),
    content: { x: num(c.x, 0), y: num(c.y, 0), width: num(c.width, 1, 1, MAX_DIM), height: num(c.height, 1, 1, MAX_DIM) },
  };
}

export function cleanScene(raw: unknown): CanvasScene {
  const r = isRecord(raw) ? raw : {};
  const nodes: CanvasNode[] = [];
  const seen = new Set<string>();
  if (Array.isArray(r.nodes)) {
    for (const item of r.nodes) {
      if (nodes.length >= MAX_NODES) break;
      const n = cleanNode(item, seen);
      if (n) nodes.push(n);
    }
  }
  const mask: MaskStroke[] = [];
  const seenMask = new Set<string>();
  if (Array.isArray(r.mask)) {
    for (const item of r.mask) {
      if (mask.length >= MAX_MASK_STROKES) break;
      const s = cleanMaskStroke(item, seenMask);
      if (s) mask.push(s);
    }
  }
  const frame = cleanFrame(r.frame);
  return frame ? { nodes, mask, frame } : { nodes, mask };
}

export function sceneSize(base: Readonly<CanvasBase> | null, aspect: CanvasAspect, scene: Readonly<CanvasScene> | undefined): { width: number; height: number } {
  return scene?.frame ? { width: scene.frame.width, height: scene.frame.height } : canvasSizeOf(base, aspect);
}

export function sceneContent(base: Readonly<CanvasBase> | null, aspect: CanvasAspect, scene: Readonly<CanvasScene> | undefined): { x: number; y: number; width: number; height: number } {
  if (scene?.frame) return { ...scene.frame.content };
  const s = canvasSizeOf(base, aspect);
  return { x: 0, y: 0, width: s.width, height: s.height };
}

function cleanBase(raw: unknown): CanvasBase | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === 'media' && validId(raw.$media)) {
    return { kind: 'media', $media: raw.$media, width: dim(raw.width, 1024), height: dim(raw.height, 1024) };
  }
  if (raw.kind === 'blank') {
    const width = dim(raw.width, 1024);
    const height = dim(raw.height, 1024);
    const fresh = blankBase(width, height);
    const key = validId(raw.key) && raw.key !== NO_BASE_KEY ? raw.key : fresh.kind === 'blank' ? fresh.key : '';
    return { kind: 'blank', key, width, height };
  }
  return null;
}

function cleanBundle(raw: unknown, seen: Set<string>): ResultBundle | null {
  if (!isRecord(raw) || !validId(raw.jobId)) return null;
  let id = validId(raw.id) ? raw.id : newId();
  while (seen.has(id)) id = newId();
  seen.add(id);
  const media: string[] = [];
  if (Array.isArray(raw.media)) {
    for (const m of raw.media) {
      if (media.length >= MAX_BUNDLE_MEDIA) break;
      if (validId(m)) media.push(m);
    }
  }
  const status = STATUSES.includes(raw.status as ResultBundle['status']) ? (raw.status as ResultBundle['status']) : media.length ? 'done' : 'failed';
  return {
    id,
    jobId: raw.jobId,
    status,
    count: Math.round(num(raw.count, media.length || 1, 1, MAX_BUNDLE_MEDIA)),
    media,
    prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, MAX_PROMPT) : '',
    error: typeof raw.error === 'string' ? raw.error.slice(0, MAX_PROMPT) : null,
    createdAt: typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : new Date(0).toISOString(),
  };
}

export function sceneIsEmpty(s: Readonly<CanvasScene>): boolean {
  return s.nodes.length === 0 && s.mask.length === 0 && !s.frame;
}

export function parseCanvas(input: unknown): CanvasDoc {
  try {
    let raw = input;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch {
        return blankCanvas();
      }
    }
    if (!isRecord(raw)) return blankCanvas();
    const doc = blankCanvas();
    doc.base = cleanBase(raw.base);
    if (isRecord(raw.scenes)) {
      let count = 0;
      for (const key of Object.keys(raw.scenes)) {
        if (count >= MAX_SCENES) break;
        if (UNSAFE_KEYS.has(key) || key.length === 0 || key.length > 200) continue;
        doc.scenes[key] = cleanScene(raw.scenes[key]);
        count++;
      }
    }
    doc.background = colour(raw.background, DEFAULT_BACKGROUND);
    doc.aspect = ASPECTS.includes(raw.aspect as CanvasAspect) ? (raw.aspect as CanvasAspect) : DEFAULT_ASPECT;
    if (Array.isArray(raw.results)) {
      const seen = new Set<string>();
      const list: ResultBundle[] = [];
      for (const item of raw.results) {
        const b = cleanBundle(item, seen);
        if (b) list.push(b);
      }
      doc.results = list.slice(-MAX_BUNDLES);
    }
    return doc;
  } catch {
    return blankCanvas();
  }
}

export function serializeCanvas(doc: Readonly<CanvasDoc>): CanvasDoc {
  const clean = parseCanvas(doc);
  const key = baseKey(clean.base);
  for (const k of Object.keys(clean.scenes)) {
    if (k !== key && sceneIsEmpty(clean.scenes[k])) delete clean.scenes[k];
  }
  if (sceneIsEmpty(clean.scenes[key] ?? emptyScene())) delete clean.scenes[key];
  return clean;
}

export const serializeCanvasJson = (doc: Readonly<CanvasDoc>, pretty = false): string => JSON.stringify(serializeCanvas(doc), null, pretty ? 2 : 0);

export const contentSignature = (doc: Readonly<CanvasDoc>): string => JSON.stringify(serializeCanvas(doc));
