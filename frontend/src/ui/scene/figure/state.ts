import { bodySliders, bodyStatus, installBodyPack, removeBodyPack, type BodyBase, type BodySliders, type BodyStatus } from '../../../io/api-bodies';
import type { Job } from '../../../io/api';
import { jobs } from '../../../engine/jobs';
import { onJob, onRegained } from '../../../io/events';

export interface PackProgress {
  ratio: number;
  bytesDone: number;
  bytesTotal: number;
  stage: string;
}

export interface FigureSnapshot {
  status: BodyStatus | null;
  sliders: BodySliders | null;
  progress: Readonly<Record<string, PackProgress>>;
  errors: Readonly<Record<string, string>>;
}

const KIND = 'body-pack-install';
const FIT = 'garment-fit';
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function progressOf(job: Job): PackProgress {
  const raw = (job.payload as Record<string, unknown> | undefined)?.pack;
  const p = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { ratio: Math.min(1, Math.max(0, num(job.progress))), bytesDone: num(p.bytesDone), bytesTotal: num(p.bytesTotal), stage: typeof p.stage === 'string' ? p.stage : 'downloading' };
}

const packOf = (job: Job): string => {
  const id = (job.payload as Record<string, unknown> | undefined)?.packId;
  return typeof id === 'string' ? id : '';
};

class FigureStore {
  private snap: FigureSnapshot = { status: null, sliders: null, progress: {}, errors: {} };
  private readonly fns = new Set<() => void>();
  private reading: Promise<void> | null = null;
  private started = false;
  private packs = '';
  fitting = false;

  get snapshot(): FigureSnapshot {
    return this.snap;
  }

  on(fn: () => void): () => void {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    onJob((job) => this.onJob(job));
    onRegained(() => void this.refresh());
    void this.refresh();
  }

  async ready(): Promise<FigureSnapshot> {
    this.start();
    if (!this.snap.status) await this.refresh();
    return this.snap;
  }

  base(id: string): BodyBase | undefined {
    return this.snap.status?.bases.find((b) => b.id === id);
  }

  private set(next: Partial<FigureSnapshot>): void {
    this.snap = { ...this.snap, ...next };
    for (const fn of [...this.fns]) fn();
  }

  refresh(): Promise<void> {
    this.reading ??= (async () => {
      try {
        const status = await bodyStatus();
        const progress: Record<string, PackProgress> = {};
        for (const pack of status.packs) if (pack.job) progress[pack.id] = progressOf(pack.job);
        const packs = status.packs.filter((p) => p.installed).map((p) => p.id).join('|');
        const sliders = !status.available ? null : this.snap.sliders && packs === this.packs ? this.snap.sliders : await bodySliders();
        this.packs = packs;
        this.set({ status, progress, sliders });
      } catch (err) {
        console.error('[scene] characters', err);
      } finally {
        this.reading = null;
      }
    })();
    return this.reading;
  }

  private onJob(job: Job): void {
    if (job.kind !== KIND) return;
    const id = packOf(job);
    if (job.status === 'queued' || job.status === 'running') {
      this.set({ progress: { ...this.snap.progress, [id]: progressOf(job) } });
      return;
    }
    const progress = { ...this.snap.progress };
    delete progress[id];
    const errors = { ...this.snap.errors };
    if (job.status === 'failed' || job.status === 'timed_out') errors[id] = job.error?.message ?? '';
    else delete errors[id];
    this.set({ progress, errors });
    void this.refresh();
  }

  async install(id: string): Promise<void> {
    if (this.snap.progress[id]) return;
    const errors = { ...this.snap.errors };
    delete errors[id];
    const bytesTotal = this.snap.status?.packs.find((p) => p.id === id)?.bytes ?? 0;
    this.set({ errors, progress: { ...this.snap.progress, [id]: { ratio: 0, bytesDone: 0, bytesTotal, stage: 'downloading' } } });
    try {
      await installBodyPack(id);
    } catch (err) {
      this.fail(id, err);
    }
  }

  async fit(start: () => Promise<{ jobId: string }>, tell: (stage: string) => void): Promise<string> {
    if (this.fitting) throw new Error('busy');
    this.fitting = true;
    const early: Job[] = [];
    let settle: (job: Job) => void = (job) => void early.push(job);
    const off = jobs.on('change', (job) => job.kind === FIT && settle(job));
    try {
      const { jobId } = await start();
      const done = await new Promise<Job>((resolve) => {
        settle = (job) => {
          if (job.id !== jobId) return;
          if (job.status === 'queued' || job.status === 'running') tell(String((job.payload as Record<string, unknown>).stage ?? ''));
          else resolve(job);
        };
        early.forEach(settle);
      });
      const garment = (done.payload as Record<string, unknown>).garment;
      if (done.status !== 'succeeded' || typeof garment !== 'string') throw new Error(done.error?.message ?? done.status);
      await this.refresh();
      return garment;
    } finally {
      off();
      this.fitting = false;
      this.set({});
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await removeBodyPack(id);
      await this.refresh();
    } catch (err) {
      this.fail(id, err);
    }
  }

  private fail(id: string, err: unknown): void {
    const progress = { ...this.snap.progress };
    delete progress[id];
    this.set({ progress, errors: { ...this.snap.errors, [id]: err instanceof Error ? err.message : '' } });
  }
}

export const figureStore = new FigureStore();
