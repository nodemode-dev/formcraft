import type { MediaRef } from '../../../io/api-projects';

export const PX_PER_SEC = 80;
export const MIN_SEC = 0.5;
export const MAX_SEC = 600;
export const DEFAULT_SEC = 3;
export const BACK_SEC = 0.3;
export const DOC_VERSION = 1;
export const TITLE_MAX = 120;
export const TEXT_MAX = 4000;
export const SHOTS_MAX = 500;

export interface Shot {
  id: string;
  title: string;
  dialogue: string;
  action: string;
  notes: string;
  duration: number;
  image: string | null;
}

export type TextField = 'title' | 'dialogue' | 'action' | 'notes';

export interface Slot {
  id: string;
  index: number;
  start: number;
  end: number;
}

export interface ShotDoc {
  id: string;
  title: string;
  dialogue: string;
  action: string;
  notes: string;
  duration: number;
  image: MediaRef | null;
}

export interface StoryboardDoc {
  version: number;
  shots: ShotDoc[];
  selected: string | null;
}

const round = (v: number, places: number): number => {
  const k = 10 ** places;
  return Math.round(v * k) / k;
};

export const tenth = (v: number): number => round(v, 1);
export const milli = (v: number): number => round(v, 3);

export const clampSec = (v: number): number => (Number.isFinite(v) ? Math.min(MAX_SEC, Math.max(MIN_SEC, tenth(v))) : DEFAULT_SEC);

export function newId(prefix = 'shot'): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const blankShot = (): Shot => ({ id: newId(), title: '', dialogue: '', action: '', notes: '', duration: DEFAULT_SEC, image: null });

export function layout(shots: readonly Shot[]): Slot[] {
  let at = 0;
  return shots.map((s, index) => {
    const start = at;
    at = milli(at + s.duration);
    return { id: s.id, index, start, end: at };
  });
}

export const totalOf = (slots: readonly Slot[]): number => (slots.length ? slots[slots.length - 1].end : 0);

export function indexAt(slots: readonly Slot[], t: number): number {
  if (!slots.length) return -1;
  for (const s of slots) if (t < s.end) return s.index;
  return slots.length - 1;
}

export function previousStart(slots: readonly Slot[], playhead: number): number {
  const i = indexAt(slots, playhead);
  if (i < 0) return 0;
  const into = Math.round((playhead - slots[i].start) * 1000);
  if (into > BACK_SEC * 1000) return slots[i].start;
  return i > 0 ? slots[i - 1].start : 0;
}

export function nextStart(slots: readonly Slot[], playhead: number): number | null {
  const i = indexAt(slots, playhead);
  return i >= 0 && i < slots.length - 1 ? slots[i + 1].start : null;
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(Math.min(Math.max(0, to), out.length), 0, item);
  return out;
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

const MEDIA_ID = /^[0-9a-f]{32}$/;

function mediaId(v: unknown): string | null {
  if (!v || typeof v !== 'object') return null;
  const id = (v as Partial<MediaRef>).$media;
  return typeof id === 'string' && MEDIA_ID.test(id) ? id : null;
}

export function parseDoc(raw: unknown): { shots: Shot[]; selected: string | null } {
  const body = raw && typeof raw === 'object' ? (raw as Partial<StoryboardDoc>) : {};
  const seen = new Set<string>();
  const shots: Shot[] = [];
  for (const item of Array.isArray(body.shots) ? body.shots.slice(0, SHOTS_MAX) : []) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<ShotDoc>;
    let id = typeof s.id === 'string' && s.id ? s.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    shots.push({
      id,
      title: text(s.title, TITLE_MAX),
      dialogue: text(s.dialogue, TEXT_MAX),
      action: text(s.action, TEXT_MAX),
      notes: text(s.notes, TEXT_MAX),
      duration: clampSec(typeof s.duration === 'number' ? s.duration : DEFAULT_SEC),
      image: mediaId(s.image),
    });
  }
  const selected = typeof body.selected === 'string' && seen.has(body.selected) ? body.selected : null;
  return { shots, selected };
}

export function toDoc(shots: readonly Shot[], selected: string | null): StoryboardDoc {
  return {
    version: DOC_VERSION,
    selected,
    shots: shots.map((s) => ({
      id: s.id,
      title: s.title,
      dialogue: s.dialogue,
      action: s.action,
      notes: s.notes,
      duration: s.duration,
      image: s.image ? { $media: s.image } : null,
    })),
  };
}

export function formatClock(sec: number): string {
  const whole = Math.max(0, sec);
  const tenths = Math.floor(whole * 10 + 1e-6);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

export const formatSeconds = (sec: number): string => `${Number(sec.toFixed(1))} s`;

export function coverOf(shots: readonly Shot[]): string | null {
  for (const s of shots) if (s.image) return s.image;
  return null;
}
