import * as THREE from 'three';

export type TexRole = 'color' | 'data';
type Src = THREE.Source<ImageBitmap>;

interface Shared {
  refs: number;
  ready: Promise<Src>;
  source: Src | null;
}

const MAX_EDGE = 4096;
const ANISOTROPY = 8;
const cache = new Map<string, Shared>();

async function decode(url: string): Promise<Src> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`texture ${res.status}`);
  const blob = await res.blob();
  const opts = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;
  let bitmap = await createImageBitmap(blob, opts);
  if (Math.max(bitmap.width, bitmap.height) > MAX_EDGE) {
    const k = MAX_EDGE / Math.max(bitmap.width, bitmap.height);
    const small = await createImageBitmap(blob, { ...opts, resizeWidth: Math.max(1, Math.round(bitmap.width * k)), resizeHeight: Math.max(1, Math.round(bitmap.height * k)), resizeQuality: 'high' });
    bitmap.close();
    bitmap = small;
  }
  return new THREE.Source(bitmap);
}

export interface TexHandle {
  readonly texture: THREE.Texture;
  release(): void;
}

export async function acquireTexture(url: string, role: TexRole): Promise<TexHandle> {
  let shared = cache.get(url);
  if (!shared) {
    const made: Shared = { refs: 0, source: null, ready: decode(url) };
    made.ready.then((s) => (made.source = s), () => cache.delete(url));
    cache.set(url, made);
    shared = made;
  }
  shared.refs++;
  const entry = shared;
  let source: Src;
  try {
    source = await entry.ready;
  } catch (err) {
    entry.refs--;
    throw err;
  }
  const texture = new THREE.Texture();
  texture.source = source;
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = ANISOTROPY;
  texture.colorSpace = role === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  let done = false;
  return {
    texture,
    release() {
      if (done) return;
      done = true;
      texture.dispose();
      entry.refs--;
      if (entry.refs > 0 || cache.get(url) !== entry) return;
      cache.delete(url);
      const data = entry.source?.data as ImageBitmap | undefined;
      data?.close?.();
    },
  };
}

export function sharedTextureCount(): number {
  return cache.size;
}
