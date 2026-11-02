import type { Media } from '../../../io/api';
import { metaOf, type MetaMedia } from '../../../io/api-media-meta';

export interface WorldMeta {
  worldId: string | null;
  scale: number | null;
  groundOffset: number | null;
  caption: string;
  collider: string | null;
  pano: string | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const id = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function worldMetaOf(media: Media): WorldMeta | null {
  if (media.kind !== 'splat') return null;
  const raw = metaOf(media as MetaMedia).world;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const w = raw as Record<string, unknown>;
  return {
    worldId: id(w.worldId),
    scale: num(w.scale),
    groundOffset: num(w.groundOffset),
    caption: typeof w.caption === 'string' ? w.caption : '',
    collider: id(w.collider),
    pano: id(w.pano),
  };
}

export const isWorld = (media: Media): boolean => worldMetaOf(media) !== null;

export function lacking(meta: WorldMeta): { scale: boolean; collider: boolean } {
  return { scale: meta.scale === null || meta.groundOffset === null, collider: meta.collider === null };
}
