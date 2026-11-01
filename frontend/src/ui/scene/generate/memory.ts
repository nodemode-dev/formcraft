import { Emitter } from '../../../engine/emitter';
import { isActive, jobs } from '../../../engine/jobs';
import { getMedia, type Job, type Media } from '../../../io/api';
import { failureLabel, failureMessage } from '../../feed/model';
import { t } from '../../i18n';
import { onProjectShown } from '../../projects/session';
import type { SceneContext } from '../context';

export interface Snapshot {
  modelId: string;
  prompt: string;
  options: Record<string, unknown>;
  refs: Record<string, string | string[]>;
}

export type Shown = 'none' | 'media' | 'running' | 'failed';

export interface Entry {
  media: Media | null;
  shown: Shown;
  batch: Map<string, Job>;
  failure: { title: string; text: string } | null;
  last: Snapshot | null;
}

const PENDING_MS = 20000;
const stamp = (j: Job): number => Date.parse(j.finishedAt ?? j.updatedAt) || 0;

export class Memory {
  readonly events = new Emitter<{ change: [] }>();

  private readonly entries = new Map<string, Entry>();
  private readonly owner = new Map<string, string>();
  private key = 'scene:0';
  private pending: string | null = null;
  private pendingTimer = 0;
  private fresh = 0;

  constructor(ctx: SceneContext) {
    onProjectShown((project) => {
      if (project.kind !== 'scene') return;
      this.pending = project.id;
      window.clearTimeout(this.pendingTimer);
      this.pendingTimer = window.setTimeout(() => {
        this.pending = null;
      }, PENDING_MS);
    });
    ctx.store.on('reset', () => {
      window.clearTimeout(this.pendingTimer);
      this.key = this.pending ?? `scene:new:${++this.fresh}`;
      this.pending = null;
      this.events.emit('change');
    });
    jobs.on('change', (job) => this.onJob(job));
  }

  get entry(): Entry {
    return this.of(this.key);
  }

  get active(): boolean {
    return this.entry.shown === 'running';
  }

  private of(key: string): Entry {
    let hit = this.entries.get(key);
    if (!hit) {
      hit = { media: null, shown: 'none', batch: new Map(), failure: null, last: null };
      this.entries.set(key, hit);
    }
    return hit;
  }

  begin(created: readonly Job[], last: Snapshot): void {
    const key = this.key;
    const e = this.of(key);
    e.batch = new Map(
      created.map((j) => {
        const live = jobs.get(j.id);
        return [j.id, live && (Date.parse(live.updatedAt) || 0) > (Date.parse(j.updatedAt) || 0) ? live : j];
      }),
    );
    e.last = last;
    e.failure = null;
    for (const id of e.batch.keys()) this.owner.set(id, key);
    this.settle(key);
  }

  show(media: Media): void {
    const e = this.entry;
    e.media = media;
    e.shown = 'media';
    e.failure = null;
    this.events.emit('change');
  }

  dismiss(): void {
    const e = this.entry;
    if (e.shown !== 'failed') return;
    e.shown = e.media ? 'media' : 'none';
    e.failure = null;
    this.events.emit('change');
  }

  forget(ids: readonly string[]): void {
    let changed = false;
    for (const e of this.entries.values()) {
      if (e.media && ids.includes(e.media.id)) {
        e.media = null;
        if (e.shown === 'media') e.shown = 'none';
        changed = true;
      }
    }
    if (changed) this.events.emit('change');
  }

  private onJob(job: Job): void {
    const key = this.owner.get(job.id);
    if (!key) return;
    const e = this.of(key);
    if (!e.batch.has(job.id)) return;
    e.batch.set(job.id, job);
    this.settle(key);
  }

  private settle(key: string): void {
    const e = this.of(key);
    const list = Array.from(e.batch.values());
    if (list.some(isActive)) {
      e.shown = 'running';
      e.failure = null;
      if (key === this.key) this.events.emit('change');
      return;
    }
    const done = list.filter((j) => j.status === 'succeeded').sort((a, b) => stamp(b) - stamp(a));
    const first = done.find((j) => j.results.length > 0);
    if (first) {
      void this.land(key, first);
      return;
    }
    const bad = list.filter((j) => j.status === 'failed' || j.status === 'timed_out' || done.includes(j));
    if (bad.length) {
      const j = bad[0];
      const text = done.includes(j) ? t('The model returned no picture.') : failureMessage(j);
      e.shown = 'failed';
      e.failure = { title: done.includes(j) ? t('Generation failed') : failureLabel(j), text };
    } else {
      e.shown = e.media ? 'media' : 'none';
      e.failure = null;
    }
    if (key === this.key) this.events.emit('change');
  }

  private async land(key: string, job: Job): Promise<void> {
    const e = this.of(key);
    try {
      const media = await getMedia(job.results[0]);
      if (!e.batch.has(job.id)) return;
      e.media = media;
      e.shown = 'media';
      e.failure = null;
    } catch {
      if (!e.batch.has(job.id)) return;
      e.shown = 'failed';
      e.failure = { title: t('Could not load the result'), text: t('The picture was made but could not be opened. Check your library.') };
    }
    if (key === this.key) this.events.emit('change');
  }
}
