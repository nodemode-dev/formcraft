import { Emitter } from '../../engine/emitter';
import { ApiError, type Media } from '../../io/api';
import { listFolders, listTags, type Folder, type TagCount } from '../../io/api-library';
import { onCollection, onConnection, onLibrary } from '../../io/events';

const FOLDER_MS = 140;
const COUNT_MS = 900;

type Events = { change: [] };

export interface Batch { job: string; members: number[] }

export function batchGroups(items: readonly Media[]): Batch[] {
  const by = new Map<string, Batch>();
  const out: Batch[] = [];
  items.forEach((m, i) => {
    if (!m.jobId) return;
    let b = by.get(m.jobId);
    if (!b) {
      b = { job: m.jobId, members: [] };
      by.set(m.jobId, b);
      out.push(b);
    }
    b.members.push(i);
  });
  return out.filter((b) => b.members.length > 1);
}

const byName = (a: Folder, b: Folder): number => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const order = (a: Folder, b: Folder): number => (a.starred === b.starred ? byName(a, b) : a.starred ? -1 : 1);

class LibraryStore {
  folders: Folder[] = [];
  tags: TagCount[] = [];
  error = '';
  private byId = new Map<string, Folder>();
  private readonly emitter = new Emitter<Events>();
  private started: Promise<void> | null = null;
  private folderTimer = 0;
  private tagTimer = 0;
  private folderRun = 0;
  private tagRun = 0;
  private wired = false;
  private lost = false;

  get ready(): boolean {
    return this.started !== null && !this.error;
  }

  on(event: 'change', fn: () => void): () => void {
    return this.emitter.on(event, fn);
  }

  ensure(): Promise<void> {
    if (!this.wired) this.wire();
    if (!this.started || this.error) this.started = this.loadAll();
    return this.started;
  }

  private wire(): void {
    this.wired = true;
    onCollection((ev) => {
      if (ev.kind === 'folder') this.refreshFolders(FOLDER_MS);
      else if (ev.kind === 'tag') this.refreshTags(FOLDER_MS);
    });
    onLibrary((ev) => {
      if (ev.op === 'added') return;
      this.refreshFolders(COUNT_MS);
      this.refreshTags(COUNT_MS);
    });
    onConnection((s) => {
      if (s === 'retrying') this.lost = true;
      else if (s === 'open' && this.lost) {
        this.lost = false;
        this.refreshFolders(0);
        this.refreshTags(0);
      }
    }, false);
  }

  private async loadAll(): Promise<void> {
    this.error = '';
    try {
      const [folders, tags] = await Promise.all([listFolders(), listTags()]);
      this.setFolders(folders);
      this.tags = tags;
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : 'The folders could not be read.';
    }
    this.emitter.emit('change');
  }

  refreshFolders(delay = FOLDER_MS): void {
    if (!this.started) return;
    window.clearTimeout(this.folderTimer);
    this.folderTimer = window.setTimeout(() => void this.pullFolders(), delay);
  }

  refreshTags(delay = FOLDER_MS): void {
    if (!this.started) return;
    window.clearTimeout(this.tagTimer);
    this.tagTimer = window.setTimeout(() => void this.pullTags(), delay);
  }

  private async pullFolders(): Promise<void> {
    const run = ++this.folderRun;
    try {
      const folders = await listFolders();
      if (run !== this.folderRun) return;
      this.setFolders(folders);
      this.emitter.emit('change');
    } catch {
      return;
    }
  }

  private async pullTags(): Promise<void> {
    const run = ++this.tagRun;
    try {
      const tags = await listTags();
      if (run !== this.tagRun) return;
      this.tags = tags;
      this.emitter.emit('change');
    } catch {
      return;
    }
  }

  private setFolders(next: Folder[]): void {
    this.folders = next;
    this.byId = new Map(next.map((f) => [f.id, f]));
  }

  upsert(folder: Folder): void {
    const at = this.folders.findIndex((f) => f.id === folder.id);
    const next = this.folders.slice();
    if (at >= 0) next[at] = folder;
    else next.push(folder);
    this.setFolders(next);
    this.emitter.emit('change');
  }

  forget(id: string): void {
    const gone = this.byId.get(id);
    if (!gone) return;
    this.setFolders(this.folders.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId: null } : f)));
    this.emitter.emit('change');
  }

  folder(id: string | null | undefined): Folder | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  children(parentId: string | null): Folder[] {
    return this.folders.filter((f) => (parentId === null ? !f.parentId || !this.byId.has(f.parentId) : f.parentId === parentId)).sort(order);
  }

  path(id: string): Folder[] {
    const out: Folder[] = [];
    const seen = new Set<string>();
    let at = this.byId.get(id);
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      out.unshift(at);
      at = at.parentId ? this.byId.get(at.parentId) : undefined;
    }
    return out;
  }

  descendants(id: string): Set<string> {
    const out = new Set<string>();
    const walk = (parent: string): void => {
      for (const f of this.folders) {
        if (f.parentId === parent && !out.has(f.id)) {
          out.add(f.id);
          walk(f.id);
        }
      }
    };
    walk(id);
    return out;
  }

  flat(): Array<{ folder: Folder; depth: number }> {
    const out: Array<{ folder: Folder; depth: number }> = [];
    const walk = (parent: string | null, depth: number): void => {
      for (const f of this.children(parent)) {
        out.push({ folder: f, depth });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  tagExists(name: string): TagCount | undefined {
    const key = name.trim().toLowerCase();
    return this.tags.find((x) => x.name.toLowerCase() === key);
  }
}

export const library = new LibraryStore();
