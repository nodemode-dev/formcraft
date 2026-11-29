import '../../../styles/library-studio.css';
import '../../../styles/library-modal.css';
import '../../../styles/about.css';
import './starter.css';
import { commands } from '../../../engine/commands';
import type { Media } from '../../../io/api';
import { openExternal } from '../../board/shell/media';
import { Dialog } from '../../dialogs';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { t, tn } from '../../i18n';
import { icon } from '../../icons';
import { ContextMenu, type MenuRow } from '../context-menu';
import { SEARCH_MS, thumbWidth } from '../grid-shared';
import { VirtualGrid } from '../virtual-grid';
import { asMedia, licenceLabel, listStarter, starterFileUrl, starterLicenceUrl, starterThumbUrl, type StarterItem, type StarterKind, type StarterPack } from './api-starter';
import { dropQueue, onRendered, renderedStamp, wantThumbs } from './starter-thumbs';
import { addToLibrary, trackStudios, useInStudio } from './starter-use';

export interface StarterOptions { kinds?: StarterKind[]; max?: number; title?: string; pick?: boolean }

interface KindTab { id: string; label: string; kinds: StarterKind[] }

const TABS: KindTab[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: '3d', label: '3D', kinds: ['3d'] },
  { id: 'texture', label: 'Textures', kinds: ['texture'] },
  { id: 'hdri', label: 'HDRIs', kinds: ['hdri'] },
  { id: 'image', label: 'Images', kinds: ['image', 'sprite'] },
  { id: 'video', label: 'Video', kinds: ['video'] },
  { id: 'audio', label: 'Audio', kinds: ['audio'] },
];

const PAGE = 120;
const COLUMNS = 6;
const HOVER_MS = 260;
const KIND_WORD: Record<StarterKind, string> = { '3d': '3D model', texture: 'Texture', hdri: 'HDRI', image: 'Image', sprite: 'Sprite', video: 'Video', audio: 'Sound' };

const rigged = new Set<string>();

class StarterGrid extends VirtualGrid {}
Object.defineProperty(StarterGrid.prototype, 'url', {
  value(this: { cols: number }, m: Media): string {
    return starterThumbUrl(m.id, thumbWidth(this.cols)) + renderedStamp(m.id);
  },
});
const baseBind = (VirtualGrid.prototype as unknown as { bind(tile: { node: HTMLElement; badge: HTMLElement }, i: number): void }).bind;
Object.defineProperty(StarterGrid.prototype, 'bind', {
  value(this: unknown, tile: { node: HTMLElement; badge: HTMLElement }, i: number): void {
    baseBind.call(this, tile, i);
    if (!rigged.has(tile.node.dataset.id ?? '')) return;
    setText(tile.badge, t('Rigged'));
    setHidden(tile.badge, false);
  },
});

class StarterPicker extends Dialog {
  private opts: StarterOptions = {};
  private tab = 'all';
  private category = '';
  private term = '';
  private run = 0;
  private loaded = 0;
  private total = 0;
  private busy = false;
  private packs = new Map<string, StarterPack>();
  private readonly items = new Map<string, StarterItem>();
  private settle: ((items: Media[]) => void) | null = null;
  private searchTimer = 0;
  private hoverTimer = 0;
  private hoverId = '';
  private readonly menu = new ContextMenu();
  private readonly grid: StarterGrid;
  private readonly tabsEl: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly qInput: HTMLInputElement;
  private readonly countEl: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly audio: HTMLAudioElement;
  private readonly aboutBtn: HTMLButtonElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly addBtn: HTMLButtonElement;

