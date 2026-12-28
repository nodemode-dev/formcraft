import { ApiError, deleteMedia, projectsUsing } from '../io/api';
import { confirmAction } from './dialogs';
import { t, tn } from './i18n';
import { toast } from './toasts';

const KEY = 'media-deleted';
const CHUNK = 6;
const FAILED_MS = 12000;

let running = false;

export async function confirmAndDelete(ids: string[]): Promise<string[]> {
  const unique = Array.from(new Set(ids.filter((id) => !!id)));
  if (!unique.length || running) return [];
  running = true;
  try {
    const one = unique.length === 1;
    const used = (await projectsUsing(unique).catch(() => null))?.projects ?? [];
    const plain = t(one
      ? 'It leaves your library now and its file is erased from the library folder after 30 days. Copies you saved elsewhere are not touched.'
      : 'They leave your library now and their files are erased from the library folder after 30 days. Copies you saved elsewhere are not touched.');
    const inUse = t(one
      ? 'Saved projects use this file and will lose it: {names}. It leaves your library now; the library folder keeps it while a saved project refers to it.'
      : 'Saved projects use some of these files and will lose them: {names}. They leave your library now; the library folder keeps those while a saved project refers to them.');
    const ok = await confirmAction(
      one ? 'Delete this file?' : tn(unique.length, 'Delete {n} file?', 'Delete {n} files?'),
      used.length ? inUse.replace('{names}', () => used.join(', ')) : plain,
      'Delete',
      true,
    );
    if (!ok) return [];
    const done: string[] = [];
    const failed: string[] = [];
    for (let i = 0; i < unique.length; i += CHUNK) {
      const part = unique.slice(i, i + CHUNK);
      const results = await Promise.allSettled(part.map((id) => deleteMedia(id)));
      results.forEach((r, k) => {
        if (r.status === 'fulfilled' || (r.reason instanceof ApiError && r.reason.status === 404)) done.push(part[k]);
        else failed.push(r.reason instanceof ApiError ? r.reason.message : t('The file could not be deleted.'));
      });
    }
    if (!failed.length) {
      toast(done.length === 1 ? t('File deleted.') : tn(done.length, '{n} file deleted.', '{n} files deleted.'), 'success', { key: KEY });
    } else {
      const lead = done.length ? `${tn(done.length, '{n} file deleted.', '{n} files deleted.')}\n` : '';
      const miss = tn(failed.length, '{n} file could not be deleted.', '{n} files could not be deleted.');
      toast(`${lead}${miss} ${failed[0]}`, done.length ? 'warning' : 'error', { key: KEY, ms: FAILED_MS });
    }
    return done;
  } finally {
    running = false;
  }
}
