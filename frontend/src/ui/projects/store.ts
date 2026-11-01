import { Emitter } from '../../engine/emitter';
import { ApiError } from '../../io/api';
import { listProjects, type ProjectSummary } from '../../io/api-projects';
import { onCollection, onConnection } from '../../io/events';
import { t } from '../i18n';

export type ProjectsState = 'idle' | 'loading' | 'ready' | 'error';

const RELOAD_MS = 300;

export function summaryOf(p: ProjectSummary): ProjectSummary {
  return {
    id: p.id,
    kind: p.kind,
    name: p.name,
    coverId: p.coverId ?? null,
    filePath: p.filePath ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    openedAt: p.openedAt ?? null,
  };
}

class ProjectStore {
  private list: ProjectSummary[] = [];
  private readonly emitter = new Emitter<{ change: [] }>();
  private started = false;
  private busy = false;
  private again = false;
  private wanted = true;
  private timer = 0;
  state: ProjectsState = 'idle';
  error = '';

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.load();
    onCollection((e) => {
      if (e.kind !== 'project') return;
      if (e.op === 'removed') this.remove(e.id);
      else this.soon();
    });
    let lost = false;
    onConnection((s) => {
      if (s === 'retrying') lost = true;
      else if (s === 'open' && lost) {
        lost = false;
        this.soon();
      }
    }, false);
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  entries(): readonly ProjectSummary[] {
    return this.list;
  }

  get(id: string): ProjectSummary | undefined {
    return this.list.find((p) => p.id === id);
  }

  watching(on: boolean): void {
    if (this.wanted === on) return;
    this.wanted = on;
    if (on && this.again) this.soon();
  }

  upsert(p: ProjectSummary): void {
    this.list = [summaryOf(p), ...this.list.filter((x) => x.id !== p.id)];
    this.emitter.emit('change');
  }

  remove(id: string): void {
    if (!this.list.some((p) => p.id === id)) return;
    this.list = this.list.filter((p) => p.id !== id);
    this.emitter.emit('change');
  }

  private soon(): void {
    if (!this.wanted) {
      this.again = true;
      return;
    }
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.load(), RELOAD_MS);
  }

  async load(): Promise<void> {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    this.again = false;
    if (this.state === 'idle') this.state = 'loading';
    try {
      const res = await listProjects();
      this.list = res.projects.map(summaryOf);
      this.state = 'ready';
      this.error = '';
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : t('The project list could not be read.');
      if (this.state !== 'ready') this.state = 'error';
    } finally {
      this.busy = false;
    }
    this.emitter.emit('change');
    if (this.again && this.wanted) this.soon();
  }
}

export const projectStore = new ProjectStore();