  constructor() {
    super('Starter library', 1080);
    this.frame.classList.add('fc-lib-dlg', 'fc-st-dlg');
    this.grid = new StarterGrid({
      selection: () => this.paintButtons(),
      open: (m) => void this.primary([m.id]),
      menu: (x, y) => this.openMenu(x, y),
      favorite: () => undefined,
      more: () => void this.pull(this.run),
      remove: () => undefined,
      drag: () => undefined,
    });
    this.grid.setGrouped(false);
    this.grid.setColumns(COLUMNS);
    const root = el(
      `<div class="fc-lib fc-st">` +
        `<div class="fc-lib-bar"><div class="fc-lib-tabs" role="tablist" aria-label="${t('Kinds')}">` +
        TABS.map((d) => `<button class="fc-lib-tab" type="button" role="tab" data-kind="${d.id}" data-en="${d.label}">${t(d.label)}</button>`).join('') +
        `</div><label class="fc-lib-search">${icon('search', 14)}<input class="fc-lib-q" type="search" spellcheck="false" autocomplete="off" data-en-ph="Search name or tag" placeholder="${t('Search name or tag')}" aria-label="${t('Search the starter library')}"></label>` +
        `<span class="fc-st-count" role="status" aria-live="polite"></span></div>` +
        `<div class="fc-st-chips" role="toolbar" aria-label="${t('Categories')}"></div>` +
        `<div class="fc-st-stage"><p class="fc-st-empty" hidden></p>` +
        `<video class="fc-st-preview" muted loop playsinline preload="none" hidden></video></div>` +
        `<p class="cv-note fc-st-note" data-en="Everything here is CC0 or public domain: free to use for anything, no credit needed. formcraft keeps the source with each item you add.">${t('Everything here is CC0 or public domain: free to use for anything, no credit needed. formcraft keeps the source with each item you add.')}</p>` +
        `</div>`,
    );
    this.tabsEl = q(root, '.fc-lib-tabs');
    this.chips = q(root, '.fc-st-chips');
    this.qInput = q<HTMLInputElement>(root, '.fc-lib-q');
    this.countEl = q(root, '.fc-st-count');
    this.empty = q(root, '.fc-st-empty');
    this.stage = q(root, '.fc-st-stage');
    this.video = q<HTMLVideoElement>(root, '.fc-st-preview');
    this.audio = new Audio();
    this.audio.preload = 'none';
    this.stage.insertBefore(this.grid.el, this.empty);
    this.body.append(root);
    this.aboutBtn = this.button('About this asset', 'ghost', () => this.about());
    this.useBtn = this.button('Use in current studio', '', () => void this.useSelected());
    this.addBtn = this.button('Add to library', 'primary', () => void this.primary(Array.from(this.grid.picked.keys())));
    this.tabsEl.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-kind]')?.dataset.kind;
      if (id && id !== this.tab) {
        this.tab = id;
        this.category = '';
        this.reload();
      }
    });
    this.chips.addEventListener('click', (e) => {
      const chip = (e.target as Element).closest<HTMLElement>('[data-cat]');
      if (!chip) return;
      const cat = chip.dataset.cat ?? '';
      this.category = this.category === cat ? '' : cat;
      this.reload();
    });
    this.qInput.addEventListener('input', () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        this.term = this.qInput.value.trim();
        this.reload();
      }, SEARCH_MS);
    });
    this.stage.addEventListener('pointerover', (e) => this.hover(e));
    this.stage.addEventListener('pointerleave', () => this.stopPreview());
    this.grid.el.addEventListener('scroll', () => this.stopPreview(), { passive: true });
    onRendered((uid) => (this.grid as unknown as { coverArrived(id: string): void }).coverArrived(uid));
    this.onClose = () => {
      dropQueue();
      this.stopPreview();
      this.grid.clearSelection();
      const done = this.settle;
      this.settle = null;
      done?.([]);
    };
  }

  show(opts: StarterOptions): Promise<Media[]> {
    this.settle?.([]);
    this.opts = opts;
    const allowed = this.allowedTabs();
    if (!allowed.some((d) => d.id === this.tab)) this.tab = allowed[0]?.id ?? 'all';
    for (const b of this.tabsEl.querySelectorAll<HTMLElement>('[data-kind]')) setHidden(b, !allowed.some((d) => d.id === b.dataset.kind));
    const addLabel = opts.pick ? 'Add and use' : 'Add to library';
    this.addBtn.dataset.en = addLabel;
    setText(this.addBtn, t(addLabel));
    setHidden(this.useBtn, !!opts.pick);
    this.setTitle(opts.title ?? 'Starter library');
    const result = new Promise<Media[]>((resolve) => {
      this.settle = resolve;
    });
    this.open(this.qInput);
    this.reload();
    return result;
  }

  private allowedTabs(): KindTab[] {
    const only = this.opts.kinds;
    if (!only?.length) return TABS;
    const list = TABS.filter((d) => d.id !== 'all' && d.kinds.some((k) => only.includes(k)));
    return list.length > 1 ? [TABS[0], ...list] : list;
  }

  private kinds(): StarterKind[] {
    const tab = TABS.find((d) => d.id === this.tab);
    if (tab && tab.kinds.length) return tab.kinds;
    return this.opts.kinds ?? [];
  }

  private paintTabs(): void {
    for (const b of this.tabsEl.querySelectorAll<HTMLElement>('[data-kind]')) {
      const on = b.dataset.kind === this.tab;
      setClass(b, 'is-active', on);
      setAttr(b, 'aria-selected', on ? 'true' : 'false');
    }
  }

  private reload(): void {
    this.paintTabs();
    this.stopPreview();
    this.loaded = 0;
    this.total = 0;
    this.items.clear();
    this.grid.clearSelection();
    void this.pull(++this.run, true);
  }

  private async pull(run: number, first = false): Promise<void> {
    if (this.busy && !first) return;
    if (!first && this.loaded >= this.total) return;
    this.busy = true;
    try {
      const page = await listStarter({ kinds: this.kinds(), category: this.category, q: this.term, offset: first ? 0 : this.loaded, limit: PAGE });
      if (run !== this.run) return;
      this.packs = new Map(page.packs.map((p) => [p.id, p]));
      for (const item of page.items) {
        this.items.set(item.uid, item);
        if (item.rigged) rigged.add(item.uid);
      }
      wantThumbs(page.items);
      const list = page.items.map(asMedia);
      if (first) this.grid.setItems(list, page.total);
      else this.grid.append(list, page.total);
      this.loaded = (first ? 0 : this.loaded) + page.items.length;
      this.total = page.total;
      if (first) this.paintChips(page.categories);
      this.paintEmpty(page.available, page.packs.length);
    } catch (err) {
      if (run !== this.run) return;
      if (first) this.grid.setItems([], 0);
      this.paintEmpty(true, 0, err instanceof Error ? err.message : t('The starter library could not be read.'));
    } finally {
      if (run === this.run) this.busy = false;
      this.paintButtons();
    }
  }

  private paintChips(cats: Array<{ name: string; count: number }>): void {
    const html = cats.length > 1 || this.category
      ? cats.map((c) => `<button class="fc-st-chip${c.name === this.category ? ' is-active' : ''}" type="button" data-cat="${escapeHtml(c.name)}" aria-pressed="${c.name === this.category}">${escapeHtml(c.name)}<span class="fc-st-chipn">${c.count}</span></button>`).join('')
      : '';
    this.chips.innerHTML = html;
  }

  private paintEmpty(available: boolean, packs: number, error = ''): void {
    const none = this.total === 0;
    setHidden(this.empty, !none);
    if (none) {
      setText(this.empty, error || (!available || packs === 0 ? t('No starter packs are in this build.') : t('Nothing matches. Try another kind, category or search.')));
    }
    setText(this.countEl, this.total ? tn(this.total, '1 item', `${this.total} items`) : '');
  }

  private picked(): StarterItem[] {
    return Array.from(this.grid.picked.keys()).map((id) => this.items.get(id)).filter((x): x is StarterItem => !!x);
  }

  private paintButtons(): void {
    const n = this.grid.picked.size;
    const max = this.opts.pick ? this.opts.max ?? 1 : Number.MAX_SAFE_INTEGER;
    setDisabled(this.addBtn, n === 0 || n > max);
    setDisabled(this.useBtn, n !== 1);
    setDisabled(this.aboutBtn, n !== 1);
  }

  private async primary(ids: string[]): Promise<void> {
    const chosen = ids.map((id) => this.items.get(id)).filter((x): x is StarterItem => !!x);
    if (!chosen.length) return;
    if (this.opts.pick) {
      const limit = this.opts.max ?? 1;
      const added: Media[] = [];
      lastPicked = [];
      for (const item of chosen.slice(0, limit)) {
        const m = await addToLibrary(item, true);
        if (m) {
          added.push(m);
          lastPicked.push(item);
        }
      }
      if (!added.length) return;
      const done = this.settle;
      this.settle = null;
      this.close();
      done?.(added);
      return;
    }
    let ok = 0;
    for (const item of chosen) if (await addToLibrary(item, true)) ok++;
    if (ok) this.flash(tn(ok, 'Added 1 item to your library.', `Added ${ok} items to your library.`));
  }

  private flash(text: string): void {
    void import('../../toasts').then(({ toast }) => toast(text, 'success', { key: 'starter-added' }));
  }

  private async useSelected(): Promise<void> {
    const [item] = this.picked();
    if (!item) return;
    this.close();
    await useInStudio(item);
  }

  private openMenu(x: number, y: number): void {
    const one = this.picked().length === 1;
    const rows: MenuRow[] = [
      { id: 'add', label: t('Add to library'), icon: 'plus', run: () => void this.primary(Array.from(this.grid.picked.keys())) },
    ];
    if (!this.opts.pick) rows.push({ id: 'use', label: t('Use in current studio'), icon: 'create', disabled: !one, run: () => void this.useSelected() });
    rows.push('-', { id: 'about', label: t('About this asset'), icon: 'info', disabled: !one, run: () => this.about() });
    this.menu.open(x, y, rows, this.grid.el);
  }

  private about(): void {
    const [item] = this.picked();
    if (item) showAbout(item, this.packs.get(item.pack));
  }

  private hover(e: PointerEvent): void {
    const tile = (e.target as Element).closest<HTMLElement>('.fc-ls-tile');
    const id = tile?.dataset.id ?? '';
    if (id === this.hoverId) return;
    this.stopPreview();
    const item = id ? this.items.get(id) : undefined;
    if (!tile || !item || (item.mediaKind !== 'video' && item.mediaKind !== 'audio')) return;
    this.hoverId = id;
    this.hoverTimer = window.setTimeout(() => this.startPreview(tile, item), HOVER_MS);
  }

  private startPreview(tile: HTMLElement, item: StarterItem): void {
    if (this.hoverId !== item.uid) return;
    const url = starterFileUrl(item.uid);
    if (item.mediaKind === 'audio') {
      this.audio.src = url;
      void this.audio.play().catch(() => undefined);
      tile.classList.add('fc-st-playing');
      return;
    }
    const box = this.stage.getBoundingClientRect();
    const r = tile.getBoundingClientRect();
    this.video.style.translate = `${r.left - box.left}px ${r.top - box.top}px`;
    this.video.style.width = `${r.width}px`;
    this.video.style.height = `${r.height}px`;
    this.video.src = url;
    setHidden(this.video, false);
    void this.video.play().catch(() => undefined);
  }

  private stopPreview(): void {
    window.clearTimeout(this.hoverTimer);
    if (this.hoverId) this.stage.querySelector(`.fc-st-playing`)?.classList.remove('fc-st-playing');
    this.hoverId = '';
    if (!this.video.hidden) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      setHidden(this.video, true);
    }
    if (this.audio.src) {
      this.audio.pause();
      this.audio.removeAttribute('src');
    }
  }
}

