import { Emitter } from '../../../engine/emitter';
import { contentSignature, blankCanvas } from '../../../engine/canvas/doc';
import { studios } from '../../../engine/studios';
import { ApiError, getSettings, type Media } from '../../../io/api';
import {
  createProject,
  exportProject,
  getProject,
  listProjects,
  patchProject,
  putProjectCover,
  saveProject,
  type Project,
  type ProjectDoc,
  type ProjectSummary,
} from '../../../io/api-projects';
import { confirmAction, promptName } from '../../dialogs';
import { t } from '../../i18n';
import { inDesktop } from '../../prefs';
import { projectStore } from '../../projects/store';
import { pickSavePath } from '../../save-media';
import { setBaseMedia } from '../base/base-image';
import { downscale } from '../base/util';
import type { CanvasContext } from '../context';
import { pickCanvas } from './picker';
import { askUnsaved, type UnsavedReason } from './unsaved';

export const DEFAULT_NAME = 'Untitled canvas';
const KIND = 'canvas' as const;
const NAME_MAX = 120;
const COPY_TRIES = 9999;
const COVER_EDGE = 512;

const reasonOf = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);
const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'canvas';

export function copyName(name: string, taken: ReadonlySet<string>): string {
  const match = /^(.*?)(?: \((\d+)\))?$/.exec(name.trim());
  const base = ((match?.[1] ?? name).trim() || t(DEFAULT_NAME)).slice(0, NAME_MAX - 8);
  let n = match?.[2] ? Number(match[2]) + 1 : 1;
  while (taken.has(`${base} (${n})`) && n < COPY_TRIES) n++;
  return `${base} (${n})`;
}

export class CanvasFiles {
  id: string | null = null;
  name = t(DEFAULT_NAME);

