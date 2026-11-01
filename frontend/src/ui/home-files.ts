import { Emitter } from '../engine/emitter';
import { ApiError, getMedia, listMedia, mediaFileUrl, mediaThumbUrl, type Media, type MediaKind } from '../io/api';
import { onConnection, onLibrary, type LibraryEvent } from '../io/events';
import { confirmAndDelete } from './delete-media';
import { Dialog, anyDialogOpen } from './dialogs';
import { el, escapeHtml, isMac, patchList, pendingClass, q, setAttr, setClass, setHidden, setText, setTitle, setValue, swapMedia } from './dom';
import { t, tn } from './i18n';
import { icon } from './icons';
import { importsRunning, onImportBusy, onMediaImported } from './importer';
import { saveMedia } from './save-media';

export type FilesPage = 'recent' | 'library' | 'outputs';
type Sort = 'newest' | 'name' | 'size' | 'kind';
type View = 'grid' | 'list';
type FeedState = 'idle' | 'loading' | 'ready' | 'error';
interface Entry { m: Media; ts: number }

const PREFS_KEY = 'formcraft.home.files';
const LIST_LIMIT = 500;
const LIST_CAP = 2000;
const PAGE_SIZE = 120;
const RECENT_MS = 30 * 24 * 60 * 60 * 1000;
const FLUSH_MS = 120;
const FLUSH_MAX = 40;
const CLOCK_MS = 60000;
const GLIDE_MS = 220;
const FADE_MS = 180;
const POPUPS = '#overlay-root .cv-menu:not([hidden]), #overlay-root .cv-dd-pop:not([hidden]), #overlay-root .cv-flyout:not([hidden]), #overlay-root .cv-search-pop:not([hidden])';

const KIND_LABEL: Record<MediaKind, string> = { image: 'Image', video: 'Video', audio: 'Audio', model: '3D model', splat: 'World', other: 'File' };
const KIND_ICON: Record<MediaKind, string> = { image: 'image', video: 'video', audio: 'audio', model: 'cube', splat: 'globe', other: 'newFile' };
const EMPTY: Record<FilesPage, string> = {
  recent: 'Files you add or generate show up here for 30 days.',
  library: 'Your library is empty. Import files, or drop them on the window.',
  outputs: 'Things you generate show up here.',
};

const prefs: { sort: Sort; view: View } = (() => {
  const out: { sort: Sort; view: View } = { sort: 'newest', view: 'grid' };
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { sort?: unknown; view?: unknown };
    if (v.sort === 'newest' || v.sort === 'name' || v.sort === 'size' || v.sort === 'kind') out.sort = v.sort;
    if (v.view === 'grid' || v.view === 'list') out.view = v.view;
  } catch {
    return out;
  }
  return out;
})();

const prefsEmitter = new Emitter<{ change: [] }>();

function setPrefs(next: Partial<typeof prefs>): void {
  let changed = false;
  if (next.sort && next.sort !== prefs.sort) {
    prefs.sort = next.sort;
    changed = true;
  }
  if (next.view && next.view !== prefs.view) {
    prefs.view = next.view;
    changed = true;
  }
  if (!changed) return;
  prefsEmitter.emit('change');
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    return;
  }
}

function inPage(page: FilesPage, e: Entry, now: number): boolean {
  if (page === 'outputs') return e.m.source === 'generated';
  if (page === 'recent') return now - e.ts <= RECENT_MS;
  return true;
}

class Feed {
  private readonly map = new Map<string, Entry>();
  private readonly gone = new Set<string>();
  private readonly added = new Set<string>();
  private readonly changed = new Set<string>();
  private readonly own = new Set<string>();
  private readonly emitter = new Emitter<{ change: [] }>();
  private sorted: Entry[] | null = null;
  private queued = false;
  private timer = 0;
  private run = 0;
  private started = false;
  total = 0;
  state: FeedState = 'idle';
  error = '';

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.load();
    onLibrary((e) => this.onEvent(e));
    onMediaImported((items) => this.upsert(items, true));
    onImportBusy(() => this.touch());
    let lost = false;
    onConnection((s) => {
      if (s === 'retrying') lost = true;
      else if (s === 'open' && lost) {
        lost = false;
        void this.load();
      }
    }, false);
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  get size(): number {
    return this.map.size;
  }

