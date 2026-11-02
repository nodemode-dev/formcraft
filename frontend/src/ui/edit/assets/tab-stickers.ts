import { STICKER_SHAPES, normaliseStickerKey, searchStickers, stickerKey, stickerRaster } from '../../../engine/edit/stickers';
import { makeSticker } from '../../../engine/edit/elements';
import { confirmAction } from '../../dialogs';
import { el, q, setClass, setHidden } from '../../dom';
import { t } from '../../i18n';
import { eaIcon } from './icons';
import { debounce, readJson, writeJson, type TabBuild } from './util';

const RECENT_KEY = 'formcraft.edit.stickers.recent';
const RECENT_MAX = 50;

export const buildStickers: TabBuild = (page, ctx) => {
  page.innerHTML =
    `<div class="fc-ea-bar"><label class="fc-ea-find">${eaIcon('search', 14)}<input type="search" placeholder="${t('Search stickers')}" aria-label="${t('Search stickers')}" autocomplete="off" spellcheck="false"></label></div>` +
    `<div class="fc-ea-chips"><button class="fc-ea-chip is-on" type="button" data-set="all">${t('All')}</button><button class="fc-ea-chip" type="button" data-set="shapes">${t('Shapes')}</button></div>` +
    `<div class="fc-ea-scroll"><div class="fc-ea-block" data-k="recent-head"><span class="fc-ep-section">${t('Recent')}</span><button class="fc-ea-chip" type="button" data-act="clear">${t('Clear')}</button></div>` +
    `<div class="fc-ea-grid" data-k="recent"></div><div class="fc-ep-section" data-k="all-head">${t('Shapes')}</div><div class="fc-ea-grid" data-k="all"></div>` +
    `<p class="fc-ea-status" hidden>${t('No stickers found.')}</p></div>`;
  const find = q<HTMLInputElement>(page, 'input');
  const chips = Array.from(page.querySelectorAll<HTMLElement>('[data-set]'));
  const recentHead = q(page, '[data-k="recent-head"]');
  const recentGrid = q(page, '[data-k="recent"]');
  const allGrid = q(page, '[data-k="all"]');
  const allHead = q(page, '[data-k="all-head"]');
  const none = q(page, '.fc-ea-status');
  let recent = readJson<string[]>(RECENT_KEY, []).map(normaliseStickerKey).filter((k): k is string => k !== null).slice(0, RECENT_MAX);

  const tile = (key: string, label: string): HTMLElement => {
    const node = el<HTMLButtonElement>(`<button class="fc-ea-tile" type="button" data-key="${key}" title="${label}"><span class="fc-ea-tile-art"><canvas width="96" height="96"></canvas></span><span class="fc-ea-tile-name"></span></button>`);
    q(node, '.fc-ea-tile-name').textContent = label;
    const canvas = q<HTMLCanvasElement>(node, 'canvas');
    const raster = stickerRaster(key, 96);
    const ctx2 = canvas.getContext('2d');
    if (raster && ctx2) ctx2.drawImage(raster.canvas as CanvasImageSource, 0, 0, 96, 96);
    return node;
  };

  const labelOf = (key: string): string => STICKER_SHAPES.find((s) => stickerKey(s.name) === key)?.label ?? key;
  const nodes = new Map<string, HTMLElement>();
  for (const s of STICKER_SHAPES) {
    const n = tile(stickerKey(s.name), s.label);
    nodes.set(stickerKey(s.name), n);
    allGrid.appendChild(n);
  }

  const paintRecent = (): void => {
    recentGrid.replaceChildren(...recent.map((k) => tile(k, labelOf(k))));
    setHidden(recentHead, recent.length === 0);
    setHidden(recentGrid, recent.length === 0);
  };

  let set = 'all';
  const paint = (): void => {
    const hits = new Set(searchStickers(find.value).map((s) => stickerKey(s.name)));
    for (const [k, n] of nodes) setHidden(n, !hits.has(k));
    const searching = find.value.trim().length > 0;
    setHidden(none, hits.size > 0);
    setHidden(recentHead, searching || recent.length === 0);
    setHidden(recentGrid, searching || recent.length === 0);
    setHidden(allHead, false);
    for (const c of chips) setClass(c, 'is-on', c.dataset.set === set);
  };

  const bump = (key: string): void => {
    recent = [key, ...recent.filter((k) => k !== key)].slice(0, RECENT_MAX);
    writeJson(RECENT_KEY, recent);
    paintRecent();
    paint();
  };

  const add = (e: Event): void => {
    const node = (e.target as Element).closest<HTMLElement>('.fc-ea-tile');
    const key = node?.dataset.key;
    if (!key) return;
    const clip = makeSticker(key, labelOf(key));
    const id = ctx.store.addElement(clip, ctx.transport.playhead, 'first-available');
    ctx.store.select([id]);
    bump(key);
  };
  allGrid.addEventListener('click', add);
  recentGrid.addEventListener('click', add);

  const debounced = debounce(paint, 120);
  find.addEventListener('input', () => debounced.call());
  for (const c of chips) {
    c.addEventListener('click', () => {
      set = c.dataset.set ?? 'all';
      paint();
    });
  }
  q(page, '[data-act="clear"]').addEventListener('click', () => {
    void confirmAction('Clear recent stickers?', t('The recent list will be emptied.'), 'Clear', true).then((ok) => {
      if (!ok) return;
      recent = [];
      writeJson(RECENT_KEY, recent);
      paintRecent();
      paint();
    });
  });

  paintRecent();
  paint();
};
