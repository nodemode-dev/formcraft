import { drainEditQueue, queueForEdit } from '../../engine/edit-handoff';
import { studios } from '../../engine/studios';
import type { Project } from '../../io/api-projects';
import { importMediaFiles } from '../importer';
import { t } from '../i18n';
import { toast } from '../toasts';
import type { EditStudio } from './studio';

type Loader = (project?: Project<unknown>) => Promise<EditStudio>;

let current: EditStudio | null = null;
let loader: Loader | null = null;
const waiting = new Set<(studio: EditStudio) => void>();

export function bindEdit(load: Loader): void {
  loader = load;
}

export function announceEdit(studio: EditStudio): void {
  current = studio;
  for (const fn of Array.from(waiting)) {
    waiting.delete(fn);
    try {
      fn(studio);
    } catch (err) {
      console.error('[edit] ready', err);
    }
  }
}

export const editLoaded = (): boolean => current !== null;

export const editUnsaved = (): boolean => current?.files.dirty ?? false;

export const editExporting = (): boolean => current?.exporting() ?? false;

export function onEditReady(fn: (studio: EditStudio) => void): () => void {
  if (current) {
    fn(current);
    return () => undefined;
  }
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
  };
}

export function editApi(project?: Project<unknown>): Promise<EditStudio> {
  if (current) return Promise.resolve(current);
  if (!loader) return Promise.reject(new Error('The Edit studio is not mounted.'));
  return loader(project);
}

export async function editReadyToClose(): Promise<boolean> {
  if (!current) return true;
  if (current.exporting()) {
    toast(t('Wait for the export to finish, or cancel it first.'), 'warning', { key: 'edit-close-busy' });
    return false;
  }
  return current.files.settle('close');
}

export async function drainEditHandoff(): Promise<void> {
  if (!current) return;
  const ids = drainEditQueue();
  if (!ids.length) return;
  await current.addMedia(ids);
}

export async function openInEdit(mediaIds: readonly string[]): Promise<void> {
  queueForEdit(mediaIds);
  studios.activate('edit');
  try {
    await editApi();
    await drainEditHandoff();
  } catch (err) {
    console.error('[edit] open', err);
    toast(t('The Edit studio could not be opened.'), 'error', { key: 'edit-open' });
  }
}

export async function dropFilesInEdit(files: File[], clientX: number, clientY: number): Promise<string[]> {
  try {
    const studio = await editApi();
    if (studio.exporting()) {
      toast(t('Files cannot be added while exporting.'), 'warning', { key: 'edit-drop-busy' });
      return [];
    }
    const items = await importMediaFiles(files);
    const ids = items.map((m) => m.id);
    if (!ids.length) return [];
    const { timelineDropAt } = await import('./timeline');
    await studio.addMedia(ids, timelineDropAt(clientX, clientY)?.at);
    return ids;
  } catch (err) {
    console.error('[edit] drop', err);
    toast(t('The files could not be added to the edit.'), 'error', { key: 'edit-drop' });
    return [];
  }
}
