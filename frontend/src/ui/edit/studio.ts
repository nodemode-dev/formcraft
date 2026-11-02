import { blankEdit } from '../../engine/edit/doc';
import { EditStore } from '../../engine/edit/store';
import { snapToFrame } from '../../engine/edit/time';
import type { EditDoc, Tick } from '../../engine/edit/types';
import { studios } from '../../engine/studios';
import type { Project } from '../../io/api-projects';
import { hooks } from '../../app';
import { q, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { mountAssets } from './assets';
import type { Dispose, EditContext, SlotMount } from './context';
import { mountExport, type ExportApi } from './export';
import { EditFiles } from './files';
import { selectedMediaId, sendToApp, type FamilyApp } from './handoff';
import { mountHeader, type HeaderApi } from './header';
import { mountIntro } from './intro';
import { mountLayout } from './layout';
import { addMediaToStore } from './media';
import { mountPreview } from './preview';
import { mountProperties } from './props';
import { SLOT_NAMES, type EditShell, type SlotName } from './skeleton';
import { mountTimeline } from './timeline';
import { bindTitle } from './title';

export interface EditStudio {
  readonly shell: EditShell;
  readonly files: EditFiles;
  readonly export: ExportApi;
  readonly ctx: () => EditContext;
  exporting(): boolean;
  addMedia(ids: readonly string[], at?: Tick): Promise<void>;
  exitProject(): Promise<void>;
}

interface Mounted {
  store: EditStore;
  ctx: EditContext;
  dispose(): void;
}

interface Replaceable {
  replace?(doc: EditDoc): void;
}

const PARTS: readonly [Exclude<SlotName, 'preview'>, SlotMount][] = [
  ['assets', mountAssets],
  ['props', mountProperties],
  ['timeline', mountTimeline],
];

export async function startStudio(shell: EditShell, initial?: Project<unknown>): Promise<EditStudio> {
  const { root, slots, fails } = shell;
  let exportApi: ExportApi | null = null;
  let header: HeaderApi | null = null;
  let mounted: Mounted | null = null;

  const host = {
    store: (): EditStore => (mounted as Mounted).store,
    locked: (): boolean => exportApi?.running ?? false,
    cover: async (): Promise<Blob | null> => (mounted ? mounted.ctx.preview.snapshotPng() : null),
    install: (doc: EditDoc): Promise<void> => replaceDoc(doc),
  };
  const files = new EditFiles(host);
  const primed = initial ? files.prime(initial) : blankEdit();

  const paintState = (): void => {
    const bad = files.unreadable !== null;
    const cover = q(root, '.fc-ed-unreadable');
    setHidden(cover, !bad);
    if (bad) setText(q(cover, '.fc-ed-unreadable-note'), `${t('This project is not a readable edit, so it was left as it is.')} ${files.unreadable ?? ''}`.trim());
    shell.body.inert = bad;
  };

  const parts = new Map<SlotName, Dispose>();

  const mountOne = async (name: SlotName, mount: SlotMount, ctx: EditContext): Promise<void> => {
    const fail = fails[name];
    setHidden(fail, true);
    parts.get(name)?.();
    parts.delete(name);
    try {
      const off = await mount(slots[name], ctx);
      if (off) parts.set(name, off);
    } catch (err) {
      console.error(`[edit] ${name}`, err);
      slots[name].replaceChildren();
      setHidden(fail, false);
    }
  };

  const build = async (doc: EditDoc): Promise<Mounted> => {
    const store = new EditStore(doc);
    for (const name of SLOT_NAMES) slots[name].replaceChildren();
    const preview = mountPreview(slots.preview, store);
    const built: EditContext = {
      store,
      transport: preview.transport,
      preview: preview.preview,
      exporting: () => exportApi?.running ?? false,
      addMedia: (ids, at) => addMedia(ids, at),
      openExport: () => exportApi?.open(),
      setStatus: (text) => header?.say(text),
    };
    for (const [name, mount] of PARTS) await mountOne(name, mount, built);
    preview.transport.seek(Math.max(0, store.doc.view.playhead));
    return {
      store,
      ctx: built,
      dispose: () => {
        preview.transport.pause();
        for (const off of Array.from(parts.values())) off();
        parts.clear();
        preview.dispose();
        for (const name of SLOT_NAMES) slots[name].replaceChildren();
      },
    };
  };

  async function replaceDoc(doc: EditDoc): Promise<void> {
    const cover = new CustomEvent('fc-ed-opening', { bubbles: true, detail: true });
    root.dispatchEvent(cover);
    try {
      const cur = mounted;
      const swap = cur ? (cur.store as unknown as Replaceable).replace : undefined;
      if (cur && swap) {
        swap.call(cur.store, doc);
        cur.ctx.transport.seek(Math.max(0, cur.store.doc.view.playhead));
      } else {
        cur?.dispose();
        mounted = await build(doc);
      }
      const next = mounted as Mounted;
      files.watch(next.store);
      files.adopt(next.store.doc);
      paintState();
    } finally {
      root.dispatchEvent(new CustomEvent('fc-ed-opening', { bubbles: true, detail: false }));
    }
  }

  async function addMedia(ids: readonly string[], at?: Tick): Promise<void> {
    if (!mounted || exportApi?.running) return;
    const { store } = mounted;
    const transport = mounted.ctx.transport;
    const when = snapToFrame(Math.max(0, at ?? transport.playhead), store.doc.fps);
    await addMediaToStore(store, ids, when);
  }

  mounted = await build(primed);
  files.watch(mounted.store);
  files.adopt(mounted.store.doc);

  exportApi = mountExport({
    store: () => (mounted as Mounted).store,
    shell,
    projectName: () => files.name,
    beforeStart: () => {
      mounted?.ctx.transport.pause();
      header?.paint();
    },
    afterEnd: () => header?.paint(),
  });

  const exitProject = async (): Promise<void> => {
    if (exportApi?.running) return;
    if (!(await files.settle('leave'))) return;
    await files.newEdit();
    hooks.showHome?.();
  };

  const openShortcuts = (): void => {
    hooks.openPreferences?.('keyboard');
    window.setTimeout(() => {
      document.querySelector('.fc-kb-sec[data-surface="edit"]')?.scrollIntoView({ block: 'start' });
    }, 80);
  };

  header = mountHeader(shell, {
    files,
    exporting: () => exportApi?.running ?? false,
    openExport: () => exportApi?.open(),
    cancelExport: () => exportApi?.cancel(),
    exitProject: () => void exitProject(),
    openShortcuts,
    handoff: (app: FamilyApp) => {
      const id = mounted ? selectedMediaId(mounted.store) : null;
      if (id) void sendToApp(app, id);
    },
    canHandoff: () => (mounted ? selectedMediaId(mounted.store) !== null : false),
  });

  for (const name of SLOT_NAMES) {
    q(root, `[data-retry="${name}"]`).addEventListener('click', () => {
      if (!mounted) return;
      const part = PARTS.find(([n]) => n === name);
      if (part) void mountOne(name, part[1], mounted.ctx);
    });
  }
  q(root, '[data-act="home"]').addEventListener('click', () => hooks.showHome?.());

  mountLayout(shell);
  const intro = mountIntro(shell);
  bindTitle(files);
  files.on(() => {
    paintState();
    header?.paint();
  });
  paintState();

  studios.on('active', (id, previous) => {
    if (studios.rootOf(previous) === 'edit' && studios.rootOf(id) !== 'edit') {
      mounted?.ctx.transport.pause();
      void files.flush();
    }
  });
  window.addEventListener('pagehide', () => void files.flush());
  intro.ready();

  return {
    shell,
    files,
    export: exportApi,
    ctx: () => (mounted as Mounted).ctx,
    exporting: () => exportApi?.running ?? false,
    addMedia,
    exitProject,
  };
}
