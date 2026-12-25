import { ApiError, getSettings, importMediaFiles, type Job, type Media } from '../io/api';
import { t } from './i18n';
import { inDesktop, invokeHost } from './prefs';
import { toast, type ToastAction } from './toasts';

const isMac = navigator.platform.toLowerCase().includes('mac');

export const revealLabel = (): string => (isMac ? 'Reveal in Finder' : navigator.userAgent.includes('Windows') ? 'Show in Explorer' : 'Show in Folder');

let projectName: () => string | null = () => null;

export function setProjectNameSource(read: () => string | null): void {
  projectName = read;
}

export const currentProject = (): string | null => projectName();

export const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, '') || path;

export async function outputFolder(): Promise<string> {
  try {
    return (await getSettings()).downloadDir;
  } catch {
    return '';
  }
}

export async function revealPath(path: string): Promise<void> {
  if (!path) return;
  if (!inDesktop()) {
    toast(t('Saved at {path}').replace('{path}', () => path), 'info', { key: 'output-reveal' });
    return;
  }
  try {
    await invokeHost<void>('reveal_path', { path });
  } catch (err) {
    toast(typeof err === 'string' && err ? err : t('The file manager could not be opened.'), 'error', { key: 'output-reveal' });
  }
}

export const revealAction = (path: string): ToastAction[] => (path && inDesktop() ? [{ label: t(revealLabel()), run: () => void revealPath(path) }] : []);

export function savedFolder(job: Job): string {
  if (job.kind === 'download' && typeof job.payload.dir === 'string') return job.payload.dir;
  const saved = job.payload.saved;
  if (Array.isArray(saved) && saved.length) {
    const first = saved[0] as { path?: unknown };
    if (typeof first?.path === 'string') return folderOf(first.path);
  }
  return '';
}

export async function pickSavePath(title: string, defaultName: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  const defaultDir = await outputFolder();
  const args: Record<string, unknown> = { title, defaultName };
  if (defaultDir) args.defaultDir = defaultDir;
  if (filters) args.filters = filters;
  const picked = await invokeHost<string | null>('pick_save_path', args);
  return typeof picked === 'string' && picked ? picked : null;
}

export async function pickOutputFolder(title: string): Promise<string | null> {
  const picked = await invokeHost<string | null>('pick_folder', { title });
  return typeof picked === 'string' && picked ? picked : null;
}

export function browserSave(href: string, name: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function importForSave(blob: Blob, name: string): Promise<{ media: Media; created: boolean } | null> {
  const made = await importMediaFiles([new File([blob], name, { type: blob.type })], true);
  const media = made.items[0];
  return media ? { media, created: made.created?.includes(media.id) === true } : null;
}

export const failure = (err: unknown): string => (err instanceof ApiError ? err.message : err instanceof Error && err.message ? err.message : t('The file could not be saved.'));
