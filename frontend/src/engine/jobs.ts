import { Emitter } from './emitter';
import * as api from '../io/api';
import { onConnection, onJob } from '../io/events';
import type { Job, NewJob } from '../io/api';

type JobEvents = {
  change: [job: Job];
  sync: [];
};

const ACTIVE = new Set<string>(['queued', 'running']);

export const isActive = (job: Job): boolean => ACTIVE.has(job.status);
export const isFinished = (job: Job): boolean => !ACTIVE.has(job.status);

const stamp = (job: Job): number => Date.parse(job.updatedAt) || 0;

class JobStore {
  private readonly byId = new Map<string, Job>();
  private readonly emitter = new Emitter<JobEvents>();
  private started = false;
  private lastState = '';
  private reading = false;

  get syncing(): boolean {
    return this.reading;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    onJob((job) => this.apply(job));
    onConnection((state) => {
      if (state === 'open' && this.lastState !== 'open') void this.resync();
      this.lastState = state;
    });
  }

  list(opts: { includeDismissed?: boolean } = {}): Job[] {
    const all = Array.from(this.byId.values()).filter((j) => opts.includeDismissed || !j.dismissed);
    return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
  }

  get(id: string): Job | undefined {
    return this.byId.get(id);
  }

  running(): Job[] {
    return this.list().filter(isActive);
  }

  async create(request: NewJob): Promise<Job> {
    const job = await api.createJob(request);
    this.apply(job);
    return job;
  }

  async resume(id: string): Promise<Job> {
    const job = await api.resumeJob(id);
    this.apply(job);
    return job;
  }

  async cancel(id: string): Promise<Job> {
    const job = await api.cancelJob(id);
    this.apply(job);
    return job;
  }

  async dismiss(id: string): Promise<Job> {
    const job = await api.dismissJob(id);
    this.apply(job);
    return job;
  }

  async dismissFinished(): Promise<number> {
    const { dismissed } = await api.dismissFinishedJobs();
    if (dismissed > 0) await this.resync();
    return dismissed;
  }

  async resync(): Promise<void> {
    let jobs: Job[];
    try {
      jobs = (await api.listJobs(false)).jobs;
    } catch {
      return;
    }
    const seen = new Set<string>();
    this.reading = true;
    try {
      for (const job of jobs) {
        seen.add(job.id);
        this.apply(job);
      }
      for (const old of Array.from(this.byId.values())) {
        if (!seen.has(old.id) && !old.dismissed) this.apply({ ...old, dismissed: true });
      }
    } finally {
      this.reading = false;
    }
    this.emitter.emit('sync');
  }

  on<K extends keyof JobEvents>(event: K, fn: (...args: JobEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  private apply(job: Job): void {
    const had = this.byId.get(job.id);
    if (had && stamp(had) > stamp(job)) return;
    this.byId.set(job.id, job);
    this.emitter.emit('change', job);
  }
}

export const jobs = new JobStore();