function aboutRow(label: string, value: string): string {
  return `<div class="fc-about-row"><dt>${escapeHtml(t(label))}</dt><dd class="fc-about-val">${value}</dd></div>`;
}

function evidenceLinks(text: string | undefined): string[] {
  return [...new Set((text ?? '').match(/https?:\/\/[^\s,;()]+/g) ?? [])].filter((u) => !/[<>{}]/.test(u));
}

function showAbout(item: StarterItem, pack: StarterPack | undefined): void {
  const d = new Dialog('About this asset', 480);
  const source = pack?.sourceUrl ?? '';
  d.body.append(
    el(
      `<dl class="fc-about-grid fc-st-about">` +
        aboutRow('Name', escapeHtml(item.name)) +
        aboutRow('Kind', escapeHtml(t(KIND_WORD[item.kind]))) +
        aboutRow('Category', escapeHtml(item.category)) +
        (Object.keys(item.maps ?? {}).length ? aboutRow('Maps', escapeHtml(Object.keys(item.maps).join(', '))) : '') +
        (item.rigged ? aboutRow('Rig', escapeHtml(t('Rigged'))) : '') +
        (item.animations?.length ? aboutRow('Animations', escapeHtml(item.animations.join(', '))) : '') +
        aboutRow('Pack', escapeHtml(pack?.name ?? item.pack)) +
        aboutRow('Licence', `<a class="fc-st-link" href="${starterLicenceUrl(item.pack)}" data-local="1">${escapeHtml(t(licenceLabel(pack?.licence)))}</a>`) +
        (evidenceLinks(pack?.licenceEvidence).length ? aboutRow('Licence evidence', evidenceLinks(pack?.licenceEvidence).map((u) => `<a class="fc-st-link" href="${escapeHtml(u)}">${escapeHtml(u)}</a>`).join('<br>')) : '') +
        aboutRow('Author', escapeHtml(pack?.author ?? '')) +
        (item.sourcePage && /^https?:\/\//.test(item.sourcePage) ? aboutRow('Asset page', `<a class="fc-st-link" href="${escapeHtml(item.sourcePage)}">${escapeHtml(item.sourcePage)}</a>`) : '') +
        aboutRow('Source', /^https?:\/\//.test(source) ? `<a class="fc-st-link" href="${escapeHtml(source)}">${escapeHtml(source)}</a>` : escapeHtml(source)) +
        aboutRow('Version', escapeHtml(pack?.version ?? '')) +
        aboutRow('Retrieved', escapeHtml(pack?.retrieved ?? '')) +
        `</dl>`,
    ),
    el(`<p class="cv-note">${escapeHtml(t(!pack || pack.licence === 'CC0-1.0' ? 'CC0 needs no credit. formcraft records the licence, author and source on the library item when you add it.' : 'Public domain needs no credit. formcraft records the licence, author and source on the library item when you add it.'))}</p>`),
  );
  d.body.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a.fc-st-link');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.local) window.open(a.href, '_blank', 'noopener');
    else void openExternal(a.href);
  });
  d.button('OK', 'primary', () => d.close());
  d.onClose = () => d.scrim.remove();
  d.open();
}

