import { request, type Media } from '../../io/api';
import { t } from '../i18n';

export async function importBlob(blob: Blob, name: string, opts: { hidden: boolean }): Promise<Media> {
  const form = new FormData();
  form.append('file', new File([blob], name, { type: blob.type || 'application/octet-stream' }), name);
  const res = await request<{ items: Media[] }>('POST', opts.hidden ? '/media/import?hidden=1' : '/media/import', form);
  const item = res.items[0];
  if (!item) throw new Error(t('The file could not be added to the library.'));
  if (!opts.hidden && item.hidden === true) return showAgain(item);
  return item;
}

async function showAgain(item: Media): Promise<Media> {
  try {
    return await request<Media>('PATCH', `/media/${encodeURIComponent(item.id)}`, { hidden: false });
  } catch {
    return item;
  }
}
