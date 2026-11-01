export type Provider = 'fal' | 'worldlabs';
export type KeyStore = 'system' | 'file';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
export type MediaKind = 'image' | 'video' | 'audio' | 'model' | 'splat' | 'other';

export interface Health { ok: boolean; version: string }

export interface Capabilities {
  version: string;
  platform: string;
  dataDir: string;
  dataDirSource: string;
  keyStore: KeyStore;
  providers: Record<Provider, { configured: boolean }>;
}

export interface Settings { downloadDir: string; namingScheme: string; autoDownload: boolean; askLocation: boolean }

export interface KeyStatus { set: boolean; last4: string | null }
export type KeysState = Record<Provider, KeyStatus> & { store: KeyStore };

export interface JobError { category: string; message: string }

export interface Job {
  id: string;
  kind: string;
  title: string;
  status: JobStatus;
  provider: string | null;
  model: string | null;
  progress: number | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  timeoutAt: string | null;
  error: JobError | null;
  subscriberId: string | null;
  payload: Record<string, unknown>;
  results: string[];
  dismissed: boolean;
}

export interface NewJob {
  kind: string;
  title: string;
  provider?: string | null;
  model?: string | null;
  subscriberId?: string | null;
  payload?: Record<string, unknown>;
  timeoutSec?: number | null;
}

export interface Media {
  id: string;
  kind: MediaKind;
  name: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  createdAt: string;
  source: 'import' | 'generated';
  jobId: string | null;
  prompt: string | null;
}

export interface MediaQuery { kind?: MediaKind; q?: string; offset?: number; limit?: number }
export interface MediaPage { items: Media[]; total: number }

export interface DownloadOptions { dir?: string | null; path?: string | null; overwrite?: boolean }
export interface SavedFile { id: string; path: string }
export interface FailedFile { id: string; message: string }
export type BatchDownload = { saved: SavedFile[]; failed: FailedFile[]; jobId?: undefined } | { jobId: string; saved?: undefined; failed?: undefined };

export interface CostRequest { provider: string; model: string; kind: string; options?: Record<string, unknown> }
export interface CostEstimate { usd: number | null; exact: boolean; basis: string }

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface RequestOptions { signal?: AbortSignal }

const BASE = '/api';

function fail(status: number, payload: unknown, fallback: string): ApiError {
  const err = (payload as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === 'string' ? err.code : status === 0 ? 'engine_unreachable' : 'request_failed';
  const message = typeof err?.message === 'string' ? err.message : fallback;
  return new ApiError(status, code, message);
}

export async function request<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  const init: RequestInit = { method, signal: opts.signal, headers: { Accept: 'application/json' } };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'engine_unreachable', 'The engine did not answer.');
  }
  let payload: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!res.ok) throw fail(res.status, payload, `The engine answered with status ${res.status}.`);
  return payload as T;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue;
    search.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

export const health = (opts?: RequestOptions): Promise<Health> => request('GET', '/health', undefined, opts);
export const capabilities = (opts?: RequestOptions): Promise<Capabilities> => request('GET', '/capabilities', undefined, opts);

export const getSettings = (): Promise<Settings> => request('GET', '/settings');
export const putSettings = (patch: Partial<Settings>): Promise<Settings> => request('PUT', '/settings', patch);

export const getKeys = (): Promise<KeysState> => request('GET', '/keys');
export const putKey = (provider: Provider, key: string): Promise<KeysState> => request('PUT', `/keys/${provider}`, { key });
export const deleteKey = (provider: Provider): Promise<KeysState> => request('DELETE', `/keys/${provider}`);

export const listJobs = (includeDismissed = false): Promise<{ jobs: Job[] }> => request('GET', `/jobs${query({ includeDismissed })}`);
const createFailureListeners = new Set<(err: ApiError, job: NewJob) => void>();

export function onJobCreateFailed(fn: (err: ApiError, job: NewJob) => void): () => void {
  createFailureListeners.add(fn);
  return () => {
    createFailureListeners.delete(fn);
  };
}

export function reportJobCreateFailure(err: unknown, job: NewJob): void {
  const failure = err instanceof ApiError ? err : new ApiError(0, 'request_failed', err instanceof Error ? err.message : 'The job could not be started.');
  for (const fn of Array.from(createFailureListeners)) {
    try {
      fn(failure, job);
    } catch (problem) {
      console.error('[api]', problem);
    }
  }
}

export const createJob = async (job: NewJob): Promise<Job> => {
  try {
    return await request<Job>('POST', '/jobs', {
      kind: job.kind,
      title: job.title,
      provider: job.provider ?? null,
      model: job.model ?? null,
      subscriberId: job.subscriberId ?? null,
      payload: job.payload ?? {},
      timeoutSec: job.timeoutSec ?? null,
    });
  } catch (err) {
    reportJobCreateFailure(err, job);
    throw err;
  }
};
export const getJob = (id: string): Promise<Job> => request('GET', `/jobs/${encodeURIComponent(id)}`);
export const cancelJob = (id: string): Promise<Job> => request('POST', `/jobs/${encodeURIComponent(id)}/cancel`);
export const dismissJob = (id: string): Promise<Job> => request('POST', `/jobs/${encodeURIComponent(id)}/dismiss`);
export const dismissFinishedJobs = (): Promise<{ dismissed: number }> => request('POST', '/jobs/dismiss-finished');

export const listMedia = (q: MediaQuery = {}, opts?: RequestOptions): Promise<MediaPage> =>
  request('GET', `/media${query({ kind: q.kind, q: q.q, offset: q.offset, limit: q.limit })}`, undefined, opts);
export const importMediaFiles = (files: Iterable<File>): Promise<{ items: Media[] }> => {
  const form = new FormData();
  for (const f of files) form.append('file', f, f.name);
  return request('POST', '/media/import', form);
};
export const importMediaPaths = (paths: string[]): Promise<{ items: Media[] }> => request('POST', '/media/import', { paths });
export const getMedia = (id: string): Promise<Media> => request('GET', `/media/${encodeURIComponent(id)}`);
export const deleteMedia = (id: string): Promise<{ deleted: boolean }> => request('DELETE', `/media/${encodeURIComponent(id)}`);
export const downloadMedia = (id: string, opts: DownloadOptions = {}): Promise<{ path: string }> =>
  request('POST', `/media/${encodeURIComponent(id)}/download`, { dir: opts.dir ?? null, path: opts.path ?? null, overwrite: opts.overwrite === true });
export const downloadBatch = (ids: string[], dir: string | null = null): Promise<BatchDownload> => request('POST', '/media/download-batch', { ids, dir });

export const mediaFileUrl = (id: string): string => `${BASE}/media/${encodeURIComponent(id)}/file`;
export const mediaThumbUrl = (id: string, width = 256): string => `${BASE}/media/${encodeURIComponent(id)}/thumb${query({ w: width })}`;

export const estimateCost = (req: CostRequest): Promise<CostEstimate> =>
  request('POST', '/costs/estimate', { provider: req.provider, model: req.model, kind: req.kind, options: req.options ?? {} });

export const EVENTS_PATH = `${BASE}/events`;
