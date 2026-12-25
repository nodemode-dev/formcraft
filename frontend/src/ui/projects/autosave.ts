import { request } from '../../io/api';
import { createProject, type ProjectDoc } from '../../io/api-projects';
import { onCanvasReady } from '../canvas/base/bridge';
import { Dialog } from '../dialogs';
import { el, setText } from '../dom';
import { t } from '../i18n';
import { onSceneReady } from '../scene/bridge';
import { toast } from '../toasts';
import { showProject } from './session';
import { projectStore } from './store';

type Kind = 'scene' | 'canvas';
type Answer = 'restore' | 'discard' | 'later';

interface Held { id: string; kind: Kind; name: string; projectId: string | null; savedAt: string; doc: ProjectDoc }
interface Source { dirty(): boolean; read(): Promise<{ name: string; id: string | null; doc: unknown }> }

const DELAY_MS = 4000;
const sources = new Map<Kind, Source>();
const timers = new Map<Kind, number>();
const kept = new Set<Kind>();
const busy = new Set<Kind>();
const again = new Set<Kind>();

const path = (kind: Kind): string => `/autosave/${kind}`;

async function write(kind: Kind): Promise<void> {
  window.clearTimeout(timers.get(kind));
  timers.delete(kind);
  const src = sources.get(kind);
  if (!src) return;
  if (busy.has(kind)) {
    again.add(kind);
    return;
  }
  if (!src.dirty()) return drop(kind);
  busy.add(kind);
  try {
    const { name, id, doc } = await src.read();
    await request('PUT', path(kind), { name, projectId: id, doc });
    kept.add(kind);
  } catch (err) {
    console.warn('[autosave]', kind, err);
  } finally {
    busy.delete(kind);
    if (again.delete(kind)) schedule(kind, 0);
  }
}

async function drop(kind: Kind): Promise<void> {
  window.clearTimeout(timers.get(kind));
  timers.delete(kind);
  if (!kept.delete(kind)) return;
  await request('DELETE', path(kind)).catch(() => undefined);
}

function schedule(kind: Kind, ms = DELAY_MS): void {
  window.clearTimeout(timers.get(kind));
  timers.set(kind, window.setTimeout(() => void write(kind), ms));
}

function flushAll(): void {
  for (const kind of Array.from(timers.keys())) void write(kind);
}

function touched(kind: Kind, dirty: boolean): void {
  if (dirty) schedule(kind);
  else void drop(kind);
}

export async function clearAutosaves(): Promise<void> {
  await Promise.all(Array.from(kept).map((kind) => drop(kind)));
}

function watch(): void {
  onSceneReady((ctx) => {
    sources.set('scene', {
      dirty: () => ctx.store.dirty,
      read: async () => {
        const files = (await import('../scene/chrome/files')).filesFor(ctx);
        const shots = (await import('../scene/shot')).shotIds(ctx);
        return { name: files.name, id: files.id, doc: { ...ctx.store.snapshot(), shots } };
      },
    });
    for (const e of ['added', 'removed', 'changed', 'order', 'env', 'timeline'] as const) ctx.store.on(e, () => touched('scene', ctx.store.dirty));
    ctx.store.on('dirty', (on) => touched('scene', on));
    void import('../scene/chrome/files').then((m) => m.filesFor(ctx).on(() => touched('scene', ctx.store.dirty)));
  });
  onCanvasReady((ctx) => {
    sources.set('canvas', {
      dirty: () => ctx.store.dirty,
      read: async () => {
        const files = (await import('../canvas/files/files')).filesFor(ctx);
        return { name: files.name, id: files.id, doc: ctx.store.serialize() };
      },
    });
    for (const e of ['base', 'scene', 'results'] as const) ctx.store.on(e, () => touched('canvas', ctx.store.dirty));
    ctx.store.on('dirty', (on) => touched('canvas', on));
    void import('../canvas/files/files').then((m) => m.filesFor(ctx).on(() => touched('canvas', ctx.store.dirty)));
  });
  window.addEventListener('blur', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
}

class RecoverDialog extends Dialog {
  private readonly note = el('<p class="cv-note cv-dialog-note"></p>');
  private resolve: ((v: Answer) => void) | null = null;

  constructor() {
    super('Restore unsaved changes', 420);
    this.body.appendChild(this.note);
    this.button('Discard', 'danger', () => this.finish('discard')).classList.add('cv-btn-apart');
    this.button('Restore', 'primary', () => this.finish('restore'));
    this.onClose = () => this.finish('later');
  }

  ask(name: string): Promise<Answer> {
    setText(this.note, t("FormCraft closed while '{name}' had changes that were not saved.").replace('{name}', () => name));
    this.open(this.foot.querySelector<HTMLElement>('.cv-btn-primary'));
    return new Promise<Answer>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(v: Answer): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

async function recover(list: readonly Held[]): Promise<void> {
  const dialog = new RecoverDialog();
  for (const held of list) {
    const name = (held.projectId ? projectStore.get(held.projectId)?.name : '') || held.name || t(held.kind === 'scene' ? 'Untitled scene' : 'Untitled canvas');
    const answer = await dialog.ask(name);
    if (answer === 'later') continue;
    if (answer === 'restore') {
      try {
        const made = await createProject({ kind: held.kind, name: t('{name} (recovered)').replace('{name}', () => name), doc: held.doc });
        projectStore.upsert(made);
        await showProject(made);
      } catch (err) {
        toast(err instanceof Error && err.message ? err.message : t('The changes could not be restored.'), 'error', { key: `autosave-restore:${held.kind}` });
        continue;
      }
    }
    if (held.id !== held.kind || (!timers.has(held.kind) && !kept.has(held.kind))) await request('DELETE', `/autosave/${held.id}`).catch(() => undefined);
  }
}

function whenReady(fn: () => void): void {
  if (projectStore.state === 'ready' || projectStore.state === 'error') {
    fn();
    return;
  }
  const off = projectStore.on(() => {
    if (projectStore.state !== 'ready' && projectStore.state !== 'error') return;
    off();
    fn();
  });
}

let started = false;

export function startAutosave(): void {
  if (started) return;
  started = true;
  whenReady(() => {
    void request<{ autosaves: Held[] }>('POST', '/autosave/hold')
      .catch(() => ({ autosaves: [] as Held[] }))
      .then((res) => {
        const list = res.autosaves.filter((h) => h.kind === 'scene' || h.kind === 'canvas');
        watch();
        if (list.length) void recover(list);
      });
  });
}
