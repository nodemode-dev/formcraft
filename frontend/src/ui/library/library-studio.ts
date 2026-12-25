import { queueForEdit } from '../../engine/edit-handoff';
import { studios } from '../../engine/studios';
import { getMedia, mediaThumbUrl, type Media, type MediaKind, type MediaSort } from '../../io/api';
import { tidyMedia, type Folder } from '../../io/api-library';
import { onCollection, onConnection, onLibrary } from '../../io/events';
import { el, isMac, patchList, pendingClass, q, setAttr, setClass, setDisabled, setHidden, setHtml, setStyleVar, setText, swapMedia, type Disposer } from '../dom';
import { formFactor } from '../android';
import { onLanguage, relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { inDesktop } from '../prefs';
import { encoderOffered } from '../rendering';
import { openUploadDialog } from '../upload/upload-dialog';
import { openCharacters } from './characters';
import { addListToBoard, applies, openResultMenu, runResultAction } from '../feed/result-actions';
import { ContextMenu, type MenuRow } from './context-menu';
import { beginDrag } from './drag';
import { CHUNK_MAX, COL_MAX, COL_MIN, PAGE, Pager, SEARCH_MS, folderColor, newer, readColumns, readPref, thumbKind, writePref, type PagerFilter } from './grid-shared';
import { LibraryActions, type ActionView } from './library-actions';
import { LibrarySidebar } from './library-sidebar';
import { library } from './library-store';
import { VirtualGrid } from './virtual-grid';
import '../../styles/library-studio.css';

const KEY_COLUMNS = 'formcraft.library.studio.columns';
const KEY_FIT = 'formcraft.library.studio.fit';
const KEY_SORT = 'formcraft.library.studio.sort';
const KEY_VIEW = 'formcraft.library.studio.view';
const KEY_SIDE = 'formcraft.library.studio.side';

const PREFETCH_CAP = 20000;
const CHANGE_MS = 120;
const CHANGE_MAX = 60;
const SOFT_MS = 300;
const GHOST_THUMB = 128;

const TITLES: Record<string, string> = {
  all: 'All',
  'kind:image': 'Images',
  'kind:video': 'Videos',
  'kind:audio': 'Audio',
  'kind:model': '3D models',
  'kind:splat': 'Worlds',
  favorites: 'Favourites',
  'source:generated': 'Generated',
  'source:import': 'Uploads',
  folders: 'Folders',
  nofolder: 'No folder',
  hidden: 'Hidden',
};

const SORTS: ReadonlyArray<readonly [MediaSort, string]> = [
  ['new', 'Newest first'],
  ['old', 'Oldest first'],
  ['name', 'Name'],
  ['size', 'Size'],
];

const key = (name: string): string => name.normalize('NFC').toLowerCase();

interface Crumb { id: string; label: string; view: string; kind: 'link' | 'here' | 'sep' }
interface Card { id: string; folder: Folder | null }

function specOf(view: string): { kinds: Array<MediaKind | undefined>; filter: PagerFilter } {
  if (view.startsWith('kind:')) return { kinds: [view.slice(5) as MediaKind], filter: {} };
  if (view === 'favorites') return { kinds: [undefined], filter: { favorite: true } };
  if (view === 'source:generated') return { kinds: [undefined], filter: { source: 'generated' } };
  if (view === 'source:import') return { kinds: [undefined], filter: { source: 'import' } };
  if (view.startsWith('folder:')) return { kinds: [undefined], filter: { folder: view.slice(7) } };
  if (view === 'nofolder') return { kinds: [undefined], filter: { folder: 'none' } };
  if (view.startsWith('tag:')) return { kinds: [undefined], filter: { tag: view.slice(4) } };
  if (view === 'hidden') return { kinds: [undefined], filter: { hidden: true } };
  return { kinds: [undefined], filter: {} };
}

function matches(view: string, m: Media): boolean {
  if (view === 'hidden') return m.hidden;
  if (m.hidden) return false;
  if (view.startsWith('kind:')) return m.kind === view.slice(5);
  if (view === 'favorites') return m.favorite;
  if (view === 'source:generated') return m.source === 'generated';
  if (view === 'source:import') return m.source === 'import';
  if (view.startsWith('folder:')) return m.folders.includes(view.slice(7));
  if (view === 'nofolder') return m.folders.length === 0;
  if (view.startsWith('tag:')) return m.tags.some((x) => key(x) === key(view.slice(4)));
  return true;
}

const validView = (view: string): boolean => view in TITLES || view.startsWith('folder:') || view.startsWith('tag:');

class LibraryStudio {
  private view = 'all';
  private term = '';
  private sort: MediaSort = 'new';
  private columns = readColumns(KEY_COLUMNS);
  private contain = readPref(KEY_FIT) === 'contain';
  private pager: Pager | null = null;
  private run = 0;
  private loaded = false;
  private loading = false;
  private fetching = false;
  private failed = '';
  private lost = false;
  private started = false;
  private pending: Disposer | null = null;
  private searchTimer = 0;
  private softTimer = 0;
  private changeTimer = 0;
  private readonly changed = new Set<string>();
  private readonly held = new Map<string, Media>();
  private menuBox: ContextMenu | null = null;

  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sideBtn: HTMLButtonElement;
  private readonly qInput: HTMLInputElement;
  private readonly sortSel: HTMLSelectElement;
  private readonly colsInput: HTMLInputElement;
  private readonly colsNum: HTMLElement;
  private readonly fitBtn: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly newText: HTMLElement;
  private readonly acts: HTMLElement;
  private readonly favBtn: HTMLButtonElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly deselBtn: HTMLButtonElement;
  private readonly strip: HTMLElement;
  private readonly cards: HTMLElement;
  private readonly emptyEl: HTMLElement;
  private readonly emptyTitle: HTMLElement;
  private readonly emptyHint: HTMLElement;
  private readonly emptyBtn: HTMLButtonElement;
  private readonly grid: VirtualGrid;
  private readonly actions: LibraryActions;
  private readonly sidebar: LibrarySidebar;

  constructor(private readonly host: HTMLElement) {
    const saved = readPref(KEY_VIEW);
    if (saved && validView(saved)) this.view = saved;
    const sort = readPref(KEY_SORT);
    if (sort === 'new' || sort === 'old' || sort === 'name' || sort === 'size') this.sort = sort;

    const view: ActionView = {
      folderId: () => (this.view.startsWith('folder:') ? this.view.slice(7) : null),
      lookup: (ids) => ids.map((id) => this.grid.get(id)).filter((m): m is Media => !!m),
      items: () => this.grid.items,
      patch: (next) => this.applyPatch(next),
      drop: (ids) => this.dropIds(ids),
      scrub: (id) => this.scrub(id),
      reload: () => this.soft(0),
      gone: (id) => {
        if (this.view === `folder:${id}`) this.select('folders');
      },
    };
    this.actions = new LibraryActions(view);
    this.grid = new VirtualGrid({
      selection: (sel) => this.paintSelection(sel),
      open: (m) => this.actions.open(m),
      menu: (x, y) => this.openMenu(x, y),
      favorite: (ids, on) => void this.actions.favorite(ids, on),
      more: () => void this.pull(this.run),
      remove: () => void this.actions.remove(Array.from(this.grid.picked.keys())),
      drag: (e, ids) => this.dragTiles(e, ids),
    });
    this.sidebar = new LibrarySidebar({ select: (v) => this.select(v), characters: () => void openCharacters(), menu: () => this.menu() }, this.actions);

    this.root = el(
      `<div class="fc-ls"><section class="fc-ls-main"><header class="fc-ls-bar">` +
        `<button class="cv-icon-btn fc-ls-sidebtn" type="button" aria-pressed="true" data-en-title="Sidebar" title="${t('Sidebar')}" aria-label="${t('Sidebar')}">${icon('sidebar', 16)}</button>` +
        `<h2 class="fc-ls-title"></h2>` +
        `<label class="fc-ls-search">${icon('search', 14)}<input class="fc-ls-q" type="search" spellcheck="false" autocomplete="off" data-en-ph="Search the library" placeholder="${t('Search the library')}" aria-label="${t('Search the library')}"></label>` +
        `<select class="cv-input fc-ls-sort" aria-label="${t('Sort')}">${SORTS.map(([v, l]) => `<option value="${v}" data-en="${l}">${t(l)}</option>`).join('')}</select>` +
        `<div class="fc-ls-view"><input class="fc-ls-cols" type="range" min="${COL_MIN}" max="${COL_MAX}" step="1" aria-label="${t('Columns')}"><span class="fc-ls-colsnum"></span>` +
        `<button class="cv-icon-btn fc-ls-fit" type="button"><span class="fc-ls-fit-cover">${icon('libCover', 16)}</span><span class="fc-ls-fit-contain">${icon('libContain', 16)}</span></button></div>` +
        `<button class="cv-btn cv-btn-primary fc-ls-upload" type="button">${icon('upload', 14)}<span data-en="Upload">${t('Upload')}</span></button></header>` +
        `<div class="fc-ls-selbar"><span class="fc-ls-count is-idle" aria-live="polite"></span>` +
        `<button class="cv-btn fc-ls-newbtn" type="button" hidden>${icon('refresh', 14)}<span></span></button>` +
        `<div class="fc-ls-acts is-off">` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="favorite">${icon('star', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="addto" data-en-title="Add to folder" title="${t('Add to folder')}" aria-label="${t('Add to folder')}">${icon('folderPlus', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="moveto" data-en-title="Move to folder" title="${t('Move to folder')}" aria-label="${t('Move to folder')}">${icon('folderMove', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="leave" hidden data-en-title="Remove from folder" title="${t('Remove from folder')}" aria-label="${t('Remove from folder')}">${icon('folderOpen', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="tags" data-en-title="Tags" title="${t('Tags')}" aria-label="${t('Tags')}">${icon('tag', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="board" data-en-title="Add to board" title="${t('Add to board')}" aria-label="${t('Add to board')}">${icon('board', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act" type="button" data-act="download" data-en-title="Download" title="${t('Download')}" aria-label="${t('Download')}">${icon('download', 16)}</button>` +
        `<button class="cv-icon-btn fc-ls-act is-danger" type="button" data-act="delete" data-en-title="Delete" title="${t('Delete')}" aria-label="${t('Delete')}">${icon('trash', 16)}</button></div>` +
        `<button class="cv-btn cv-btn-ghost fc-ls-desel is-off" type="button" data-en="Clear selection">${t('Clear selection')}</button></div>` +
        `<div class="fc-ls-strip" hidden></div>` +
        `<div class="fc-ls-stage"><div class="fc-ls-folders" hidden></div>` +
        `<div class="fc-ls-empty" hidden><p class="fc-ls-emptytitle"></p><p class="fc-ls-hint"></p><button class="cv-btn cv-btn-primary" type="button"></button>` +
        `<button class="fc-demo-link" type="button" data-demo-for="library" data-en="Open the demo">${t('Open the demo')}</button></div>` +
        `<span class="fc-ls-pending" role="status" data-en="Loading">${t('Loading')}</span></div></section></div>`,
    );
    const main = q(this.root, '.fc-ls-main');
    this.root.insertBefore(this.sidebar.el, main);
    q(this.root, '.fc-ls-stage').insertBefore(this.grid.el, q(this.root, '.fc-ls-folders'));
    this.title = q(this.root, '.fc-ls-title');
    this.sideBtn = q(this.root, '.fc-ls-sidebtn');
    this.qInput = q(this.root, '.fc-ls-q');
    this.sortSel = q(this.root, '.fc-ls-sort');
    this.colsInput = q(this.root, '.fc-ls-cols');
    this.colsNum = q(this.root, '.fc-ls-colsnum');
    this.fitBtn = q(this.root, '.fc-ls-fit');
    this.count = q(this.root, '.fc-ls-count');
    this.newBtn = q(this.root, '.fc-ls-newbtn');
    this.newText = q(this.newBtn, 'span');
    this.acts = q(this.root, '.fc-ls-acts');
    this.favBtn = q(this.root, '[data-act="favorite"]');
    this.leaveBtn = q(this.root, '[data-act="leave"]');
    this.deselBtn = q(this.root, '.fc-ls-desel');
    this.strip = q(this.root, '.fc-ls-strip');
    this.cards = q(this.root, '.fc-ls-folders');
    this.emptyEl = q(this.root, '.fc-ls-empty');
    this.emptyTitle = q(this.emptyEl, '.fc-ls-emptytitle');
    this.emptyHint = q(this.emptyEl, '.fc-ls-hint');
    this.emptyBtn = q(this.emptyEl, 'button');

    this.colsInput.value = String(this.columns);
    this.sortSel.value = this.sort;
    this.grid.setColumns(this.columns);
    this.grid.setContain(this.contain);
    this.grid.setGrouped(this.sort === 'new' || this.sort === 'old');
    setClass(this.root, 'is-side-off', (readPref(KEY_SIDE) ?? (formFactor() === 'phone' ? '0' : '1')) === '0');
    this.paintFit();
    this.wire();
    host.replaceChildren(this.root);
    relabel(this.root);
    this.paintAll();
    this.sidebar.setActive(this.view);
    if (studios.active === 'library') this.start();
  }

  private menu(): ContextMenu {
    this.menuBox ??= new ContextMenu();
    return this.menuBox;
  }

  private wire(): void {
    studios.on('active', (id) => {
      if (id === 'library') this.start();
    });
    onLanguage(() => this.paintAll());
    library.on('change', () => this.libraryChanged());
    onLibrary((ev) => {
      if (!this.started) return;
      if (ev.op === 'added') void this.arrive(ev.id);
      else if (ev.op === 'removed') this.vanish(ev.id);
      else if (!this.actions.echo(ev.id)) this.queueChange(ev.id);
    });
    onCollection((ev) => {
      if (!this.started || ev.kind !== 'folder' || ev.op === 'removed') return;
      if (this.view === `folder:${ev.id}` && !this.actions.recent()) this.soft(SOFT_MS);
    });
    onConnection((s) => {
      if (s === 'retrying') this.lost = true;
      else if (s === 'open' && this.lost) {
        this.lost = false;
        if (this.started) this.soft(0);
      }
    }, false);

    this.sideBtn.addEventListener('click', () => {
      const off = !this.root.classList.contains('is-side-off');
      setClass(this.root, 'is-side-off', off);
      writePref(KEY_SIDE, off ? '0' : '1');
      this.paintSide();
    });
    this.qInput.addEventListener('input', () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        const next = this.qInput.value.trim();
        if (next === this.term) return;
        this.term = next;
        this.load(false);
      }, SEARCH_MS);
    });
    this.qInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.qInput.value) {
        e.preventDefault();
        e.stopPropagation();
        this.qInput.value = '';
        this.qInput.dispatchEvent(new Event('input'));
      } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        this.grid.focus();
      }
    });
    this.sortSel.addEventListener('change', () => {
      this.sort = this.sortSel.value as MediaSort;
      writePref(KEY_SORT, this.sort);
      this.grid.setGrouped(this.sort === 'new' || this.sort === 'old');
      this.load(false);
    });
    this.colsInput.addEventListener('input', () => {
      this.columns = Number(this.colsInput.value);
      writePref(KEY_COLUMNS, String(this.columns));
      this.grid.setColumns(this.columns);
      setText(this.colsNum, String(this.columns));
    });
    this.fitBtn.addEventListener('click', () => {
      this.contain = !this.contain;
      writePref(KEY_FIT, this.contain ? 'contain' : 'cover');
      this.grid.setContain(this.contain);
      this.paintFit();
    });
    q(this.root, '.fc-ls-upload').addEventListener('click', () => void openUploadDialog());
    this.deselBtn.addEventListener('click', () => {
      this.grid.clearSelection();
      this.grid.focus();
    });
    this.newBtn.addEventListener('click', () => this.flush());
    this.emptyBtn.addEventListener('click', () => {
      if (this.failed) this.load(false);
      else void openUploadDialog();
    });
    this.acts.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (btn) this.bulk(btn.dataset.act ?? '');
    });
    this.title.addEventListener('click', (e) => {
      const view = (e.target as Element).closest<HTMLElement>('[data-view]')?.dataset.view;
      if (view) this.select(view);
    });
    this.strip.addEventListener('click', (e) => {
      const target = e.target as Element;
      if (target.closest('[data-act="newsub"]')) {
        void this.newSub();
        return;
      }
      const view = target.closest<HTMLElement>('[data-view]')?.dataset.view;
      if (view) this.select(view);
    });
    this.cards.addEventListener('click', (e) => {
      const target = e.target as Element;
      if (target.closest('[data-act="new"]')) {
        void this.createTop();
        return;
      }
      const view = target.closest<HTMLElement>('[data-view]')?.dataset.view;
      if (view) this.select(view);
    });
    this.cards.addEventListener('contextmenu', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-folder]')?.dataset.folder;
      if (!id) return;
      e.preventDefault();
      this.sidebar.openMenu(id, e.clientX, e.clientY);
    });
    this.root.addEventListener('keydown', (e) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && (e.key === 'f' || e.key === 'F') && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        this.qInput.focus();
        this.qInput.select();
      }
    });
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    void library.ensure();
    this.load(false);
  }

  select(view: string): void {
    if (view === this.view) {
      this.grid.focus();
      return;
    }
    if (view.startsWith('folder:') && library.ready && !library.folder(view.slice(7))) return;
    this.view = view;
    writePref(KEY_VIEW, view);
    this.sidebar.setActive(view);
    this.grid.clearSelection();
    this.paintAll();
    if (this.started) this.load(false);
  }

  private libraryChanged(): void {
    if (this.view.startsWith('folder:') && library.ready && !library.folder(this.view.slice(7))) {
      this.select('folders');
      return;
    }
    this.paintTitle();
    this.paintStrip();
    this.paintCards();
  }

  private async createTop(): Promise<void> {
    const made = await this.actions.newFolder(null);
    if (made) this.select(`folder:${made.id}`);
  }

  private async newSub(): Promise<void> {
    const parent = this.view.startsWith('folder:') ? this.view.slice(7) : null;
    const made = await this.actions.newFolder(parent);
    if (made) this.select(`folder:${made.id}`);
  }

  private load(keep: boolean): void {
    const run = ++this.run;
    this.pager?.cancel();
    this.pending?.();
    this.pending = null;
    this.fetching = false;
    window.clearTimeout(this.softTimer);
    if (this.view === 'folders') {
      this.pager = null;
      this.loading = false;
      this.loaded = true;
      this.failed = '';
      this.held.clear();
      this.grid.setItems([], 0);
      this.paintAll();
      return;
    }
    const spec = specOf(this.view);
    const pager = new Pager(spec.kinds, this.term, false, { ...spec.filter, sort: this.sort });
    this.pager = pager;
    this.loading = true;
    this.failed = '';
    this.pending = pendingClass(this.root);
    this.paintState();
    void this.first(run, pager, keep);
  }

  private async first(run: number, pager: Pager, keep: boolean): Promise<void> {
    try {
      const items = await pager.next(PAGE);
      if (run !== this.run) return;
      this.held.clear();
      this.grid.setItems(items, pager.total, keep);
      this.loading = false;
      this.loaded = true;
      this.pending?.();
      this.pending = null;
      this.paintAll();
      void this.prefetch(run);
    } catch (err) {
      if (run !== this.run) return;
      if (!keep) this.grid.setItems([], 0);
      this.loading = false;
      this.loaded = true;
      this.failed = err instanceof Error && err.message ? err.message : t('The library could not be read.');
      this.pending?.();
      this.pending = null;
      this.paintAll();
    }
  }

  private async pull(run: number): Promise<boolean> {
    const pager = this.pager;
    if (!pager || this.fetching || run !== this.run || pager.exhausted) return false;
    this.fetching = true;
    try {
      const items = await pager.next(CHUNK_MAX);
      if (run !== this.run) return false;
      this.grid.append(items, pager.total);
      this.paintCount();
      return !pager.exhausted;
    } catch {
      return false;
    } finally {
      if (run === this.run) this.fetching = false;
    }
  }

  private async prefetch(run: number): Promise<void> {
    while (run === this.run && this.grid.count < PREFETCH_CAP) {
      const more = await this.pull(run);
      if (!more) return;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 24));
    }
  }

  private soft(delay: number): void {
    window.clearTimeout(this.softTimer);
    if (!this.started) return;
    this.softTimer = window.setTimeout(() => this.load(true), delay);
  }

  private async arrive(id: string): Promise<void> {
    try {
      const m = tidyMedia(await getMedia(id));
      if (!matches(this.view, m) || this.grid.has(id) || this.held.has(id) || this.view === 'folders') return;
      if (this.term && !m.name.toLowerCase().includes(this.term.toLowerCase())) return;
      if (!this.grid.count && !this.loading) {
        this.grid.insert([m], newer);
        this.paintAll();
        return;
      }
      this.held.set(id, m);
      this.paintNew();
    } catch {
      return;
    }
  }

  private flush(): void {
    if (!this.held.size) return;
    const list = Array.from(this.held.values());
    this.held.clear();
    this.paintNew();
    if (this.sort === 'new') {
      this.grid.insert(list, newer);
      this.paintAll();
    } else this.load(false);
  }

  private vanish(id: string): void {
    this.held.delete(id);
    if (this.grid.has(id)) this.dropIds([id]);
    this.paintNew();
  }

  private queueChange(id: string): void {
    this.changed.add(id);
    window.clearTimeout(this.changeTimer);
    this.changeTimer = window.setTimeout(() => void this.settleChanges(), CHANGE_MS);
  }

  private async settleChanges(): Promise<void> {
    const ids = Array.from(this.changed);
    this.changed.clear();
    if (!ids.length || this.view === 'folders') return;
    if (ids.length > CHANGE_MAX) {
      this.soft(0);
      return;
    }
    const got = await Promise.allSettled(ids.map((id) => getMedia(id)));
    const list: Media[] = [];
    got.forEach((r) => {
      if (r.status === 'fulfilled') list.push(tidyMedia(r.value));
    });
    if (list.length) this.applyPatch(list);
  }

  private applyPatch(next: Media[]): void {
    const leave: string[] = [];
    let enter = false;
    for (const m of next) {
      const inside = this.grid.has(m.id);
      const fits = matches(this.view, m);
      if (inside && fits) this.grid.patch(m);
      else if (inside) leave.push(m.id);
      else if (fits && !this.held.has(m.id) && this.view !== 'folders') enter = true;
    }
    if (leave.length) this.dropIds(leave);
    if (enter) this.soft(SOFT_MS);
  }

  private dropIds(ids: string[]): void {
    const pager = this.pager;
    for (const id of ids) {
      const m = this.grid.get(id);
      if (m && pager) pager.drop(m, true);
    }
    this.grid.remove(ids);
    this.paintAll();
  }

  private scrub(folderId: string): void {
    const next: Media[] = [];
    for (const m of this.grid.items) if (m.folders.includes(folderId)) next.push({ ...m, folders: m.folders.filter((f) => f !== folderId) });
    for (const m of next) this.grid.patch(m);
  }

  private bulk(act: string): void {
    const ids = Array.from(this.grid.picked.keys());
    if (!ids.length) return;
    if (act === 'favorite') {
      const all = ids.every((id) => this.grid.get(id)?.favorite);
      void this.actions.favorite(ids, !all);
    } else if (act === 'addto') void this.actions.chooseFolder(ids, false);
    else if (act === 'moveto') void this.actions.chooseFolder(ids, true);
    else if (act === 'leave') void this.actions.leave(this.picked(), this.view.slice(7));
    else if (act === 'tags') void this.actions.tags(ids);
    else if (act === 'board') void addListToBoard(this.picked().filter((m) => applies('add-to-board', m)));
    else if (act === 'download') void this.actions.download(ids);
    else if (act === 'delete') void this.actions.remove(ids);
  }

  private picked(): Media[] {
    return Array.from(this.grid.picked.values());
  }

  private openMenu(x: number, y: number): void {
    const sel = this.picked();
    if (!sel.length) return;
    const ids = sel.map((m) => m.id);
    const one = sel.length === 1 ? sel[0] : null;
    const all = sel.every((m) => m.favorite);
    const hidden = this.view === 'hidden';
    const folder = this.view.startsWith('folder:') ? this.view.slice(7) : '';
    const rows: MenuRow[] = [];
    if (one) rows.push({ id: 'open', label: 'Open', icon: 'eye', keys: 'Enter', run: () => this.actions.open(one) });
    rows.push(
      { id: 'addto', label: 'Add to folder', icon: 'folderPlus', run: () => void this.actions.chooseFolder(ids, false) },
      { id: 'moveto', label: 'Move to folder', icon: 'folderMove', run: () => void this.actions.chooseFolder(ids, true) },
    );
    if (folder) rows.push({ id: 'leave', label: 'Remove from folder', icon: 'folderOpen', run: () => void this.actions.leave(sel, folder) });
    rows.push(
      { id: 'tags', label: 'Tags', icon: 'tag', run: () => void this.actions.tags(ids) },
      { id: 'fav', label: all ? 'Remove from favourites' : 'Add to favourites', icon: all ? 'starFilled' : 'star', keys: 'F', run: () => void this.actions.favorite(ids, !all) },
    );
    if (one) rows.push({ id: 'rename', label: 'Rename', icon: 'pencil', run: () => void this.actions.rename(one) });
    if (one && (one.kind === 'video' || one.kind === 'audio') && encoderOffered()) rows.push({ id: 'encoder', label: 'Send to FormEncoder', icon: 'video', run: () => void this.actions.encode(one) });
    rows.push({ id: 'hide', label: hidden ? 'Show again' : 'Hide', icon: hidden ? 'eye' : 'eyeOff', run: () => void this.actions.hide(ids, !hidden) });
    if (one) {
      openResultMenu(one, x, y, {
        lead: rows,
        returnTo: this.grid.el,
        run: (id) => {
          if (id === 'delete') void this.actions.remove(ids);
          else if (id === 'download') void this.actions.download(ids);
          else void runResultAction(id, one);
        },
      });
      return;
    }
    const editable = sel.filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'audio');
    if (editable.length) {
      rows.push({
        id: 'addedit',
        label: 'Add to edit',
        icon: 'edit',
        run: () => {
          queueForEdit(editable.map((m) => m.id));
          studios.activate('edit');
        },
      });
    }
    const boardable = sel.filter((m) => applies('add-to-board', m));
    if (boardable.length) rows.push({ id: 'addboard', label: 'Add to board', icon: 'board', run: () => void addListToBoard(boardable) });
    rows.push(
      { id: 'download', label: 'Download', icon: 'download', run: () => void this.actions.download(ids) },
      '-',
      { id: 'delete', label: 'Delete', icon: 'trash', danger: true, keys: 'Del', run: () => void this.actions.remove(ids) },
    );
    this.menu().open(x, y, rows, this.grid.el);
  }

  private dragTiles(e: PointerEvent, ids: string[]): void {
    const items = ids.map((id) => this.grid.get(id)).filter((m): m is Media => !!m);
    if (!items.length) return;
    const thumbs = items.filter((m) => thumbKind(m.kind)).slice(0, 3).map((m) => mediaThumbUrl(m.id, GHOST_THUMB));
    const current = this.view.startsWith('folder:') ? this.view.slice(7) : '';
    beginDrag(e, {
      thumbs,
      glyph: thumbs.length ? undefined : 'image',
      count: items.length,
      copyable: true,
      accept: (zone) => {
        if (zone === 'none') return this.view !== 'nofolder' && items.some((m) => m.folders.length > 0);
        return zone.startsWith('folder:') && zone.slice(7) !== current;
      },
      tip: (zone, copy) => {
        if (zone === 'none') return t('Move out of folders');
        const name = library.folder(zone.slice(7))?.name ?? '';
        return `${copy ? t('Add to') : t('Move to')} ${name}`;
      },
      drop: (zone, copy) => {
        if (zone === 'none') void this.actions.unfile(items);
        else void this.actions.file(items, zone.slice(7), !copy);
      },
      spring: (zone) => this.sidebar.springOpen(zone),
    });
  }

  private paintAll(): void {
    this.paintTitle();
    this.paintState();
    this.paintStrip();
    this.paintCards();
    this.paintCount();
    this.paintSelection(this.grid.picked);
    this.paintNew();
    this.paintSide();
  }

  private paintSide(): void {
    const off = this.root.classList.contains('is-side-off');
    setAttr(this.sideBtn, 'aria-pressed', String(!off));
  }

  private paintFit(): void {
    const text = this.contain ? t('Fit whole image') : t('Fill tiles');
    this.fitBtn.dataset.enTitle = this.contain ? 'Fit whole image' : 'Fill tiles';
    setAttr(this.fitBtn, 'title', text);
    setAttr(this.fitBtn, 'aria-label', text);
    setClass(this.root, 'is-contain', this.contain);
    setText(this.colsNum, String(this.columns));
  }

  private crumbs(): Crumb[] {
    const out: Crumb[] = [];
    const sep = (i: number): Crumb => ({ id: `s${i}`, label: '', view: '', kind: 'sep' });
    if (this.view.startsWith('folder:')) {
      const path = library.path(this.view.slice(7));
      out.push({ id: 'c0', label: t('Folders'), view: 'folders', kind: 'link' });
      path.forEach((f, i) => {
        out.push(sep(i));
        out.push(i === path.length - 1 ? { id: 'here', label: f.name, view: '', kind: 'here' } : { id: `c${i + 1}`, label: f.name, view: `folder:${f.id}`, kind: 'link' });
      });
      if (!path.length) out.push(sep(0), { id: 'here', label: t('Folder'), view: '', kind: 'here' });
      return out;
    }
    if (this.view.startsWith('tag:')) return [{ id: 'here', label: `${t('Tag')}: ${this.view.slice(4)}`, view: '', kind: 'here' }];
    return [{ id: 'here', label: t(TITLES[this.view] ?? 'All'), view: '', kind: 'here' }];
  }

  private paintTitle(): void {
    patchList(this.title, this.crumbs(), {
      key: (c) => `${c.kind}:${c.id}`,
      create: (c) => {
        const n = c.kind === 'sep' ? el(`<span class="fc-ls-sep" aria-hidden="true">${icon('chevronRight', 12)}</span>`) : c.kind === 'link' ? el('<button class="fc-ls-crumb" type="button"></button>') : el('<span class="fc-ls-here"></span>');
        this.fillCrumb(n, c);
        return n;
      },
      update: (n, c) => this.fillCrumb(n, c),
    });
  }

  private fillCrumb(n: HTMLElement, c: Crumb): void {
    if (c.kind === 'sep') return;
    setText(n, c.label);
    if (c.kind === 'link') n.dataset.view = c.view;
    else n.removeAttribute('data-view');
    if (c.kind === 'here') setAttr(n, 'aria-current', 'page');
  }

  private paintState(): void {
    const overview = this.view === 'folders';
    const folderView = this.view.startsWith('folder:');
    setClass(this.root, 'is-folders', overview);
    setClass(this.root, 'is-pending-state', this.loading);
    setDisabled(this.sortSel, overview);
    setDisabled(this.colsInput, overview);
    setDisabled(this.qInput, overview);
    setHidden(this.cards, !overview);
    setHidden(this.strip, !folderView);
    setHidden(this.leaveBtn, !folderView);
    const none = !overview && this.loaded && !this.loading && this.grid.count === 0;
    const text = this.emptyText();
    setText(this.emptyTitle, text.title);
    setText(this.emptyHint, text.hint);
    setText(this.emptyBtn, text.button);
    setHidden(this.emptyBtn, !text.button);
    setHidden(this.emptyEl, !none);
  }

  private emptyText(): { title: string; hint: string; button: string } {
    if (this.failed) return { title: this.failed, hint: '', button: t('Try again') };
    if (this.term) return { title: t('Nothing matches your search.'), hint: '', button: '' };
    if (this.view === 'all') return { title: t('Your library is empty.'), hint: t('Generate something or add files to see them here.'), button: t('Upload files') };
    if (this.view.startsWith('folder:')) return { title: t('This folder is empty.'), hint: t('Drag items here from the library, or use Add to folder.'), button: '' };
    if (this.view === 'favorites') return { title: t('No favourites yet.'), hint: t('Press F on an item, or use the star that shows when you point at it.'), button: '' };
    if (this.view === 'nofolder') return { title: t('Everything is in a folder.'), hint: '', button: '' };
    if (this.view === 'hidden') return { title: t('Nothing is hidden.'), hint: '', button: '' };
    if (this.view.startsWith('tag:')) return { title: t('No items have this tag.'), hint: '', button: '' };
    return { title: t('Nothing here yet.'), hint: '', button: '' };
  }

  private paintStrip(): void {
    if (!this.view.startsWith('folder:')) return;
    const id = this.view.slice(7);
    const rows: Card[] = library.children(id).map((f) => ({ id: f.id, folder: f }));
    rows.push({ id: '__new', folder: null });
    patchList(this.strip, rows, {
      key: (r) => r.id,
      create: (r) => {
        const n = r.folder
          ? el(`<button class="fc-ls-chip is-folder" type="button">${icon('folder', 14)}<span class="fc-ls-lbl"></span><span class="fc-ls-chipn"></span></button>`)
          : el(`<button class="fc-ls-chip" type="button" data-act="newsub">${icon('plus', 12)}<span data-en="New subfolder">${t('New subfolder')}</span></button>`);
        this.fillChip(n, r);
        return n;
      },
      update: (n, r) => this.fillChip(n, r),
    });
  }

  private fillChip(n: HTMLElement, r: Card): void {
    const f = r.folder;
    if (!f) return;
    n.dataset.view = `folder:${f.id}`;
    n.dataset.drop = `folder:${f.id}`;
    setStyleVar(n, '--fc-folder-color', folderColor(f.color));
    setText(q(n, '.fc-ls-lbl'), f.name);
    setText(q(n, '.fc-ls-chipn'), f.count ? String(f.count) : '');
  }

  private paintCards(): void {
    if (this.view !== 'folders') return;
    const rows: Card[] = [{ id: '__new', folder: null }, ...library.children(null).map((f) => ({ id: f.id, folder: f }))];
    patchList(this.cards, rows, {
      key: (r) => r.id,
      create: (r) => this.buildCard(r),
      update: (n, r) => this.fillCard(n, r),
    });
  }

  private buildCard(r: Card): HTMLElement {
    if (!r.folder) {
      return el(
        `<button class="fc-ls-card is-new" type="button" data-act="new"><span class="fc-ls-cover is-single"><span class="fc-ls-cell"></span><span class="fc-ls-cardglyph">${icon('folderPlus', 40)}</span></span>` +
          `<span class="fc-ls-cardfoot"><span class="fc-ls-cardname" data-en="New folder">${t('New folder')}</span></span></button>`,
      );
    }
    const cells = Array.from({ length: 4 }, () => '<span class="fc-ls-cell"><img alt="" draggable="false" hidden></span>').join('');
    const n = el(
      `<button class="fc-ls-card" type="button"><span class="fc-ls-cover">${cells}<span class="fc-ls-cardglyph">${icon('folder', 40)}</span></span>` +
        `<span class="fc-ls-cardfoot"><span class="fc-ls-cardname"></span><span class="fc-ls-star" aria-hidden="true">${icon('star', 12)}</span><span class="fc-ls-cardn"></span></span></button>`,
    );
    n.dataset.folder = r.folder.id;
    n.dataset.view = `folder:${r.folder.id}`;
    n.dataset.drop = `folder:${r.folder.id}`;
    this.fillCard(n, r);
    return n;
  }

  private fillCard(n: HTMLElement, r: Card): void {
    const f = r.folder;
    if (!f) return;
    setStyleVar(n, '--fc-folder-color', folderColor(f.color));
    setText(q(n, '.fc-ls-cardname'), f.name);
    setText(q(n, '.fc-ls-cardn'), tn(f.count, '{n} item', '{n} items'));
    setClass(n, 'is-starred', f.starred);
    const star = q(n, '.fc-ls-star');
    setHidden(star, !f.starred);
    const ids = f.coverId ? [f.coverId] : f.recent.slice(0, 4);
    const cover = q(n, '.fc-ls-cover');
    setClass(cover, 'is-single', ids.length <= 1);
    setHidden(q(n, '.fc-ls-cardglyph'), ids.length > 0);
    const imgs = Array.from(cover.querySelectorAll<HTMLImageElement>('img'));
    imgs.forEach((img, i) => {
      const id = ids[i] ?? '';
      if ((img.dataset.id ?? '') === id) return;
      img.dataset.id = id;
      if (!id) {
        img.hidden = true;
        img.classList.remove('is-loaded');
        img.removeAttribute('src');
        return;
      }
      void swapMedia(img, mediaThumbUrl(id, 256)).then(
        () => {
          if (img.dataset.id !== id) return;
          img.hidden = false;
          img.classList.add('is-loaded');
        },
        () => undefined,
      );
    });
  }

  private paintCount(): void {
    const picked = this.grid.picked.size;
    if (picked) {
      setText(this.count, tn(picked, '{n} selected', '{n} selected'));
      setClass(this.count, 'is-idle', false);
      return;
    }
    setClass(this.count, 'is-idle', true);
    if (this.view === 'folders') {
      setText(this.count, tn(library.children(null).length, '{n} folder', '{n} folders'));
      return;
    }
    const total = this.pager?.total ?? 0;
    setText(this.count, this.loaded && !this.failed ? tn(Math.max(total, this.grid.count), '{n} item', '{n} items') : '');
  }

  private paintSelection(sel: ReadonlyMap<string, Media>): void {
    const n = sel.size;
    this.paintCount();
    setClass(this.acts, 'is-off', n === 0);
    setClass(this.deselBtn, 'is-off', n === 0);
    const all = n > 0 && Array.from(sel.values()).every((m) => m.favorite);
    setClass(this.favBtn, 'is-active', all);
    const label = all ? t('Remove from favourites') : t('Add to favourites');
    this.favBtn.dataset.enTitle = all ? 'Remove from favourites' : 'Add to favourites';
    setAttr(this.favBtn, 'title', label);
    setAttr(this.favBtn, 'aria-label', label);
    setHtml(this.favBtn, icon(all ? 'starFilled' : 'star', 16), all ? 'on' : 'off');
  }

  private paintNew(): void {
    const n = this.held.size;
    setHidden(this.newBtn, n === 0);
    if (n) setText(this.newText, tn(n, '{n} new item', '{n} new items'));
  }
}

let studio: LibraryStudio | null = null;

export function mountLibraryStudio(host: HTMLElement): void {
  if (studio) return;
  studio = new LibraryStudio(host);
}
