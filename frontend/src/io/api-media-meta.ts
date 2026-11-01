import { request, type Media, type MediaKind, type MediaPage } from './api';

export type MediaRole = 'object' | 'character' | 'creature' | 'set' | 'animation';
export type RigKind = 'mixamo' | 'rigify' | 'humanoid' | 'custom' | 'none';

export interface ClipMeta { name: string; seconds: number }

export interface MediaMeta {
  sourceId?: string;
  glbId?: string;
  clips?: ClipMeta[];
  rig?: RigKind;
  [key: string]: unknown;
}

export type MetaMedia = Media & { role?: MediaRole | null; meta?: MediaMeta | null };

export const ROLES: ReadonlyArray<{ id: MediaRole; label: string }> = [
  { id: 'object', label: 'Object' },
  { id: 'character', label: 'Character' },
  { id: 'creature', label: 'Creature' },
  { id: 'set', label: 'Set' },
  { id: 'animation', label: 'Animation' },
];

export const RIGS: ReadonlyArray<{ id: RigKind; label: string }> = [
  { id: 'mixamo', label: 'Mixamo' },
  { id: 'rigify', label: 'Rigify' },
  { id: 'humanoid', label: 'Humanoid' },
  { id: 'custom', label: 'Custom rig' },
  { id: 'none', label: 'No rig' },
];

const ROLE_IDS: ReadonlySet<string> = new Set(ROLES.map((r) => r.id));

export function roleOf(m: MetaMedia): MediaRole | null {
  return typeof m.role === 'string' && ROLE_IDS.has(m.role) ? m.role : null;
}

export function metaOf(m: MetaMedia): MediaMeta {
  return m.meta && typeof m.meta === 'object' && !Array.isArray(m.meta) ? m.meta : {};
}

export function sourceIdOf(m: MetaMedia): string | null {
  const id = metaOf(m).sourceId;
  return typeof id === 'string' && id !== '' ? id : null;
}

export function clipsOf(m: MetaMedia): ClipMeta[] {
  const list = metaOf(m).clips;
  if (!Array.isArray(list)) return [];
  return list
    .filter((c): c is ClipMeta => !!c && typeof c === 'object' && typeof (c as ClipMeta).name === 'string')
    .map((c) => ({ name: c.name, seconds: Number.isFinite(c.seconds) && c.seconds > 0 ? c.seconds : 0 }));
}

export function extOf(name: string): string {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
}

export const isFbx = (m: Pick<Media, 'name'>): boolean => extOf(m.name) === 'fbx';

export function swapExt(name: string, ext: string): string {
  const at = name.lastIndexOf('.');
  return `${at > 0 ? name.slice(0, at) : name}.${ext}`;
}

export function patchMediaMeta(id: string, body: { role?: MediaRole | null; meta?: MediaMeta; hidden?: boolean }, signal?: AbortSignal): Promise<MetaMedia> {
  return request<MetaMedia>('PATCH', `/media/${encodeURIComponent(id)}`, body, { signal });
}

export function listMediaByRole(role: MediaRole, q: { kind?: MediaKind; offset?: number; limit?: number } = {}, signal?: AbortSignal): Promise<MediaPage & { items: MetaMedia[] }> {
  const search = new URLSearchParams({ role });
  if (q.kind) search.set('kind', q.kind);
  if (q.offset !== undefined) search.set('offset', String(q.offset));
  if (q.limit !== undefined) search.set('limit', String(q.limit));
  return request('GET', `/media?${search.toString()}`, undefined, { signal });
}

export async function importModelFile(file: Blob, name: string, opts: { hidden: boolean; signal?: AbortSignal }): Promise<MetaMedia> {
  const form = new FormData();
  form.append('file', new File([file], name, { type: file.type || 'application/octet-stream' }), name);
  const res = await request<{ items: MetaMedia[] }>('POST', opts.hidden ? '/media/import?hidden=1' : '/media/import', form, { signal: opts.signal });
  const item = res.items[0];
  if (!item) throw new Error('The file could not be added.');
  if (!opts.hidden && item.hidden === true) {
    try {
      return await request<MetaMedia>('PATCH', `/media/${encodeURIComponent(item.id)}`, { hidden: false }, { signal: opts.signal });
    } catch {
      return item;
    }
  }
  return item;
}
