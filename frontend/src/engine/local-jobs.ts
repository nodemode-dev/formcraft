import { Emitter } from './emitter';
import type { Job, JobStatus } from '../io/api';

/** Work that runs in this window rather than in the engine (Scene Record, Edit export). It is shaped like an engine
 *  job so the Jobs popover can list both together. Ids start with "local:" and never reach the engine. */
export interface LocalHandle {
  progress(value: number | null): void;
  done(results?: readonly string[]): void;
  fail(message: string): void;
  cancelled(): void;
}

type Events = { change: [] };

const KEEP_FINISHED = 20;

class LocalJobs {
  private readonly byId = new Map<string, Job>();
  private readonly stops = new Map<string, () => void>();
  private readonly emitter = new Emitter<Events>();
  private seq = 0;

  start(kind: string, title: string, cancel: () => void): LocalHandle {
    const now = new Date().toISOString();
    const id = `local:${Date.now().toString(36)}-${++this.seq}`;
    this.byId.set(id, {
      id, kind, title, status: 'running', provider: null, model: null, progress: null, attempts: 1,
      createdAt: now, updatedAt: now, startedAt: now, finishedAt: null, timeoutAt: null, error: null,
      subscriberId: null, payload: { local: true }, results: [], dismissed: false,
    });
    this.stops.set(id, cancel);
    this.emit();
    const end = (status: JobStatus, extra: Partial<Job> = {}): void => {
      const job = this.byId.get(id);
      if (!job || job.status !== 'running') return;
      const at = new Date().toISOString();
      this.byId.set(id, { ...job, ...extra, status, updatedAt: at, finishedAt: at });
      this.stops.delete(id);
      this.trim();
      this.emit();
    };
    return {
      progress: (value) => {
        const job = this.byId.get(id);
        if (!job || job.status !== 'running') return;
        const v = typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
        if (v !== null && job.progress !== null && Math.abs(v - job.progress) < 0.005) return;
        this.byId.set(id, { ...job, progress: v, updatedAt: new Date().toISOString() });
        this.emit();
      },
      done: (results = []) => end('succeeded', { progress: 1, results: [...results] }),
      fail: (message) => end('failed', { error: { category: 'local', message } }),
      cancelled: () => end('cancelled'),
    };
  }

  list(): Job[] {
    return Array.from(this.byId.values());
  }

  get(id: string): Job | undefined {
    return this.byId.get(id);
  }

  cancel(id: string): boolean {
    const stop = this.stops.get(id);
    if (!stop) return false;
    stop();
    return true;
  }

  dismiss(id: string): void {
    const job = this.byId.get(id);
    if (!job || job.status === 'running') return;
    this.byId.delete(id);
    this.emit();
  }

  dismissFinished(): number {
    let n = 0;
    for (const [id, job] of this.byId) {
      if (job.status === 'running') continue;
      this.byId.delete(id);
      n++;
    }
    if (n) this.emit();
    return n;
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  private trim(): void {
    const done = this.list().filter((j) => j.status !== 'running');
    for (const j of done.slice(0, Math.max(0, done.length - KEEP_FINISHED))) this.byId.delete(j.id);
  }

  private emit(): void {
    this.emitter.emit('change');
  }
}

export const localJobs = new LocalJobs();
export const isLocalJob = (id: string): boolean => id.startsWith('local:');
