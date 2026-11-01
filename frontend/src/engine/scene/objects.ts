import {
  DEFAULT_FOCAL_MM, MAX_FOCAL_MM, MIN_FOCAL_MM,
  type AssetRef, type ModelRole, type ObjectKind, type PlaneOptions, type Pose, type Quat, type SceneObject, type ShapeKey, type Transform, type Vec3,
} from './types';
import { newId, validId } from './ids';
import { cleanTransform } from './timeline';

export const OBJECT_KINDS: readonly ObjectKind[] = ['shape', 'water', 'light', 'image', 'video', 'model', 'splat', 'group', 'camera'];
export const SHAPE_KEYS: readonly ShapeKey[] = ['cube', 'sphere', 'cylinder', 'torus', 'cone', 'capsule'];
export const MODEL_ROLES: readonly ModelRole[] = ['object', 'character', 'creature', 'set'];

export const SHAPE_COLOR = '#dacbce';
export const WATER_COLOR = '#00d8ff';
export const DEFAULT_COLOR = '#ffffff';
export const CHROMA_COLOR = '#00ff00';
export const MAX_NAME = 80;
const MAX_DATA_BYTES = 65536;

const SHAPE_NAMES: Record<ShapeKey, string> = { cube: 'Cube', sphere: 'Sphere', cylinder: 'Cylinder', torus: 'Torus', cone: 'Cone', capsule: 'Capsule' };
const ROLE_NAMES: Record<ModelRole, string> = { object: 'Model', character: 'Character', creature: 'Creature', set: 'Set' };
const KIND_NAMES: Record<ObjectKind, string> = {
  shape: 'Shape', water: 'Water', light: 'Point light', image: 'Image', video: 'Video', model: 'Model', splat: 'World', group: 'Group', camera: 'Camera',
};

export type ObjectPatch = Partial<Omit<SceneObject, 'id' | 'kind' | 'parent' | 'transform' | 'camera' | 'light' | 'plane' | 'material' | 'data'>> & {
  transform?: Partial<Transform>;
  camera?: Partial<NonNullable<SceneObject['camera']>>;
  light?: Partial<NonNullable<SceneObject['light']>>;
  plane?: Partial<PlaneOptions>;
  material?: Partial<NonNullable<SceneObject['material']>>;
  data?: Record<string, unknown>;
};

export interface NewObjectOptions {
  id?: string;
  name?: string;
  parent?: string | null;
  transform?: Partial<Transform>;
  color?: string;
  locked?: boolean;
  visible?: boolean;
  asset?: AssetRef | null;
  shape?: ShapeKey;
  role?: ModelRole;
  skeleton?: boolean;
  pose?: Pose | null;
  light?: Partial<NonNullable<SceneObject['light']>>;
  plane?: Partial<PlaneOptions>;
  camera?: Partial<NonNullable<SceneObject['camera']>>;
  material?: Partial<NonNullable<SceneObject['material']>>;
  data?: Record<string, unknown>;
  names?: Iterable<string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

export function normaliseColor(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(v.trim());
  if (!m) return fallback;
  const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return `#${hex.toLowerCase()}`;
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const clean = base.trim().slice(0, MAX_NAME) || 'Object';
  if (!set.has(clean)) return clean;
  const stem = clean.replace(/\s+\d+$/, '') || clean;
  for (let n = 2; n < 100000; n++) {
    const candidate = `${stem} ${n}`;
    if (!set.has(candidate)) return candidate;
  }
  return `${stem} ${Date.now()}`;
}

export function defaultName(kind: ObjectKind, opts: { shape?: ShapeKey; role?: ModelRole } = {}): string {
  if (kind === 'shape') return SHAPE_NAMES[opts.shape ?? 'cube'];
  if (kind === 'model') return ROLE_NAMES[opts.role ?? 'object'];
  return KIND_NAMES[kind];
}

function cleanAsset(v: unknown): AssetRef | null {
  if (!isRecord(v)) return null;
  if (typeof v.kit === 'string' && v.kit && v.kit.length <= 200) return { kit: v.kit };
  if (typeof v.$media === 'string' && v.$media && v.$media.length <= 200) return { $media: v.$media };
  return null;
}

const BLOCKED = new Set(['__proto__', 'constructor', 'prototype']);

function sortDeep(v: unknown, depth: number): unknown {
  if (Array.isArray(v)) return depth > 16 ? [] : v.map((x) => sortDeep(x, depth + 1));
  if (!isRecord(v)) return v;
  if (depth > 16) return {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(v).sort()) if (!BLOCKED.has(key)) out[key] = sortDeep(v[key], depth + 1);
  return out;
}

export function cleanData(v: unknown): Record<string, unknown> | undefined {
  if (!isRecord(v)) return undefined;
  try {
    const text = JSON.stringify(v);
    if (text.length > MAX_DATA_BYTES) return undefined;
    return sortDeep(JSON.parse(text), 0) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function cleanQuat(v: unknown): Quat | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  if (v.every((n) => n === 0)) return null;
  return [v[0], v[1], v[2], v[3]];
}

export function cleanPose(v: unknown): Pose | null {
  if (!isRecord(v) || typeof v.rig !== 'string' || !v.rig || !isRecord(v.bones)) return null;
  const bones: Record<string, Quat> = {};
  let count = 0;
  for (const name of Object.keys(v.bones).sort()) {
    if (BLOCKED.has(name) || name.length > 120 || count >= 400) continue;
    const q = cleanQuat(v.bones[name]);
    if (q) {
      bones[name] = q;
      count++;
    }
  }
  const out: Pose = { rig: v.rig.slice(0, 80), bones };
  if (Array.isArray(v.hips) && v.hips.length === 3 && v.hips.every((n) => typeof n === 'number' && Number.isFinite(n))) out.hips = [v.hips[0], v.hips[1], v.hips[2]] as Vec3;
  return out;
}

function cleanPlane(v: unknown): PlaneOptions {
  const r = isRecord(v) ? v : {};
  const c = isRecord(r.chroma) ? r.chroma : {};
  return {
    aspect: num(r.aspect, 1, 0.05, 20),
    chroma: { on: c.on === true, color: normaliseColor(c.color, CHROMA_COLOR), threshold: num(c.threshold, 0.4, 0, 1) },
  };
}

export function normaliseObject(raw: unknown): SceneObject | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind as ObjectKind;
  if (!OBJECT_KINDS.includes(kind)) return null;
  const shape: ShapeKey = SHAPE_KEYS.includes(raw.shape as ShapeKey) ? (raw.shape as ShapeKey) : 'cube';
  const role: ModelRole = MODEL_ROLES.includes(raw.role as ModelRole) ? (raw.role as ModelRole) : 'object';
  const baseName = defaultName(kind, { shape, role });
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, MAX_NAME) : baseName;
  const colorDefault = kind === 'shape' ? SHAPE_COLOR : kind === 'water' ? WATER_COLOR : DEFAULT_COLOR;
  const transform = cleanTransform(raw.transform);
  if (kind === 'camera') transform.scale = [1, 1, 1];
  const out: SceneObject = {
    id: validId(raw.id) ? raw.id : newId(),
    kind,
    name,
    parent: validId(raw.parent) ? raw.parent : null,
    transform,
    color: normaliseColor(raw.color, colorDefault),
    locked: raw.locked === true,
    visible: raw.visible !== false,
    asset: cleanAsset(raw.asset),
  };
  if (kind === 'shape') {
    out.shape = shape;
    const m = isRecord(raw.material) ? raw.material : {};
    out.material = { metalness: num(m.metalness, 0, 0, 1), roughness: num(m.roughness, 1, 0, 1) };
  }
  if (kind === 'model') {
    out.role = role;
    out.skeleton = raw.skeleton === true;
    out.pose = cleanPose(raw.pose);
    if (isRecord(raw.material)) out.material = { metalness: num(raw.material.metalness, 0, 0, 1), roughness: num(raw.material.roughness, 1, 0, 1) };
  }
  if (kind === 'light') {
    const l = isRecord(raw.light) ? raw.light : {};
    out.light = { intensity: num(l.intensity, 1, 0, 1000), distance: num(l.distance, 100, 0, 10000) };
  }
  if (kind === 'image' || kind === 'video') out.plane = cleanPlane(raw.plane);
  if (kind === 'camera') {
    const c = isRecord(raw.camera) ? raw.camera : {};
    out.camera = { focal: num(c.focal, DEFAULT_FOCAL_MM, MIN_FOCAL_MM, MAX_FOCAL_MM) };
  }
  const data = cleanData(raw.data);
  if (data) out.data = data;
  return out;
}

