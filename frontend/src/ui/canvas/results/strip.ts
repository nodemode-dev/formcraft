import type { ResultBundle } from '../../../engine/canvas/types';
import { mediaThumbUrl } from '../../../io/api';
import { confirmAction } from '../../dialogs';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { setBaseMedia } from '../base/base-image';
import type { CanvasContext } from '../context';

const THUMB = 160;

type Tile =
  | { key: string; kind: 'pending'; bundle: Readonly<ResultBundle> }
  | { key: string; kind: 'media'; bundle: Readonly<ResultBundle>; media: string }
  | { key: string; kind: 'failed'; bundle: Readonly<ResultBundle> }
  | { key: string; kind: 'rule' };

const SHELL =
  `<aside class="fc-cg-hist" aria-label="${t('Results')}" data-en-aria="Results">` +
  `<div class="fc-cg-hist-head" data-en-title="Results" title="${t('Results')}">${icon('history', 16)}</div>` +
  `<div class="fc-cg-hist-list" role="list" tabindex="-1"></div>` +
  `<p class="fc-cg-hist-empty" data-en="Results appear here.">${t('Results appear here.')}</p>` +
  `<button class="cv-btn fc-cg-reset-all" type="button" data-en-title="Clear the history, the base picture and every layer" title="${t('Clear the history, the base picture and every layer')}">${icon('refresh', 14)}<span data-en="Reset all">${t('Reset all')}</span></button>` +
  `</aside>`;

export function tiles(ctx: CanvasContext): Tile[] {
  const out: Tile[] = [];
  const view = ctx.store.resultsView();
  const pending = view.filter((b) => b.status === 'pending');
  const rest = view.filter((b) => b.status !== 'pending');
  for (const b of pending) for (let i = 0; i < Math.max(1, b.count); i += 1) out.push({ key: i === 0 ? `p:${b.id}` : `p:${b.id}:${i}`, kind: 'pending', bundle: b });
  if (pending.length && rest.length) out.push({ key: 'rule', kind: 'rule' });
  for (const b of rest) {
    if (b.status === 'failed') out.push({ key: `f:${b.id}`, kind: 'failed', bundle: b });
    else for (const m of b.media) out.push({ key: `m:${b.id}:${m}`, kind: 'media', bundle: b, media: m });
  }
  return out;
}

