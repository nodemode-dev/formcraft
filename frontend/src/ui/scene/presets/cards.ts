import { el, escapeHtml, q } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { KitApi } from '../contract';
import type { PresetCard } from './catalogue';

export type Thumb = 'idle' | 'busy' | 'ready' | 'none';

export function cardNode(card: PresetCard): HTMLButtonElement {
  const node = el<HTMLButtonElement>(
    `<button type="button" class="fc-pr-card" data-key="${escapeHtml(card.key)}" data-thumb="${card.kit || card.picture ? 'idle' : 'none'}">` +
      `<span class="fc-pr-pic"><span class="fc-pr-glyph">${icon(card.glyph, 24)}</span><img class="fc-pr-img" alt="" draggable="false" decoding="async"></span>` +
      `<span class="fc-pr-name"></span></button>`,
  );
  const name = q(node, '.fc-pr-name');
  if (card.uploaded) {
    name.textContent = card.name;
    node.title = card.description;
  } else {
    name.dataset.en = card.name;
    name.textContent = t(card.name);
    node.dataset.enTitle = card.description;
    node.title = t(card.description);
  }
  return node;
}

export class ThumbLoader {
  private readonly watcher: IntersectionObserver | null;
  private readonly nodes = new Map<Element, PresetCard>();

  constructor(
    private readonly kit: KitApi,
    root: HTMLElement,
  ) {
    this.watcher =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => this.seen(entries), { root, rootMargin: '160px 0px' })
        : null;
  }

  watch(card: PresetCard, node: HTMLElement): void {
    if (!card.kit && !card.picture) return;
    this.nodes.set(node, card);
    if (this.watcher) this.watcher.observe(node);
    else void this.load(node, card);
  }

  forget(node: HTMLElement): void {
    this.watcher?.unobserve(node);
    this.nodes.delete(node);
  }

  private seen(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = this.nodes.get(entry.target);
      if (card) void this.load(entry.target as HTMLElement, card);
    }
  }

  private async load(node: HTMLElement, card: PresetCard): Promise<void> {
    if (node.dataset.thumb !== 'idle') return;
    node.dataset.thumb = 'busy';
    this.watcher?.unobserve(node);
    try {
      const url = card.picture ?? (await this.kit.thumb(card.kit?.id ?? ''));
      const img = q<HTMLImageElement>(node, '.fc-pr-img');
      img.src = url;
      await img.decode();
      node.dataset.thumb = 'ready';
    } catch {
      node.dataset.thumb = 'none';
    }
  }
}
