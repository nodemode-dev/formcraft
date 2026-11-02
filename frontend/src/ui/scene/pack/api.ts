import { request } from '../../../io/api';
import type { Facing, PackInfo, PackItem, PackKind, PackState } from './types';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

const KINDS: Record<string, PackKind> = {
  character: 'character',
  characters: 'character',
  set: 'set',
  sets: 'set',
  sky: 'sky',
  skies: 'sky',
  skybox: 'sky',
};
const FACINGS: readonly Facing[] = ['+z', '-z', '+x', '-x'];

function item(raw: unknown, installed: ReadonlySet<string>, sizes: ReadonlyMap<string, number>): PackItem | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const kind = KINDS[text(raw.kind)];
  if (!id || !kind) return null;
  const facing = FACINGS.find((f) => f === raw.facing) ?? '+z';
  const scale = count(raw.scale);
  const height = count(raw.height);
  return {
    id,
    kind,
    name: text(raw.name ?? raw.title, id),
    description: text(raw.description),
    bytes: count(raw.bytes) || sizes.get(id) || 0,
    installed: installed.has(id),
    file: text(raw.file, id),
    licence: text(raw.licence ?? raw.license),
    author: text(raw.author),
    source: text(raw.source),
    credit: text(raw.credit),
    rig: typeof raw.rig === 'string' && raw.rig ? raw.rig : null,
    facing: FACINGS.includes(raw.facing as Facing) ? (raw.facing as Facing) : facing,
    ground: raw.ground === 'zero' ? 'zero' : 'min',
    scale: scale > 0 ? scale : null,
    height: height > 0 ? height : null,
    hideNodes: Array.isArray(raw.hideNodes) ? raw.hideNodes.filter((n): n is string => typeof n === 'string') : [],
    walk: Array.isArray(raw.walk) && raw.walk.length === 3 && raw.walk.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [raw.walk[0], raw.walk[1], raw.walk[2]] : null,
  };
}

export interface PackJob {
  id: string;
  status: string;
  progress: number | null;
  payload: Record<string, unknown>;
}

export interface PackStatus {
  info: PackInfo;
  job: PackJob | null;
  error: string | null;
}

export function parseStatus(raw: unknown): PackStatus {
  const r = isRecord(raw) ? raw : {};
  const rows = Array.isArray(r.items) ? r.items : [];
  const failed: string[] = [];
  const items: PackItem[] = [];
  for (const row of rows) {
    const mine = item(row, new Set(isRecord(row) && row.installed === true ? [text(row.id)] : []), new Map());
    if (!mine) continue;
    items.push(mine);
    const files = isRecord(row) && Array.isArray(row.files) ? row.files : [];
    for (const f of files) if (isRecord(f) && f.state === 'failed' && isRecord(f.error) && text(f.error.message)) failed.push(text(f.error.message));
  }
  const done = items.filter((i) => i.installed).length;
  const derived: PackState = items.length > 0 && done === items.length ? 'installed' : done > 0 ? 'partial' : 'missing';
  const state: PackState = r.state === 'installed' || r.state === 'partial' || r.state === 'missing' ? r.state : derived;
  const job: PackJob | null =
    isRecord(r.job) && typeof r.job.id === 'string'
      ? { id: r.job.id, status: text(r.job.status), progress: typeof r.job.progress === 'number' ? r.job.progress : null, payload: isRecord(r.job.payload) ? r.job.payload : {} }
      : null;
  return {
    info: {
      name: text(r.name, 'Starter pack'),
      version: text(r.version, '0'),
      state,
      bytes: count(r.bytes) || items.reduce((sum, i) => sum + i.bytes, 0),
      installedBytes: count(r.installedBytes),
      installing: job !== null,
      items,
    },
    job,
    error: text(r.error) || failed[0] || null,
  };
}

export async function fetchPack(signal?: AbortSignal): Promise<PackStatus> {
  return parseStatus(await request<unknown>('GET', '/pack', undefined, { signal }));
}

export async function startInstall(): Promise<string | null> {
  const out = await request<unknown>('POST', '/pack/install', {});
  return isRecord(out) && typeof out.jobId === 'string' ? out.jobId : null;
}

export const fileUrl = (id: string): string => `/api/pack/file/${encodeURIComponent(id)}`;
