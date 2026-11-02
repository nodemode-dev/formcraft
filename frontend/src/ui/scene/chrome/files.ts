import { Emitter } from '../../../engine/emitter';
import { contentSignature } from '../../../engine/scene/doc';
import { studios } from '../../../engine/studios';
import { ApiError, getSettings } from '../../../io/api';
import {
  createProject,
  exportProject,
  getProject,
  listProjects,
  patchProject,
  saveProject,
  type Project,
  type ProjectDoc,
  type ProjectSummary,
} from '../../../io/api-projects';
import { confirmAction, promptName } from '../../dialogs';
import { t, tn } from '../../i18n';
import { inDesktop } from '../../prefs';
import { projectStore } from '../../projects/store';
import { pickSavePath } from '../../save-media';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { packNote } from '../pack';
import { restoreShots, shotIds } from '../shot';
import { uploadCover } from './cover';
import { pickScene } from './picker';
import { askUnsaved, type UnsavedReason } from './unsaved';

export const DEFAULT_NAME = 'Untitled scene';
const KIND = 'scene' as const;
const NAME_MAX = 120;
const COPY_TRIES = 9999;

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);
const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'scene';

export function copyName(name: string, taken: ReadonlySet<string>): string {
  const match = /^(.*?)(?: \((\d+)\))?$/.exec(name.trim());
  const base = ((match?.[1] ?? name).trim() || t(DEFAULT_NAME)).slice(0, NAME_MAX - 8);
  let n = match?.[2] ? Number(match[2]) + 1 : 1;
  while (taken.has(`${base} (${n})`) && n < COPY_TRIES) n++;
  return `${base} (${n})`;
}

export class SceneFiles {
  id: string | null = null;
  name = t(DEFAULT_NAME);

