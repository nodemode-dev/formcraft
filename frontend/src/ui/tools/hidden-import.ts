import { importMediaFiles, request, type Media } from '../../io/api';
import { t } from '../i18n';

type Flagged = Media & { hidden?: boolean };

const kept = new Set<string>();
const GRACE_MS = 5000;

export async function importBlob(blob: Blob, name: string, opts: { hidden: boolean }): Promise<Media> {
  const began = Date.now();
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  const res = await importMediaFiles([file]);
  const item = res.items[0] as Flagged | undefined;
  if (!item) throw new Error(t('The file could not be added to the library.'));
  if (opts.hidden) {
    const fresh = Date.parse(item.createdAt) >= began - GRACE_MS;
    if (fresh && !kept.has(item.id) && item.hidden !== true) await setHidden(item.id, true);
    return item;
  }
  kept.add(item.id);
  if (item.hidden === true) await setHidden(item.id, false);
  return item;
}

async function setHidden(id: string, hidden: boolean): Promise<void> {
  try {
    await request<Media>('PATCH', `/media/${encodeURIComponent(id)}`, { hidden });
  } catch {
    return;
  }
}
