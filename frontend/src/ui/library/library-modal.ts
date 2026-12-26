import '../../styles/library-modal.css';
import { ApiError, getMedia, mediaThumbUrl, type Media, type MediaKind } from '../../io/api';
import { onConnection, onLibrary, type LibraryEvent } from '../../io/events';
import { confirmAndDelete } from '../delete-media';
import { Dialog } from '../dialogs';
import { el, isMac, patchList, pendingClass, q, setAttr, setChecked, setClass, setHidden, setStyleVar, setText, setTitle, swapMedia } from '../dom';
import { pace } from '../finger';
import { t, tn } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { coverKey, ensureCover, onCover } from '../viewers/cover';
import { modelFormat } from '../viewers/kinds';
import { batchGroups, library, type Batch } from './library-store';
import {
  COL_MAX, COL_MIN, DRAG_PX, EDGE_PX, FADE_MS, FLUSH_MAX, FLUSH_MS, GLIDE_MS, KIND_ICON, MORE_MARGIN, NARROW_PX, PAGE, Pager, SCROLL_MAX, SEARCH_MS, WIDE_PX,
  attr, badgeText, ease, groupFor, label, newer, readColumns, readPref, stillMotion, word, writePref,
} from './grid-shared';

export interface PickerOptions { kinds: MediaKind[]; max: number; exclude?: string[]; title?: string }

type Mode = 'pick' | 'browse';
type TabId = 'all' | 'image' | 'video' | 'audio' | '3d';
interface TabDef { id: TabId; label: string; kinds: MediaKind[] | null }
interface Entry { m: Media; ts: number }
interface Group { key: string; label: string; rows: Entry[]; count: number }
interface Cell { id: string; l: number; t: number; r: number; b: number }
interface Drag { id: number; sx: number; sy: number; cx: number; cy: number; x0: number; y0: number; on: boolean; additive: boolean; base: Map<string, Media>; cells: Cell[]; raf: number; frames: () => number; k: number }

const TABS: TabDef[] = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'image', label: 'Images', kinds: ['image'] },
  { id: 'video', label: 'Videos', kinds: ['video'] },
  { id: 'audio', label: 'Audio', kinds: ['audio'] },
  { id: '3d', label: '3D', kinds: ['model', 'splat'] },
];

const KEY_UPLOADS = 'formcraft.library.showUploads';
const KEY_COLUMNS = 'formcraft.library.columns';
const KEY_FIT = 'formcraft.library.fit';
const UNLIMITED = 9999;

class LibraryModal extends Dialog {
  private mode: Mode = 'browse';
  private allowed: MediaKind[] = [];
  private max = UNLIMITED;
  private exclude = new Set<string>();
  private tab: TabId = 'all';
  private term = '';
  private folderId = '';
  private tagName = '';
  private showUploads = readPref(KEY_UPLOADS) !== '0';
  private columns = readColumns(KEY_COLUMNS);
  private contain = readPref(KEY_FIT) === 'contain';
  private entries: Entry[] = [];
  private readonly byId = new Map<string, Entry>();
  private readonly batchOf = new Map<string, Batch>();
  private readonly opened = new Set<string>();
  private shown: Entry[] = [];
  private readonly tiles = new Map<string, HTMLElement>();
  private readonly selected = new Map<string, Media>();
  private readonly held = new Map<string, Media>();
  private readonly pendingAdd = new Set<string>();
  private pager: Pager | null = null;
  private run = 0;
  private loading = false;
  private failed = '';
  private signature = '';
  private anchor = '';
  private rover = '';
  private lost = false;
  private flushTimer = 0;
  private searchTimer = 0;
  private scrollQueued = false;
  private suppressClick = false;
  private drag: Drag | null = null;
  private settle: ((items: Media[]) => void) | null = null;
  private readonly unsub: Array<() => void> = [];

  private readonly root: HTMLElement;
  private readonly tabBtns: HTMLButtonElement[];
  private readonly qInput: HTMLInputElement;
  private readonly folderSel: HTMLSelectElement;
  private readonly tagSel: HTMLSelectElement;
  private readonly uploadsInput: HTMLInputElement;
  private readonly colsInput: HTMLInputElement;
  private readonly colsNum: HTMLElement;
  private readonly fitBtn: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly deselBtn: HTMLButtonElement;
  private readonly delBtn: HTMLButtonElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly newText: HTMLElement;
  private readonly scroll: HTMLElement;
  private readonly content: HTMLElement;
  private readonly groupsEl: HTMLElement;
  private readonly emptyEl: HTMLElement;
  private readonly emptyText: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly endEl: HTMLElement;
  private readonly endText: HTMLElement;
  private readonly marquee: HTMLElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly cancelBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly watch: IntersectionObserver | null;

