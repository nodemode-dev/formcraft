import { request, type Job, type Media } from './api';

export interface BodyPack {
  id: string;
  name: string;
  description: string;
  credit: string;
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
  installed: boolean;
}

export interface BodyStatus {
  available: boolean;
  reason: string | null;
  engine: { version: string; form3d: string } | null;
  packs: BodyPack[];
  bases: BodyBase[];
  defaultBase: string;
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
}

export interface BakedBody {
  media: Media;
  info: { heightCm?: number; limited?: Record<string, number>; [key: string]: unknown };
  cached: boolean;
}

export const bodyStatus = (): Promise<BodyStatus> => request('GET', '/bodies');
export const bodySliders = (): Promise<BodySliders> => request('GET', '/bodies/sliders');
export const bakeBody = (body: { base: string; sliders: Record<string, number>; name?: string }): Promise<BakedBody> => request('POST', '/bodies/bake', body);
export const installBodyPack = (id: string): Promise<{ jobId: string }> => request('POST', `/bodies/packs/${encodeURIComponent(id)}/install`);
export const removeBodyPack = (id: string): Promise<{ packs: BodyPack[] }> => request('DELETE', `/bodies/packs/${encodeURIComponent(id)}`);