let picker: StarterPicker | null = null;
let lastPicked: StarterItem[] = [];

export function openStarterPicker(opts: StarterOptions = {}): Promise<Media[]> {
  picker ??= new StarterPicker();
  return picker.show(opts);
}

const KIND_SET = new Set<string>(['3d', 'texture', 'hdri', 'image', 'sprite', 'video', 'audio']);
const FROM_LIBRARY_TAB: Record<string, StarterKind[]> = { image: ['image', 'texture', 'sprite', 'hdri'], video: ['video'], audio: ['audio'], '3d': ['3d'] };

export function kindsFrom(raw: string | undefined): StarterKind[] {
  return (raw ?? '').split(',').map((s) => s.trim()).filter((s): s is StarterKind => KIND_SET.has(s));
}

export async function starterInto(target: 'scene' | 'edit'): Promise<void> {
  const kinds: StarterKind[] = target === 'scene' ? ['3d', 'hdri', 'image'] : ['video', 'audio', 'image'];
  const title = target === 'scene' ? 'Add to the scene' : 'Add to the edit';
  const added = await openStarterPicker({ kinds, pick: true, max: 24, title });
  if (!added.length) return;
  const items = lastPicked;
  if (target === 'edit') {
    const [{ queueForEdit }, { studios }] = await Promise.all([import('../../../engine/edit-handoff'), import('../../../engine/studios')]);
    queueForEdit(added.map((m) => m.id));
    studios.activate('edit');
    return;
  }
  const { useInStudio } = await import('./starter-use');
  for (const item of items) await useInStudio(item, 'scene');
}

