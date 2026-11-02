import { Emitter } from '../../engine/emitter';
import { blankEdit } from '../../engine/edit/doc';
import { EditStore } from '../../engine/edit/store';
import type { EditDoc } from '../../engine/edit/types';
import { studios } from '../../engine/studios';
import { ApiError, getSettings } from '../../io/api';
import {
  createProject,
  exportProject,
  getProject,
  patchProject,
  putProjectCover,
  saveProject,
  type Project,
  type ProjectDoc,
  type ProjectSummary,
} from '../../io/api-projects';
import { confirmAction } from '../dialogs';
import { t } from '../i18n';
import { inDesktop } from '../prefs';
import { projectStore } from '../projects/store';
import { pickSavePath } from '../save-media';
import { toast } from '../toasts';
import { askUnsaved, type UnsavedReason } from './unsaved';

export const DEFAULT_NAME = 'Untitled edit';
const KIND = 'edit' as const;
const NAME_MAX = 120;
const AUTOSAVE_MS = 800;
const COVER_DELAY_MS = 3000;
const COVER_EDGE = 512;

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);
const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'edit';

export interface FilesHost {
  store(): EditStore;
  install(doc: EditDoc): void | Promise<void>;
  cover(): Promise<Blob | null>;
  locked(): boolean;
}

function sameContent(a: EditDoc | null, b: EditDoc): boolean {
  return !!a && a.scenes === b.scenes && a.fps === b.fps && a.canvas === b.canvas && a.background === b.background && a.guides === b.guides && a.currentScene === b.currentScene;
}

async function scaled(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const k = Math.min(1, COVER_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * k));
    const h = Math.max(1, Math.round(bitmap.height * k));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await canvas.convertToBlob({ type: 'image/png' });
  } finally {
    bitmap.close();
  }
}

export class EditFiles {
  id: string | null = null;
  name = t(DEFAULT_NAME);
  unreadable: string | null = null;