export function newObject(kind: ObjectKind, opts: NewObjectOptions = {}): SceneObject {
  const shape = opts.shape ?? 'cube';
  const role = opts.role ?? 'object';
  const name = uniqueName(opts.name ?? defaultName(kind, { shape, role }), opts.names ?? []);
  const base: Record<string, unknown> = {
    id: opts.id ?? newId(),
    kind,
    name,
    parent: opts.parent ?? null,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], ...opts.transform },
    locked: opts.locked ?? false,
    visible: opts.visible ?? true,
    asset: opts.asset ?? null,
    shape,
    role,
    skeleton: opts.skeleton ?? false,
    pose: opts.pose ?? null,
    light: opts.light,
    plane: opts.plane,
    camera: opts.camera,
    material: opts.material,
    data: opts.data,
  };
  if (opts.color !== undefined) base.color = opts.color;
  const made = normaliseObject(base);
  if (!made) throw new Error(`cannot create object of kind ${String(kind)}`);
  return made;
}

export function cloneObject(o: Readonly<SceneObject>): SceneObject {
  const out = normaliseObject(JSON.parse(JSON.stringify(o)));
  if (!out) throw new Error('cannot clone object');
  return out;
}

export function applyPatch(o: Readonly<SceneObject>, patch: ObjectPatch): SceneObject | null {
  const draft = JSON.parse(JSON.stringify(o)) as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || key === 'id' || key === 'kind' || key === 'parent') continue;
    if (['transform', 'camera', 'light', 'plane', 'material', 'data'].includes(key) && isRecord(value)) {
      const current = isRecord(draft[key]) ? (draft[key] as Record<string, unknown>) : {};
      draft[key] = { ...current, ...value };
    } else draft[key] = value;
  }
  return normaliseObject(draft);
}

export function changedKeys(a: Readonly<SceneObject>, b: Readonly<SceneObject>): (keyof SceneObject)[] {
  const keys = new Set<string>([...Object.keys(a), ...Object.keys(b)]);
  const out: (keyof SceneObject)[] = [];
  for (const k of keys) {
    if (JSON.stringify((a as unknown as Record<string, unknown>)[k]) !== JSON.stringify((b as unknown as Record<string, unknown>)[k])) out.push(k as keyof SceneObject);
  }
  return out;
}

export function assignObject(target: SceneObject, source: Readonly<SceneObject>): void {
  const t = target as unknown as Record<string, unknown>;
  for (const k of Object.keys(t)) if (!(k in source)) delete t[k];
  Object.assign(t, source);
}
