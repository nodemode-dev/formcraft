import type { FaceData, HairData, StrikeData } from '../engine/scene/character';
import { ApiError, request, type Job, type Media } from './api';

export interface BodyPack {
  id: string;
  name: string;
  description: string;
  credit: string;
  licenceUrl: string | null;
  version: string;
  bytes: number;
  installed: boolean;
  job: Job | null;
}

export interface BodyBase {
  id: string;
  name: string;
  description: string;
  pack: string;
  sliders: boolean;
  heads: string[];
  shapes: boolean;
  made: boolean;
  hair: string;
  outfit: string[];
  needs: string | null;
  installed: boolean;
}

export interface BodyStatus {
  available: boolean;
  reason: string | null;
  engine: { version: string; form3d: string } | null;
  packs: BodyPack[];
  bases: BodyBase[];
  defaultBase: string;
  correctives: { on: boolean; warning: string } | null;
  garments: Garment[];
  samples: Array<{ id: string; name: string }>;
}

export interface Garment {
  id: string;
  name: string;
  bases: string[];
  own: boolean;
  from: string | null;
}

export interface FitRequest {
  base: string;
  sliders: Record<string, number>;
  name: string;
  sample: string | null;
  pattern: string | null;
  replace: boolean;
}

export interface BodySlider {
  id: string;
  name: string;
  group: string;
  unit: string;
  min: number;
  max: number;
  default: number;
  low: string;
  high: string;
  hint: string;
  sides: boolean;
}

export interface BodySliders {
  groups: Array<{ id: string; name: string }>;
  sliders: BodySlider[];
  looks: { sliders: SkinSlider[]; presets: SkinPreset[]; hair: { sliders: SkinSlider[]; presets: SkinPreset[] }; eyes: Array<{ id: string; name: string; color: string }>; faces: Array<{ id: string; name: string }> };
  styles: HairStyle[];
}

export type SkinSlider = Pick<BodySlider, 'id' | 'name' | 'min' | 'max' | 'default' | 'low' | 'high' | 'hint'>;

export interface SkinPreset {
  id: string;
  name: string;
  color: string;
  look: Record<string, number>;
}

export interface HairStyle {
  kind: 'hair' | 'brow' | 'lash';
  id: string;
  name: string;
  description: string;
}

export interface BakeRequest {
  base: string;
  sliders: Record<string, number>;
  wear?: string[];
  look?: Record<string, number>;
  head?: string;
  eyes?: string;
  hair?: HairData;
  face?: FaceData;
  strike?: StrikeData | null;
  name?: string;
}

export interface LibraryPose {
  id: string;
  name: string;
  category: 'full' | 'hands' | 'face' | 'eyes' | 'mouth';
  tags: string[];
  mirrors: boolean;
}

export interface StruckPose {
  id: string;
  name: string;
  category: LibraryPose['category'];
  bones?: Record<string, [number, number, number, number]>;
  hips?: [number, number, number] | null;
  shapes: Record<string, number>;
  gaze: unknown;
}

export interface BaseMesh {
  id: string;
  name: string;
  category: string;
  style: string;
  heightM: number;
  shapes: string[];
  children: string[];
}

export interface EllieGarment {
  id: string;
  name: string;
  parts: string[];
}

export interface Motion {
  id: string;
  name: string;
  category: string;
  performer: string;
  seconds: number;
  travels: boolean;
  made: boolean;
}

export interface ShotState {
  open: boolean;
  version: string | null;
}

export interface ShotReport {
  parts: number;
  added: number;
  moved: number;
  reshaped: number;
  hidden: number;
  unchanged: number;
  warnings: string[];
}

export interface BakedBody {
  media: Media;
  info: { heightCm?: number; limited?: Record<string, number>; [key: string]: unknown };
  cached: boolean;
}

export const bodyStatus = (): Promise<BodyStatus> => request('GET', '/bodies');
export const bodySliders = (): Promise<BodySliders> => request('GET', '/bodies/sliders');
export const bakeBody = (body: BakeRequest): Promise<BakedBody> => request('POST', '/bodies/bake', body);
export const readPoses = (): Promise<{ installed: boolean; poses: LibraryPose[]; credit: string; licenceUrl: string }> => request('GET', '/bodies/poses');
export const strikePose = (body: { base: string; sliders: Record<string, number>; strike: StrikeData }): Promise<StruckPose> => request('POST', '/bodies/pose', body);
export const readBaseMeshes = async (): Promise<BaseMesh[]> => (await request<{ meshes: BaseMesh[] }>('GET', '/bodies/meshes')).meshes;
export const makeBaseMesh = (id: string): Promise<{ media: Media; mesh: BaseMesh }> => request('POST', `/bodies/meshes/${encodeURIComponent(id)}`);
export const baseMeshPicture = (id: string): string => `/api/bodies/meshes/${encodeURIComponent(id)}/picture`;
export const readEllie = (): Promise<{ garments: EllieGarment[] }> => request('GET', '/bodies/ellie');
export const setCorrectives = (on: boolean): Promise<{ on: boolean; warning: string }> => request('PUT', '/settings/characters', { mhrCorrectives: on });
export const readMotions = (): Promise<{ installed: boolean; motions: Motion[] }> => request('GET', '/bodies/motions');
export const makeMotion = (body: { base: string; sliders: Record<string, number>; motion: string; inPlace: boolean }): Promise<{ media: Media; name: string }> => request('POST', '/bodies/motion', body);
export const shotState = (): Promise<ShotState> => request('GET', '/scene/formshot');
export const sendToShot = (body: { source: string; label: string; parts: unknown[]; camera: unknown; complete: boolean }): Promise<ShotReport> => request('POST', '/scene/formshot', body);
export const installBodyPack = (id: string): Promise<{ jobId: string }> => request('POST', `/bodies/packs/${encodeURIComponent(id)}/install`);
export const removeBodyPack = (id: string): Promise<{ packs: BodyPack[] }> => request('DELETE', `/bodies/packs/${encodeURIComponent(id)}`);
export const formFabricState = async (): Promise<{ open: boolean; version: string | null }> => (await request<{ formfabric: { open: boolean; version: string | null } }>('GET', '/garments')).formfabric;
export const fitGarment = (body: FitRequest): Promise<{ jobId: string }> => request('POST', '/garments/fit', body);
export const removeGarment = (id: string): Promise<{ garments: Garment[] }> => request('DELETE', `/garments/${encodeURIComponent(id)}`);

export async function keepPattern(file: File): Promise<string> {
  const res = await fetch(`/api/garments/pattern?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const got = (await res.json().catch(() => null)) as { pattern?: string; error?: { code?: string; message?: string } } | null;
  if (!res.ok || !got?.pattern) throw new ApiError(res.status, got?.error?.code ?? 'request_failed', got?.error?.message ?? 'The pattern could not be read.');
  return got.pattern;
}
