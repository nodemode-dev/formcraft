import { ApiError, mediaFileUrl } from '../../../io/api';

export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

export const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : err instanceof Error && err.message ? err.message : fallback);

export const stamp = (at = new Date()): string => {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`;
};

export interface Loaded { width: number; height: number }

export function preload(mediaId: string): Promise<Loaded> {
  return new Promise<Loaded>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const done = (): void => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      if (typeof img.decode === 'function') img.decode().then(done, done);
      else done();
    };
    img.onerror = () => reject(new Error('The picture could not be loaded.'));
    img.src = mediaFileUrl(mediaId);
  });
}

export async function invertMask(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const g = c.getContext('2d');
  if (!g) {
    bitmap.close();
    throw new Error('The mask could not be prepared.');
  }
  try {
    g.drawImage(bitmap, 0, 0);
    g.globalCompositeOperation = 'difference';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    return await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('The mask could not be encoded.'))), 'image/png'));
  } finally {
    bitmap.close();
    c.width = 0;
    c.height = 0;
  }
}

export async function downscale(blob: Blob, longEdge: number): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const k = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * k));
    c.height = Math.max(1, Math.round(bitmap.height * k));
    const g = c.getContext('2d');
    if (!g) throw new Error('The picture could not be scaled.');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, c.width, c.height);
    const out = await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be encoded.'))), 'image/png'));
    c.width = 0;
    c.height = 0;
    return out;
  } finally {
    bitmap.close();
  }
}
