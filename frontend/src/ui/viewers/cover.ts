import { getJob, getMedia, mediaFileUrl, type Media } from '../../io/api';
import { putCoverFrom, putCoverImage } from '../../io/api-covers';
import { modelFormat, splatFormat } from './kinds';

const TIMEOUT_MS = 30000;
const RETRY_MS = 600000;
const MAX_BYTES = 96 * 1024 * 1024;

export interface CoverOptions { source?: Blob; force?: boolean; still?: () => boolean }

const stamps = new Map<string, number>();
const failed = new Map<string, number>();
const flying = new Map<string, Promise<void>>();
const listeners = new Set<(id: string) => void>();
let tail: Promise<void> = Promise.resolve();

export function coverKey(m: Pick<Media, 'id' | 'coverId'>): string {
  const local = stamps.get(m.id);
  if (local) return String(local);
  return m.coverId ?? '';
}

export function onCover(fn: (id: string) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function announce(id: string): void {
  stamps.set(id, Date.now());
  for (const fn of Array.from(listeners)) {
    try {
      fn(id);
    } catch (err) {
      console.error('[cover]', err);
    }
  }
}

function firstReference(job: { payload?: Record<string, unknown> } | null): string[] {
  const media = (job?.payload as { request?: { media?: unknown } } | undefined)?.request?.media;
  if (!media || typeof media !== 'object') return [];
  const ids: string[] = [];
  for (const v of Object.values(media as Record<string, unknown>)) {
    if (typeof v === 'string') ids.push(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') ids.push(x);
  }
  return ids;
}

async function fromReference(media: Media, signal: AbortSignal): Promise<boolean> {
  if (!media.jobId) return false;
  try {
    const job = await getJob(media.jobId);
    for (const id of firstReference(job)) {
      if (id === media.id) continue;
      const found = await getMedia(id);
      if (found.kind !== 'image') continue;
      await putCoverFrom(media.id, id, signal);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function render(media: Media, source: Blob | undefined, signal: AbortSignal): Promise<Blob> {
  const url = source ? URL.createObjectURL(source) : mediaFileUrl(media.id);
  let disposer: (() => void) | null = null;
  let shoot: (() => Promise<Blob>) | null = null;
  const release = (): void => {
    const d = disposer;
    disposer = null;
    d?.();
  };
  const stalled = new Promise<never>((_, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        release();
        reject(new Error('timeout'));
      },
      { once: true },
    );
  });
  stalled.catch(() => undefined);
  try {
    if (media.kind === 'splat') {
      const mod = await import('./splat-viewer');
      const v = new mod.SplatViewer();
      disposer = () => v.dispose();
      shoot = () => v.capture(512);
      await Promise.race([v.load(url, splatFormat(media), media.name), stalled]);
    } else {
      const format = modelFormat(media);
      if (!format) throw new Error('unsupported');
      const mod = await import('./model-viewer');
      const v = new mod.ModelViewer();
      disposer = () => v.dispose();
      shoot = () => v.capture(512);
      await Promise.race([v.load(url, format), stalled]);
    }
    if (signal.aborted || !shoot) throw new Error('timeout');
    return await Promise.race([shoot(), stalled]);
  } finally {
    release();
    if (source) URL.revokeObjectURL(url);
  }
}

async function build(media: Media, opts: CoverOptions): Promise<void> {
  if (opts.still && !opts.still()) return;
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    if (media.kind === 'splat' && !opts.source && (await fromReference(media, ctl.signal))) {
      announce(media.id);
      return;
    }
    const image = await render(media, opts.source, ctl.signal);
    if (ctl.signal.aborted) throw new Error('timeout');
    await putCoverImage(media.id, image, `cover-${media.id}.png`, ctl.signal);
    announce(media.id);
  } finally {
    window.clearTimeout(timer);
  }
}

export function ensureCover(media: Media, opts: CoverOptions = {}): Promise<void> {
  if (media.kind !== 'model' && media.kind !== 'splat') return Promise.resolve();
  if (!opts.force && coverKey(media)) return Promise.resolve();
  const running = flying.get(media.id);
  if (running) return running;
  const lastFail = failed.get(media.id);
  if (!opts.source && lastFail !== undefined && Date.now() - lastFail < RETRY_MS) return Promise.resolve();
  if (!opts.source && media.bytes > MAX_BYTES) return Promise.resolve();
  const run = tail.then(() => build(media, opts));
  tail = run.catch(() => undefined);
  const job = run
    .catch((err: unknown) => {
      failed.set(media.id, Date.now());
      console.debug('[cover]', media.id, err);
    })
    .finally(() => {
      flying.delete(media.id);
    });
  flying.set(media.id, job);
  return job;
}
