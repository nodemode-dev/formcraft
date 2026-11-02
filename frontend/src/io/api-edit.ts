import { ApiError, request, type Media, type RequestOptions } from './api';

const BASE = '/api';
const REQUEST_BYTES = 32 << 20;

export type EditFormat = 'mp4' | 'webm';
export type EditQuality = 'low' | 'medium' | 'high' | 'veryhigh';
export type PcmFormat = 'f32le' | 's16le';

export interface Rational { num: number; den: number }

export interface MediaProbe {
  fps: Rational | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  container: string | null;
  hasAudio: boolean;
  rotation: number;
}

export interface EditFormatSupport {
  available: boolean;
  video: string | null;
  audio: string | null;
  reason: string | null;
}

export interface EditLimits {
  minEdge: number;
  maxEdge: number;
  maxFps: number;
  maxFrames: number;
  frameBudgetBytes: number;
  maxSessions: number;
  qualities: EditQuality[];
  audio: { sampleRate: number; channels: number; formats: PcmFormat[] };
}

export interface EditCapability {
  engine: boolean;
  formats: Record<EditFormat, EditFormatSupport>;
  limits: EditLimits;
}

export interface EditEncodeSpec {
  width: number;
  height: number;
  fpsNum: number;
  fpsDen: number;
  frames: number;
  format: EditFormat;
  quality: EditQuality;
  hasAudio: boolean;
  name: string;
}

export interface Sound {
  id: string;
  name: string;
  category: string;
  durationSec: number;
  tags: string[];
}

export interface SoundCategory { id: string; name: string; count: number }
export interface SoundPage { items: Sound[]; total: number; categories: SoundCategory[] }
export interface SoundQuery { query?: string; category?: string; offset?: number; limit?: number }

export const probeMedia = (id: string, opts?: RequestOptions): Promise<MediaProbe> =>
  request('GET', `/media/${encodeURIComponent(id)}/probe`, undefined, opts);

export const editCapability = (opts?: RequestOptions): Promise<EditCapability> => request('GET', '/edit/capability', undefined, opts);

export const openEditEncode = (spec: EditEncodeSpec): Promise<{ id: string }> => request('POST', '/edit/encode', spec);

export const finishEditEncode = (id: string): Promise<Media> => request('POST', `/edit/encode/${encodeURIComponent(id)}/finish`);

export const cancelEditEncode = (id: string): Promise<{ cancelled: boolean }> => request('DELETE', `/edit/encode/${encodeURIComponent(id)}`);

export function beaconCancelEditEncode(id: string): boolean {
  const path = `${BASE}/edit/encode/${encodeURIComponent(id)}/cancel`;
  try {
    if (navigator.sendBeacon(path)) return true;
  } catch {
    void 0;
  }
  try {
    void fetch(path, { method: 'POST', keepalive: true }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

export const frameBytes =(width: number, height: number): number => width * height * 4;

export const framesPerRequest = (width: number, height: number): number => Math.max(1, Math.floor(REQUEST_BYTES / frameBytes(width, height)));

async function putBinary(path: string, body: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: 'PUT',
      body,
      signal,
      headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'engine_unreachable', 'The engine did not answer.');
  }
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const err = (payload as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    const code = typeof err?.code === 'string' ? err.code : 'request_failed';
    const message = typeof err?.message === 'string' ? err.message : `The engine answered with status ${res.status}.`;
    throw new ApiError(res.status, code, message);
  }
  return (payload as Record<string, unknown> | null) ?? {};
}

export async function putEditFrames(id: string, frames: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<number> {
  const out = await putBinary(`/edit/encode/${encodeURIComponent(id)}/frames`, frames, signal);
  return typeof out.received === 'number' ? out.received : 0;
}

export async function putEditAudio(id: string, pcm: Uint8Array<ArrayBuffer>, format: PcmFormat, signal: AbortSignal): Promise<number> {
  const out = await putBinary(`/edit/encode/${encodeURIComponent(id)}/audio?format=${format}`, pcm, signal);
  return typeof out.received === 'number' ? out.received : 0;
}

export function listSounds(q: SoundQuery = {}, opts?: RequestOptions): Promise<SoundPage> {
  const search = new URLSearchParams();
  if (q.query) search.set('query', q.query);
  if (q.category) search.set('category', q.category);
  if (q.offset) search.set('offset', String(q.offset));
  if (q.limit) search.set('limit', String(q.limit));
  const s = search.toString();
  return request('GET', `/sounds${s ? `?${s}` : ''}`, undefined, opts);
}

export const soundFileUrl = (id: string): string => `${BASE}/sounds/${encodeURIComponent(id)}/file`;

export const importSound = (id: string): Promise<Media> => request('POST', `/sounds/${encodeURIComponent(id)}/import`);
