import { blankBoard, serializeBoard } from '../../../engine/board/doc';
import type { BoardStore } from '../../../engine/board/store';
import type { BoardView, Density } from '../../../engine/board/types';
import { Emitter } from '../../../engine/emitter';
import { ApiError } from '../../../io/api';
import { createProject, deleteProject, getProject, listProjects, patchProject, saveProject, type ProjectDoc, type ProjectSummary } from '../../../io/api-projects';
import { confirmAction } from '../../dialogs';
import { t, tn } from '../../i18n';
import { projectStore, summaryOf } from '../../projects/store';
import { toast } from '../../toasts';

export const DEFAULT_NAME = 'Untitled board';
export const NAME_MAX = 120;
export const SAVE_MS = 1000;
const RETRY_MS = 5000;
const ACTIVE_KEY = 'formcraft.board.active';
const VIEW_KEY = 'formcraft.board.view';
const DENSITY_KEY = 'formcraft.board.density';

export type SessionState = 'idle' | 'loading' | 'ready' | 'failed';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
};

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);

export function rememberedView(): BoardView {
  return read(VIEW_KEY) === 'canvas' ? 'canvas' : 'grid';
}

export function rememberedDensity(): Density {
  const v = read(DENSITY_KEY);
  return v === 'compact' || v === 'cozy' || v === 'comfortable' ? v : 'comfortable';
}

export class BoardSession {
  state: SessionState = 'idle';
  id: string | null = null;
  name = t(DEFAULT_NAME);
  error = '';

  private readonly emitter = new Emitter<{ change: []; loaded: [] }>();
  private timer = 0;
  private retry = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private opening: Promise<boolean> | null = null;
  private lastCover: string | null = null;
  private busyCount = 0;

  constructor(private readonly store: BoardStore) {
    store.on('dirty', (dirty) => {
      if (dirty) this.arm(SAVE_MS);
    });
    store.on('view', () => {
      write(VIEW_KEY, store.view);
      write(DENSITY_KEY, store.density);
    });
    projectStore.on(() => this.watchList());
    window.addEventListener('pagehide', () => void this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.flush();
    });
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  onLoaded(fn: () => void): () => void {
    return this.emitter.on('loaded', fn);
  }

  boards(): ProjectSummary[] {
    return projectStore
      .entries()
      .filter((p) => p.kind === 'board')
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  }

  private changed(): void {
    this.emitter.emit('change');
  }

  private async track<T>(work: () => Promise<T>): Promise<T> {
    this.busyCount++;
    try {
      return await work();
    } finally {
      this.busyCount--;
    }
  }

