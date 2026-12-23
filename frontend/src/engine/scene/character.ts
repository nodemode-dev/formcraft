import type { Quat, Vec3 } from './types';

export const CHARACTER_SCHEMA = 2;
export const MIN_AGE = 18;
export const MAX_PARTS = 200;
export const MAX_MORPHS = 400;
export const MAX_WORN = 12;
const GARMENT = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_KEY = 120;

export type HeadModel = 'body' | 'gnm';

export interface HairData {
  style: string;
  brows: string;
  lashes: string;
  depth?: number;
  red?: number;
  grey?: number;
}

export interface FaceData {
  seed: number;
  kind: 'feminine' | 'masculine';
}

export interface StrikeData {
  id: string;
  amount: number;
  mirrored: boolean;
  hands: 'both' | 'left' | 'right';
}

export interface CharacterData {
  schema: typeof CHARACTER_SCHEMA;
  base: string;
  sliders: Record<string, number>;
  head: HeadModel;
  face: FaceData;
  eyes: string;
  hair: HairData;
  wear: string[];
  look: Record<string, number>;
  strike: StrikeData | null;
  [key: string]: unknown;
}

export interface PartLook {
  visible?: boolean;
  color?: string;
  metalness?: number;
  roughness?: number;
  opacity?: number;
}

export type PartLooks = Record<string, PartLook>;
export type MorphWeights = Record<string, number>;

export interface AttachLink {
  of: string;
  bone: string;
  p: Vec3;
  q: Quat;
  s: Vec3;
}

const BLOCKED = new Set(['__proto__', 'constructor', 'prototype']);
const HEX = /^#[0-9a-f]{6}$/i;
const SKIN = /^[a-z]{2,20}$/;
const STYLE = /^[a-z][a-z0-9_]{0,59}$/;
export const MAX_FACE = 99_999;
export const OWN_HAIR = 'default';
const SLIDER = /^[a-zA-Z]{2,40}(\.(left|right))?$/;
const RANGES: Readonly<Record<string, readonly [number, number]>> = { height: [145, 210], age: [MIN_AGE, 90] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const okKey = (k: string): boolean => k.length > 0 && k.length <= MAX_KEY && !BLOCKED.has(k);
const tuple = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(finite);

export function sliderRange(id: string): readonly [number, number] {
  return RANGES[id.split('.')[0]] ?? [-100, 100];
}

export function cleanSliders(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(v)) return out;
  for (const id of Object.keys(v).sort()) {
    const value = v[id];
    if (!SLIDER.test(id) || !finite(value)) continue;
    const [lo, hi] = sliderRange(id);
    out[id] = clamp(value, lo, hi);
  }
  return out;
}

export function cleanCharacter(v: unknown): CharacterData | null {
  if (!isRecord(v) || typeof v.base !== 'string' || !v.base || v.base.length > 80) return null;
  return {
    ...v, schema: CHARACTER_SCHEMA, base: v.base, sliders: cleanSliders(v.sliders), head: v.head === 'gnm' ? 'gnm' : 'body', face: cleanFace(v.face),
    eyes: v.eyes === undefined ? 'brown' : word(v.eyes), hair: v.hair === undefined ? { style: OWN_HAIR, brows: 'natural', lashes: 'natural' } : cleanHair(v.hair), wear: cleanWear(v.wear), look: cleanSkin(v.look), strike: cleanStrike(v.strike),
  };
}

const word = (v: unknown): string => (typeof v === 'string' && STYLE.test(v) ? v : '');

function cleanFace(v: unknown): FaceData {
  const from = isRecord(v) ? v : {};
  return { seed: finite(from.seed) ? Math.round(clamp(from.seed, 0, MAX_FACE)) : 0, kind: from.kind === 'masculine' ? 'masculine' : 'feminine' };
}

function cleanHair(v: unknown): HairData {
  const from = isRecord(v) ? v : {};
  const out: HairData = { style: word(from.style), brows: word(from.brows), lashes: word(from.lashes) };
  for (const key of ['depth', 'red', 'grey'] as const) {
    const value = from[key];
    if (finite(value)) out[key] = clamp(value, 0, 100);
  }
  return out;
}

