import { Emitter } from '../../engine/emitter';
import { ApiError, getSettings } from '../../io/api';
import { exportProject } from '../../io/api-projects';
import { bridge } from '../android';
import { androidProject } from '../android-save';
import { isMac } from '../dom';
import { t } from '../i18n';
import { inDesktop, invokeHost } from '../prefs';
import { toast } from '../toasts';
import { projectStore } from './store';

export type DiskMode = 'save' | 'as' | 'copy';
export type SaveState = 'saved' | 'edited' | 'saving';

const FOLDER_KEY = 'formcraft.files.lastFolder';
const WRITTEN_KEY = 'formcraft.files.written';
const NAMES_KEY = 'formcraft.files.names';
const EXTENSION = /\.fcrft$/i;

const writing = new Set<string>();
const emitter = new Emitter<{ change: [] }>();
const kept = (key: string): Record<string, string> => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
};
const written = kept(WRITTEN_KEY);
const names = kept(NAMES_KEY);

const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'project';
const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, '') || path;
const reasonOf = (err: unknown): string => (err instanceof ApiError && err.message ? err.message : typeof err === 'string' && err ? err : t('The project file could not be written.'));

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function lastFolder(): string {
  try {
    return localStorage.getItem(FOLDER_KEY) ?? '';
  } catch {
    return '';
  }
}

export const revealLabel = (): string => (isMac ? 'Reveal in Finder' : navigator.userAgent.includes('Windows') ? 'Show in Explorer' : 'Show in Folder');

export function onSaveState(fn: () => void): () => void {
  const a = emitter.on('change', fn);
  const b = projectStore.on(fn);
  return () => {
    a();
    b();
  };
}

export function filePathOf(id: string | null): string | null {
  if (!id) return null;
  return (bridge() ? names[id] : projectStore.get(id)?.filePath) ?? null;
}

export function saveStateOf(id: string | null, dirty: boolean): SaveState {
  if (id && writing.has(id)) return 'saving';
  if (!id || dirty) return 'edited';
  const p = projectStore.get(id);
  if (!p || !filePathOf(id)) return 'edited';
  return written[id] === p.updatedAt ? 'saved' : 'edited';
}

export async function revealFile(path: string | null): Promise<void> {
  if (!path) return;
  if (!inDesktop()) {
    toast(t('Saved at {path}').replace('{path}', () => path), 'info', { key: 'project-reveal' });
    return;
  }
  try {
    await invokeHost<void>('reveal_path', { path });
  } catch (err) {
    toast(typeof err === 'string' && err ? err : t('The file manager could not be opened.'), 'error', { key: 'project-reveal' });
  }
}

export async function openOutputFolder(): Promise<void> {
  const settings = await getSettings().catch(() => null);
  if (settings?.downloadDir) await revealFile(settings.downloadDir);
}

async function choosePath(name: string, current: string | null, mode: DiskMode): Promise<string | null> {
  const title = mode === 'copy' ? t('Save a copy') : t('Save project');
  const picked = await invokeHost<string | null>('pick_save_path', {
    title,
    defaultName: `${fileSafe(name)}${mode === 'copy' ? ` ${t('copy')}` : ''}.fcrft`,
    defaultDir: lastFolder() || (current ? folderOf(current) : null),
    filters: [{ name: t('FormCraft project'), extensions: ['fcrft'] }],
  });
  if (typeof picked !== 'string' || !picked) return null;
  return EXTENSION.test(picked) ? picked : `${picked}.fcrft`;
}

export async function writeProjectFile(id: string, name: string, mode: DiskMode): Promise<string | null> {
  if (writing.has(id)) return null;
  const current = filePathOf(id);
  let path: string | null = mode === 'save' ? current : null;
  if (!path && inDesktop()) {
    try {
      path = await choosePath(name, current, mode);
    } catch (err) {
      toast(reasonOf(err), 'error', { key: 'project-pick-failed' });
      return null;
    }
    if (!path) return null;
  }
  const keep = mode !== 'copy';
  writing.add(id);
  emitter.emit('change');
  try {
    if (bridge()) {
      const version = projectStore.get(id)?.updatedAt;
      const file = await androidProject(id, mode === 'copy' ? `${name} ${t('copy')}` : name);
      if (!file) return null;
      if (keep && version) {
        written[id] = version;
        names[id] = file;
        remember(WRITTEN_KEY, JSON.stringify(written));
        remember(NAMES_KEY, JSON.stringify(names));
      }
      toast(t('Saved "{name}".').replace('{name}', () => file), 'success', { key: `project-file:${id}` });
      return file;
    }
    const done = await exportProject(id, path, path !== null, keep);
    if (inDesktop()) remember(FOLDER_KEY, folderOf(done.path));
    const summary = projectStore.get(id);
    if (keep && summary) {
      written[id] = summary.updatedAt;
      remember(WRITTEN_KEY, JSON.stringify(written));
      projectStore.upsert({ ...summary, filePath: done.path });
    }
    const text = (keep ? t('Saved to {path}') : t('Saved a copy to {path}')).replace('{path}', () => done.path);
    toast(text, 'success', { key: `project-file:${id}`, actions: [{ label: t(revealLabel()), run: () => void revealFile(done.path) }] });
    return done.path;
  } catch (err) {
    toast(reasonOf(err), 'error', {
      key: `project-file-failed:${id}`,
      actions: [{ label: t('Try again'), run: () => void writeProjectFile(id, name, mode) }],
    });
    return null;
  } finally {
    writing.delete(id);
    emitter.emit('change');
  }
}