  constructor() {
    super('Library', 1080);
    this.frame.classList.add('fc-lib-dlg');
    const skeleton = Array.from({ length: 36 }, () => '<span class="fc-lib-ghost"></span>').join('');
    this.root = el(
      `<div class="fc-lib">` +
        `<div class="fc-lib-bar">` +
        `<div class="fc-lib-tabs" role="tablist" ${label('Kinds', 'aria-label')}>` +
        TABS.map((d) => `<button class="fc-lib-tab" type="button" role="tab" data-tab="${d.id}" ${attr(d.label)}>${word(d.label)}</button>`).join('') +
        `</div><button class="cv-btn fc-st-entry" type="button" data-starter-open="" ${label('Add from the starter library', 'title')}>${icon('spShapes', 14)}<span ${attr('Starter')}>${word('Starter')}</span></button>` +
        `<label class="fc-lib-search">${icon('search', 14)}<input class="fc-lib-q" type="search" spellcheck="false" autocomplete="off" data-en-ph="Search" placeholder="${word('Search')}" ${label('Search the library', 'aria-label')}></label>` +
        `<select class="cv-input fc-lib-fsel fc-lib-fsel-folder" ${label('Folder', 'aria-label')}></select>` +
        `<select class="cv-input fc-lib-fsel fc-lib-fsel-tag" ${label('Tag', 'aria-label')}></select>` +
        `<label class="fc-lib-uploads"><input class="fc-lib-uploads-in" type="checkbox"><span ${attr('Show uploads')}>${word('Show uploads')}</span></label>` +
        `<div class="fc-lib-view">` +
        `<input class="fc-lib-cols" type="range" min="${COL_MIN}" max="${COL_MAX}" step="1" ${label('Columns', 'title')} aria-label="${word('Columns')}">` +
        `<span class="fc-lib-colsnum" aria-hidden="true"></span>` +
        `<button class="cv-icon-btn fc-lib-fit" type="button" ${label('Fill or fit thumbnails', 'title')} aria-label="${word('Fill or fit thumbnails')}">` +
        `<span class="fc-lib-fit-cover">${icon('libCover', 16)}</span><span class="fc-lib-fit-contain">${icon('libContain', 16)}</span></button>` +
        `</div>` +
        `</div>` +
        `<div class="fc-lib-sel">` +
        `<span class="fc-lib-count" role="status" aria-live="polite"></span>` +
        `<button class="cv-btn fc-lib-desel" type="button" ${attr('Deselect all')}>${word('Deselect all')}</button>` +
        `<button class="cv-btn fc-lib-del" type="button">${icon('trash', 14)}<span ${attr('Delete selected')}>${word('Delete selected')}</span></button>` +
        `<button class="cv-btn fc-lib-newbtn" type="button" aria-live="polite">${icon('plus', 14)}<span class="fc-lib-newtext"></span></button>` +
        `</div>` +
        `<div class="fc-lib-scroll" tabindex="-1">` +
        `<div class="fc-lib-content">` +
        `<div class="fc-lib-groups"></div>` +
        `<div class="fc-lib-skel" aria-hidden="true">${skeleton}</div>` +
        `<div class="fc-lib-empty" hidden><p class="fc-lib-emptytext"></p><button class="cv-btn fc-lib-retry" type="button" hidden ${attr('Try again')}>${word('Try again')}</button></div>` +
        `<div class="fc-lib-end" aria-hidden="true"><span class="fc-lib-endtext"></span></div>` +
        `<div class="fc-lib-marquee" hidden></div>` +
        `</div></div></div>`,
    );
    this.body.append(this.root);
    this.tabBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.fc-lib-tab'));
    this.qInput = q<HTMLInputElement>(this.root, '.fc-lib-q');
    this.folderSel = q<HTMLSelectElement>(this.root, '.fc-lib-fsel-folder');
    this.tagSel = q<HTMLSelectElement>(this.root, '.fc-lib-fsel-tag');
    this.uploadsInput = q<HTMLInputElement>(this.root, '.fc-lib-uploads-in');
    this.colsInput = q<HTMLInputElement>(this.root, '.fc-lib-cols');
    this.colsNum = q(this.root, '.fc-lib-colsnum');
    this.fitBtn = q<HTMLButtonElement>(this.root, '.fc-lib-fit');
    this.count = q(this.root, '.fc-lib-count');
    this.deselBtn = q<HTMLButtonElement>(this.root, '.fc-lib-desel');
    this.delBtn = q<HTMLButtonElement>(this.root, '.fc-lib-del');
    this.newBtn = q<HTMLButtonElement>(this.root, '.fc-lib-newbtn');
    this.newText = q(this.root, '.fc-lib-newtext');
    this.scroll = q(this.root, '.fc-lib-scroll');
    this.content = q(this.root, '.fc-lib-content');
    this.groupsEl = q(this.root, '.fc-lib-groups');
    this.emptyEl = q(this.root, '.fc-lib-empty');
    this.emptyText = q(this.root, '.fc-lib-emptytext');
    this.retryBtn = q<HTMLButtonElement>(this.root, '.fc-lib-retry');
    this.endEl = q(this.root, '.fc-lib-end');
    this.endText = q(this.root, '.fc-lib-endtext');
    this.marquee = q(this.root, '.fc-lib-marquee');
    this.cancelBtn = this.button('Cancel', 'ghost', () => this.close());
    this.closeBtn = this.button('Close', 'ghost', () => this.close());
    this.useBtn = this.button('Use selected', 'primary', () => this.commit());
    this.watch =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (hits) => {
              for (const hit of hits) {
                if (!hit.isIntersecting) continue;
                this.watch?.unobserve(hit.target);
                this.loadThumb(hit.target as HTMLElement);
              }
            },
            { root: this.scroll, rootMargin: `${MORE_MARGIN}px 0px` },
          )
        : null;
    this.onClose = () => this.closed();
    this.wire();
    this.paintBar();
  }

  openPick(opts: PickerOptions): Promise<Media[]> {
    this.settleNow();
    this.mode = 'pick';
    this.allowed = Array.from(new Set(opts.kinds));
    const room = Math.floor(opts.max);
    this.max = room >= 1 ? Math.min(room, UNLIMITED) : 1;
    this.exclude = new Set(opts.exclude ?? []);
    this.tab = this.allowed.length > 1 ? 'all' : (TABS.find((d) => d.kinds?.some((k) => this.allowed.includes(k)))?.id ?? 'all');
    this.setTitle(opts.title ?? 'Choose from the library');
    const done = new Promise<Media[]>((resolve) => {
      this.settle = resolve;
    });
    this.present();
    return done;
  }

  openBrowse(): void {
    this.settleNow();
    this.mode = 'browse';
    this.allowed = [];
    this.max = UNLIMITED;
    this.exclude = new Set();
    this.tab = 'all';
    this.setTitle('Library');
    this.present();
  }

  private settleNow(): void {
    const done = this.settle;
    this.settle = null;
    done?.([]);
  }

  private present(): void {
    this.teardown();
    this.term = '';
    this.folderId = '';
    this.tagName = '';
    this.anchor = '';
    this.opened.clear();
    this.selected.clear();
    this.held.clear();
    this.pendingAdd.clear();
    setClass(this.root, 'is-pick', this.mode === 'pick');
    setClass(this.frame, 'is-pick', this.mode === 'pick');
    setHidden(this.cancelBtn, this.mode !== 'pick');
    setHidden(this.useBtn, this.mode !== 'pick');
    setHidden(this.closeBtn, this.mode === 'pick');
    this.syncControls();
    const sig = JSON.stringify([this.mode, this.allowed, this.tab, this.term, this.showUploads, this.folderId, this.tagName]);
    if (sig !== this.signature) {
      this.signature = sig;
      this.setEntries([]);
    } else {
      this.render();
    }
    this.paintNew();
    this.paintBar();
    this.open(this.scroll);
    this.scroll.scrollTop = 0;
    this.unsub.push(onLibrary((ev) => this.onEvent(ev)));
    this.unsub.push(onCover((id) => this.coverReady(id)));
    this.unsub.push(library.on('change', () => this.libraryChanged()));
    void library.ensure();
    this.unsub.push(
      onConnection((s) => {
        if (s === 'retrying') this.lost = true;
        else if (s === 'open' && this.lost) {
          this.lost = false;
          this.reload(false);
        }
      }, false),
    );
    this.reload(true);
  }

  private teardown(): void {
    this.run++;
    this.pager?.cancel();
    this.loading = false;
    for (const off of this.unsub.splice(0)) off();
    window.clearTimeout(this.flushTimer);
    window.clearTimeout(this.searchTimer);
    this.stopDrag(false);
  }

  private closed(): void {
    this.teardown();
    this.settleNow();
    this.selected.clear();
    this.held.clear();
    this.pendingAdd.clear();
  }

  private commit(): void {
    if (this.mode !== 'pick' || !this.selected.size) return;
    const items = Array.from(this.selected.values());
    const done = this.settle;
    this.settle = null;
    done?.(items);
    this.close();
  }

  private wire(): void {
    this.root.addEventListener('click', (ev) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target) return;
      const tab = target.closest<HTMLElement>('.fc-lib-tab');
      if (tab) {
        this.setTab((tab.dataset.tab as TabId) ?? 'all');
        return;
      }
      if (target.closest('.fc-lib-fit')) {
        this.contain = !this.contain;
        writePref(KEY_FIT, this.contain ? 'contain' : 'cover');
        this.syncControls();
        return;
      }
      if (target.closest('.fc-lib-desel')) {
        this.anchor = '';
        this.setSelection(new Map());
        return;
      }
      if (target.closest('.fc-lib-del')) {
        void this.removeSelected();
        return;
      }
      if (target.closest('.fc-lib-newbtn')) {
        this.release();
        return;
      }
      if (target.closest('.fc-lib-retry')) {
        this.reload(false);
        return;
      }
      const tile = target.closest<HTMLElement>('.fc-lib-tile');
      if (!tile || !tile.dataset.key) return;
      if (this.suppressClick) return;
      if (target.closest('.fc-lib-run')) {
        this.toggleBatch(this.batchOf.get(tile.dataset.key));
        return;
      }
      this.activate(tile.dataset.key, ev.shiftKey, isMac ? ev.metaKey : ev.ctrlKey);
    });
    this.root.addEventListener('dblclick', (ev) => {
      const tile = ev.target instanceof Element ? ev.target.closest<HTMLElement>('.fc-lib-tile') : null;
      if (!tile?.dataset.key || this.mode !== 'pick' || this.max !== 1) return;
      if (ev.target instanceof Element && ev.target.closest('.fc-lib-run')) return;
      const entry = this.byId.get(tile.dataset.key);
      if (!entry || this.exclude.has(entry.m.id)) return;
      this.selected.clear();
      this.selected.set(entry.m.id, entry.m);
      this.commit();
    });
    this.qInput.addEventListener('input', () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.applySearch(), SEARCH_MS);
    });
    this.qInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      window.clearTimeout(this.searchTimer);
      this.applySearch();
    });
    this.uploadsInput.addEventListener('change', () => {
      this.showUploads = this.uploadsInput.checked;
      writePref(KEY_UPLOADS, this.showUploads ? '1' : '0');
      this.reload(true);
    });
    this.colsInput.addEventListener('input', () => this.setColumns(Number(this.colsInput.value)));
    this.folderSel.addEventListener('change', () => this.setFilter(this.folderSel.value, this.tagName));
    this.tagSel.addEventListener('change', () => this.setFilter(this.folderId, this.tagSel.value));
    this.root.querySelector('.fc-lib-tabs')?.addEventListener('keydown', (e) => this.onTabKey(e as KeyboardEvent));
    this.root.addEventListener('focusout', (e) => {
      if (e.relatedTarget) return;
      window.setTimeout(() => {
        if (this.isOpen && document.activeElement === document.body) this.scroll.focus({ preventScroll: true });
      }, 0);
    });
    this.scroll.addEventListener('scroll', () => {
      if (this.scrollQueued) return;
      this.scrollQueued = true;
      requestAnimationFrame(() => {
        this.scrollQueued = false;
        this.maybeMore();
      });
    });
    this.scroll.addEventListener('pointerdown', (e) => this.beginDrag(e));
    this.scroll.addEventListener('pointermove', (e) => this.moveDrag(e));
    this.scroll.addEventListener('pointerup', (e) => this.endDrag(e, true));
    this.scroll.addEventListener('pointercancel', (e) => this.endDrag(e, false));
    this.scroll.addEventListener('keydown', (e) => this.onGridKey(e));
    this.frame.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.drag?.on) {
        e.preventDefault();
        e.stopPropagation();
        this.stopDrag(true);
      }
    });
  }

  private syncControls(): void {
    for (const b of this.tabBtns) {
      const id = (b.dataset.tab as TabId) ?? 'all';
      const on = id === this.tab;
      setHidden(b, !this.tabVisible(id));
      setClass(b, 'is-active', on);
      setAttr(b, 'aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    if (this.qInput.value !== this.term) this.qInput.value = this.term;
    setChecked(this.uploadsInput, this.showUploads);
    if (this.colsInput.value !== String(this.columns)) this.colsInput.value = String(this.columns);
    setText(this.colsNum, String(this.columns));
    setStyleVar(this.root, '--fc-lib-cols', String(this.columns));
    setClass(this.root, 'is-contain', this.contain);
    setAttr(this.fitBtn, 'aria-pressed', String(this.contain));
    this.paintFilters();
  }

  private paintFilters(): void {
    const folders: Array<{ id: string; text: string; en?: string }> = [
      { id: '', text: t('All folders'), en: 'All folders' },
      { id: 'none', text: t('No folder'), en: 'No folder' },
      ...library.flat().map(({ folder, depth }) => ({ id: folder.id, text: '  '.repeat(depth) + folder.name })),
    ];
    const tags: Array<{ id: string; text: string; en?: string }> = [
      { id: '', text: t('All tags'), en: 'All tags' },
      ...library.tags.map((x) => ({ id: x.name, text: `${x.name} (${x.count})` })),
    ];
    this.fillSelect(this.folderSel, folders, this.folderId, 'f:');
    this.fillSelect(this.tagSel, tags, this.tagName, 't:');
  }

  private fillSelect(sel: HTMLSelectElement, rows: Array<{ id: string; text: string; en?: string }>, value: string, prefix: string): void {
    patchList(sel, rows, {
      key: (r) => prefix + r.id.normalize('NFC').toLowerCase(),
      create: (r) => {
        const n = document.createElement('option');
        n.value = r.id;
        if (r.en) n.dataset.en = r.en;
        n.textContent = r.text;
        return n;
      },
      update: (n, r) => {
        const o = n as HTMLOptionElement;
        if (o.value !== r.id) o.value = r.id;
        setText(o, r.text);
      },
    });
    if (sel.value !== value) sel.value = value;
  }

  private libraryChanged(): void {
    const folderGone = !!this.folderId && this.folderId !== 'none' && !library.folder(this.folderId);
    const tagGone = !!this.tagName && library.ready && !library.tagExists(this.tagName);
    if (folderGone || tagGone) {
      this.setFilter(folderGone ? '' : this.folderId, tagGone ? '' : this.tagName);
      return;
    }
    this.paintFilters();
  }

  private setFilter(folder: string, tag: string): void {
    if (folder === this.folderId && tag === this.tagName) {
      this.paintFilters();
      return;
    }
    this.folderId = folder;
    this.tagName = tag;
    this.paintFilters();
    this.reload(true);
  }

  private tabVisible(id: TabId): boolean {
    if (this.mode === 'browse') return true;
    if (id === 'all') return this.allowed.length > 1;
    return !!TABS.find((d) => d.id === id)?.kinds?.some((k) => this.allowed.includes(k));
  }

  private kindsFor(tab: TabId): MediaKind[] | null {
    const def = TABS.find((d) => d.id === tab);
    const base = def?.kinds ?? null;
    if (this.mode === 'browse') return base;
    return base ? base.filter((k) => this.allowed.includes(k)) : this.allowed;
  }

  private matches(m: Media): boolean {
    const kinds = this.kindsFor(this.tab);
    if (kinds && !kinds.includes(m.kind)) return false;
    if (!this.showUploads && m.source === 'import') return false;
    if (this.folderId === 'none' ? m.folders.length > 0 : !!this.folderId && !m.folders.includes(this.folderId)) return false;
    if (this.tagName && !m.tags.some((x) => x.toLowerCase() === this.tagName.toLowerCase())) return false;
    const term = this.term.trim().toLowerCase();
    return !term || m.name.toLowerCase().includes(term) || (m.prompt ?? '').toLowerCase().includes(term);
  }

  private setTab(id: TabId): void {
    if (id === this.tab || !this.tabVisible(id)) return;
    this.tab = id;
    this.syncControls();
    this.reload(true);
  }

  private onTabKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const shown = this.tabBtns.filter((b) => !b.hidden);
    const at = shown.findIndex((b) => b.dataset.tab === this.tab);
    const next = shown[(at + (e.key === 'ArrowRight' ? 1 : -1) + shown.length) % shown.length];
    if (!next) return;
    e.preventDefault();
    this.setTab((next.dataset.tab as TabId) ?? 'all');
    next.focus();
  }

  private applySearch(): void {
    const next = this.qInput.value.trim();
    if (next === this.term.trim()) return;
    this.term = next;
    this.reload(true);
  }

  private setColumns(n: number): void {
    if (!Number.isFinite(n)) return;
    const value = Math.min(COL_MAX, Math.max(COL_MIN, Math.round(n)));
    if (value === this.columns) return;
    const top = this.firstVisible();
    this.columns = value;
    writePref(KEY_COLUMNS, String(value));
    this.syncControls();
    if (top) this.scroll.scrollTop += top.node.getBoundingClientRect().top - top.at;
  }

  private firstVisible(): { node: HTMLElement; at: number } | null {
    const edge = this.scroll.getBoundingClientRect().top;
    for (const node of Array.from(this.groupsEl.querySelectorAll<HTMLElement>('.fc-lib-tile'))) {
      const r = node.getBoundingClientRect();
      if (r.bottom > edge + 1) return { node, at: r.top };
    }
    return null;
  }

  private reload(resetScroll: boolean): void {
    this.pager?.cancel();
    const kinds = this.kindsFor(this.tab);
    this.pager = new Pager(kinds ? kinds : [undefined], this.term.trim(), !this.showUploads, { folder: this.folderId || undefined, tag: this.tagName || undefined });
    this.signature = JSON.stringify([this.mode, this.allowed, this.tab, this.term, this.showUploads, this.folderId, this.tagName]);
    this.failed = '';
    this.held.clear();
    this.paintNew();
    if (resetScroll) this.scroll.scrollTop = 0;
    const run = ++this.run;
    void this.load(run, true);
  }

  private async load(run: number, fresh: boolean): Promise<void> {
    const pager = this.pager;
    if (!pager) return;
    this.loading = true;
    const stop = fresh ? pendingClass(this.root, 'is-pending') : null;
    this.paintStatus();
    try {
      const items = await pager.next(PAGE);
      if (run !== this.run) return;
      if (fresh) {
        this.setEntries(items);
      } else {
        for (const m of items) if (!this.byId.has(m.id) && !this.held.has(m.id)) this.entries.push({ m, ts: Date.parse(m.createdAt) || 0 });
        this.reindex();
        this.render();
      }
      this.failed = '';
    } catch (err) {
      if (run !== this.run || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.failed = err instanceof ApiError ? err.message : t('The library could not be read.');
    } finally {
      stop?.();
      if (run === this.run) {
        this.loading = false;
        this.paintStatus();
        if (!this.failed) requestAnimationFrame(() => this.maybeMore());
      }
    }
  }

  private maybeMore(): void {
    if (this.loading || !this.pager || this.pager.exhausted || this.failed || !this.isOpen) return;
    const gap = this.endEl.getBoundingClientRect().top - this.scroll.getBoundingClientRect().bottom;
    if (gap > MORE_MARGIN) return;
    void this.load(this.run, false);
  }

  private reindex(): void {
    this.byId.clear();
    for (const e of this.entries) this.byId.set(e.m.id, e);
  }

  private setEntries(items: Media[]): void {
    const seen = new Set<string>();
    const next: Entry[] = [];
    for (const m of items) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      next.push({ m, ts: Date.parse(m.createdAt) || 0 });
    }
    this.entries = next;
    this.reindex();
    this.forgetTiles();
    this.render();
  }

  private forgetTiles(): void {
    for (const [id, node] of Array.from(this.tiles)) {
      if (this.byId.has(id)) continue;
      this.watch?.unobserve(node);
      this.tiles.delete(id);
    }
  }

  private render(): void {
    const now = new Date();
    const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const groups: Group[] = [];
    let cur: Group | null = null;
    this.batchOf.clear();
    for (const b of batchGroups(this.entries.map((e) => e.m))) for (const k of b.members) this.batchOf.set(this.entries[k].m.id, b);
    this.shown = [];
    for (const e of this.entries) {
      const b = this.batchOf.get(e.m.id);
      if (b && this.entries[b.members[0]] !== e) continue;
      const g = groupFor(e.ts, sod);
      if (!cur || cur.key !== g.key) {
        cur = { key: g.key, label: g.label, rows: [], count: 0 };
        groups.push(cur);
      }
      const run = b && this.opened.has(b.job) ? b.members.map((k) => this.entries[k]) : [e];
      for (const r of run) {
        cur.rows.push(r);
        this.shown.push(r);
      }
      cur.count += b ? b.members.length : 1;
    }
    patchList(this.groupsEl, groups, {
      key: (g) => g.key,
      create: (g) => this.buildGroup(g),
      update: (n, g) => this.fillGroup(n, g),
    });
    const held = this.batchOf.get(this.rover);
    if (held && this.covered(this.rover)) this.rover = this.entries[held.members[0]].m.id;
    if (!this.byId.has(this.rover)) this.rover = this.entries[0]?.m.id ?? '';
    for (const [id, node] of this.tiles) {
      const want = id === this.rover ? 0 : -1;
      if (node.tabIndex !== want) node.tabIndex = want;
    }
    this.paintStatus();
    this.paintBar();
  }

  private buildGroup(g: Group): HTMLElement {
    const n = el(`<section class="fc-lib-group"><h3 class="fc-lib-ghead"><span class="fc-lib-gtitle"></span><span class="fc-lib-gcount"></span></h3><div class="fc-lib-grid"></div></section>`);
    n.dataset.key = g.key;
    this.fillGroup(n, g);
    return n;
  }

  private fillGroup(n: HTMLElement, g: Group): void {
    setText(q(n, '.fc-lib-gtitle'), t(g.label));
    setText(q(n, '.fc-lib-gcount'), String(g.count));
    patchList(q(n, '.fc-lib-grid'), g.rows, {
      key: (e) => e.m.id,
      create: (e) => this.revive(e),
      update: (node, e) => this.fillTile(node, e),
    });
  }

  private revive(e: Entry): HTMLElement {
    const kept = this.tiles.get(e.m.id);
    if (kept) {
      this.fillTile(kept, e);
      if (!kept.dataset.thumb && (e.m.kind === 'model' || e.m.kind === 'splat')) this.watch?.observe(kept);
      return kept;
    }
    const node = el(
      `<button class="fc-lib-tile" type="button" tabindex="-1" aria-pressed="false">` +
        `<span class="fc-lib-media"><img class="fc-lib-img" alt="" decoding="async" draggable="false"><span class="fc-lib-glyph">${icon(KIND_ICON[e.m.kind] ?? 'newFile', 22)}</span></span>` +
        `<span class="fc-lib-badge" hidden></span><span class="fc-lib-name"></span>` +
        `<span class="fc-lib-tag" hidden ${attr('Added')}>${word('Added')}</span>` +
        `<span class="fc-lib-run" aria-hidden="true" hidden>${icon('layers', 12)}<span class="fc-lib-rnum"></span></span>` +
        `<span class="fc-lib-check" aria-hidden="true">${icon('check', 12)}</span></button>`,
    );
    node.dataset.key = e.m.id;
    setClass(node, 'has-thumb', e.m.kind === 'image' || e.m.kind === 'video');
    this.fillTile(node, e);
    this.tiles.set(e.m.id, node);
    if (e.m.kind === 'image' || e.m.kind === 'video' || e.m.kind === 'model' || e.m.kind === 'splat') {
      if (this.watch) this.watch.observe(node);
      else this.loadThumb(node);
    }
    return node;
  }

  private fillTile(n: HTMLElement, e: Entry): void {
    const m = e.m;
    const on = this.selected.has(m.id);
    const added = this.exclude.has(m.id);
    const badge = q(n, '.fc-lib-badge');
    const text = badgeText(m);
    setText(q(n, '.fc-lib-name'), m.name);
    setTitle(n, m.kind === 'model' && modelFormat(m) === null ? t('Stored in the library and can be downloaded, but cannot be previewed or placed in a scene yet.') : m.name);
    setAttr(n, 'aria-label', m.name);
    setText(badge, text);
    setHidden(badge, !text);
    setClass(n, 'is-selected', on);
    setClass(n, 'is-added', added);
    setAttr(n, 'aria-pressed', String(on));
    setAttr(n, 'aria-disabled', added ? 'true' : null);
    setHidden(q(n, '.fc-lib-tag'), !added);
    const b = this.batchOf.get(m.id);
    const shut = b !== undefined && !this.opened.has(b.job);
    const chip = b !== undefined && this.entries[b.members[0]].m.id === m.id;
    setClass(n, 'is-batch', shut);
    setClass(n, 'in-batch', b !== undefined && !shut);
    setClass(n, 'has-chip', chip);
    setHidden(q(n, '.fc-lib-run'), !chip);
    setAttr(n, 'aria-expanded', shut ? 'false' : null);
    if (b && chip) {
      setText(q(n, '.fc-lib-rnum'), String(b.members.length));
      const hint = shut ? t('Show all {n} files from this run').replace('{n}', String(b.members.length)) : t('Hide the files from this run');
      setAttr(q(n, '.fc-lib-run'), 'title', hint);
      if (shut) {
        setAttr(n, 'title', hint);
        setAttr(n, 'aria-label', `${m.name}. ${hint}`);
      }
    }
  }

  private shut(id: string): Batch | undefined {
    const b = this.batchOf.get(id);
    return b && !this.opened.has(b.job) && this.entries[b.members[0]].m.id === id ? b : undefined;
  }

  private covered(id: string): boolean {
    const b = this.batchOf.get(id);
    return b !== undefined && !this.opened.has(b.job) && this.entries[b.members[0]].m.id !== id;
  }

  private toggleBatch(b: Batch | undefined): void {
    if (!b) return;
    this.glide(() => {
      if (this.opened.has(b.job)) this.opened.delete(b.job);
      else this.opened.add(b.job);
      this.render();
    });
  }

  private loadThumb(node: HTMLElement): void {
    const id = node.dataset.key;
    if (!id || node.dataset.thumb) return;
    const m = this.byId.get(id)?.m;
    if (m && m.kind === 'model' && modelFormat(m) === null) return;
    const solid = m !== undefined && (m.kind === 'model' || m.kind === 'splat');
    const cover = m && solid ? coverKey(m) : '';
    if (m && solid && !cover) {
      void ensureCover(m, { still: () => node.isConnected && this.isOpen, shown: () => this.inView(node) });
      return;
    }
    node.dataset.thumb = 'loading';
    const img = q<HTMLImageElement>(node, '.fc-lib-img');
    const base = mediaThumbUrl(id, this.columns <= 5 ? WIDE_PX : NARROW_PX);
    swapMedia(img, cover ? `${base}&c=${encodeURIComponent(cover)}` : base)
      .then(() => {
        node.dataset.thumb = 'done';
        node.classList.add('is-loaded');
        if (solid) node.classList.add('has-thumb');
      })
      .catch(() => {
        const tries = Number(node.dataset.tries ?? '0') + 1;
        node.dataset.tries = String(tries);
        node.dataset.thumb = '';
        if (tries < 3) {
          window.setTimeout(() => {
            if (node.isConnected && this.isOpen) this.watch?.observe(node);
          }, 2500 * tries);
        }
      });
  }

  private inView(node: HTMLElement): boolean {
    const box = this.scroll.getBoundingClientRect();
    const at = node.getBoundingClientRect();
    return at.bottom > box.top && at.top < box.bottom;
  }

  private coverReady(id: string): void {
    const node = this.tiles.get(id);
    if (!node) return;
    node.dataset.thumb = '';
    if (this.watch) this.watch.observe(node);
    else this.loadThumb(node);
  }

  private paintStatus(): void {
    const has = this.entries.length > 0;
    setClass(this.root, 'has-items', has);
    const showEmpty = !has && !this.loading;
    setHidden(this.emptyEl, !showEmpty);
    setHidden(this.retryBtn, !this.failed);
    if (showEmpty) {
      let msg = this.failed;
      if (!msg) {
        if (this.term.trim() || this.folderId || this.tagName || !this.showUploads || this.tab !== 'all') msg = t('No files match.');
        else msg = t(this.mode === 'pick' ? 'Nothing to choose from yet. Add files to the library first.' : 'Your library is empty. Import files, or drop them on the window.');
      }
      setText(this.emptyText, msg);
    }
    let end = '';
    if (has && this.loading) end = t('Loading...');
    else if (has && this.pager?.exhausted) end = t('No more items');
    setText(this.endText, end);
    setHidden(this.endEl, !has);
  }

  private paintBar(): void {
    const n = this.selected.size;
    const pick = this.mode === 'pick';
    let text = '';
    if (pick) text = this.max >= UNLIMITED ? (n ? tn(n, '{n} selected', '{n} selected') : t('Choose files to add.')) : `${n} / ${this.max} ${t('selected')}`;
    else text = n ? tn(n, '{n} selected', '{n} selected') : t('Click to select. Drag across empty space to select several.');
    setText(this.count, text);
    setClass(this.count, 'is-idle', n === 0);
    setClass(this.deselBtn, 'is-off', n === 0);
    setClass(this.delBtn, 'is-off', n === 0 || pick);
    setHidden(this.delBtn, pick);
    this.useBtn.disabled = n === 0;
  }

  private paintTile(id: string): void {
    const node = this.tiles.get(id);
    if (!node) return;
    const on = this.selected.has(id);
    setClass(node, 'is-selected', on);
    setAttr(node, 'aria-pressed', String(on));
  }

  private setSelection(next: Map<string, Media>): void {
    for (const id of Array.from(this.selected.keys())) {
      if (next.has(id)) continue;
      this.selected.delete(id);
      this.paintTile(id);
    }
    for (const [id, m] of next) {
      if (this.selected.has(id)) continue;
      this.selected.set(id, m);
      this.paintTile(id);
    }
    this.paintBar();
  }

  private room(): number {
    return this.mode === 'pick' ? this.max : UNLIMITED;
  }

  private tooMany(): void {
    toast(tn(this.max, 'You can choose up to {n} file here.', 'You can choose up to {n} files here.'), 'info', { key: 'library-max' });
  }

  private activate(id: string, shift: boolean, mod: boolean): void {
    const entry = this.byId.get(id);
    if (!entry) return;
    const folded = this.shut(id);
    if (folded) {
      this.toggleBatch(folded);
      return;
    }
    if (this.exclude.has(id)) return;
    const next = new Map(this.selected);
    if (shift && this.anchor && this.anchor !== id && this.byId.has(this.anchor)) {
      const order = this.shown.filter((e) => !this.shut(e.m.id)).map((e) => e.m.id);
      const from = order.indexOf(this.anchor);
      const to = order.indexOf(id);
      if (from >= 0 && to >= 0) {
        if (!mod) next.clear();
        let over = false;
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
          const e = this.byId.get(order[i]);
          if (!e || this.exclude.has(e.m.id) || next.has(e.m.id)) continue;
          if (next.size >= this.room()) {
            over = true;
            break;
          }
          next.set(e.m.id, e.m);
        }
        if (over) this.tooMany();
        this.setSelection(next);
        this.setRover(id);
        return;
      }
    }
    if (next.has(id)) next.delete(id);
    else if (this.mode === 'pick' && this.max === 1) {
      next.clear();
      next.set(id, entry.m);
    } else if (next.size >= this.room()) {
      this.tooMany();
      return;
    } else next.set(id, entry.m);
    this.anchor = id;
    this.setSelection(next);
    this.setRover(id);
  }

  private setRover(id: string): void {
    if (this.rover === id) return;
    const old = this.tiles.get(this.rover);
    if (old) old.tabIndex = -1;
    this.rover = id;
    const node = this.tiles.get(id);
    if (node) node.tabIndex = 0;
  }

  private onGridKey(e: KeyboardEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      const next = new Map<string, Media>();
      for (const en of this.entries) {
        if (next.size >= this.room()) break;
        if (!this.exclude.has(en.m.id)) next.set(en.m.id, en.m);
      }
      this.setSelection(next);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.mode === 'browse' && this.selected.size) {
      e.preventDefault();
      void this.removeSelected();
      return;
    }
    if ((e.key === 'g' || e.key === 'G') && !mod && !e.altKey && !e.shiftKey) {
      const key = target?.closest<HTMLElement>('.fc-lib-tile')?.dataset.key;
      const b = key ? this.batchOf.get(key) : undefined;
      if (!b) return;
      e.preventDefault();
      this.toggleBatch(b);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    const tile = target?.closest<HTMLElement>('.fc-lib-tile') ?? null;
    if (!tile) {
      if (target !== this.scroll) return;
      const first = this.tiles.get(this.rover) ?? this.groupsEl.querySelector<HTMLElement>('.fc-lib-tile');
      if (first) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    e.preventDefault();
    this.move(tile, e.key);
  }

  private move(from: HTMLElement, key: string): void {
    const nodes = Array.from(this.groupsEl.querySelectorAll<HTMLElement>('.fc-lib-tile'));
    const i = nodes.indexOf(from);
    if (i < 0) return;
    let to: HTMLElement | undefined;
    if (key === 'ArrowRight') to = nodes[i + 1];
    else if (key === 'ArrowLeft') to = nodes[i - 1];
    else if (key === 'Home') to = nodes[0];
    else if (key === 'End') to = nodes[nodes.length - 1];
    else {
      const dir = key === 'ArrowDown' ? 1 : -1;
      const r = from.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      let rowTop: number | null = null;
      let best = Infinity;
      for (let j = i + dir; j >= 0 && j < nodes.length; j += dir) {
        const rj = nodes[j].getBoundingClientRect();
        const beyond = dir > 0 ? rj.top >= r.bottom - 1 : rj.bottom <= r.top + 1;
        if (!beyond) continue;
        if (rowTop === null) rowTop = rj.top;
        else if (Math.abs(rj.top - rowTop) > 2) break;
        const d = Math.abs(rj.left + rj.width / 2 - cx);
        if (d < best) {
          best = d;
          to = nodes[j];
        }
      }
    }
    if (!to) return;
    this.setRover(to.dataset.key ?? '');
    to.focus();
    to.scrollIntoView({ block: 'nearest' });
  }

  private async removeSelected(): Promise<void> {
    const done = await confirmAndDelete(Array.from(this.selected.keys()));
    if (done.length) this.removeIds(done);
  }

  private removeIds(ids: string[]): void {
    const gone = ids.filter((id) => this.byId.has(id) || this.selected.has(id) || this.held.has(id) || this.pendingAdd.has(id));
    for (const id of ids) {
      const known = this.byId.get(id)?.m ?? this.selected.get(id) ?? this.held.get(id);
      if (known) this.pager?.drop(known, this.byId.has(id));
    }
    if (!gone.length) return;
    for (const id of gone) {
      this.selected.delete(id);
      this.held.delete(id);
      this.pendingAdd.delete(id);
    }
    const drop = new Set(gone);
    this.glide(() => {
      this.entries = this.entries.filter((e) => !drop.has(e.m.id));
      this.reindex();
      this.forgetTiles();
      this.render();
    });
    this.paintNew();
  }

  private onEvent(ev: LibraryEvent): void {
    if (ev.op === 'removed') {
      this.removeIds([ev.id]);
      return;
    }
    this.pendingAdd.add(ev.id);
    window.clearTimeout(this.flushTimer);
    this.flushTimer = window.setTimeout(() => void this.flush(), FLUSH_MS);
  }

  private async flush(): Promise<void> {
    const ids = Array.from(this.pendingAdd);
    this.pendingAdd.clear();
    if (!ids.length) return;
    const run = this.run;
    if (ids.length > FLUSH_MAX) {
      this.reload(false);
      return;
    }
    const items = await Promise.all(ids.map((id) => getMedia(id).catch(() => null)));
    if (run !== this.run || !this.isOpen) return;
    for (const m of items) if (m) this.ingest(m);
  }

  private ingest(m: Media): void {
    const entry = this.byId.get(m.id);
    if (entry) {
      if (!this.matches(m)) {
        this.removeIds([m.id]);
        return;
      }
      entry.m = m;
      const node = this.tiles.get(m.id);
      if (node) this.fillTile(node, entry);
      const picked = this.selected.get(m.id);
      if (picked) this.selected.set(m.id, m);
      return;
    }
    if (!this.matches(m)) {
      this.held.delete(m.id);
      this.paintNew();
      return;
    }
    if (this.canInsert()) {
      this.held.delete(m.id);
      this.insert([m]);
    } else {
      this.held.set(m.id, m);
      this.paintNew();
    }
  }

  private canInsert(): boolean {
    return !this.entries.length && !this.drag?.on;
  }

  private insert(items: Media[]): void {
    this.glide(() => {
      for (const m of items) {
        if (this.byId.has(m.id)) continue;
        const entry: Entry = { m, ts: Date.parse(m.createdAt) || 0 };
        let at = this.entries.findIndex((e) => !newer(e.m, m));
        if (at < 0) at = this.entries.length;
        this.entries.splice(at, 0, entry);
        this.byId.set(m.id, entry);
      }
      this.render();
    });
    this.paintNew();
  }

  private release(): void {
    if (!this.held.size) return;
    const items = Array.from(this.held.values());
    this.held.clear();
    this.scroll.scrollTop = 0;
    this.insert(items);
  }

  private paintNew(): void {
    const n = this.held.size;
    if (n) setText(this.newText, tn(n, '{n} new item', '{n} new items'));
    setClass(this.newBtn, 'is-off', n === 0);
    setAttr(this.newBtn, 'tabindex', n === 0 ? '-1' : null);
  }

  private scale(): number {
    return this.content.getBoundingClientRect().width / (this.content.offsetWidth || 1) || 1;
  }

  private nearTiles(): HTMLElement[] {
    const lo = this.scroll.scrollTop - 600;
    const hi = this.scroll.scrollTop + this.scroll.clientHeight + 600;
    return Array.from(this.groupsEl.querySelectorAll<HTMLElement>('.fc-lib-tile')).filter((n) => n.offsetTop >= lo && n.offsetTop <= hi);
  }

  private glide(change: () => void): void {
    if (stillMotion() || typeof Element.prototype.animate !== 'function' || !this.isOpen) {
      change();
      return;
    }
    const before = new Map<Element, DOMRect>();
    for (const n of this.nearTiles()) before.set(n, n.getBoundingClientRect());
    change();
    const k = this.scale();
    const h = window.innerHeight;
    for (const n of this.nearTiles()) {
      const now = n.getBoundingClientRect();
      const was = before.get(n);
      if (!was) {
        if (now.bottom > 0 && now.top < h) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: ease() });
        continue;
      }
      if (was.left === now.left && was.top === now.top) continue;
      n.animate([{ transform: `translate(${(was.left - now.left) / k}px, ${(was.top - now.top) / k}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: ease() });
    }
  }

  private beginDrag(e: PointerEvent): void {
    if (e.button !== 0 || this.drag) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.fc-lib-tile, button, input, a, label')) return;
    const cr = this.content.getBoundingClientRect();
    const k = this.scale();
    const additive = e.shiftKey || (isMac ? e.metaKey : e.ctrlKey);
    this.drag = {
      id: e.pointerId,
      sx: (e.clientX - cr.left) / k,
      sy: (e.clientY - cr.top) / k,
      cx: e.clientX,
      cy: e.clientY,
      x0: e.clientX,
      y0: e.clientY,
      on: false,
      additive,
      base: additive ? new Map(this.selected) : new Map(),
      cells: [],
      raf: 0,
      frames: pace(),
      k,
    };
  }

  private moveDrag(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    d.cx = e.clientX;
    d.cy = e.clientY;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_PX) return;
      d.on = true;
      this.capture(d.id);
      const cr = this.content.getBoundingClientRect();
      d.k = this.scale();
      d.cells = [];
      for (const [id, node] of this.tiles) {
        if (!node.isConnected || this.exclude.has(id)) continue;
        const r = node.getBoundingClientRect();
        d.cells.push({ id, l: (r.left - cr.left) / d.k, t: (r.top - cr.top) / d.k, r: (r.right - cr.left) / d.k, b: (r.bottom - cr.top) / d.k });
      }
      setHidden(this.marquee, false);
      this.root.classList.add('is-dragging');
      d.raf = requestAnimationFrame(() => this.tick());
    }
    this.paintDrag();
  }

  private capture(id: number): void {
    try {
      this.scroll.setPointerCapture(id);
    } catch {
      return;
    }
  }

  private tick(): void {
    const d = this.drag;
    if (!d?.on) return;
    const gone = d.frames();
    const sr = this.scroll.getBoundingClientRect();
    let dy = 0;
    if (d.cy < sr.top + EDGE_PX) dy = -Math.min(SCROLL_MAX, 2 + ((sr.top + EDGE_PX - d.cy) / EDGE_PX) * SCROLL_MAX);
    else if (d.cy > sr.bottom - EDGE_PX) dy = Math.min(SCROLL_MAX, 2 + ((d.cy - (sr.bottom - EDGE_PX)) / EDGE_PX) * SCROLL_MAX);
    if (dy) {
      const was = this.scroll.scrollTop;
      this.scroll.scrollTop = was + dy * gone;
      if (this.scroll.scrollTop !== was) this.paintDrag();
    }
    d.raf = requestAnimationFrame(() => this.tick());
  }

  private paintDrag(): void {
    const d = this.drag;
    if (!d?.on) return;
    const cr = this.content.getBoundingClientRect();
    const x = (d.cx - cr.left) / d.k;
    const y = (d.cy - cr.top) / d.k;
    const l = Math.min(d.sx, x);
    const tp = Math.min(d.sy, y);
    const r = Math.max(d.sx, x);
    const b = Math.max(d.sy, y);
    const style = this.marquee.style;
    style.left = `${l}px`;
    style.top = `${tp}px`;
    style.width = `${r - l}px`;
    style.height = `${b - tp}px`;
    const next = new Map(d.base);
    const room = this.room();
    for (const c of d.cells) {
      if (c.r < l || c.l > r || c.b < tp || c.t > b) continue;
      if (next.size >= room) break;
      const entry = this.byId.get(c.id);
      if (!entry) continue;
      const folded = this.shut(c.id);
      const group = folded ? folded.members.map((k) => this.entries[k]) : [entry];
      for (const e of group) if (!this.exclude.has(e.m.id) && next.size < room) next.set(e.m.id, e.m);
    }
    this.setSelection(next);
  }

  private endDrag(e: PointerEvent, commit: boolean): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const moved = d.on;
    this.stopDrag(!commit);
    if (moved) {
      this.suppressClick = true;
      window.setTimeout(() => {
        this.suppressClick = false;
      }, 0);
    } else if (commit && !d.additive && this.selected.size) {
      this.anchor = '';
      this.setSelection(new Map());
    }
  }

  private stopDrag(restore: boolean): void {
    const d = this.drag;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    this.drag = null;
    if (d.on && this.scroll.hasPointerCapture(d.id)) this.scroll.releasePointerCapture(d.id);
    this.root.classList.remove('is-dragging');
    setHidden(this.marquee, true);
    if (restore && d.on) this.setSelection(d.base);
  }
}

let modal: LibraryModal | null = null;

export function openLibraryPicker(opts: PickerOptions): Promise<Media[]> {
  if (!document.getElementById('overlay-root')) return Promise.resolve([]);
  modal ??= new LibraryModal();
  return modal.openPick(opts);
}

export function openLibraryBrowser(): void {
  if (!document.getElementById('overlay-root')) return;
  modal ??= new LibraryModal();
  modal.openBrowse();
}