  private pending = 0;
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly ctx: SceneContext) {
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
    if (!this.ctx.editor.busy && !this.busy) return false;
    toast(t('Wait for the current job to finish first.'), 'warning', { key: 'scene-file-busy' });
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

  private leaveRecord(): void {
    if (this.ctx.editor.mode === 'record') this.ctx.editor.setMode('build');
  }

  async settle(why: UnsavedReason): Promise<boolean> {
    if (!this.ctx.store.dirty) return true;
    const answer = await askUnsaved(this.name, why);
    if (answer === 'cancel') return false;
    if (answer === 'discard') return true;
    return (await this.save()) && !this.ctx.store.dirty;
  }

  async newScene(): Promise<boolean> {
    if (this.blocked() || !(await this.settle('new'))) return false;
    this.leaveRecord();
    this.ctx.store.reset();
    this.id = null;
    this.name = t(DEFAULT_NAME);
    this.changed();
    return true;
  }

  async openScene(): Promise<boolean> {
    if (this.blocked()) return false;
    const id = await pickScene();
    return id ? this.openId(id, true) : false;
  }

  async openId(id: string, mark = false): Promise<boolean> {
    if (this.blocked()) return false;
    if (id === this.id) return true;
    if (!(await this.settle('open'))) return false;
    return this.opening(() => this.track(() => this.load(id, mark)));
  }

  private async opening(work: () => Promise<boolean>): Promise<boolean> {
    const bus = this.ctx.slots.overlay;
    const tell = (on: boolean): void => {
      bus.dispatchEvent(new CustomEvent('fc-sc-opening', { bubbles: true, detail: on }));
    };
    tell(true);
    try {
      const ok = await work();
      if (ok) await this.ctx.view.settled();
      return ok;
    } finally {
      tell(false);
    }
  }

  private async load(id: string, mark: boolean): Promise<boolean> {
    let project: Project<unknown>;
    try {
      project = await getProject<unknown>(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) projectStore.remove(id);
      toast(reason(err, t('The scene could not be opened.')), 'error', { key: 'scene-open-failed' });
      return false;
    }
    if (project.kind !== KIND) {
      toast(t('That project is not a scene.'), 'error', { key: 'scene-open-failed' });
      return false;
    }
    await this.install(project);
    if (mark) void patchProject(project.id, { opened: true }).catch(() => undefined);
    return true;
  }

  private async install(project: Project<unknown>): Promise<void> {
    this.leaveRecord();
    const issues = this.ctx.store.load(project.doc);
    this.id = project.id;
    this.name = project.name || t(DEFAULT_NAME);
    this.changed();
    if (issues.length) {
      const text = tn(issues.length, '{n} part of this scene could not be read and was repaired.', '{n} parts of this scene could not be read and were repaired.');
      toast(text, 'warning', { key: 'scene-repaired' });
    }
    const doc = project.doc;
    await restoreShots(this.ctx, doc && typeof doc === 'object' ? (doc as { shots?: unknown }).shots : null);
  }

  async revert(): Promise<boolean> {
    const id = this.id;
    if (!id || !this.ctx.store.dirty || this.blocked()) return false;
    const text = t('Discard the changes made since the last save and reload "{name}"?').replace('{name}', () => this.name);
    if (!(await confirmAction('Revert to saved', text, 'Revert', true, 'Keep editing'))) return false;
    return this.opening(() =>
      this.track(async () => {
        try {
          await this.install(await getProject<unknown>(id));
          return true;
        } catch (err) {
          toast(reason(err, t('The saved scene could not be loaded.')), 'error', { key: 'scene-revert-failed' });
          return false;
        }
      }),
    );
  }

  async save(): Promise<boolean> {
    if (this.blocked()) return false;
    if (this.id !== null) return this.write(this.name, false);
    const name = await promptName(t('Name your scene'), this.name, t('Save'));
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
    const doc = { ...store.snapshot(), shots: shotIds(this.ctx) } as unknown as ProjectDoc;
    const signature = contentSignature(store.doc);
    return this.track(async () => {
      let project: Project | null = null;
      try {
        if (!fresh && this.id !== null) {
          try {
            project = await saveProject(this.id, { name, doc });
          } catch (err) {
            if (!(err instanceof ApiError) || err.status !== 404) throw err;
            toast(t('This scene was removed from the project list, so it was saved again.'), 'warning', { key: 'scene-resaved' });
          }
        }
        project ??= await createProject({ kind: KIND, name, doc });
      } catch (err) {
        toast(reason(err, t('The scene could not be saved.')), 'error', {
          key: 'scene-save-failed',
          actions: [{ label: t('Try again'), run: () => void this.save() }],
        });
        return false;
      }
      this.id = project.id;
      this.name = project.name || name;
      if (contentSignature(store.doc) === signature) store.markSaved();
      projectStore.upsert(project);
      this.changed();
      toast(t('Saved "{name}".').replace('{name}', () => this.name), 'success', { key: 'scene-saved' });
      void this.refreshCover(project.id);
      return true;
    });
  }

  private async refreshCover(id: string): Promise<void> {
    const updated = await uploadCover(this.ctx, id);
    if (updated) projectStore.upsert(updated);
    else toast(t('The scene was saved, but its cover picture could not be updated.'), 'warning', { key: 'scene-cover-failed' });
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
          path = await pickSavePath(t('Export scene'), `${fileSafe(this.name)}.fcrft`);
          if (!path) return false;
        }
        const written = await exportProject(id, path, path !== null);
        toast(t('Exported to {path}').replace('{path}', () => written.path), 'success', { key: 'scene-export' });
        const note = packNote(this.ctx);
        if (note) toast(note, 'info', { key: 'scene-export-pack', ms: 9000 });
        return true;
      } catch (err) {
        toast(reason(err, t('The scene could not be exported.')), 'error', { key: 'scene-export' });
        return false;
      }
    });
  }

  async rename(raw: string): Promise<boolean> {
    const next = raw.trim().slice(0, NAME_MAX);
    if (!next) {
      toast(t('A scene needs a name.'), 'error', { key: 'scene-rename' });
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
      toast(reason(err, t('The scene could not be renamed.')), 'error', { key: 'scene-rename' });
      return false;
    }
  }
}

const made = new WeakMap<object, SceneFiles>();

export function filesFor(ctx: SceneContext): SceneFiles {
  let files = made.get(ctx.store);
  if (!files) {
    files = new SceneFiles(ctx);
    made.set(ctx.store, files);
  }
  return files;
}

export async function openSceneProject(ctx: SceneContext, project: ProjectSummary): Promise<void> {
  studios.activate('scene');
  await filesFor(ctx).openId(project.id);
}

export function askAboutUnsaved(ctx: SceneContext, why: UnsavedReason): Promise<boolean> {
  return filesFor(ctx).settle(why);
}
