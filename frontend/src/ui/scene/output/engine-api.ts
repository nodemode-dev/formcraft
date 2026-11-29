import { ApiError, request, type Media } from '../../../io/api';

const BASE = '/api/scene/encode';

export async function engineEncodes(): Promise<boolean> {
  try {
    const caps = await request<{ videoEncode?: { engine?: boolean } }>('GET', '/capabilities', undefined, { signal: AbortSignal.timeout(15000) });
    return caps.videoEncode?.engine === true;
  } catch {
    return false;
  }
}

export const openEncode = (width: number, height: number, fps: number, frames: number, name: string, signal?: AbortSignal): Promise<{ id: string }> =>
  request('POST', '/scene/encode', { width, height, fps, frames, name }, { signal });

export const finishEncode = (id: string, signal?: AbortSignal): Promise<Media> =>
  request('POST', `/scene/encode/${encodeURIComponent(id)}/finish`, undefined, { signal });

export const cancelEncode = (id: string, signal?: AbortSignal): Promise<{ cancelled: boolean }> =>
  request('DELETE', `/scene/encode/${encodeURIComponent(id)}`, undefined, { signal });

export async function putFrames(id: string, body: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<number> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(id)}/frames`, {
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
  const received = (payload as { received?: unknown } | null)?.received;
  return typeof received === 'number' ? received : 0;
}
