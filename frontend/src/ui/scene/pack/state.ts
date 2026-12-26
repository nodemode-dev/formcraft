import { onJob, onRegained } from '../../../io/events';
import type { Job } from '../../../io/api';
import { fetchPack, startInstall } from './api';
import type { PackInfo, PackItem } from './types';

export interface Progress {
  ratio: number | null;
  bytesDone: number;
  bytesTotal: number;
  stage: string;
  fileIndex: number;
  fileCount: number;
}

export interface PackSnapshot {
  info: PackInfo | null;
  loaded: boolean;
  installing: boolean;
  progress: Progress | null;
  error: string | null;
}

const KIND = 'pack-install';
const POLL_MS = 1200;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function progressOf(job: { progress: number | null; payload?: Record<string, unknown> }): Progress {
  const raw = job.payload?.pack;
  const p = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    ratio: typeof job.progress === 'number' ? Math.min(1, Math.max(0, job.progress)) : null,
    bytesDone: num(p.bytesDone),
    bytesTotal: num(p.bytesTotal),
    stage: typeof p.stage === 'string' ? p.stage : 'downloading',
    fileIndex: num(p.fileIndex),
    fileCount: num(p.fileCount),
  };
}

class PackStore {
  private snap: PackSnapshot = { info: null, loaded: false, installing: false, progress: null, error: null };
  private readonly fns = new Set<() => void>();
  private jobId: string | null = null;
  private timer = 0;
  private reading: Promise<void> | null = null;
  private started = false;

  get snapshot(): PackSnapshot {
    return this.snap;
  }

  whenLoaded(): Promise<void> {
    this.start();
    if (this.snap.loaded) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.on(() => {
        if (!this.snap.loaded) return;
        off();
        resolve();
      });
    });
  }

  on(fn: () => void): () => void {
    this.fns.add(fn);
    return () => {
      this.fns.delete(fn);
    };
  }

  item(id: string): PackItem | undefined {
    return this.snap.info?.items.find((i) => i.id === id);
  }

  private set(next: Partial<PackSnapshot>): void {
    this.snap = { ...this.snap, ...next };
    for (const fn of [...this.fns]) fn();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    onJob((job) => this.onJob(job));
    onRegained(() => void this.refresh());
    void this.refresh();
  }

  refresh(): Promise<void> {
    if (this.reading) return this.reading;
    this.reading = (async () => {
      try {
        const got = await fetchPack();
        const live = got.job !== null;
        if (live) this.jobId = got.job?.id ?? this.jobId;
        this.set({
          info: got.info,
          loaded: true,
          installing: live,
          progress: got.job ? progressOf(got.job) : null,
          error: live ? null : got.error,
        });
        if (live) this.poll();
      } catch {
        this.set({ loaded: true });
      } finally {
        this.reading = null;
      }
    })();
    return this.reading;
  }

  private poll(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.refresh(), POLL_MS);
  }

  private onJob(job: Job): void {
    if (job.kind !== KIND) return;
    if (job.status === 'queued' || job.status === 'running') {
      this.jobId = job.id;
      this.set({ installing: true, progress: progressOf(job), error: null });
      return;
    }
    if (this.jobId !== null && job.id !== this.jobId && !this.snap.installing) return;
    window.clearTimeout(this.timer);
    this.jobId = null;
    const failed = job.status === 'failed' || job.status === 'timed_out';
    if (failed) this.set({ installing: false, progress: null, error: job.error?.message ?? null });
    void this.refresh();
  }

  async install(): Promise<void> {
    if (this.snap.installing) return;
    this.set({ installing: true, progress: { ratio: 0, bytesDone: 0, bytesTotal: this.snap.info?.bytes ?? 0, stage: 'downloading', fileIndex: 0, fileCount: 0 }, error: null });
    try {
      this.jobId = await startInstall();
      this.poll();
    } catch (err) {
      this.set({ installing: false, progress: null, error: err instanceof Error ? err.message : null });
    }
  }
}

export const packStore = new PackStore();
