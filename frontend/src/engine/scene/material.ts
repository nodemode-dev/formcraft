export interface MediaRef { $media: string }

export type MapRole = 'colorMap' | 'normalMap' | 'roughnessMap' | 'metalnessMap';
export const MAP_ROLES: readonly MapRole[] = ['colorMap', 'normalMap', 'roughnessMap', 'metalnessMap'];

export interface ObjectMaterial {
  metalness: number;
  roughness: number;
  colorMap?: MediaRef;
  normalMap?: MediaRef;
  roughnessMap?: MediaRef;
  metalnessMap?: MediaRef;
  repeat?: [number, number];
  emissive?: string;
  emissiveStrength?: number;
  opacity?: number;
}

export type MaterialPatch = Partial<Omit<ObjectMaterial, MapRole>> & Partial<Record<MapRole, MediaRef | null>>;

export const MAX_REPEAT = 100;
export const MAX_EMISSIVE = 20;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (v: unknown, fallback: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export function mediaRef(v: unknown): MediaRef | null {
  return isRecord(v) && typeof v.$media === 'string' && v.$media && v.$media.length <= 200 ? { $media: v.$media } : null;
}

function hex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(v.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return `#${h.toLowerCase()}`;
}

export function cleanMaterial(v: unknown): ObjectMaterial {
  const m = isRecord(v) ? v : {};
  const out: ObjectMaterial = { metalness: num(m.metalness, 0, 0, 1), roughness: num(m.roughness, 1, 0, 1) };
  for (const role of MAP_ROLES) {
    const ref = mediaRef(m[role]);
    if (ref) out[role] = ref;
  }
  if (Array.isArray(m.repeat) && m.repeat.length === 2) {
    const x = num(m.repeat[0], 1, 0.01, MAX_REPEAT);
    const y = num(m.repeat[1], 1, 0.01, MAX_REPEAT);
    if (x !== 1 || y !== 1) out.repeat = [x, y];
  }
  const emissive = hex(m.emissive);
  const strength = num(m.emissiveStrength, 0, 0, MAX_EMISSIVE);
  if (emissive && emissive !== '#000000' && strength > 0) {
    out.emissive = emissive;
    out.emissiveStrength = strength;
  }
  const opacity = num(m.opacity, 1, 0, 1);
  if (opacity < 1) out.opacity = opacity;
  return out;
}

export function materialMedia(m: Readonly<ObjectMaterial> | undefined): string[] {
  if (!m) return [];
  return MAP_ROLES.map((r) => m[r]?.$media).filter((id): id is string => !!id);
}
