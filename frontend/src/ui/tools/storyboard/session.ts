import { Emitter } from '../../../engine/emitter';
import { ApiError } from '../../../io/api';
import { createProject, exportProject, getProject, listProjects, patchProject, saveProject, type ProjectSummary } from '../../../io/api-projects';
import { confirmAction } from '../../dialogs';
import { bridge } from '../../android';
import { androidProject } from '../../android-save';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { coverOf, parseDoc, toDoc } from './model';
import type { Store } from './store';

export type SaveState = 'new' | 'saved' | 'dirty' | 'saving' | 'error';

export const DEFAULT_NAME = 'Untitled storyboard';
export const LAST_KEY = 'formcraft.storyboard.last';

const SAVE_DELAY_MS = 1000;
const SAVE_MAX_WAIT_MS = 5000;
const RETRY_MS = 5000;
const KIND = 'storyboard';

export function readLast(): string | null {
  try {
    return localStorage.getItem(LAST_KEY) || null;
  } catch {
    return null;
  }
}

function writeLast(id: string | null): void {
  try {
    if (id) localStorage.setItem(LAST_KEY, id);
    else localStorage.removeItem(LAST_KEY);
  } catch {
    return;
  }
}

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);

export class Session {
  id: string | null = null;
  name = DEFAULT_NAME;
  guard: (() => Promise<void>) | null = null;

  private current: SaveState = 'new';
  private savedVersion = 0;
  private timer = 0;
  private firstDirty = 0;
  private busy: Promise<void> | null = null;
  private renamed = false;
  private cover: string | null = null;
  private warned = false;
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly store: Store) {
    store.on('dirty', () => this.touch());
  }

  get state(): SaveState {
    return this.current;
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  recent(): Promise<{ projects: ProjectSummary[] }> {
    return listProjects(KIND);
  }

  rename(name: string): void {
    const next = name.trim().slice(0, 120);
    if (!next || next === this.name) return;
    this.name = next;
    this.renamed = true;
    this.touch(0);
    this.emitter.emit('change');
  }

  private async canLeave(): Promise<boolean> {
    if (await this.settle()) return true;
    return confirmAction('Leave without saving?', t('The last changes to this storyboard could not be saved. Going on drops them.'), 'Leave without saving', true);
  }

  async load(id: string): Promise<void> {
    if (!(await this.canLeave())) return;
    const project = await getProject<unknown>(id);
    if (project.kind !== KIND) throw new ApiError(400, 'wrong_kind', t('That project is not a storyboard.'));
    const parsed = parseDoc(project.doc);
    this.id = project.id;
    this.name = project.name || DEFAULT_NAME;
    this.cover = project.coverId;
    this.renamed = false;
    this.warned = false;
    this.firstDirty = 0;
    window.clearTimeout(this.timer);
    this.store.load(parsed.shots, parsed.selected);
    this.savedVersion = 0;
    this.set('saved');
    writeLast(project.id);
    void patchProject(project.id, { opened: true }).catch(() => undefined);
  }

  async startNew(): Promise<void> {
    if (!(await this.canLeave())) return;
    this.id = null;
    this.name = DEFAULT_NAME;
    this.cover = null;
    this.renamed = false;
    this.warned = false;
    this.firstDirty = 0;
    window.clearTimeout(this.timer);
    writeLast(null);
    this.store.load([], null);
    this.savedVersion = 0;
    this.set('new');
  }

  async settle(): Promise<boolean> {
    if (this.guard) await this.guard();
    window.clearTimeout(this.timer);
    if (this.current === 'dirty' || this.current === 'error' || this.busy) await this.save();
    return this.current !== 'error';
  }

  async exportTo(path: string | null): Promise<string> {
    await this.settle();
    if (this.id === null) await this.save(true);
    if (this.id === null) throw new ApiError(0, 'not_saved', t('The storyboard could not be saved first.'));
    if (bridge()) return androidProject(this.id, this.name || DEFAULT_NAME);
    const res = await exportProject(this.id, path, path !== null);
    return res.path;
  }

  save(force = false): Promise<void> {
    window.clearTimeout(this.timer);
    if (!this.busy) {
      this.busy = this.run(force).finally(() => {
        this.busy = null;
      });
    }
    return this.busy;
  }

  private touch(wait = SAVE_DELAY_MS): void {
    if (this.id === null && !this.store.shots.length && !this.renamed) {
      this.set('new');
      return;
    }
    const now = performance.now();
    if (!this.firstDirty) this.firstDirty = now;
    window.clearTimeout(this.timer);
    const left = Math.max(0, this.firstDirty + SAVE_MAX_WAIT_MS - now);
    this.timer = window.setTimeout(() => void this.save(), Math.min(wait, left));
    this.set('dirty');
  }

  private async run(force: boolean): Promise<void> {
    for (let pass = 0; pass < 12; pass++) {
      const version = this.store.version;
      const name = this.name;
      if (this.id === null && !force && !this.store.shots.length && !this.renamed) {
        this.set('new');
        return;
      }
      if (this.id !== null && !force && !this.renamed && version === this.savedVersion) {
        this.set('saved');
        return;
      }
      const doc = toDoc(this.store.shots, this.store.selectedId);
      this.set('saving');
      try {
        if (this.id !== null) {
          try {
            await saveProject(this.id, { name, doc });
          } catch (err) {
            if (!(err instanceof ApiError) || err.status !== 404) throw err;
            this.id = null;
            toast(t('This storyboard was removed from the project list, so it was saved again.'), 'warning', { key: 'sb-resaved' });
          }
        }
        if (this.id === null) {
          const made = await createProject({ kind: KIND, name, doc });
          this.id = made.id;
          this.cover = null;
          writeLast(made.id);
        }
      } catch (err) {
        this.set('error');
        this.fail(err);
        return;
      }
      this.savedVersion = version;
      this.warned = false;
      if (this.name === name) this.renamed = false;
      this.syncCover();
      if (this.store.version === this.savedVersion && this.name === name) {
        this.firstDirty = 0;
        this.set('saved');
        return;
      }
    }
    this.touch();
  }

  private syncCover(): void {
    const next = coverOf(this.store.shots);
    if (!this.id || !next || next === this.cover) return;
    const before = this.cover;
    this.cover = next;
    void patchProject(this.id, { coverId: next }).catch(() => {
      if (this.cover === next) this.cover = before;
    });
  }

  private fail(err: unknown): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), RETRY_MS);
    if (this.warned) return;
    this.warned = true;
    toast(reason(err, t('The storyboard could not be saved.')), 'error', {
      key: 'sb-save-failed',
      actions: [{ label: t('Try again'), run: () => void this.save() }],
    });
  }

  private set(next: SaveState): void {
    if (next === this.current) {
      this.emitter.emit('change');
      return;
    }
    this.current = next;
    this.emitter.emit('change');
  }
}
