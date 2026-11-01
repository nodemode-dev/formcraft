import { Emitter } from '../../../engine/emitter';
import { boneKey } from '../../../engine/scene/bones';
import { newId } from '../../../engine/scene/ids';
import type { Pose, Quat, Vec3 } from '../../../engine/scene/types';

export interface SavedPose {
  id: string;
  name: string;
  rig: string;
  bones: Record<string, Quat>;
  hips: Vec3 | null;
  at: number;
}

export const SAVED_KEY = 'formcraft.scene.poses';
export const MAX_SAVED = 200;
export const MAX_NAME = 60;
const MAX_BONES = 400;

const events = new Emitter<{ change: [] }>();
let cache: SavedPose[] | null = null;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function clean(raw: unknown): SavedPose | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !isRecord(raw.bones)) return null;
  const bones: Record<string, Quat> = {};
  let count = 0;
  for (const [key, q] of Object.entries(raw.bones)) {
    if (count >= MAX_BONES || !Array.isArray(q) || q.length !== 4 || !q.every(finite)) continue;
    bones[key] = [q[0], q[1], q[2], q[3]];
    count++;
  }
  const h = raw.hips;
  const hips: Vec3 | null = Array.isArray(h) && h.length === 3 && h.every(finite) ? [h[0], h[1], h[2]] : null;
  return { id: raw.id, name: raw.name.slice(0, MAX_NAME), rig: typeof raw.rig === 'string' ? raw.rig : 'custom', bones, hips, at: finite(raw.at) ? raw.at : 0 };
}

function load(): SavedPose[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    const list = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.poses) ? parsed.poses : [];
    return list.map(clean).filter((p): p is SavedPose => p !== null).slice(0, MAX_SAVED);
  } catch {
    return [];
  }
}

function persist(list: SavedPose[]): boolean {
  cache = list;
  events.emit('change');
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export const onSavedChange = (fn: () => void): (() => void) => events.on('change', fn);

export function savedPoses(): readonly SavedPose[] {
  cache ??= load();
  return cache;
}

export function toSaved(name: string, pose: Pose, unit: number): SavedPose {
  const bones: Record<string, Quat> = {};
  for (const [n, q] of Object.entries(pose.bones)) bones[boneKey(n)] = q;
  const hips: Vec3 | null = pose.hips && unit > 0 ? [pose.hips[0] / unit, pose.hips[1] / unit, pose.hips[2] / unit] : null;
  return { id: newId(), name: name.trim().slice(0, MAX_NAME), rig: pose.rig, bones, hips, at: Date.now() };
}

export function fromSaved(saved: Pick<SavedPose, 'rig' | 'bones' | 'hips'>, unit: number): Pose {
  const out: Pose = { rig: saved.rig, bones: saved.bones };
  if (saved.hips) out.hips = [saved.hips[0] * unit, saved.hips[1] * unit, saved.hips[2] * unit];
  return out;
}

export function addSaved(entry: SavedPose): boolean {
  return persist([entry, ...savedPoses()].slice(0, MAX_SAVED));
}

export function renameSaved(id: string, name: string): boolean {
  const clean = name.trim().slice(0, MAX_NAME);
  if (!clean) return false;
  persist(savedPoses().map((p) => (p.id === id ? { ...p, name: clean } : p)));
  return true;
}

export function removeSaved(id: string): void {
  persist(savedPoses().filter((p) => p.id !== id));
}
