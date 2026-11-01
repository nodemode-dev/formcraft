import { request, type Media, type RequestOptions } from './api';

export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
  color: string | null;
  starred: boolean;
  coverId: string | null;
  count: number;
  recent: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TagCount { name: string; count: number }

export interface FolderPatch { name?: string; parentId?: string | null; color?: string | null; starred?: boolean; coverId?: string | null }
export interface FolderItems { add?: string[]; remove?: string[]; moveFrom?: string | null }
export interface MediaPatch { name?: string; favorite?: boolean; hidden?: boolean }

export function tidyMedia(m: Media): Media {
  const raw = m as Partial<Media>;
  return {
    ...m,
    favorite: !!raw.favorite,
    hidden: !!raw.hidden,
    coverId: raw.coverId ?? null,
    folders: Array.isArray(raw.folders) ? raw.folders : [],
    tags: Array.isArray(raw.tags) ? raw.tags : [],
  };
}

export function tidyFolder(f: Folder): Folder {
  const raw = f as Partial<Folder>;
  return {
    ...f,
    parentId: raw.parentId ?? null,
    color: raw.color || null,
    starred: !!raw.starred,
    coverId: raw.coverId ?? null,
    count: Number(raw.count) || 0,
    recent: Array.isArray(raw.recent) ? raw.recent : [],
  };
}

export async function listFolders(opts?: RequestOptions): Promise<Folder[]> {
  const res = await request<{ folders: Folder[] }>('GET', '/folders', undefined, opts);
  return (res.folders ?? []).map(tidyFolder);
}

export async function createFolder(body: { name: string; parentId?: string | null; color?: string | null }): Promise<Folder> {
  return tidyFolder(await request<Folder>('POST', '/folders', { name: body.name, parentId: body.parentId ?? null, color: body.color ?? null }));
}

export async function updateFolder(id: string, patch: FolderPatch): Promise<Folder> {
  return tidyFolder(await request<Folder>('PATCH', `/folders/${encodeURIComponent(id)}`, patch));
}

export const deleteFolder = (id: string): Promise<{ deleted: boolean }> => request('DELETE', `/folders/${encodeURIComponent(id)}`);

export async function changeFolderItems(id: string, body: FolderItems): Promise<Folder> {
  const payload: Record<string, unknown> = { add: body.add ?? [], remove: body.remove ?? [] };
  if (body.moveFrom) payload.moveFrom = body.moveFrom;
  return tidyFolder(await request<Folder>('POST', `/folders/${encodeURIComponent(id)}/items`, payload));
}

export async function listTags(opts?: RequestOptions): Promise<TagCount[]> {
  const res = await request<{ tags: TagCount[] }>('GET', '/tags', undefined, opts);
  return (res.tags ?? []).map((x) => ({ name: x.name, count: Number(x.count) || 0 }));
}

export async function setMediaTags(id: string, tags: string[]): Promise<Media> {
  return tidyMedia(await request<Media>('PUT', `/media/${encodeURIComponent(id)}/tags`, { tags }));
}

export async function patchMedia(id: string, patch: MediaPatch): Promise<Media> {
  return tidyMedia(await request<Media>('PATCH', `/media/${encodeURIComponent(id)}`, patch));
}

export const applyTags = (ids: string[], add: string[], remove: string[]): Promise<{ updated: number }> => request('POST', '/tags/apply', { ids, add, remove });

export const renameTag = (name: string, to: string): Promise<TagCount> => request('PATCH', `/tags/${encodeURIComponent(name)}`, { name: to });

export const deleteTag = (name: string): Promise<{ deleted: boolean }> => request('DELETE', `/tags/${encodeURIComponent(name)}`);
