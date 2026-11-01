import type { ClipSource } from '../../../engine/scene/types';
import { clipsOf, extOf, type MetaMedia } from '../../../io/api-media-meta';
import type { KitApi } from '../contract';

export interface ClipEntry {
  key: string;
  name: string;
  source: ClipSource;
  seconds: number | null;
  origin: 'kit' | 'upload';
  note: string;
}

const GLTF_EXT: ReadonlySet<string> = new Set(['glb', 'gltf']);
const GLTF_MIME: ReadonlySet<string> = new Set(['model/gltf-binary', 'model/gltf+json']);

export const isGltf = (m: Pick<MetaMedia, 'name' | 'mime'>): boolean => GLTF_EXT.has(extOf(m.name)) || GLTF_MIME.has(m.mime);

const stem = (name: string): string => {
  const at = name.lastIndexOf('.');
  return (at > 0 ? name.slice(0, at) : name).trim() || name;
};

export function kitEntries(kit: KitApi): ClipEntry[] {
  return kit.items
    .filter((i) => i.category === 'animations')
    .map((i) => ({ key: `kit:${i.id}`, name: i.name, source: { kit: i.id }, seconds: i.seconds ?? null, origin: 'kit' as const, note: i.description }));
}

export function uploadEntries(items: readonly MetaMedia[]): ClipEntry[] {
  const out: ClipEntry[] = [];
  for (const m of items) {
    if (!isGltf(m)) continue;
    const clips = clipsOf(m);
    const base = stem(m.name);
    if (clips.length <= 1) {
      const only = clips[0];
      out.push({ key: `media:${m.id}:0`, name: base, source: { $media: m.id, clip: 0 }, seconds: only && only.seconds > 0 ? only.seconds : null, origin: 'upload', note: m.name });
      continue;
    }
    clips.forEach((c, i) => {
      out.push({ key: `media:${m.id}:${i}`, name: `${base} / ${c.name}`, source: { $media: m.id, clip: i }, seconds: c.seconds > 0 ? c.seconds : null, origin: 'upload', note: m.name });
    });
  }
  return out;
}
