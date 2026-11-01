import * as THREE from 'three';
import type { Builder } from '../contract';
import { checkAbort, loadError, MESSAGES, releaseTexture } from './common';
import { MAX_TEXTURE_EDGE } from './palette';
import { assemblePlane, mediaId } from './plane';

interface Decoded {
  texture: THREE.Texture;
  width: number;
  height: number;
}

async function viaBitmap(blob: Blob): Promise<Decoded> {
  const opts = { imageOrientation: 'flipY', premultiplyAlpha: 'none' } as const;
  let bitmap = await createImageBitmap(blob, opts);
  const { width, height } = bitmap;
  const edge = Math.max(width, height);
  if (edge > MAX_TEXTURE_EDGE) {
    const k = MAX_TEXTURE_EDGE / edge;
    const small = await createImageBitmap(blob, {
      ...opts,
      resizeWidth: Math.max(1, Math.round(width * k)),
      resizeHeight: Math.max(1, Math.round(height * k)),
      resizeQuality: 'high',
    });
    bitmap.close();
    bitmap = small;
  }
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  return { texture, width, height };
}

async function viaElement(blob: Blob): Promise<Decoded> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { texture: new THREE.Texture(img), width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decode(blob: Blob): Promise<Decoded> {
  try {
    return await viaBitmap(blob);
  } catch {
    return await viaElement(blob);
  }
}

export const imageBuilder: Builder = {
  kind: 'image',
  async build(obj, env) {
    const id = mediaId(obj);
    if (!id) throw new Error(MESSAGES.image);
    let decoded: Decoded;
    try {
      const res = await fetch(env.mediaUrl(id), { signal: env.signal });
      if (!res.ok) throw new Error(MESSAGES.image);
      decoded = await decode(await res.blob());
    } catch {
      throw loadError(env.signal, MESSAGES.image);
    }
    const { texture, width, height } = decoded;
    if (env.signal.aborted || width < 1 || height < 1) {
      releaseTexture(texture);
      checkAbort(env.signal);
      throw new Error(MESSAGES.image);
    }
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return assemblePlane(obj, env, texture, width / height).built;
  },
};