async function intoLibraryPicker(modal: HTMLElement): Promise<void> {
  const shown = Array.from(modal.querySelectorAll<HTMLElement>('.fc-lib-tab[data-tab]')).filter((b) => !b.hidden).map((b) => b.dataset.tab ?? '');
  const kinds = shown.includes('all') ? [] : shown.flatMap((id) => FROM_LIBRARY_TAB[id] ?? []);
  const added = await openStarterPicker({ kinds, pick: true, max: 24, title: 'Add from the starter library' });
  if (!added.length) return;
  const want = new Set(added.map((m) => m.id));
  let tries = 0;
  const select = (): void => {
    for (const tile of modal.querySelectorAll<HTMLElement>('.fc-lib-tile')) {
      const id = tile.dataset.key ?? '';
      if (want.has(id)) {
        want.delete(id);
        if (tile.getAttribute('aria-pressed') !== 'true') tile.click();
      }
    }
    if (want.size && ++tries < 30) window.setTimeout(select, 100);
  };
  select();
}

function boot(): void {
  trackStudios();
  document.addEventListener('click', (e) => {
    const hit = (e.target as Element | null)?.closest?.<HTMLElement>('[data-starter-open]');
    if (!hit) return;
    const to = hit.dataset.starterTo;
    const modal = hit.closest<HTMLElement>('.fc-lib');
    if (to === 'scene' || to === 'edit') void starterInto(to);
    else if (modal && modal.querySelector('.fc-lib-tab[data-tab]')) void intoLibraryPicker(modal);
    else void openStarterPicker({ kinds: kindsFrom(hit.dataset.starterOpen) });
  });
  commands.register({ id: 'library.starter', label: 'Starter library...', group: 'Library', description: 'Browse the bundled CC0 starter library', run: (p) => void openStarterPicker({ kinds: kindsFrom(typeof p?.kinds === 'string' ? p.kinds : '') }) });
  commands.register({ id: 'library.starterCredits', label: 'Starter library credits', group: 'Help', run: () => void import('./starter-credits').then((m) => m.showStarterCredits()) });
}

boot();
