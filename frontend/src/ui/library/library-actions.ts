import { confirmAndDelete } from '../delete-media';
import { ApiError, capabilities, getJob, type GenerateRequest, type Media, type MediaKind } from '../../io/api';
import { applyTags, changeFolderItems, createFolder, deleteFolder, patchMedia, updateFolder, type Folder, type FolderPatch } from '../../io/api-library';
import { makeVideo, recreate } from '../../engine/handoff';
import { jobs } from '../../engine/jobs';
import { isCreatePage, type CreatePageId } from '../../engine/prompt-store';
import { editInCanvas } from '../canvas/base/bridge';
import { confirmAction, promptName } from '../dialogs';
import { t, tn } from '../i18n';
import { openLightbox, type LightboxAction } from '../lightbox/lightbox';
import { inDesktop, invokeHost } from '../prefs';
import { joinPath, saveMedia } from '../save-media';
import { toast } from '../toasts';
import { pickFolder } from './folder-picker';
import { library } from './library-store';
import { openLibraryPicker } from './library-modal';
import { editTags } from './tag-editor';

export interface ActionView {
  folderId(): string | null;
  lookup(ids: readonly string[]): Media[];
  items(): readonly Media[];
  patch(next: Media[]): void;
  drop(ids: string[]): void;
  scrub(folderId: string): void;
  reload(): void;
  gone(folderId: string): void;
}

interface Change { media: Media; before: string[]; after: string[] }
interface Step { folder: string; add: string[]; remove: string[] }

const PARALLEL = 6;
const ECHO_MS = 2500;
const PAGE_OF: Partial<Record<MediaKind, CreatePageId>> = { image: 'image', video: 'video', audio: 'audio', model: 'object', splat: 'world' };
const MIME_EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/flac': 'flac',
  'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf',
};

const uniq = (list: string[]): string[] => Array.from(new Set(list));
const reason = (err: unknown, fallback: string): string => (err instanceof ApiError ? err.message : t(fallback));

async function each<T>(list: readonly T[], run: (item: T) => Promise<unknown>): Promise<Array<{ item: T; error: unknown }>> {
  const failed: Array<{ item: T; error: unknown }> = [];
  for (let i = 0; i < list.length; i += PARALLEL) {
    const part = list.slice(i, i + PARALLEL);
    const done = await Promise.allSettled(part.map(run));
    done.forEach((r, k) => {
      if (r.status === 'rejected') failed.push({ item: part[k], error: r.reason });
    });
  }
  return failed;
}

function stepsOf(changes: readonly Change[]): Step[] {
  const by = new Map<string, Step>();
  const touch = (id: string): Step => {
    let s = by.get(id);
    if (!s) {
      s = { folder: id, add: [], remove: [] };
      by.set(id, s);
    }
    return s;
  };
  for (const c of changes) {
    for (const f of c.after) if (!c.before.includes(f)) touch(f).add.push(c.media.id);
    for (const f of c.before) if (!c.after.includes(f)) touch(f).remove.push(c.media.id);
  }
  return Array.from(by.values());
}

export class LibraryActions {
  private readonly echoes = new Map<string, number>();
  private lastMark = 0;

  constructor(private readonly view: ActionView) {}

  echo(id: string): boolean {
    const at = this.echoes.get(id);
    if (at === undefined) return false;
    if (performance.now() - at < ECHO_MS) return true;
    this.echoes.delete(id);
    return false;
  }

  recent(): boolean {
    return performance.now() - this.lastMark < ECHO_MS;
  }

  private mark(ids: readonly string[]): void {
    const now = performance.now();
    this.lastMark = now;
    for (const id of ids) this.echoes.set(id, now);
    if (this.echoes.size > 4000) for (const [id, at] of this.echoes) if (now - at >= ECHO_MS) this.echoes.delete(id);
  }