export function mountResults(ctx: CanvasContext): HTMLElement {
  const root = el(SHELL);
  const list = q(root, '.fc-cg-hist-list');
  const empty = q(root, '.fc-cg-hist-empty');
  const resetAll = q<HTMLButtonElement>(root, '.fc-cg-reset-all');
  ctx.slots.right.append(root);
  let first = '';
  let loading = '';

  const baseMedia = (): string => (ctx.store.base?.kind === 'media' ? ctx.store.base.$media : '');

  const make = (tile: Tile): HTMLElement => {
    if (tile.kind === 'rule') return el('<div class="fc-cg-rule" role="separator"></div>');
    const node = el(
      `<div class="fc-cg-tile" role="listitem"><button class="fc-cg-tile-main" type="button"><img class="fc-cg-tile-img" alt="" draggable="false" decoding="async">` +
        `<span class="fc-cg-tile-spin">${icon('loading', 20)}</span><span class="fc-cg-tile-warn">${icon('warning', 20)}</span></button>` +
        `<button class="fc-cg-tile-del" type="button"><span class="fc-cg-tile-x"></span>${icon('trash', 14)}</button></div>`,
    );
    node.dataset.key = tile.key;
    paint(node, tile);
    return node;
  };

  const paint = (node: HTMLElement, tile: Tile): void => {
    if (tile.kind === 'rule') return;
    const img = q<HTMLImageElement>(node, '.fc-cg-tile-img');
    const main = q<HTMLButtonElement>(node, '.fc-cg-tile-main');
    const del = q<HTMLButtonElement>(node, '.fc-cg-tile-del');
    node.dataset.kind = tile.kind;
    node.dataset.bundle = tile.bundle.id;
    const src = tile.kind === 'media' ? mediaThumbUrl(tile.media, THUMB) : tile.kind === 'pending' && baseMedia() ? mediaThumbUrl(baseMedia(), 64) : '';
    if (img.dataset.src !== src) {
      img.dataset.src = src;
      if (src) img.src = src;
      else img.removeAttribute('src');
    }
    setHidden(img, !src);
    const count = tile.bundle.count;
    setText(q(node, '.fc-cg-tile-x'), tile.kind === 'failed' && count > 1 ? `x${count}` : '');
    const current = tile.kind === 'media' && tile.media === baseMedia();
    setClass(node, 'is-current', current);
    setClass(node, 'is-loading', tile.kind === 'media' && tile.media === loading);
    node.dataset.media = tile.kind === 'media' ? tile.media : '';
    let label: string;
    if (tile.kind === 'pending') label = t('Generating. Remove from the history.');
    else if (tile.kind === 'failed') label = tile.bundle.error ?? t('Generation failed');
    else label = tile.bundle.prompt ? tile.bundle.prompt : t('Use this picture as the base');
    setAttr(main, 'title', label);
    setAttr(main, 'aria-label', tile.kind === 'media' ? t('Use this picture as the base') : label);
    setAttr(del, 'aria-label', tile.kind === 'pending' ? t('Remove pending generation') : t('Remove from the history'));
    setAttr(del, 'title', tile.kind === 'pending' ? t('Remove pending generation') : t('Remove from the history'));
    setAttr(main, 'aria-current', current ? 'true' : null);
  };

  const render = (): void => {
    const items = tiles(ctx);
    patchList(list, items, { key: (x) => x.key, create: make, update: paint });
    setHidden(empty, items.length > 0);
    setHidden(list, items.length === 0);
    const head = items[0]?.key ?? '';
    if (head !== first) {
      if (first !== '' || head !== '') list.scrollTop = 0;
      first = head;
    }
    setDisabled(resetAll, !ctx.store.base && ctx.store.results.length === 0);
  };

  const remove = async (tile: Tile): Promise<void> => {
    if (tile.kind === 'rule') return;
    const b = tile.bundle;
    if (b.status === 'pending') {
      const ok = await confirmAction('Remove pending generation', t('The run may still finish and land in your library. It will not be added to this history.'), 'Remove', true);
      if (ok) ctx.store.removeBundle(b.id);
      return;
    }
    if (b.status === 'done') {
      const ok = await confirmAction('Remove images', t('These images leave the history only. They stay in your library.'), 'Remove', true);
      if (!ok) return;
      const base = baseMedia();
      const only = ctx.store.results.length === 1 && ctx.store.pending.length === 0 && base !== '' && b.media.includes(base);
      ctx.store.removeBundle(b.id);
      if (only) ctx.store.resetAll();
      return;
    }
    ctx.store.removeBundle(b.id);
  };

  list.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const node = target?.closest<HTMLElement>('.fc-cg-tile');
    if (!target || !node) return;
    const tile = tiles(ctx).find((x) => x.key === node.dataset.key);
    if (!tile || tile.kind === 'rule') return;
    if (target.closest('.fc-cg-tile-del')) {
      void remove(tile);
      return;
    }
    if (tile.kind === 'failed') {
      ctx.toast(tile.bundle.error ?? t('Generation failed'), 'error', { key: 'canvas-result-failed' });
      return;
    }
    if (tile.kind !== 'media' || loading) return;
    if (tile.media === baseMedia()) return;
    loading = tile.media;
    render();
    void setBaseMedia(ctx, tile.media).finally(() => {
      loading = '';
      render();
    });
  });

  resetAll.addEventListener('click', () => {
    void (async () => {
      const ok = await confirmAction('Reset all', t('This clears the history, the base picture, every layer, the mask and every waiting run. Your library is not touched.'), 'Reset all', true);
      if (ok) ctx.store.resetAll();
    })();
  });

  ctx.store.on('results', render);
  ctx.store.on('base', render);
  ctx.store.on('reset', render);
  onLanguage(() => {
    relabel(root);
    render();
  });
  render();
  return root;
}
