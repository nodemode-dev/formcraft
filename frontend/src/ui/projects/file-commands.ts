import { commands, type Command } from '../../engine/commands';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import { bridge } from '../android';
import { anyDialogOpen } from '../dialogs';
import { t } from '../i18n';
import { setProjectNameSource } from '../output-files';
import { toast } from '../toasts';
import { startAutosave } from './autosave';
import { filePathOf, openOutputFolder, revealFile, revealLabel, writeProjectFile, type DiskMode } from './disk';
import { showProject } from './session';
import { projectStore } from './store';

interface Adapter {
  readonly id: string | null;
  readonly name: string;
  save(): Promise<boolean>;
  close?(): Promise<boolean>;
}

const ROOTS = new Set(['scene', 'canvas', 'edit', 'board']);
const BOARD_KEY = 'formcraft.board.active';
const RECENT_MAX = 8;
const EXPORTS: Record<string, string> = { scene: 'scene.record', edit: 'edit-export-video' };

export const RECENT_IDS: readonly string[] = Array.from({ length: RECENT_MAX }, (_, i) => `open-recent-${i}`);

const inStudio = (): boolean => ROOTS.has(studios.activeRoot);

function boardId(): string | null {
  try {
    return localStorage.getItem(BOARD_KEY);
  } catch {
    return null;
  }
}

async function adapter(): Promise<Adapter | null> {
  const root = studios.activeRoot;
  if (root === 'scene') {
    const ctx = await (await import('../scene/bridge')).sceneApi();
    const f = (await import('../scene/chrome/files')).filesFor(ctx);
    return { get id() { return f.id; }, get name() { return f.name; }, save: () => f.save(), close: () => f.newScene() };
  }
  if (root === 'canvas') {
    const ctx = await (await import('../canvas/base/bridge')).canvasApi();
    const f = (await import('../canvas/files/files')).filesFor(ctx);
    return { get id() { return f.id; }, get name() { return f.name; }, save: () => f.save(), close: () => f.newCanvas() };
  }
  if (root === 'edit') {
    const f = (await (await import('../edit/bridge')).editApi()).files;
    return { get id() { return f.id; }, get name() { return f.name; }, save: () => f.flush(), close: () => f.newEdit() };
  }
  if (root === 'board') {
    const board = await import('../board');
    return {
      get id() { return boardId(); },
      get name() { const id = boardId(); return (id && projectStore.get(id)?.name) || t('Board'); },
      save: () => board.boardReadyToClose(),
    };
  }
  return null;
}

export async function activeProjectId(): Promise<string | null> {
  try {
    return (await adapter())?.id ?? null;
  } catch {
    return null;
  }
}

async function saveTo(mode: DiskMode): Promise<void> {
  const a = await adapter();
  if (!a || !(await a.save())) return;
  if (!a.id) {
    toast(t('Add something to the project before saving it to a file.'), 'info', { key: 'project-empty' });
    return;
  }
  await writeProjectFile(a.id, a.name, mode);
}

async function reveal(): Promise<void> {
  const a = await adapter();
  const path = filePathOf(a?.id ?? null);
  if (path) await revealFile(path);
  else toast(t('Save the project to a file first.'), 'info', { key: 'project-no-file' });
}

async function close(): Promise<void> {
  const a = await adapter();
  if (a?.close) await a.close();
}

function recent(i: number): { id: string; name: string } | null {
  const list = projectStore
    .entries()
    .filter((p) => p.openedAt)
    .slice()
    .sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? ''));
  const p = list[i];
  return p ? { id: p.id, name: p.name } : null;
}

export const recentIds = (): string[] => RECENT_IDS.filter((_, i) => recent(i) !== null);

function interceptSave(): void {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || !inStudio() || anyDialogOpen()) return;
      const id = shortcuts.resolve(e, 'global', {});
      if (id !== 'save' && id !== 'saveAs') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void commands.run(id);
    },
    true,
  );
}

let done = false;

export function registerFileCommands(): void {
  if (done) return;
  done = true;
  let activeName: string | null = null;
  const trackName = (): void => {
    void adapter().then((a) => {
      activeName = a && a.id ? a.name || null : null;
    }, () => undefined);
  };
  setProjectNameSource(() => activeName);
  studios.on('active', () => queueMicrotask(trackName));
  projectStore.on(trackName);
  trackName();
  projectStore.start();
  startAutosave();
  const list: Command[] = [
    { id: 'save', label: 'Save', group: 'File', keys: ['Mod+KeyS'], enabled: inStudio, run: () => saveTo('save') },
    { id: 'saveAs', label: 'Save As...', group: 'File', keys: ['Mod+Shift+KeyS'], enabled: inStudio, run: () => saveTo('as') },
    { id: 'saveCopy', label: 'Save a Copy...', group: 'File', enabled: inStudio, run: () => saveTo('copy') },
    {
      id: 'exportOutput',
      label: 'Export...',
      group: 'File',
      enabled: () => !!EXPORTS[studios.activeRoot] || inStudio(),
      run: async () => {
        const target = EXPORTS[studios.activeRoot];
        if (target && commands.get(target)) await commands.run(target);
        else await saveTo('copy');
      },
    },
    ...(bridge() ? [] : [{ id: 'revealProject', label: () => t(revealLabel()), group: 'File', enabled: inStudio, run: reveal }]),
    { id: 'closeProject', label: 'Close', group: 'File', keys: ['Mod+KeyW'], enabled: () => inStudio() && studios.activeRoot !== 'board', run: close },
    ...(bridge() ? [] : [{ id: 'openOutputFolder', label: 'Open Output Folder', group: 'File', run: openOutputFolder }]),
    ...RECENT_IDS.map((id, i): Command => ({
      id,
      label: () => recent(i)?.name ?? t('No recent projects'),
      group: 'File',
      enabled: () => recent(i) !== null,
      run: async () => {
        const r = recent(i);
        const p = r ? projectStore.get(r.id) : undefined;
        if (p) await showProject(p);
      },
    })),
  ];
  const fresh = list.filter((c) => !commands.get(c.id));
  if (!fresh.length) return;
  commands.register(fresh);
  shortcuts.adopt(fresh);
  projectStore.on(() => commands.refresh());
  interceptSave();
}
