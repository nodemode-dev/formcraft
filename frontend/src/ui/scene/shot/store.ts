import { Emitter } from '../../../engine/emitter';
import { isActive, jobs } from '../../../engine/jobs';
import { getMedia, type Job, type Media } from '../../../io/api';
import { failureLabel, failureMessage } from '../../feed/model';
import { t } from '../../i18n';
import { onProjectShown } from '../../projects/session';
import type { SceneContext } from '../context';

export type ShotKind = 'image' | 'video';
export type ShotState = 'running' | 'done' | 'failed';

export interface Shot {
  id: string;
  kind: ShotKind;
  state: ShotState;
  queued: boolean;
  media: Media | null;
  failure: { title: string; text: string } | null;
  prompt: string;
  modelId: string;
  sourceId: string | null;
  ratio: string;
}

export interface ShotInfo {
  prompt: string;
  modelId: string;
  sourceId: string | null;
  ratio: string;
}

const PENDING_MS = 20000;
const KEEP = 24;

let serial = 0;

export class ShotStore {
  readonly events = new Emitter<{ change: [] }>();

  private readonly lists = new Map<string, Shot[]>();
  private readonly owner = new Map<string, { key: string; id: string }>();
  private key = 'scene:0';
  private pending: string | null = null;
  private pendingTimer = 0;
  private fresh = 0;

  constructor(private readonly ctx: SceneContext) {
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

  list(): readonly Shot[] {
    return this.of(this.key);
  }

  libraryIds(): string[] {
    const out: string[] = [];
    for (const s of this.of(this.key)) if (s.state === 'done' && s.media) out.push(s.media.id);
    return out;
  }

  async restore(ids: readonly string[]): Promise<void> {
    const key = this.key;
    const found: Media[] = [];
    await Promise.all(
      ids.slice(0, KEEP).map(async (id, at) => {
        try {
          const m = await getMedia(id);
          if (m.kind === 'image' || m.kind === 'video') found[at] = m;
        } catch {
          return;
        }
      }),
    );
    if (key !== this.key) return;
    const list = this.of(key);
    const fresh = found.filter((m) => m && !list.some((s) => s.media?.id === m.id));
    if (!fresh.length) return;
    for (const m of fresh) {
      list.push({
        id: `shot-${++serial}`,
        kind: m.kind === 'video' ? 'video' : 'image',
        state: 'done',
        queued: false,
        media: m,
        failure: null,
        prompt: m.prompt ?? '',
        modelId: '',
        sourceId: null,
        ratio: this.ctx.store.doc.aspect,
      });
    }
    this.events.emit('change');
  }

  get(id: string): Shot | undefined {
    return this.of(this.key).find((s) => s.id === id);
  }

  private of(key: string): Shot[] {
    let hit = this.lists.get(key);
    if (!hit) {
      hit = [];
      this.lists.set(key, hit);
    }
    return hit;
  }

  private push(key: string, shot: Shot): void {
    const list = this.of(key);
    list.unshift(shot);
    while (list.length > KEEP) {
      const at = list.map((s) => s.state).lastIndexOf('done');
      list.splice(at >= 0 ? at : list.length - 1, 1);
    }
  }

  begin(kind: ShotKind, created: readonly Job[], info: ShotInfo): void {
    const key = this.key;
    for (const job of created) {
      const shot: Shot = { id: `shot-${++serial}`, kind, state: 'running', queued: true, media: null, failure: null, ...info };
      this.push(key, shot);
      this.owner.set(job.id, { key, id: shot.id });
      const live = jobs.get(job.id);
      this.apply(key, shot, live && (Date.parse(live.updatedAt) || 0) > (Date.parse(job.updatedAt) || 0) ? live : job);
    }
    this.events.emit('change');
  }

  add(media: Media, info?: Partial<ShotInfo>): void {
    const kind: ShotKind = media.kind === 'video' ? 'video' : 'image';
    const list = this.of(this.key);
    if (list.some((s) => s.media?.id === media.id)) return;
    this.push(this.key, {
      id: `shot-${++serial}`,
      kind,
      state: 'done',
      queued: false,
      media,
      failure: null,
      prompt: info?.prompt ?? media.prompt ?? '',
      modelId: info?.modelId ?? '',
      sourceId: info?.sourceId ?? null,
      ratio: info?.ratio ?? this.ctx.store.doc.aspect,
    });
    this.events.emit('change');
  }

  dismiss(id: string): void {
    const list = this.of(this.key);
    const at = list.findIndex((s) => s.id === id);
    if (at < 0) return;
    list.splice(at, 1);
    for (const [job, own] of this.owner) if (own.id === id) this.owner.delete(job);
    this.events.emit('change');
  }

  forget(ids: readonly string[]): void {
    let changed = false;
    for (const list of this.lists.values()) {
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i].media;
        if (m && ids.includes(m.id)) {
          list.splice(i, 1);
          changed = true;
        }
      }
    }
    if (changed) this.events.emit('change');
  }

  private onJob(job: Job): void {
    const own = this.owner.get(job.id);
    if (!own) return;
    const shot = this.of(own.key).find((s) => s.id === own.id);
    if (!shot) return;
    this.apply(own.key, shot, job);
    if (own.key === this.key) this.events.emit('change');
  }

  private apply(key: string, shot: Shot, job: Job): void {
    if (isActive(job)) {
      shot.state = 'running';
      shot.queued = job.status !== 'running';
      shot.failure = null;
      return;
    }
    if (job.status === 'succeeded') {
      if (job.results.length === 0) {
        shot.state = 'failed';
        shot.failure = { title: t('Generation failed'), text: shot.kind === 'video' ? t('The model returned no clip.') : t('The model returned no picture.') };
        return;
      }
      void this.land(key, shot, job.results[0]);
      return;
    }
    shot.state = 'failed';
    shot.failure = { title: failureLabel(job), text: failureMessage(job) };
  }

  private async land(key: string, shot: Shot, mediaId: string): Promise<void> {
    try {
      shot.media = await getMedia(mediaId);
      shot.state = 'done';
      shot.failure = null;
    } catch {
      shot.state = 'failed';
      shot.failure = { title: t('Could not load the result'), text: t('The result was made but could not be opened. Check your library.') };
    }
    if (key === this.key) this.events.emit('change');
  }
}
