import type { Item } from '../../../engine/board/doc';
import type { BoardStore } from '../../../engine/board/store';
import { toImage } from '../../../engine/handoff';
import { promptStore } from '../../../engine/prompt-store';
import { t, tn } from '../../i18n';
import { toast } from '../../toasts';

export const eligible = (items: readonly Item[]): Item[] => items.filter((i) => i.kind === 'image' && !!i.asset);

export function promptFrom(items: readonly Item[], notes: readonly string[] = []): string {
  const lines: string[] = [];
  const add = (s: string): void => {
    const v = s.replace(/\s+/g, ' ').trim();
    if (v && !lines.includes(v)) lines.push(v);
  };
  for (const i of items) {
    if (i.kind === 'note') add(i.text);
    else if (i.kind === 'link') add(i.title);
    add(i.caption);
  }
  for (const n of notes) add(n);
  const tags = Array.from(new Set(items.flatMap((i) => i.tags)));
  const colours = Array.from(new Set(items.filter((i) => i.kind === 'colour').map((i) => i.colour)));
  const parts = [lines.join('. ')];
  if (tags.length) parts.push(tags.join(', '));
  if (colours.length) parts.push(`${t('colour palette')} ${colours.join(', ')}`);
  return parts.filter(Boolean).join('. ');
}

export function makePrompt(store: BoardStore): boolean {
  const chosen = store.view === 'grid' && store.selection.size ? Array.from(store.selection).map((id) => store.item(id)).filter((x): x is Item => !!x) : store.items;
  const nodes = store.view === 'canvas' && store.nodeSelection.size ? store.nodes.filter((n) => store.nodeSelection.has(n.id)) : store.nodes;
  const draft = promptFrom(chosen, nodes.filter((n) => n.kind === 'text').map((n) => n.text));
  if (!draft) {
    toast(t('Add notes or tags to the board first.'), 'info', { key: 'board-prompt' });
    return false;
  }
  const have = promptStore.get('image').text.trim();
  toImage({ text: have ? `${have}\n${draft}` : draft });
  toast(t('Prompt drafted from the board.'), 'success', { key: 'board-prompt' });
  return true;
}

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