  private pending = 0;
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly ctx: CanvasContext) {
    window.addEventListener('beforeunload', (e) => {
      if (!this.ctx.store.dirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  get busy(): boolean {
    return this.pending > 0;
  }

  get revertible(): boolean {
    return this.id !== null && this.ctx.store.dirty && !this.busy;
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  private changed(): void {
    this.emitter.emit('change');
  }

  private blocked(): boolean {
    if (!this.busy) return false;
    this.ctx.toast(t('Wait for the current save or open to finish first.'), 'warning', { key: 'canvas-file-busy' });
    return true;
  }

  private async track<T>(work: () => Promise<T>): Promise<T> {
    this.pending++;
    this.changed();
    try {
      return await work();
    } finally {
      this.pending--;
      this.changed();
    }
  }

  async settle(why: UnsavedReason): Promise<boolean> {
    if (!this.ctx.store.dirty) return true;
    const answer = await askUnsaved(this.name, why);
    if (answer === 'cancel') return false;
    if (answer === 'discard') return true;
    return (await this.save()) && !this.ctx.store.dirty;
  }

  private fresh(): void {
    this.ctx.store.load(blankCanvas());
    this.id = null;
    this.name = t(DEFAULT_NAME);
    this.changed();
  }

  async newCanvas(): Promise<boolean> {
    if (this.blocked() || !(await this.settle('new'))) return false;
    this.fresh();
    return true;
  }

  async startFrom(media: Media): Promise<boolean> {
    if (this.blocked() || !(await this.settle('edit'))) return false;
    this.fresh();
    return setBaseMedia(this.ctx, media.id);
  }

  async openCanvas(): Promise<boolean> {
    if (this.blocked()) return false;
    const id = await pickCanvas();
    return id ? this.openId(id, true) : false;
  }

  async openId(id: string, mark = false): Promise<boolean> {
    if (this.blocked()) return false;
    if (id === this.id && !this.ctx.store.dirty) return true;
    if (!(await this.settle('open'))) return false;
    return this.track(() => this.load(id, mark));
  }

  private async load(id: string, mark: boolean): Promise<boolean> {
    let project: Project<unknown>;
    try {
      project = await getProject<unknown>(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) projectStore.remove(id);
      this.ctx.toast(reasonOf(err, t('The canvas could not be opened.')), 'error', { key: 'canvas-open-failed' });
      return false;
    }
    if (project.kind !== KIND) {
      this.ctx.toast(t('That project is not a canvas.'), 'error', { key: 'canvas-open-failed' });
      return false;
    }
    this.install(project);
    if (mark) void patchProject(project.id, { opened: true }).catch(() => undefined);
    return true;
  }

  private install(project: Project<unknown>): void {
    this.ctx.store.load(project.doc);
    this.id = project.id;
    this.name = project.name || t(DEFAULT_NAME);
    this.changed();
  }

  async revert(): Promise<boolean> {
    const id = this.id;
    if (!id || !this.ctx.store.dirty || this.blocked()) return false;
    const text = t('Discard the changes made since the last save and reload "{name}"?').replace('{name}', () => this.name);
    if (!(await confirmAction('Revert to saved', text, 'Revert', true, 'Keep editing'))) return false;
    return this.track(async () => {
      try {
        this.install(await getProject<unknown>(id));
        return true;
      } catch (err) {
        this.ctx.toast(reasonOf(err, t('The saved canvas could not be loaded.')), 'error', { key: 'canvas-revert-failed' });
        return false;
      }
    });
  }

  async save(): Promise<boolean> {
    if (this.blocked()) return false;
    if (this.id !== null) return this.write(this.name, false);
    const name = await promptName(t('Name your canvas'), this.name, t('Save'));
    return name ? this.write(name.slice(0, NAME_MAX), true) : false;
  }

  async saveCopy(): Promise<boolean> {
    if (this.blocked()) return false;
    const taken = new Set<string>();
    try {
      for (const p of (await listProjects(KIND)).projects) taken.add(p.name);
    } catch {
      taken.clear();
    }
    const name = await promptName(t('Save a copy'), copyName(this.name, taken), t('Save copy'));
    return name ? this.write(name.slice(0, NAME_MAX), true) : false;
  }

  private write(name: string, fresh: boolean): Promise<boolean> {
    const { store } = this.ctx;
    const doc = store.serialize() as unknown as ProjectDoc;
    const signature = contentSignature(store.doc);
    return this.track(async () => {
      let project: Project | null = null;
      try {
        if (!fresh && this.id !== null) {
          try {
            project = await saveProject(this.id, { name, doc });
          } catch (err) {
            if (!(err instanceof ApiError) || err.status !== 404) throw err;
            this.ctx.toast(t('This canvas was removed from the project list, so it was saved again.'), 'warning', { key: 'canvas-resaved' });
          }
        }
        project ??= await createProject({ kind: KIND, name, doc });
      } catch (err) {
        this.ctx.toast(reasonOf(err, t('The canvas could not be saved.')), 'error', {
          key: 'canvas-save-failed',
          actions: [{ label: t('Try again'), run: () => void this.save() }],
        });
        return false;
      }
      this.id = project.id;
      this.name = project.name || name;
      if (contentSignature(store.doc) === signature) store.markSaved();
      projectStore.upsert(project);
      this.changed();
      this.ctx.toast(t('Saved "{name}".').replace('{name}', () => this.name), 'success', { key: 'canvas-saved' });
      void this.refreshCover(project.id);
      return true;
    });
  }

  private async refreshCover(id: string): Promise<void> {
    if (!this.ctx.store.base) return;
    try {
      const baked = await this.ctx.bake();
      const small = await downscale(baked.composite, COVER_EDGE);
      projectStore.upsert(await putProjectCover(id, small));
    } catch (err) {
      console.error('[canvas] cover', err);
    }
  }

  async exportFile(): Promise<boolean> {
    if (this.blocked()) return false;
    if ((this.id === null || this.ctx.store.dirty) && !(await this.save())) return false;
    const id = this.id;
    if (id === null) return false;
    return this.track(async () => {
      try {
        let path: string | null = null;
        const settings = await getSettings().catch(() => null);
        if (settings?.askLocation === true && inDesktop()) {
          path = await pickSavePath(t('Export canvas'), `${fileSafe(this.name)}.fcrft`);
          if (!path) return false;
        }
        const written = await exportProject(id, path, path !== null);
        this.ctx.toast(t('Exported to {path}').replace('{path}', () => written.path), 'success', { key: 'canvas-export' });
        return true;
      } catch (err) {
        this.ctx.toast(reasonOf(err, t('The canvas could not be exported.')), 'error', { key: 'canvas-export' });
        return false;
      }
    });
  }

  async rename(raw: string): Promise<boolean> {
    const next = raw.trim().slice(0, NAME_MAX);
    if (!next) {
      this.ctx.toast(t('A canvas needs a name.'), 'error', { key: 'canvas-rename' });
      return false;
    }
    if (next === this.name) return true;
    if (this.id === null) {
      this.name = next;
      this.changed();
      return true;
    }
    try {
      const project = await patchProject(this.id, { name: next });
      this.name = project.name || next;
      projectStore.upsert(project);
      this.changed();
      return true;
    } catch (err) {
      this.ctx.toast(reasonOf(err, t('The canvas could not be renamed.')), 'error', { key: 'canvas-rename' });
      return false;
    }
  }
}

const made = new WeakMap<object, CanvasFiles>();

export function filesFor(ctx: CanvasContext): CanvasFiles {
  let files = made.get(ctx.store);
  if (!files) {
    files = new CanvasFiles(ctx);
    made.set(ctx.store, files);
  }
  return files;
}

export async function openCanvasProject(ctx: CanvasContext, project: ProjectSummary): Promise<void> {
  studios.activate('canvas');
  await filesFor(ctx).openId(project.id);
}

export function askAboutUnsaved(ctx: CanvasContext, why: UnsavedReason): Promise<boolean> {
  return filesFor(ctx).settle(why);
}

export function startFromMedia(ctx: CanvasContext, media: Media): Promise<boolean> {
  return filesFor(ctx).startFrom(media);
}