  get(id: string): Entry | undefined {
    return this.map.get(id);
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  isOwn(id: string): boolean {
    return this.own.has(id);
  }

  get importing(): boolean {
    return importsRunning() > 0;
  }

  entries(): Entry[] {
    if (!this.sorted) this.sorted = Array.from(this.map.values()).sort((a, b) => b.ts - a.ts || (a.m.id < b.m.id ? 1 : -1));
    return this.sorted;
  }

  count(page: FilesPage): number {
    if (page === 'library') return Math.max(this.total, this.map.size);
    const now = Date.now();
    let n = 0;
    for (const e of this.map.values()) if (inPage(page, e, now)) n++;
    return n;
  }

  async load(): Promise<void> {
    const run = ++this.run;
    this.state = 'loading';
    this.touch();
    this.gone.clear();
    const seen = new Set<string>();
    let offset = 0;
    let total = 0;
    try {
      for (;;) {
        const page = await listMedia({ offset, limit: LIST_LIMIT });
        if (run !== this.run) return;
        total = page.total;
        this.total = total;
        for (const m of page.items) {
          seen.add(m.id);
          if (!this.gone.has(m.id)) this.put(m);
        }
        offset += page.items.length;
        this.touch();
        if (!page.items.length || offset >= total || offset >= LIST_CAP) break;
      }
    } catch (err) {
      if (run !== this.run) return;
      this.error = err instanceof ApiError ? err.message : t('The library could not be read.');
      this.state = 'error';
      this.touch();
      return;
    }
    if (offset >= total && this.gone.size === 0) {
      for (const id of Array.from(this.map.keys())) if (!seen.has(id)) this.map.delete(id);
    }
    this.state = 'ready';
    this.touch();
  }

  drop(id: string): void {
    this.onEvent({ op: 'removed', id });
  }

  upsert(items: Media[], own = false): void {
    for (const m of items) {
      this.gone.delete(m.id);
      if (own) this.own.add(m.id);
      if (this.put(m)) this.total++;
    }
    this.touch();
  }

  private put(m: Media): boolean {
    const fresh = !this.map.has(m.id);
    this.map.set(m.id, { m, ts: Date.parse(m.createdAt) || 0 });
    return fresh;
  }

  private onEvent(e: LibraryEvent): void {
    if (e.op === 'removed') {
      this.gone.add(e.id);
      this.added.delete(e.id);
      this.changed.delete(e.id);
      this.own.delete(e.id);
      if (this.map.delete(e.id)) this.total = Math.max(0, this.total - 1);
      this.touch();
      return;
    }
    if (e.op === 'added') {
      this.gone.delete(e.id);
      this.added.add(e.id);
    } else {
      this.changed.add(e.id);
    }
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), FLUSH_MS);
  }

  private async flush(): Promise<void> {
    const ids = Array.from(new Set([...this.added, ...this.changed]));
    this.added.clear();
    this.changed.clear();
    if (!ids.length) return;
    if (ids.length > FLUSH_MAX) {
      await this.load();
      return;
    }
    const items = await Promise.all(ids.map((id) => getMedia(id).catch(() => null)));
    const live = items.filter((m): m is Media => !!m && !this.gone.has(m.id));
    if (live.length) this.upsert(live);
  }

  private touch(): void {
    this.sorted = null;
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.emitter.emit('change');
    });
  }
}

const feed = new Feed();

