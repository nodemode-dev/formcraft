import { request, type RequestOptions } from './api';

export type CharacterStatus = 'processing' | 'ready' | 'failed';

export interface Character {
  id: string;
  name: string;
  description: string;
  imageId: string;
  status: CharacterStatus;
  createdAt: string;
  updatedAt: string;
}

export interface NewCharacter { name: string; description?: string; mediaId: string }
export interface CharacterPatch { name?: string; description?: string }

export interface PromptEntry {
  jobId: string;
  page: string;
  model: string;
  label: string;
  provider: string;
  prompt: string;
  options: Record<string, unknown>;
  media: Record<string, string | string[]>;
  createdAt: string;
  status: string;
  results: string[];
}

export interface PromptQuery { q?: string; page?: string; limit?: number; offset?: number }
export interface PromptPage { items: PromptEntry[]; total: number }

function listOf<T>(payload: unknown, key: string): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const inner = (payload as Record<string, unknown> | null)?.[key];
  return Array.isArray(inner) ? (inner as T[]) : [];
}

export async function listCharacters(opts?: RequestOptions): Promise<Character[]> {
  return listOf<Character>(await request<unknown>('GET', '/characters', undefined, opts), 'characters');
}

export const createCharacter = (body: NewCharacter): Promise<Character> =>
  request('POST', '/characters', { name: body.name, description: body.description ?? '', mediaId: body.mediaId });

export const updateCharacter = (id: string, patch: CharacterPatch): Promise<Character> => request('PATCH', `/characters/${encodeURIComponent(id)}`, patch);
export const deleteCharacter = (id: string): Promise<{ deleted: boolean }> => request('DELETE', `/characters/${encodeURIComponent(id)}`);

export const characterAvatarUrl = (id: string, version = ''): string => `/api/characters/${encodeURIComponent(id)}/avatar${version ? `?v=${encodeURIComponent(version)}` : ''}`;

export async function listPrompts(q: PromptQuery = {}, opts?: RequestOptions): Promise<PromptPage> {
  const search = new URLSearchParams();
  if (q.page) search.set('page', q.page);
  if (q.q) search.set('q', q.q);
  if (q.limit !== undefined) search.set('limit', String(q.limit));
  if (q.offset) search.set('offset', String(q.offset));
  const s = search.toString();
  const raw = await request<unknown>('GET', `/prompts${s ? `?${s}` : ''}`, undefined, opts);
  const items = listOf<PromptEntry>(raw, 'items');
  const total = Number((raw as { total?: unknown } | null)?.total);
  return { items, total: Number.isFinite(total) ? total : items.length };
}
