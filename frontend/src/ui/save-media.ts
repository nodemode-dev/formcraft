import { commands } from '../engine/commands';
import { jobs } from '../engine/jobs';
import { ApiError, deleteMedia, downloadBatch, downloadMedia, getMedia, getSettings, mediaFileUrl, previewFileName, type FailedFile, type Media, type SavedFile, type Settings } from '../io/api';
import { bridge } from './android';
import { androidBlob, androidFolder, androidMedia } from './android-save';
import { t, tn } from './i18n';
import { jobToastKey } from './job-toasts';
import { browserSave, currentProject, folderOf, importForSave, pickOutputFolder, pickSavePath, revealAction } from './output-files';
import { inDesktop } from './prefs';
import { toast } from './toasts';

const SAVE_KEY = 'media-save';
const PROGRESS_DELAY_MS = 300;
const PROGRESS_MIN_MS = 250;
const LISTED_FAILURES = 4;
const SUMMARY_MS = 14000;

const DEFAULT_TEMPLATE = '{model}_{YYYY}-{MM}-{DD}-{HH}-{mm}-{SS}';
const TOKEN = /\{([A-Za-z_]+)\}/g;
const UNSAFE = /[\\/:*?"<>|`%'\u0000-\u001f\u007f]/g;
const RESERVED = new Set(['CON', 'PRN', 'AUX', 'NUL', ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`)]);

const pad = (n: number): string => String(n).padStart(2, '0');

function slug(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .trim()
    .toLowerCase()
    .replace(/(\d)p(?=\d)/g, '$1.')
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
}

function clean(text: string): string {
  let out = text.replace(UNSAFE, '_').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
  out = out.slice(0, 200).replace(/[ .]+$/, '');
  if (RESERVED.has(out.split('.')[0].toUpperCase())) out = `_${out}`;
  return out;
}

export interface NameParts { model?: string | null; name?: string | null; ext: string; moment?: Date; index?: number; count?: number }

export function exampleName(scheme: string, parts: NameParts): string {
  const at = parts.moment ?? new Date();
  const template = scheme === 'default' || !scheme.trim() ? DEFAULT_TEMPLATE : scheme;
  const stem = slug(parts.name);
  const index = parts.index ?? 1;
  const values: Record<string, string> = {
    model: slug(parts.model) || stem || 'formcraft',
    name: stem || 'formcraft',
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    YYYY: String(at.getFullYear()),
    YY: String(at.getFullYear()).slice(-2),
    MM: pad(at.getMonth() + 1),
    DD: pad(at.getDate()),
    HH: pad(at.getHours()),
    mm: pad(at.getMinutes()),
    SS: pad(at.getSeconds()),
    batch_index: String(index),
  };
  let text = template.replace(TOKEN, (_, token: string) => values[token] ?? '');
  if ((parts.count ?? 1) > 1 && !template.includes('{batch_index}')) text = `${text}_${index}`;
  return `${clean(text) || 'formcraft'}.${parts.ext.replace(/^\.+/, '') || 'bin'}`;
}

export function joinPath(folder: string, name: string): string {
  if (!folder) return name;
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
  return folder.endsWith('/') || folder.endsWith('\\') ? `${folder}${name}` : `${folder}${sep}${name}`;
}

export { pickSavePath };

async function suggestedName(media: Media, scheme: string): Promise<string> {
  const dot = media.name.lastIndexOf('.');
  const ext = dot > 0 ? media.name.slice(dot + 1) : media.mime.split('/')[1] || 'bin';
  try {
    const made = await previewFileName('', ext, media.id, currentProject());
    if (made.ok && made.name) return made.name;
  } catch {
    const stem = dot > 0 ? media.name.slice(0, dot) : media.name;
    const model = media.jobId ? jobs.get(media.jobId)?.model ?? null : null;
    return exampleName(scheme, { model, name: stem, ext });
  }
  return media.name;
}

const withProject = (): { project: string } | Record<string, never> => {
  const project = currentProject();
  return project ? { project } : {};
};

interface Busy { end(): Promise<void>; drop(): void }

function busy(text: string): Busy {
  let shownAt = 0;
  let off: (() => void) | null = null;
  const timer = window.setTimeout(() => {
    shownAt = performance.now();
    off = toast(text, 'info', { key: SAVE_KEY, ms: 0 });
  }, PROGRESS_DELAY_MS);
  return {
    async end() {
      window.clearTimeout(timer);
      if (!shownAt) return;
      const left = PROGRESS_MIN_MS - (performance.now() - shownAt);
      if (left > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, left));
    },
    drop() {
      window.clearTimeout(timer);
      off?.();
      off = null;
    },
  };
}

const reason = (err: unknown): string => (err instanceof ApiError ? err.message : err instanceof Error && err.message ? err.message : t('The file could not be saved.'));

function startBrowserDownload(id: string): void {
  browserSave(mediaFileUrl(id), '');
  toast(t('Your browser is downloading the file.'), 'info', { key: SAVE_KEY });
}

async function throughAndroid(key: string, note: string, run: () => Promise<string>): Promise<string | null> {
  const off = toast(note, 'info', { key, ms: 0 });
  try {
    const name = await run();
    if (name) toast(t('Saved "{name}".').replace('{name}', () => name), 'success', { key });
    else off();
    return name || null;
  } catch (err) {
    toast(reason(err), 'error', { key, ms: SUMMARY_MS });
    return null;
  }
}

export async function saveManyOnAndroid(ids: string[], folder: string, key: string, project: string | null = null): Promise<void> {
  const off = toast(tn(ids.length, 'Saving {n} file...', 'Saving {n} files...'), 'info', { key, ms: 0 });
  try {
    const got = await androidFolder(ids, folder, project);
    if (!got) {
      off();
      return;
    }
    if (got.files > 0 && got.files === got.of) {
      toast(tn(got.files, 'Saved {n} file to {folder}', 'Saved {n} files to {folder}').replace('{folder}', () => got.name), 'success', { key });
      return;
    }
    const head = got.files ? t('Saved {saved} of {total} files.').replace('{saved}', String(got.files)).replace('{total}', String(got.of)) : t('No files were saved.');
    const lines = await failureLines(got.failed);
    toast([head, ...lines].join('\n'), got.files ? 'warning' : 'error', { key, ms: SUMMARY_MS });
  } catch (err) {
    toast(reason(err), 'error', { key, ms: SUMMARY_MS });
  }
}

async function saveOne(id: string, settings: Settings | null): Promise<void> {
  const ask = settings?.askLocation === true;
  if (ask && !inDesktop()) {
    startBrowserDownload(id);
    return;
  }
  let path: string | null = null;
  if (ask && settings) {
    try {
      const media = await getMedia(id);
      path = await pickSavePath(t('Save file'), await suggestedName(media, settings.namingScheme));
    } catch (err) {
      toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
      return;
    }
    if (!path) return;
  }
  const wait = busy(t('Saving...'));
  try {
    const res = await downloadMedia(id, path ? { path, overwrite: true } : withProject());
    await wait.end();
    toast(t('Saved to {path}').replace('{path}', res.path), 'success', { key: SAVE_KEY, actions: revealAction(res.path) });
  } catch (err) {
    await wait.end();
    toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
  }
}

async function nameOf(id: string): Promise<string> {
  try {
    return (await getMedia(id)).name;
  } catch {
    return id.slice(0, 8);
  }
}

async function failureLines(failed: FailedFile[]): Promise<string[]> {
  const listed = failed.slice(0, LISTED_FAILURES);
  const names = await Promise.all(listed.map((f) => nameOf(f.id)));
  const lines = listed.map((f, i) => `${names[i]}: ${f.message}`);
  if (failed.length > listed.length) lines.push(tn(failed.length - listed.length, '{n} more file could not be saved.', '{n} more files could not be saved.'));
  return lines;
}

async function summarize(saved: SavedFile[], failed: FailedFile[]): Promise<void> {
  if (!failed.length) {
    const folder = saved.length ? folderOf(saved[0].path) : '';
    const text = folder ? tn(saved.length, 'Saved {n} file to {folder}', 'Saved {n} files to {folder}').replace('{folder}', folder) : tn(saved.length, 'Saved {n} file.', 'Saved {n} files.');
    toast(text, 'success', { key: SAVE_KEY, actions: revealAction(folder) });
    return;
  }
  const lines = await failureLines(failed);
  const total = saved.length + failed.length;
  const head = saved.length ? t('Saved {saved} of {total} files.').replace('{saved}', String(saved.length)).replace('{total}', String(total)) : t('No files were saved.');
  toast([head, ...lines].join('\n'), saved.length ? 'warning' : 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
}

async function saveMany(ids: string[], settings: Settings | null): Promise<void> {
  let dir: string | null = null;
  if (settings?.askLocation === true && inDesktop()) {
    try {
      dir = await pickOutputFolder(t('Choose where to save the files'));
    } catch (err) {
      toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
      return;
    }
    if (!dir) return;
  }
  const wait = busy(tn(ids.length, 'Saving {n} file...', 'Saving {n} files...'));
  try {
    const project = currentProject();
    const res = project ? await downloadBatch(ids, dir, project) : await downloadBatch(ids, dir);
    if (res.jobId !== undefined) {
      wait.drop();
      const state = jobs.get(res.jobId)?.status;
      if (state === undefined || state === 'queued' || state === 'running') {
        toast(tn(ids.length, 'Saving {n} file in the background.', 'Saving {n} files in the background.'), 'info', {
          key: jobToastKey(res.jobId),
          ms: 6000,
          actions: [{ label: t('Jobs'), run: () => void commands.run('jobs-toggle') }],
        });
      }
      return;
    }
    await wait.end();
    await summarize(res.saved ?? [], res.failed ?? []);
  } catch (err) {
    await wait.end();
    toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
  }
}

let saving = false;

export async function saveMedia(ids: string[]): Promise<void> {
  const unique = Array.from(new Set(ids.filter((id) => !!id)));
  if (!unique.length || saving) return;
  saving = true;
  try {
    if (bridge()) {
      const project = currentProject();
      if (unique.length === 1) await throughAndroid(SAVE_KEY, t('Saving...'), () => androidMedia(unique[0], { project }));
      else await saveManyOnAndroid(unique, project ?? 'FormCraft', SAVE_KEY, project);
      return;
    }
    let settings: Settings | null = null;
    try {
      settings = await getSettings();
    } catch {
      settings = null;
    }
    if (unique.length === 1) await saveOne(unique[0], settings);
    else await saveMany(unique, settings);
  } finally {
    saving = false;
  }
}

export async function saveBlob(blob: Blob, name: string, title: string): Promise<string | null> {
  if (bridge()) return throughAndroid(SAVE_KEY, t('Saving...'), () => androidBlob(blob, name));
  if (!inDesktop()) {
    const url = URL.createObjectURL(blob);
    browserSave(url, name);
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(t('Your browser is downloading {name}').replace('{name}', name), 'info', { key: SAVE_KEY });
    return null;
  }
  let settings: Settings | null = null;
  try {
    settings = await getSettings();
  } catch {
    settings = null;
  }
  let picked: string | null = null;
  if (settings?.askLocation === true) {
    try {
      picked = await pickSavePath(t(title), name);
    } catch (err) {
      toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
      return null;
    }
    if (!picked) return null;
  }
  let made: Awaited<ReturnType<typeof importForSave>> = null;
  try {
    made = await importForSave(blob, name);
    if (!made) throw new Error(t('The file could not be saved.'));
    const res = await downloadMedia(made.media.id, picked ? { path: picked, overwrite: true } : { name, project: currentProject() });
    toast(t('Saved to {path}').replace('{path}', res.path), 'success', { key: SAVE_KEY, actions: revealAction(res.path) });
    return res.path;
  } catch (err) {
    toast(reason(err), 'error', { key: SAVE_KEY, ms: SUMMARY_MS });
    return null;
  } finally {
    if (made?.created) await deleteMedia(made.media.id).catch(() => undefined);
  }
}