export function cleanStrike(v: unknown): StrikeData | null {
  if (!isRecord(v) || !word(v.id)) return null;
  return { id: word(v.id), amount: finite(v.amount) ? clamp(v.amount, 0, 1) : 1, mirrored: v.mirrored === true, hands: v.hands === 'left' || v.hands === 'right' ? v.hands : 'both' };
}

function cleanSkin(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(v)) return out;
  for (const id of Object.keys(v).sort()) {
    const value = v[id];
    if (SKIN.test(id) && okKey(id) && finite(value)) out[id] = clamp(value, 0, 100);
  }
  return out;
}

function cleanWear(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return Array.from(new Set(v.filter((id): id is string => typeof id === 'string' && GARMENT.test(id)))).slice(0, MAX_WORN);
}

function cleanLook(v: unknown): PartLook | null {
  if (!isRecord(v)) return null;
  const out: PartLook = {};
  if (v.visible === false) out.visible = false;
  if (typeof v.color === 'string' && HEX.test(v.color)) out.color = v.color.toLowerCase();
  for (const key of ['metalness', 'roughness', 'opacity'] as const) {
    const value = v[key];
    if (finite(value)) out[key] = clamp(value, 0, 1);
  }
  return Object.keys(out).length ? out : null;
}

export function cleanParts(v: unknown): PartLooks {
  const out: PartLooks = {};
  if (!isRecord(v)) return out;
  for (const key of Object.keys(v).filter(okKey).sort().slice(0, MAX_PARTS)) {
    const look = cleanLook(v[key]);
    if (look) out[key] = look;
  }
  return out;
}

export function cleanMorphs(v: unknown): MorphWeights {
  const out: MorphWeights = {};
  if (!isRecord(v)) return out;
  for (const key of Object.keys(v).filter(okKey).sort().slice(0, MAX_MORPHS)) {
    const value = v[key];
    if (finite(value) && value !== 0) out[key] = clamp(value, -1, 1);
  }
  return out;
}

export function cleanAttach(v: unknown): AttachLink | null {
  if (!isRecord(v) || typeof v.of !== 'string' || !v.of || typeof v.bone !== 'string' || !okKey(v.bone)) return null;
  if (!tuple(v.p, 3) || !tuple(v.q, 4) || !tuple(v.s, 3) || v.q.every((n) => n === 0)) return null;
  return { of: v.of, bone: v.bone, p: [v.p[0], v.p[1], v.p[2]], q: [v.q[0], v.q[1], v.q[2], v.q[3]], s: [v.s[0], v.s[1], v.s[2]] };
}

export function cleanKnownData(data: Record<string, unknown>): Record<string, unknown> {
  const put = (key: string, value: unknown, empty: boolean): void => {
    if (!(key in data)) return;
    if (empty) delete data[key];
    else data[key] = value;
  };
  const character = cleanCharacter(data.character);
  put('character', character, character === null);
  const parts = cleanParts(data.parts);
  put('parts', parts, Object.keys(parts).length === 0);
  const morphs = cleanMorphs(data.morphs);
  put('morphs', morphs, Object.keys(morphs).length === 0);
  const attach = cleanAttach(data.attach);
  put('attach', attach, attach === null);
  return data;
}

type WithData = { data?: Record<string, unknown> } | undefined;

export const characterOf = (o: Readonly<NonNullable<WithData>> | undefined): CharacterData | null => cleanCharacter(o?.data?.character);
export const partsOf = (o: Readonly<NonNullable<WithData>> | undefined): PartLooks => cleanParts(o?.data?.parts);
export const morphsOf = (o: Readonly<NonNullable<WithData>> | undefined): MorphWeights => cleanMorphs(o?.data?.morphs);
export const attachOf = (o: Readonly<NonNullable<WithData>> | undefined): AttachLink | null => cleanAttach(o?.data?.attach);