function sizeText(n: number): string {
  if (n <= 0) return '';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function durationText(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

function detailText(m: Media): string {
  const parts: string[] = [];
  if (m.width && m.height) parts.push(`${m.width} x ${m.height}`);
  if (m.durationSec && m.durationSec > 0) parts.push(durationText(m.durationSec));
  return parts.join(' · ');
}

function kindText(m: Media): string {
  const detail = detailText(m);
  return detail ? `${t(KIND_LABEL[m.kind] ?? 'File')} · ${detail}` : t(KIND_LABEL[m.kind] ?? 'File');
}

export function whenText(ts: number): string {
  if (!ts) return '';
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return t('Just now');
  if (s < 3600) return tn(Math.round(s / 60), '{n} min ago', '{n} min ago');
  if (s < 86400) return tn(Math.round(s / 3600), '{n} h ago', '{n} h ago');
  if (s < 604800) return tn(Math.round(s / 86400), '{n} day ago', '{n} days ago');
  return new Date(ts).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function whenFull(ts: number): string {
  return ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

function stillMotion(): boolean {
  return document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

let easing = '';

function ease(): string {
  if (!easing) easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-glass').trim() || 'ease';
  return easing;
}

function onScreen(r: DOMRect): boolean {
  return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

const thumbWatch: IntersectionObserver | null =
  typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(
        (hits) => {
          for (const hit of hits) {
            if (!hit.isIntersecting) continue;
            thumbWatch?.unobserve(hit.target);
            loadThumb(hit.target.closest<HTMLElement>('.cv-hf-item'));
          }
        },
        { rootMargin: '240px 0px' },
      )
    : null;

function watchThumb(item: HTMLElement): void {
  if (thumbWatch) thumbWatch.observe(q(item, '.cv-hf-thumb'));
  else loadThumb(item);
}

function loadThumb(item: HTMLElement | null): void {
  if (!item || item.dataset.thumb) return;
  const id = item.dataset.key;
  if (!id) return;
  item.dataset.thumb = 'loading';
  const img = q<HTMLImageElement>(item, '.cv-hf-img');
  swapMedia(img, mediaThumbUrl(id))
    .then(() => {
      item.dataset.thumb = 'done';
      setHidden(img, false);
      setHidden(q(item, '.cv-hf-glyph'), true);
    })
    .catch(() => {
      const tries = Number(item.dataset.tries ?? '0') + 1;
      item.dataset.tries = String(tries);
      item.dataset.thumb = '';
      if (tries < 2) {
        window.setTimeout(() => {
          if (item.isConnected) watchThumb(item);
        }, 3000);
      }
    });
}

class Preview extends Dialog {
  private readonly img = el<HTMLImageElement>('<img class="fc-pv-img" alt="" hidden>');
  private readonly video = el<HTMLVideoElement>('<video class="fc-pv-video" controls preload="metadata" playsinline hidden></video>');
  private readonly audio = el<HTMLAudioElement>('<audio class="fc-pv-audio" controls preload="metadata" hidden></audio>');
  private readonly glyph = el('<span class="fc-pv-glyph" hidden></span>');
  private readonly name = el('<div class="fc-pv-name"></div>');
  private readonly meta = el('<div class="fc-pv-meta"></div>');
  private readonly prompt = el('<p class="cv-note fc-pv-prompt" hidden></p>');
  private current: Media | null = null;

  constructor() {
    super('Preview', 640);
    const stage = el('<div class="fc-pv-stage"></div>');
    stage.append(this.img, this.video, this.audio, this.glyph);
    this.body.append(stage, this.name, this.meta, this.prompt);
    this.button('Delete', 'danger', () => void this.remove()).classList.add('cv-btn-apart');
    this.button('Close', 'ghost', () => this.close());
    this.button('Save a copy', 'primary', () => void this.save());
    this.img.addEventListener('error', () => {
      if (!this.img.getAttribute('src')) return;
      setHidden(this.img, true);
      setHidden(this.glyph, false);
    });
    this.onClose = () => this.stop();
  }

  show(e: Entry): void {
    const m = e.m;
    this.current = m;
    this.stop();
    const url = mediaFileUrl(m.id);
    setText(this.name, m.name);
    const bits = [t(KIND_LABEL[m.kind] ?? 'File'), detailText(m), sizeText(m.bytes), whenFull(e.ts)].filter(Boolean);
    setText(this.meta, bits.join(' · '));
    setText(this.prompt, m.prompt ?? '');
    setHidden(this.prompt, !m.prompt);
    this.glyph.innerHTML = icon(KIND_ICON[m.kind] ?? 'newFile', 40);
    setHidden(this.img, m.kind !== 'image');
    setHidden(this.video, m.kind !== 'video');
    setHidden(this.audio, m.kind !== 'audio');
    setHidden(this.glyph, m.kind === 'image' || m.kind === 'video' || m.kind === 'audio');
    if (m.kind === 'image') this.img.src = url;
    else if (m.kind === 'video') this.video.src = url;
    else if (m.kind === 'audio') this.audio.src = url;
    this.open();
  }

  private stop(): void {
    for (const media of [this.video, this.audio]) {
      media.pause();
      if (media.hasAttribute('src')) {
        media.removeAttribute('src');
        media.load();
      }
    }
    this.img.removeAttribute('src');
  }

  private async save(): Promise<void> {
    const m = this.current;
    if (m) await saveMedia([m.id]);
  }

  private async remove(): Promise<void> {
    const m = this.current;
    if (!m) return;
    const done = await confirmAndDelete([m.id]);
    if (!done.length) return;
    feed.drop(m.id);
    this.close();
  }
}

let preview: Preview | null = null;

function openPreview(e: Entry): void {
  preview ??= new Preview();
  preview.show(e);
}

const attr = (english: string): string => `data-en="${escapeHtml(english)}"`;
const word = (english: string): string => escapeHtml(t(english));
const label = (english: string, attrName: string): string => `data-en-${attrName}="${escapeHtml(english)}" ${attrName}="${word(english)}"`;

export interface HomeFilesOptions {
  limit?: number;
  compact?: boolean;
  onCount?: (n: number) => void;
}

export class HomeFiles {
  readonly root: HTMLElement;
  private readonly items: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly more: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly sortSel: HTMLSelectElement;
  private readonly sel: HTMLElement;
  private readonly selHint: HTMLElement;
  private readonly selCount: HTMLElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly newText: HTMLElement;
  private readonly cache = new Map<string, HTMLElement>();
  private readonly selected = new Set<string>();
  private readonly known = new Set<string>();
  private readonly held = new Set<string>();
  private readonly arriving = new Set<string>();
  private settled = false;
  private anchor = '';
  private active = false;
  private shown = PAGE_SIZE;
  private clock = 0;
  private stopPending: (() => void) | null = null;

  constructor(private readonly page: FilesPage, private readonly opts: HomeFilesOptions = {}) {
    this.root = el(
      `<div class="cv-hf${opts.compact ? ' is-compact' : ''}" data-page="${page}">` +
        `<div class="cv-hf-bar">` +
        `<label class="cv-hf-filter">${icon('search', 14)}<input class="cv-hf-input" type="search" spellcheck="false" autocomplete="off" data-en-ph="Filter by name" placeholder="${word('Filter by name')}" ${label('Filter files', 'title')} aria-label="${word('Filter files')}"></label>` +
        `<div class="cv-hf-sel is-idle"><span class="cv-hf-selhint"></span>` +
        `<button class="cv-btn cv-hf-newbtn" type="button" aria-live="polite" hidden>${icon('plus', 14)}<span class="cv-hf-newtext"></span></button>` +
        `<div class="cv-hf-selact">` +
        `<span class="cv-hf-selcount" role="status" aria-live="polite"></span>` +
        `<button class="cv-btn cv-hf-save" type="button">${icon('download', 14)}<span ${attr('Save selected')}>${word('Save selected')}</span></button>` +
        `<button class="cv-btn cv-hf-del" type="button">${icon('trash', 14)}<span ${attr('Delete selected')}>${word('Delete selected')}</span></button>` +
        `<button class="cv-icon-btn cv-hf-clear" type="button" ${label('Clear selection', 'title')} aria-label="${word('Clear selection')}">${icon('close', 14)}</button>` +
        `</div></div>` +
        `<label class="cv-hf-sortbox"><span ${attr('Sort')}>${word('Sort')}</span><select class="cv-hf-sort" ${label('Sort by', 'title')} aria-label="${word('Sort by')}">` +
        `<option value="newest" ${attr('Newest')}>${word('Newest')}</option><option value="name" ${attr('Name')}>${word('Name')}</option>` +
        `<option value="size" ${attr('Size')}>${word('Size')}</option><option value="kind" ${attr('Kind')}>${word('Kind')}</option></select></label>` +
        `<div class="cv-hf-views" role="group" ${label('View', 'title')} aria-label="${word('View')}">` +
        `<button class="cv-hf-view" type="button" data-view="grid" ${label('Thumbnails', 'title')} aria-label="${word('Thumbnails')}">${icon('viewGrid', 16)}</button>` +
        `<button class="cv-hf-view" type="button" data-view="list" ${label('List', 'title')} aria-label="${word('List')}">${icon('viewList', 16)}</button></div>` +
        `</div>` +
        `<div class="cv-hf-head" aria-hidden="true"><span></span><span ${attr('Name')}>${word('Name')}</span><span ${attr('Kind')}>${word('Kind')}</span><span ${attr('Size')}>${word('Size')}</span><span ${attr('Added')}>${word('Added')}</span></div>` +
        `<div class="cv-hf-items" role="list"></div>` +
        `<p class="cv-hf-empty" hidden></p>` +
        `<div class="cv-hf-more" hidden><button class="cv-btn" type="button" ${attr('Show more')}>${word('Show more')}</button></div>` +
        `</div>`,
    );
    this.items = q(this.root, '.cv-hf-items');
    this.empty = q(this.root, '.cv-hf-empty');
    this.more = q(this.root, '.cv-hf-more');
    this.filter = q<HTMLInputElement>(this.root, '.cv-hf-input');
    this.sortSel = q<HTMLSelectElement>(this.root, '.cv-hf-sort');
    this.sel = q(this.root, '.cv-hf-sel');
    this.selHint = q(this.root, '.cv-hf-selhint');
    this.selCount = q(this.root, '.cv-hf-selcount');
    this.newBtn = q<HTMLButtonElement>(this.root, '.cv-hf-newbtn');
    this.newText = q(this.root, '.cv-hf-newtext');

    this.filter.addEventListener('input', () => {
      this.shown = PAGE_SIZE;
      this.render();
    });
    this.sortSel.addEventListener('change', () => {
      this.shown = PAGE_SIZE;
      setPrefs({ sort: this.sortSel.value as Sort });
    });
    this.root.addEventListener('click', (ev) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target) return;
      const view = target.closest<HTMLElement>('.cv-hf-view');
      if (view) {
        setPrefs({ view: view.dataset.view === 'list' ? 'list' : 'grid' });
        return;
      }
      if (target.closest('.cv-hf-newbtn')) {
        this.release();
        return;
      }
      if (target.closest('.cv-hf-more')) {
        this.shown += PAGE_SIZE;
        this.render();
        return;
      }
      if (target.closest('.cv-hf-save')) {
        void saveMedia(Array.from(this.selected));
        return;
      }
      if (target.closest('.cv-hf-del')) {
        void this.removeSelected();
        return;
      }
      if (target.closest('.cv-hf-clear')) {
        this.clearSelection();
        return;
      }
      const open = target.closest<HTMLElement>('.cv-hf-item');
      const entry = open?.dataset.key ? feed.get(open.dataset.key) : undefined;
      if (!entry) return;
      if (!this.opts.compact && (ev.shiftKey || (isMac ? ev.metaKey : ev.ctrlKey))) {
        this.pick(entry.m.id, ev);
        return;
      }
      openPreview(entry);
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !this.active || !this.selected.size || e.defaultPrevented || e.isComposing || anyDialogOpen() || document.querySelector(POPUPS)) return;
        if (e.target instanceof HTMLInputElement && e.target.classList.contains('cv-hf-input') && e.target.value) return;
        e.preventDefault();
        this.clearSelection();
      },
      true,
    );

    feed.start();
    this.onFeed();
    prefsEmitter.on('change', () => {
      this.chrome();
      this.shown = PAGE_SIZE;
      if (this.active) this.render();
    });
    feed.on(() => this.onFeed());
    this.chrome();
    this.paintSelection();
  }

  setActive(on: boolean): void {
    if (this.active !== on) {
      this.active = on;
      window.clearInterval(this.clock);
      if (on) {
        this.admitAll();
        this.clock = window.setInterval(() => this.render(), CLOCK_MS);
      } else this.clearSelection();
    }
    if (on) {
      this.chrome();
      this.render();
    }
  }

  rerender(): void {
    if (this.active) this.render();
  }

  private onFeed(): void {
    const loading = feed.state === 'loading';
    if (loading && !this.stopPending) this.stopPending = pendingClass(this.root, 'is-pending');
    if (!loading && this.stopPending) {
      this.stopPending();
      this.stopPending = null;
    }
    this.opts.onCount?.(feed.count(this.page));
    if (this.active) this.render();
  }

  private pick(id: string, ev: MouseEvent): void {
    const keep = isMac ? ev.metaKey : ev.ctrlKey;
    if (ev.shiftKey && this.anchor && this.anchor !== id) {
      const keys = Array.from(this.items.children).map((c) => (c as HTMLElement).dataset.key ?? '');
      const from = keys.indexOf(this.anchor);
      const to = keys.indexOf(id);
      if (from >= 0 && to >= 0) {
        if (!keep) this.selected.clear();
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) if (keys[i]) this.selected.add(keys[i]);
        this.paintSelection();
        return;
      }
    }
    if (!this.selected.delete(id)) this.selected.add(id);
    this.anchor = id;
    this.paintSelection();
  }

  private clearSelection(): void {
    if (!this.selected.size && !this.anchor) return;
    this.selected.clear();
    this.anchor = '';
    this.paintSelection();
  }

  private async removeSelected(): Promise<void> {
    const done = await confirmAndDelete(Array.from(this.selected));
    for (const id of done) feed.drop(id);
  }

  private paintSelection(): void {
    for (const k of this.selected) if (!feed.has(k)) this.selected.delete(k);
    const n = this.selected.size;
    for (const c of Array.from(this.items.children) as HTMLElement[]) setClass(c, 'is-selected', this.selected.has(c.dataset.key ?? ''));
    if (n) setText(this.selCount, tn(n, '{n} selected', '{n} selected'));
    setClass(this.sel, 'is-idle', n === 0);
    setText(this.selHint, t('{key}-click or Shift-click to select files').replace('{key}', isMac ? 'Cmd' : 'Ctrl'));
  }

  private chrome(): void {
    setValue(this.sortSel, this.opts.compact ? 'newest' : prefs.sort);
    for (const b of Array.from(this.root.querySelectorAll<HTMLElement>('.cv-hf-view'))) {
      const on = b.dataset.view === prefs.view;
      setClass(b, 'is-active', on);
      setAttr(b, 'aria-pressed', String(on));
    }
    setClass(this.root, 'is-list', !this.opts.compact && prefs.view === 'list');
  }

  private admitAll(): void {
    for (const e of feed.entries()) this.known.add(e.m.id);
    this.held.clear();
    this.arriving.clear();
  }

  private canInsert(): boolean {
    if (stillMotion() || (!this.opts.compact && prefs.sort !== 'newest')) return false;
    const main = this.root.closest<HTMLElement>('.cv-home-main');
    if (main && main.scrollTop > 1) return false;
    return !this.opts.compact || this.items.scrollLeft <= 1;
  }

  private screen(): void {
    if (!this.settled) {
      this.admitAll();
      return;
    }
    for (const id of Array.from(this.held)) if (!feed.has(id)) this.held.delete(id);
    if (this.known.size > feed.size) for (const id of Array.from(this.known)) if (!feed.has(id)) this.known.delete(id);
    if (feed.importing) return;
    const now = Date.now();
    const blank = this.items.childElementCount === 0;
    const open = blank || this.canInsert();
    for (const e of feed.entries()) {
      const id = e.m.id;
      if (this.known.has(id)) continue;
      if (!inPage(this.page, e, now)) {
        this.known.add(id);
        this.held.delete(id);
      } else if (blank || (open && feed.isOwn(id))) {
        this.known.add(id);
        this.held.delete(id);
        this.arriving.add(id);
      } else {
        this.held.add(id);
      }
    }
  }

  private release(): void {
    if (!this.held.size) return;
    const focused = document.activeElement === this.newBtn;
    for (const id of this.held) {
      this.known.add(id);
      this.arriving.add(id);
    }
    this.held.clear();
    this.render();
    if (focused) this.items.querySelector<HTMLElement>('.cv-hf-open')?.focus({ preventScroll: true });
  }

  private measure(): Map<Element, DOMRect> {
    const before = new Map<Element, DOMRect>();
    for (const c of Array.from(this.items.children)) before.set(c, c.getBoundingClientRect());
    return before;
  }

  private glide(before: Map<Element, DOMRect>): void {
    if (stillMotion() || typeof Element.prototype.animate !== 'function') return;
    for (const n of Array.from(this.items.children) as HTMLElement[]) {
      const now = n.getBoundingClientRect();
      const was = before.get(n);
      if (this.arriving.has(n.dataset.key ?? '')) {
        if (onScreen(now)) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: ease() });
        continue;
      }
      if (!was || (was.left === now.left && was.top === now.top) || !(onScreen(was) || onScreen(now))) continue;
      n.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: ease() });
    }
  }

  private visible(): { rows: Entry[]; base: number; waiting: number } {
    const now = Date.now();
    const f = this.filter.value.trim().toLowerCase();
    const match = (e: Entry): boolean => !f || e.m.name.toLowerCase().includes(f) || t(KIND_LABEL[e.m.kind] ?? 'File').toLowerCase().includes(f) || e.m.mime.toLowerCase().includes(f);
    let list: Entry[] = [];
    let waiting = 0;
    for (const e of feed.entries()) {
      if (!inPage(this.page, e, now)) continue;
      if (this.known.has(e.m.id)) list.push(e);
      else if (this.held.has(e.m.id) && match(e)) waiting++;
    }
    const base = list.length;
    if (f) list = list.filter(match);
    if (!this.opts.compact) {
      if (prefs.sort === 'name') list.sort((a, b) => a.m.name.localeCompare(b.m.name, undefined, { numeric: true }));
      else if (prefs.sort === 'size') list.sort((a, b) => b.m.bytes - a.m.bytes);
      else if (prefs.sort === 'kind') list.sort((a, b) => t(KIND_LABEL[a.m.kind] ?? 'File').localeCompare(t(KIND_LABEL[b.m.kind] ?? 'File')) || a.m.name.localeCompare(b.m.name, undefined, { numeric: true }));
    }
    return { rows: list, base, waiting };
  }

  private render(): void {
    this.screen();
    const { rows, base, waiting: behind } = this.visible();
    const cap = this.opts.limit ?? this.shown;
    const shown = rows.slice(0, cap);
    const before = this.arriving.size ? this.measure() : null;
    patchList(this.items, shown, {
      key: (e) => e.m.id,
      create: (e) => this.revive(e),
      update: (n, e) => this.fill(n, e),
    });
    if (before) this.glide(before);
    this.arriving.clear();
    if (feed.state === 'ready') this.settled = true;
    setHidden(this.newBtn, behind === 0);
    setClass(this.sel, 'has-new', behind > 0);
    if (behind > 0) setText(this.newText, tn(behind, '{n} new item', '{n} new items'));
    if (this.selected.size) {
      const visible = new Set(rows.map((e) => e.m.id));
      for (const k of Array.from(this.selected)) if (!visible.has(k)) this.selected.delete(k);
    }
    this.paintSelection();
    setHidden(this.more, !!this.opts.limit || rows.length <= cap);
    const waiting = feed.state === 'idle' || feed.state === 'loading';
    let message = '';
    if (!shown.length) {
      if (feed.state === 'error' && feed.size === 0) message = feed.error;
      else if (!(waiting && feed.size === 0)) message = base === 0 ? EMPTY[this.page] : 'No files match the filter.';
    }
    if (message) setText(this.empty, t(message));
    setHidden(this.empty, !message);
    if (this.cache.size > feed.size + 60) {
      for (const id of Array.from(this.cache.keys())) if (!feed.has(id)) this.cache.delete(id);
    }
  }

  private revive(e: Entry): HTMLElement {
    const kept = this.cache.get(e.m.id);
    if (!kept) return this.row(e);
    this.fill(kept, e);
    return kept;
  }

  private row(e: Entry): HTMLElement {
    const m = e.m;
    const n = el(
      `<div class="cv-hf-item" role="listitem"><button class="cv-hf-open" type="button">` +
        `<span class="cv-hf-thumb"><img class="cv-hf-img" alt="" decoding="async" draggable="false" hidden><span class="cv-hf-glyph">${icon(KIND_ICON[m.kind] ?? 'newFile', 22)}</span></span>` +
        `<span class="cv-hf-name"></span><span class="cv-hf-kind"></span><span class="cv-hf-size"></span><span class="cv-hf-when"></span></button>` +
        `<span class="cv-hf-check" aria-hidden="true">${icon('check', 12)}</span></div>`,
    );
    n.dataset.key = m.id;
    this.fill(n, e);
    this.cache.set(m.id, n);
    if (m.kind === 'image' || m.kind === 'video') watchThumb(n);
    return n;
  }

  private fill(n: HTMLElement, e: Entry): void {
    const m = e.m;
    setText(q(n, '.cv-hf-name'), m.name);
    setText(q(n, '.cv-hf-kind'), kindText(m));
    setText(q(n, '.cv-hf-size'), sizeText(m.bytes));
    setText(q(n, '.cv-hf-when'), whenText(e.ts));
    setTitle(q(n, '.cv-hf-open'), m.name);
  }
}