  async start(preferred?: string): Promise<boolean> {
    if (this.state === 'ready' && !preferred) return true;
    if (this.opening) return this.opening;
    this.opening = this.track(() => this.boot(preferred)).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async boot(preferred?: string): Promise<boolean> {
    if (this.state !== 'ready') {
      this.state = 'loading';
      this.changed();
    }
    projectStore.start();
    try {
      for (const p of (await listProjects('board')).projects) projectStore.upsert(summaryOf(p));
      const list = this.boards();
      const want = preferred ?? read(ACTIVE_KEY) ?? '';
      const pick = list.find((p) => p.id === want) ?? list[0];
      if (!pick) return await this.makeBoard(true);
      if (this.id === pick.id && this.state === 'ready') return true;
      return await this.install(pick.id, preferred !== undefined);
    } catch (err) {
      this.state = 'failed';
      this.error = reason(err, t('The board could not be opened.'));
      this.changed();
      return false;
    }
  }

  private async canLeave(): Promise<boolean> {
    if ((await this.flush()) || !this.store.dirty) return true;
    return confirmAction('Leave without saving?', t('The last changes to this board could not be saved. Going on drops them.'), 'Leave without saving', true);
  }

  private async install(id: string, mark: boolean): Promise<boolean> {
    if (this.id !== null && this.id !== id && !(await this.canLeave())) return false;
    let project;
    try {
      project = await getProject<unknown>(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) projectStore.remove(id);
      toast(reason(err, t('The board could not be opened.')), 'error', { key: 'board-open-failed' });
      if (this.state !== 'ready') {
        this.state = 'failed';
        this.error = reason(err, t('The board could not be opened.'));
        this.changed();
      }
      return false;
    }
    if (project.kind !== 'board') {
      toast(t('That project is not a board.'), 'error', { key: 'board-open-failed' });
      return false;
    }
    window.clearTimeout(this.timer);
    const issues = this.store.load(project.doc);
    this.id = project.id;
    this.name = project.name || t(DEFAULT_NAME);
    this.lastCover = project.coverId;
    this.state = 'ready';
    this.error = '';
    write(ACTIVE_KEY, project.id);
    if (mark) void patchProject(project.id, { opened: true }).catch(() => undefined);
    this.changed();
    this.emitter.emit('loaded');
    if (issues.length) {
      toast(tn(issues.length, '{n} part of this board could not be read and was repaired.', '{n} parts of this board could not be read and were repaired.'), 'warning', { key: 'board-repaired' });
    }
    return true;
  }

  async switchTo(id: string): Promise<boolean> {
    if (id === this.id && this.state === 'ready') return true;
    return this.track(() => this.install(id, false));
  }

  async create(): Promise<boolean> {
    return this.track(() => this.makeBoard(false));
  }

  private async makeBoard(initial: boolean): Promise<boolean> {
    try {
      if (!initial && !(await this.canLeave())) return false;
      const doc = serializeBoard(blankBoard(rememberedView(), rememberedDensity())) as unknown as ProjectDoc;
      const project = await createProject({ kind: 'board', name: t(DEFAULT_NAME), doc });
      projectStore.upsert(summaryOf(project));
      window.clearTimeout(this.timer);
      this.store.load(project.doc);
      this.id = project.id;
      this.name = project.name || t(DEFAULT_NAME);
      this.lastCover = null;
      this.state = 'ready';
      this.error = '';
      write(ACTIVE_KEY, project.id);
      this.changed();
      this.emitter.emit('loaded');
      return true;
    } catch (err) {
      const text = reason(err, t('A board could not be created.'));
      if (initial) {
        this.state = 'failed';
        this.error = text;
        this.changed();
      } else {
        toast(text, 'error', { key: 'board-create-failed' });
      }
      return false;
    }
  }

  async rename(next: string): Promise<boolean> {
    const id = this.id;
    const name = next.trim().slice(0, NAME_MAX);
    if (!id || !name || name === this.name) return false;
    const before = this.name;
    this.name = name;
    this.changed();
    try {
      const p = await patchProject(id, { name });
      projectStore.upsert(summaryOf(p));
      return true;
    } catch (err) {
      if (this.id === id) this.name = before;
      this.changed();
      toast(reason(err, t('The board could not be renamed.')), 'error', { key: 'board-rename-failed' });
      return false;
    }
  }

  async remove(id: string): Promise<boolean> {
    const target = this.boards().find((p) => p.id === id);
    if (!target) return false;
    const text = t('Delete "{name}"? Its cards and canvas go with it. Pictures stay in the library.').replace('{name}', () => target.name);
    if (!(await confirmAction('Delete board', text, 'Delete', true))) return false;
    return this.track(async () => {
      try {
        if (id === this.id) {
          window.clearTimeout(this.timer);
          this.store.markSaved(this.store.rev);
        }
        await deleteProject(id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) {
          toast(reason(err, t('The board could not be deleted.')), 'error', { key: 'board-delete-failed' });
          return false;
        }
      }
      projectStore.remove(id);
      if (id !== this.id) {
        this.changed();
        return true;
      }
      const rest = this.boards();
      this.id = null;
      return rest.length ? this.install(rest[0].id, false) : this.makeBoard(true);
    });
  }

  private watchList(): void {
    if (this.state === 'ready') this.changed();
    if (this.state !== 'ready' || this.busyCount > 0 || !this.id || projectStore.state !== 'ready') return;
    if (this.boards().some((p) => p.id === this.id)) {
      const mine = projectStore.get(this.id);
      if (mine && mine.name !== this.name) {
        this.name = mine.name;
        this.changed();
      }
      return;
    }
    void this.track(async () => {
      const rest = this.boards();
      this.id = null;
      window.clearTimeout(this.timer);
      this.store.markSaved(this.store.rev);
      toast(t('This board was deleted elsewhere.'), 'info', { key: 'board-gone' });
      return rest.length ? this.install(rest[0].id, false) : this.makeBoard(true);
    });
  }

  private arm(ms: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), ms);
  }

  flush(): Promise<boolean> {
    window.clearTimeout(this.timer);
    const run = this.chain.then(() => this.write());
    this.chain = run.catch(() => false);
    return run;
  }

  get pending(): boolean {
    return this.store.dirty;
  }

  private async write(): Promise<boolean> {
    const id = this.id;
    if (!id || !this.store.dirty) return true;
    const rev = this.store.rev;
    const doc = serializeBoard(this.store.doc);
    try {
      const saved = await saveProject(id, { name: this.name, doc: doc as unknown as ProjectDoc });
      this.store.markSaved(rev);
      if (this.store.dirty) this.arm(SAVE_MS);
      projectStore.upsert(summaryOf(saved));
      void this.cover(id, doc);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        if (this.id === id) this.store.markSaved(this.store.rev);
        projectStore.remove(id);
        return false;
      }
      toast(reason(err, t('The board could not be saved. It will try again.')), 'warning', { key: 'board-save-failed' });
      if (this.id === id) this.arm(RETRY_MS);
      return false;
    }
  }

  private async cover(id: string, doc: { items: Array<{ kind: string; asset: { $media: string } | null }> }): Promise<void> {
    const first = doc.items.find((i) => i.kind === 'image' && i.asset)?.asset?.$media ?? null;
    if (first === this.lastCover || !first || this.id !== id) return;
    this.lastCover = first;
    try {
      projectStore.upsert(summaryOf(await patchProject(id, { coverId: first })));
    } catch {
      this.lastCover = null;
    }
  }
}
