import type { Item } from '../../../engine/board/doc';
import { toImage } from '../../../engine/handoff';
import { promptStore } from '../../../engine/prompt-store';
import { t, tn } from '../../i18n';
import { toast } from '../../toasts';

export const eligible = (items: readonly Item[]): Item[] => items.filter((i) => i.kind === 'image' && !!i.asset);

export function useAsReference(items: readonly Item[]): number {
  const ids = Array.from(new Set(eligible(items).map((i) => (i.asset as { $media: string }).$media)));
  if (!ids.length) {
    toast(t('Only pictures from the library can be used as references.'), 'error', { key: 'board-ref-none' });
    return 0;
  }
  const media = promptStore.get('image').media;
  const raw = media.referenceImages;
  const have = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const add = ids.filter((id) => !have.includes(id));
  toImage({ media: { ...media, referenceImages: [...have, ...add] }, mode: 'reference' });
  toast(
    add.length
      ? tn(add.length, '{n} reference added to the prompt.', '{n} references added to the prompt.')
      : t('Those pictures are already references.'),
    add.length ? 'success' : 'info',
    { key: 'board-ref' },
  );
  return add.length;
}