  private saved: EditDoc | null = null;
  private pending = 0;
  private timer = 0;
  private coverTimer = 0;
  private running: Promise<boolean> | null = null;
  private queued = false;
  private release: Array<() => void> = [];
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly host: FilesHost) {
    window.addEventListener('beforeunload', (e) => {
      if (!this.dirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  get busy(): boolean {
    return this.pending > 0;
  }

  get dirty(): boolean {
    return this.unreadable === null && !sameContent(this.saved, this.host.store().doc);
  }

  private get viewDirty(): boolean {
    return this.saved !== null && this.saved.view !== this.host.store().doc.view;
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  private changed(): void {
    this.emitter.emit('change');
  }

  watch(store: EditStore): void {
    for (const off of this.release) off();
    const touch = (): void => this.touch();
    this.release = [store.on('change', touch), store.on('history', touch), store.on('view', () => this.changed())];
  }

  adopt(doc: EditDoc): void {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.coverTimer);
    this.queued = false;
    this.saved = doc;
    this.changed();
  }

  private touch(): void {
    this.changed();
    if (this.unreadable !== null || !this.dirty) return;
    this.schedule();
  }

  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), AUTOSAVE_MS);
  }

  private run(): Promise<boolean> {
    if (this.host.store().gestureActive) {
      this.schedule();
      return Promise.resolve(false);
    }
    if (this.running) {
      this.queued = true;
      return this.running;
    }
    const work = this.write(this.name, this.id === null).finally(() => {
      this.running = null;
      if (this.queued) {
        this.queued = false;
        if (this.dirty) this.schedule();
      }
    });
    this.running = work;
    return work;
  }

  async flush(): Promise<boolean> {
    window.clearTimeout(this.timer);
    if (this.unreadable !== null) return true;
    if (this.running) await this.running.catch(() => false);
    if (!this.dirty && !this.viewDirty) return true;
    if (this.host.locked()) return false;
    return this.run();
  }

  async settle(why: UnsavedReason): Promise<boolean> {
    if (this.unreadable !== null) return true;
    if (await this.flush()) return true;
    if (!this.dirty) return true;
    const answer = await askUnsaved(this.name, why);
    if (answer === 'cancel') return false;
    if (answer === 'discard') return true;
    return (await this.flush()) || !this.dirty;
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

  private async write(name: string, fresh: boolean): Promise<boolean> {
    const store = this.host.store();
    const doc = store.toJSON();
    const body = doc as unknown as ProjectDoc;
    return this.track(async () => {
      let project: Project | null = null;
      try {
        if (!fresh && this.id !== null) {
          try {
            project = await saveProject(this.id, { name, doc: body });
          } catch (err) {
            if (!(err instanceof ApiError) || err.status !== 404) throw err;
            toast(t('This edit was removed from the project list, so it was saved again.'), 'warning', { key: 'edit-resaved' });
          }
        }
        project ??= await createProject({ kind: KIND, name, doc: body });
      } catch (err) {
        toast(reason(err, t('The edit could not be saved.')), 'error', {
          key: 'edit-save-failed',
          actions: [{ label: t('Try again'), run: () => void this.flush() }],
        });
        return false;
      }
      this.id = project.id;
      this.name = project.name || name;
      this.saved = doc;
      projectStore.upsert(project);
      this.changed();
      this.coverSoon(project.id);
      return true;
    });
  }

  private coverSoon(id: string): void {
    window.clearTimeout(this.coverTimer);
    this.coverTimer = window.setTimeout(() => void this.refreshCover(id), COVER_DELAY_MS);
  }

  async refreshCover(id: string | null = this.id): Promise<void> {
    if (!id || this.host.locked()) return;
    try {
      const shot = await this.host.cover();
      if (!shot) return;
      const updated = await putProjectCover(id, await scaled(shot));
      projectStore.upsert(updated);
    } catch (err) {
      console.error('[edit] cover', err);
    }
  }

  async newEdit(): Promise<boolean> {
    if (this.host.locked() || !(await this.settle('new'))) return false;
    this.unreadable = null;
    this.id = null;
    this.name = t(DEFAULT_NAME);
    await this.host.install(blankEdit());
    return true;
  }

  async openId(id: string): Promise<boolean> {
    if (this.host.locked()) return false;
    if (id === this.id && this.unreadable === null) return true;
    if (!(await this.settle('open'))) return false;
    return this.track(() => this.load(id));
  }

  private async load(id: string): Promise<boolean> {
    let project: Project<unknown>;
    try {
      project = await getProject<unknown>(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) projectStore.remove(id);
      toast(reason(err, t('The edit could not be opened.')), 'error', { key: 'edit-open-failed' });
      return false;
    }
    if (project.kind !== KIND) {
      toast(t('That project is not an edit.'), 'error', { key: 'edit-open-failed' });
      return false;
    }
    await this.install(project);
    void patchProject(project.id, { opened: true }).catch(() => undefined);
    return true;
  }

  prime(project: Project<unknown>): EditDoc {
    window.clearTimeout(this.timer);
    this.id = project.id;
    this.name = project.name || t(DEFAULT_NAME);
    const loaded = EditStore.load(project.doc);
    if ('unreadable' in loaded) {
      this.unreadable = loaded.unreadable;
      return blankEdit();
    }
    this.unreadable = null;
    return loaded.doc;
  }

  private async install(project: Project<unknown>): Promise<void> {
    await this.host.install(this.prime(project));
    this.changed();
  }

  async revert(): Promise<boolean> {
    const id = this.id;
    if (!id || this.host.locked() || this.busy) return false;
    const text = t('Discard the changes made since the last save and reload "{name}"?').replace('{name}', () => this.name);
    if (!(await confirmAction('Revert to saved', text, 'Revert', true, 'Keep editing'))) return false;
    window.clearTimeout(this.timer);
    return this.track(async () => {
      try {
        await this.install(await getProject<unknown>(id));
        return true;
      } catch (err) {
        toast(reason(err, t('The saved edit could not be loaded.')), 'error', { key: 'edit-revert-failed' });
        return false;
      }
    });
  }

  async exportFile(): Promise<boolean> {
    if (this.host.locked() || this.unreadable !== null) return false;
    if (!(await this.flush())) return false;
    const id = this.id;
    if (id === null) return false;
    return this.track(async () => {
      try {
        let path: string | null = null;
        const settings = await getSettings().catch(() => null);
        if (settings?.askLocation === true && inDesktop()) {
          path = await pickSavePath(t('Export edit'), `${fileSafe(this.name)}.fcrft`);
          if (!path) return false;
        }
        const written = await exportProject(id, path, path !== null);
        toast(t('Exported to {path}').replace('{path}', () => written.path), 'success', { key: 'edit-export-file' });
        return true;
      } catch (err) {
        toast(reason(err, t('The edit could not be exported.')), 'error', { key: 'edit-export-file' });
        return false;
      }
    });
  }

  async rename(raw: string): Promise<boolean> {
    const next = raw.trim().slice(0, NAME_MAX);
    if (!next) return false;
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
      toast(reason(err, t('The edit could not be renamed.')), 'error', { key: 'edit-rename' });
      return false;
    }
  }
}

export async function openEditProject(files: EditFiles, project: ProjectSummary): Promise<void> {
  studios.activate('edit');
  await files.openId(project.id);
}