  open(m: Media): void {
    const list = this.view.items().slice();
    const at = list.findIndex((x) => x.id === m.id);
    const actions: LightboxAction[] = ['recreate', 'make-video', 'edit-image', 'download', 'delete'];
    if (inDesktop()) actions.splice(4, 0, 'reveal');
    openLightbox(at >= 0 ? list : [m, ...list], Math.max(0, at), {
      actions,
      onAction: (action, item) => {
        if (action === 'recreate') void this.again(item);
        else if (action === 'make-video') makeVideo(item.id);
        else if (action === 'edit-image') this.edit(item);
        else if (action === 'download') void saveMedia([item.id]);
        else if (action === 'reveal') void this.reveal(item);
        else if (action === 'delete') void this.remove([item.id]);
      },
    });
  }

  edit(m: Media): void {
    if (m.kind === 'image') void editInCanvas(m);
  }

  private async again(m: Media): Promise<void> {
    const page = PAGE_OF[m.kind];
    if (!page) return;
    const job = m.jobId ? (jobs.get(m.jobId) ?? (await getJob(m.jobId).catch(() => null))) : null;
    const raw = job?.payload.request;
    const request = raw && typeof raw === 'object' ? (raw as Partial<GenerateRequest>) : null;
    if (request && isCreatePage(request.page)) {
      const done = recreate(request, page);
      if (!done.modelFound) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'lib-model-gone' });
      return;
    }
    if (m.prompt) {
      recreate({ page, prompt: m.prompt }, page);
      return;
    }
    toast(t('This item has no saved prompt to recreate it from.'), 'error', { key: 'lib-no-prompt' });
  }

  async favorite(ids: readonly string[], on: boolean): Promise<void> {
    const list = this.view.lookup(ids).filter((m) => m.favorite !== on);
    if (!list.length) return;
    this.mark(list.map((m) => m.id));
    this.view.patch(list.map((m) => ({ ...m, favorite: on })));
    const failed = await each(list, (m) => patchMedia(m.id, { favorite: on }));
    if (!failed.length) return;
    this.view.patch(failed.map((f) => f.item));
    this.view.reload();
    toast(reason(failed[0].error, 'The favourite could not be saved.'), 'error', { key: 'lib-favorite' });
  }

  async hide(ids: readonly string[], on: boolean): Promise<void> {
    const list = this.view.lookup(ids).filter((m) => m.hidden !== on);
    if (!list.length) return;
    this.mark(list.map((m) => m.id));
    this.view.patch(list.map((m) => ({ ...m, hidden: on })));
    const failed = await each(list, (m) => patchMedia(m.id, { hidden: on }));
    library.refreshFolders(300);
    library.refreshTags(300);
    if (failed.length) {
      this.view.reload();
      toast(reason(failed[0].error, 'The change could not be saved.'), 'error', { key: 'lib-hide' });
      return;
    }
    const done = list.length - failed.length;
    const text = on ? tn(done, '{n} item hidden.', '{n} items hidden.') : tn(done, '{n} item shown again.', '{n} items shown again.');
    toast(text, 'success', { key: 'lib-hide', actions: [{ label: t('Undo'), run: () => void this.hide(list.map((m) => m.id), !on) }] });
  }

  async rename(m: Media): Promise<void> {
    const name = await promptName('Rename', m.name, 'Rename');
    if (!name || name === m.name) return;
    this.mark([m.id]);
    try {
      const next = await patchMedia(m.id, { name });
      this.view.patch([next]);
    } catch (err) {
      toast(reason(err, 'The file could not be renamed.'), 'error', { key: 'lib-rename' });
    }
  }

  async tags(ids: readonly string[]): Promise<void> {
    const list = this.view.lookup(ids);
    if (!list.length) return;
    const edit = await editTags(list);
    if (!edit) return;
    const low = (s: string): string => s.normalize('NFC').toLowerCase();
    const gone = new Set(edit.remove.map(low));
    const next = list.map((m) => {
      const kept = m.tags.filter((x) => !gone.has(low(x)));
      const have = new Set(kept.map(low));
      for (const name of edit.add) if (!have.has(low(name))) kept.push(name);
      return { ...m, tags: kept };
    });
    this.mark(list.map((m) => m.id));
    this.view.patch(next);
    try {
      await applyTags(list.map((m) => m.id), edit.add, edit.remove);
      library.refreshTags(0);
    } catch (err) {
      this.view.patch(list);
      this.view.reload();
      toast(reason(err, 'The tags could not be saved.'), 'error', { key: 'lib-tags' });
    }
  }

  async download(ids: readonly string[]): Promise<void> {
    await saveMedia(Array.from(ids));
  }

  async encode(m: Media): Promise<void> {
    if (m.kind !== 'video' && m.kind !== 'audio') return;
    const { sendToFormEncoder } = await import('../rendering');
    await sendToFormEncoder(m.id);
  }

  async reveal(m: Media): Promise<void> {
    if (!inDesktop()) return;
    try {
      const caps = await capabilities();
      const dir = joinPath(joinPath(caps.dataDir, 'library'), m.id.slice(0, 2));
      const dot = m.name.lastIndexOf('.');
      const guess = uniq([dot > 0 ? m.name.slice(dot + 1).toLowerCase() : '', MIME_EXT[m.mime] ?? ''].filter(Boolean));
      for (const ext of guess) {
        try {
          await invokeHost<void>('reveal_path', { path: joinPath(dir, `${m.id}.${ext}`) });
          return;
        } catch {
          continue;
        }
      }
      await invokeHost<void>('reveal_path', { path: dir });
    } catch (err) {
      toast(typeof err === 'string' ? err : t('The folder could not be shown.'), 'error', { key: 'lib-reveal' });
    }
  }

  async remove(ids: readonly string[]): Promise<void> {
    const done = await confirmAndDelete(Array.from(ids));
    if (!done.length) return;
    this.mark(done);
    this.view.drop(done);
    library.refreshFolders(300);
    library.refreshTags(300);
  }

  async chooseFolder(ids: readonly string[], move: boolean): Promise<void> {
    const list = this.view.lookup(ids);
    if (!list.length) return;
    const from = this.view.folderId();
    const current = new Set<string>();
    for (const m of list) for (const f of m.folders) current.add(f);
    const blocked = move && from ? new Set([from]) : new Set<string>();
    const picked = await pickFolder({ title: move ? 'Move to folder' : 'Add to folder', okLabel: move ? 'Move' : 'Add', current, disabled: blocked });
    if (!picked?.id) return;
    await this.file(list, picked.id, move);
  }

  async file(list: readonly Media[], target: string, move: boolean): Promise<void> {
    const from = this.view.folderId();
    const changes: Change[] = [];
    for (const m of list) {
      const before = m.folders.slice();
      const sources = move ? (from ? [from] : before) : [];
      const after = uniq([...before.filter((f) => !sources.includes(f) || f === target), target]);
      if (after.length !== before.length || after.some((f, i) => before[i] !== f)) changes.push({ media: m, before, after });
    }
    if (!changes.length) {
      toast(t('Those items are already in that folder.'), 'info', { key: 'lib-folder' });
      return;
    }
    const name = library.folder(target)?.name ?? '';
    const text = move ? tn(changes.length, 'Moved {n} item to {folder}.', 'Moved {n} items to {folder}.') : tn(changes.length, 'Added {n} item to {folder}.', 'Added {n} items to {folder}.');
    await this.commit(changes, text.replace('{folder}', name));
  }

  async unfile(list: readonly Media[]): Promise<void> {
    const changes: Change[] = list.filter((m) => m.folders.length).map((m) => ({ media: m, before: m.folders.slice(), after: [] }));
    if (!changes.length) return;
    await this.commit(changes, tn(changes.length, '{n} item moved out of its folders.', '{n} items moved out of their folders.'));
  }

  async leave(list: readonly Media[], folderId: string): Promise<void> {
    const changes: Change[] = list.filter((m) => m.folders.includes(folderId)).map((m) => ({ media: m, before: m.folders.slice(), after: m.folders.filter((f) => f !== folderId) }));
    if (!changes.length) return;
    const name = library.folder(folderId)?.name ?? '';
    await this.commit(changes, tn(changes.length, 'Removed {n} item from {folder}.', 'Removed {n} items from {folder}.').replace('{folder}', name));
  }

  private async commit(changes: readonly Change[], text: string): Promise<void> {
    this.mark(changes.map((c) => c.media.id));
    this.view.patch(changes.map((c) => ({ ...c.media, folders: c.after })));
    const failed = await this.apply(stepsOf(changes));
    if (failed) {
      this.view.patch(changes.map((c) => c.media));
      this.view.reload();
      library.refreshFolders(0);
      toast(failed, 'error', { key: 'lib-folder' });
      return;
    }
    const undo = (): void => {
      const back = changes.map((c) => ({ media: { ...c.media, folders: c.after }, before: c.after, after: c.before }));
      this.mark(back.map((c) => c.media.id));
      this.view.patch(back.map((c) => ({ ...c.media, folders: c.after })));
      void this.apply(stepsOf(back)).then((err) => {
        if (err) {
          this.view.reload();
          toast(err, 'error', { key: 'lib-folder' });
        }
      });
    };
    toast(text, 'success', { key: 'lib-folder', actions: [{ label: t('Undo'), run: undo }] });
  }

  private async apply(steps: readonly Step[]): Promise<string> {
    for (const s of steps) {
      try {
        library.upsert(await changeFolderItems(s.folder, { add: s.add, remove: s.remove }));
      } catch (err) {
        return reason(err, 'The folder could not be updated.');
      }
    }
    return '';
  }

  async newFolder(parentId: string | null): Promise<Folder | null> {
    const name = await promptName(parentId ? 'New subfolder' : 'New folder', '', 'Create');
    if (!name) return null;
    try {
      const made = await createFolder({ name, parentId });
      library.upsert(made);
      return made;
    } catch (err) {
      toast(reason(err, 'The folder could not be created.'), 'error', { key: 'folder-create' });
      return null;
    }
  }

  async patchFolder(id: string, patch: FolderPatch): Promise<boolean> {
    this.lastMark = performance.now();
    const before = library.folder(id);
    if (before) library.upsert({ ...before, ...patch } as Folder);
    try {
      library.upsert(await updateFolder(id, patch));
      return true;
    } catch (err) {
      if (before) library.upsert(before);
      toast(reason(err, 'The folder could not be updated.'), 'error', { key: 'folder-update' });
      return false;
    }
  }

  async chooseCover(f: Folder): Promise<void> {
    const picked = await openLibraryPicker({ kinds: ['image'], max: 1, title: 'Folder cover' });
    const m = picked[0];
    if (m) await this.patchFolder(f.id, { coverId: m.id });
  }

  async moveFolder(f: Folder): Promise<void> {
    const blocked = new Set([f.id, ...library.descendants(f.id)]);
    const picked = await pickFolder({ title: 'Move folder', okLabel: 'Move', disabled: blocked, current: new Set(f.parentId ? [f.parentId] : []), top: true });
    if (!picked) return;
    if (picked.id === f.parentId) return;
    await this.patchFolder(f.id, { parentId: picked.id });
  }

  async removeFolder(f: Folder): Promise<void> {
    const subs = library.children(f.id).length;
    const lines = [tn(f.count, 'Its {n} item stays in your library and just leaves this folder.', 'Its {n} items stay in your library and just leave this folder.')];
    if (subs) lines.push(t('Its subfolders move up to the top level.'));
    const ok = await confirmAction(`${t('Delete folder')} "${f.name}"?`, lines.join(' '), 'Delete', true);
    if (!ok) return;
    try {
      await deleteFolder(f.id);
      library.forget(f.id);
      this.view.scrub(f.id);
      this.view.gone(f.id);
    } catch (err) {
      toast(reason(err, 'The folder could not be deleted.'), 'error', { key: 'folder-delete' });
    }
  }
}
