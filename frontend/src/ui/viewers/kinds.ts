import type { Media } from '../../io/api';

export type ModelFormat = 'glb' | 'gltf' | 'fbx' | 'obj' | 'stl';
export type SplatFormat = 'spz' | 'ply' | 'splat' | 'ksplat' | 'sog';

const SPLATS: ReadonlySet<string> = new Set(['spz', 'ply', 'splat', 'ksplat', 'sog']);

const extOf = (name: string): string => {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
};

export function modelFormat(m: Pick<Media, 'name' | 'mime'>): ModelFormat | null {
  const ext = extOf(m.name);
  if (ext === 'glb' || ext === 'gltf' || ext === 'fbx' || ext === 'obj' || ext === 'stl') return ext;
  if (m.mime === 'model/gltf-binary') return 'glb';
  if (m.mime === 'model/gltf+json') return 'gltf';
  if (m.mime === 'model/obj') return 'obj';
  if (m.mime === 'model/stl') return 'stl';
  return null;
}

export function splatFormat(m: Pick<Media, 'name'>): SplatFormat | null {
  const ext = extOf(m.name);
  return SPLATS.has(ext) ? (ext as SplatFormat) : null;
}

export function previewable(m: Pick<Media, 'kind' | 'name' | 'mime'>): boolean {
  return m.kind === 'splat' || (m.kind === 'model' && modelFormat(m) !== null);
}
