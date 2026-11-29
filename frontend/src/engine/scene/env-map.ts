import { mediaRef, type MediaRef } from './material';

export interface SceneEnvMap {
  image: MediaRef;
  name: string;
  hdr: boolean;
  intensity: number;
  rotation: number;
  background: boolean;
}

export const MAX_ENV_INTENSITY = 10;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const isRadianceName = (name: string): boolean => /\.(hdr|exr)$/i.test(name.trim());

export function cleanEnvMap(v: unknown): SceneEnvMap | null {
  if (!isRecord(v)) return null;
  const image = mediaRef(v.image);
  if (!image) return null;
  const name = typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 120) : 'Environment';
  const intensity = typeof v.intensity === 'number' && Number.isFinite(v.intensity) ? Math.min(MAX_ENV_INTENSITY, Math.max(0, v.intensity)) : 1;
  let rotation = typeof v.rotation === 'number' && Number.isFinite(v.rotation) ? v.rotation % 360 : 0;
  if (rotation < 0) rotation += 360;
  return { image, name, hdr: v.hdr === true, intensity, rotation: Math.round(rotation * 100) / 100, background: v.background !== false };
}
