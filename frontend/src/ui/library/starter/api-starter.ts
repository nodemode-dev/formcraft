import { request, type Media, type MediaKind } from '../../../io/api';

export type StarterKind = '3d' | 'texture' | 'hdri' | 'image' | 'sprite' | 'video' | 'audio';

export interface StarterPack {
  id: string;
  name: string;
  kind: StarterKind;
  section: string;
  licence: string;
  author: string;
  sourceUrl: string;
  version: string;
  retrieved: string;
  licenceEvidence: string;
  count: number;
  bytes: number;
}

export interface StarterItem {
  uid: string;
  id: string;
  pack: string;
  name: string;
  file: string;
  kind: StarterKind;
  mediaKind: MediaKind;
  mime: string;
  category: string;
  tags: string[];
  bytes: number;
  seconds: number | null;
  maps: Record<string, string>;
  thumb: boolean;
  material?: string;
  map?: string;
  rigged?: boolean;
  animations?: string[];
  sourcePage?: string;
}

const LICENCE_LABEL: Record<string, string> = { 'CC0-1.0': 'CC0 1.0', 'CC-PD-Dedication-1.0-legacy': 'Public domain dedication','public-domain': 'Public domain', 'public-domain-us': 'Public domain (US)' };
export const licenceLabel = (licence: string | undefined): string => LICENCE_LABEL[licence ?? 'CC0-1.0'] ?? licence ?? 'CC0 1.0';

export interface Counted { name: string; count: number }

export interface StarterPage {
  available: boolean;
  packs: StarterPack[];
  kinds: Counted[];
  categories: Counted[];
  items: StarterItem[];
  total: number;
  problems: string[];
}

export interface StarterQuery { kinds?: StarterKind[]; category?: string; pack?: string; q?: string; offset?: number; limit?: number }

const BASE = '/api/starter';
const path = (uid: string): string => uid.split('/').map(encodeURIComponent).join('/');

export function listStarter(query: StarterQuery, signal?: AbortSignal): Promise<StarterPage> {
  const search = new URLSearchParams();
  for (const k of query.kinds ?? []) search.append('kind', k);
  if (query.category) search.set('category', query.category);
  if (query.pack) search.set('pack', query.pack);
  if (query.q) search.set('q', query.q);
  search.set('offset', String(query.offset ?? 0));
  search.set('limit', String(query.limit ?? 100));
  return request('GET', `/starter?${search.toString()}`, undefined, { signal });
}

export const starterCredits = (): Promise<{ packs: StarterPack[]; problems: string[] }> => request('GET', '/starter/credits');
export const addStarterItem = (uid: string): Promise<Media> => request('POST', `/starter/items/${path(uid)}/add`);
export async function putStarterThumb(uid: string, image: Blob): Promise<void> {
  const res = await fetch(`${BASE}/items/${path(uid)}/thumb`, { method: 'PUT', body: image, headers: { 'Content-Type': image.type || 'application/octet-stream' } });
  if (!res.ok) throw new Error(`thumb ${res.status}`);
}
export const starterFileUrl =(uid: string): string => `${BASE}/items/${path(uid)}/file`;
export const starterThumbUrl = (uid: string, width: number): string => `${BASE}/items/${path(uid)}/thumb?w=${width}`;
export const starterLicenceUrl = (pack: string): string => `${BASE}/packs/${encodeURIComponent(pack)}/licence`;

export function displayName(item: StarterItem): string {
  const dot = item.file.lastIndexOf('.');
  const ext = dot > 0 ? item.file.slice(dot) : '';
  return ext && !item.name.toLowerCase().endsWith(ext.toLowerCase()) ? `${item.name}${ext}` : item.name;
}

export function asMedia(item: StarterItem): Media {
  return {
    id: item.uid,
    kind: item.mediaKind,
    name: displayName(item),
    mime: item.mime,
    bytes: item.bytes,
    width: null,
    height: null,
    durationSec: item.seconds,
    createdAt: '',
    source: 'import',
    jobId: null,
    prompt: null,
    favorite: false,
    hidden: false,
    coverId: item.uid,
    folders: [],
    tags: item.tags,
  };
}
