import '../../styles/library-studio.css';
import './library-window.css';
import { studios } from '../../engine/studios';
import { listMedia, mediaThumbUrl, type Media, type MediaKind, type MediaQuery } from '../../io/api';
import { el, q, setClass, setHidden, setText } from '../dom';
import { onAndroid } from '../android';
import { t } from '../i18n';
import { icon } from '../icons';
import { commands } from '../../engine/commands';
import { shortcuts } from '../../engine/shortcuts';
import { toast } from '../toasts';
import { beginDrag, dragging } from './drag';
import { SEARCH_MS, readPref, thumbKind, thumbWidth, writePref } from './grid-shared';
import { VirtualGrid } from './virtual-grid';
import { asMedia, listStarter, starterThumbUrl, type StarterItem, type StarterKind } from './starter/api-starter';
import { renderedStamp, wantThumbs } from './starter/starter-thumbs';
import { addToLibrary, targetStudio, trackStudios, useInStudio } from './starter/starter-use';

type Tab = 'library' | 'starter' | 'outputs';
type Host = 'scene' | 'canvas' | 'board' | 'edit';
interface Geo { x: number; y: number; w: number; h: number }
interface Chip { id: string; label: string; media?: MediaKind; starter: StarterKind[] }

const HOSTS: readonly Host[] = ['scene', 'canvas', 'board', 'edit'];
const ACCEPT: Record<Host, ReadonlySet<MediaKind>> = {
  scene: new Set(['model', 'splat', 'image', 'video']),
  canvas: new Set(['image', 'model']),
  board: new Set(['image', 'video']),
  edit: new Set(['video', 'image', 'audio']),
};
const TIP: Record<Host, string> = { scene: 'Add to Scene', canvas: 'Add to Canvas', board: 'Add to Board', edit: 'Add to Edit' };
const CHIPS: Chip[] = [
  { id: 'all', label: 'All', starter: [] },
  { id: 'image', label: 'Images', media: 'image', starter: ['image', 'sprite'] },
  { id: 'video', label: 'Video', media: 'video', starter: ['video'] },
  { id: 'audio', label: 'Sound', media: 'audio', starter: ['audio'] },
  { id: 'model', label: '3D', media: 'model', starter: ['3d'] },
  { id: 'texture', label: 'Textures', starter: ['texture'] },
  { id: 'hdri', label: 'HDRIs', starter: ['hdri'] },
];
const TABS: Array<[Tab, string]> = [['library', 'Library'], ['starter', 'Starter'], ['outputs', 'Outputs']];
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const PAGE = 120;
const COLUMNS = 4;
const MIN_W = 340;
const MIN_H = 300;
const KEEP_KEY = 'fc.libwin.keep';
const GEO_KEY = 'fc.libwin.geo.';

class StarterGrid extends VirtualGrid {}
Object.defineProperty(StarterGrid.prototype, 'url', {
  value(this: { cols: number }, m: Media): string {
    return starterThumbUrl(m.id, thumbWidth(this.cols)) + renderedStamp(m.id);
  },
});

const hostOf = (node: Element | null): Host | null => {
  const id = node?.closest<HTMLElement>('.fc-host[data-host]')?.dataset.host;
  return id && (HOSTS as readonly string[]).includes(id) ? (id as Host) : null;
};

async function dropOn(host: Host, items: Media[], starter: StarterItem[], x: number, y: number): Promise<boolean> {
  if (host === 'scene') {
    const [{ sceneApi }, { addMedia }, { spotUnder }] = await Promise.all([import('../scene/bridge'), import('../scene/presets/sources'), import('../scene/presets/place')]);
    const ctx = await sceneApi();
    const over = document.elementFromPoint(x, y) === ctx.view.canvas;
    const special = starter.length === 1 && (starter[0].kind === 'hdri' || starter[0].kind === 'texture') ? starter[0] : null;
    if (special?.kind === 'hdri') {
      const { setSceneEnvMap } = await import('../scene/materials/env-map');
      const ok = await setSceneEnvMap(ctx, items[0].id, special.file.slice(special.file.lastIndexOf('/') + 1));
      if (ok) toast(t('Set as the scene environment. It is saved with the project.'), 'success', { key: 'starter-used' });
      return ok;
    }
    if (special?.kind === 'texture') {
      const { applyMaterialMedia } = await import('../scene/materials/use');
      const under = over ? ctx.view.pickAt(x, y) : null;
      if (under) ctx.store.select(under);
      return applyMaterialMedia(ctx, items[0]);
    }
    return addMedia(ctx, items, over ? spotUnder(ctx, x, y) : undefined).length > 0;
  }
  if (host === 'canvas') {
    const [{ canvasApi }, place] = await Promise.all([import('../canvas/base/bridge'), import('../canvas/base/place')]);
    const ctx = await canvasApi();
    if (!ctx.store.base) {
      toast(t('Start a canvas page first.'), 'info', { key: 'canvas-drawer-empty' });
      return false;
    }
    if ((await place.dropMedia(ctx, items, x, y)) > 0) return true;
    return (await place.addCentred(ctx, items)) > 0;
  }
  if (host === 'board') {
    const { dropMediaOnBoard } = await import('../board');
    const ok = await dropMediaOnBoard(items, x, y);
    if (!ok) toast(t('Open a board to add files.'), 'info', { key: 'board-drawer-empty' });
    return ok;
  }
  const { dropMediaInEdit } = await import('../edit/library-drop');
  return (await dropMediaInEdit(items, x, y)) > 0;
}

async function useMedia(m: Media): Promise<boolean> {
  const host = targetStudio() as Host;
  if (!ACCEPT[host]?.has(m.kind)) {
    toast(t('Added to your library. Open a studio first to use it there.'), 'info', { key: 'starter-used' });
    return false;
  }
  if (host === 'edit') {
    const { openInEdit } = await import('../edit/bridge');
    await openInEdit([m.id]);
    return true;
  }
  studios.activate(host);
  const r = document.querySelector<HTMLElement>(`.fc-host[data-host="${host}"]`)?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
  const y = r ? r.top + r.height / 2 : window.innerHeight / 2;
  if (host === 'scene') {
    const [{ sceneApi }, { addMedia }] = await Promise.all([import('../scene/bridge'), import('../scene/presets/sources')]);
    return addMedia(await sceneApi(), [m]).length > 0;
  }
  return dropOn(host, [m], [], x, y);
}

class LibraryWindow {
  readonly root: HTMLElement;
  private tab: Tab = 'library';
  private chip = 'all';
  private term = '';
  private run = 0;
  private loaded = 0;
  private total = 0;
  private busy = false;
  private timer = 0;
  private geo: Geo | null = null;
  private roomy: Geo | null = null;
  private geoKey = '';
  private readonly starter = new Map<string, StarterItem>();
  private readonly grid: VirtualGrid;
  private readonly sgrid: StarterGrid;
  private readonly stage: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly keep: HTMLInputElement;
  private readonly qInput: HTMLInputElement;

  constructor() {
    const hooks = (starter: boolean): ConstructorParameters<typeof VirtualGrid>[0] => ({
      selection: () => undefined,
      open: (m) => void this.use(m, starter),
      menu: () => undefined,
      favorite: () => undefined,
      more: () => void this.pull(this.run),
      remove: () => undefined,
      drag: (e, ids) => this.drag(e, ids, starter),
    });
    this.grid = new VirtualGrid(hooks(false));
    this.sgrid = new StarterGrid(hooks(true));
    for (const g of [this.grid, this.sgrid]) {
      g.setGrouped(false);
      g.setColumns(COLUMNS);
    }
    this.root = el(
      `<section class="fc-lw" role="dialog" aria-modal="false" aria-label="${t('Library')}" tabindex="-1" hidden>` +
        `<header class="fc-lw-head"><span class="fc-lw-title">${icon('library', 14)}<span data-en="Library">${t('Library')}</span></span>` +
        `<div class="fc-lw-tabs" role="tablist">${TABS.map(([id, l]) => `<button class="fc-lw-tab" type="button" role="tab" data-tab="${id}" aria-selected="${id === 'library'}" data-en="${l}">${t(l)}</button>`).join('')}</div>` +
        `<button class="cv-icon-btn fc-lw-close" type="button" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 14)}</button></header>` +
        `<div class="fc-lw-bar"><label class="fc-lw-find">${icon('search', 14)}<input type="search" spellcheck="false" autocomplete="off" data-en-ph="Search the library" placeholder="${t('Search the library')}" aria-label="${t('Search the library')}"></label></div>` +
        `<div class="fc-lw-chips" role="toolbar" aria-label="${t('Kinds')}">${CHIPS.map((c) => `<button class="fc-lw-chip" type="button" data-chip="${c.id}" aria-pressed="${c.id === 'all'}"${c.media ? '' : c.id === 'all' ? '' : ' hidden'} data-en="${c.label}">${t(c.label)}</button>`).join('')}</div>` +
        `<div class="fc-lw-stage"><p class="fc-lw-empty" hidden></p></div>` +
        `<footer class="fc-lw-foot"><label class="fc-lw-keep"><input type="checkbox"><span data-en="Keep open after adding">${t('Keep open after adding')}</span></label>` +
        `<span class="fc-lw-hint" data-en="Drag onto the studio, or double-click to use">${t('Drag onto the studio, or double-click to use')}</span></footer>` +
        EDGES.map((d) => `<span class="fc-lw-edge" data-edge="${d}" aria-hidden="true"></span>`).join('') +
        `</section>`,
    );
    this.stage = q(this.root, '.fc-lw-stage');
    this.empty = q(this.root, '.fc-lw-empty');
    this.chips = q(this.root, '.fc-lw-chips');
    this.keep = q<HTMLInputElement>(this.root, '.fc-lw-keep input');
    this.qInput = q<HTMLInputElement>(this.root, '.fc-lw-find input');
    this.keep.checked = readPref(KEEP_KEY) !== '0';
    this.stage.insertBefore(this.grid.el, this.empty);
    this.stage.insertBefore(this.sgrid.el, this.empty);
    setHidden(this.sgrid.el, true);
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.root);
    this.wire();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    if (this.open) this.close();
    else this.show();
  }

  show(): void {
    if (this.open) return;
    this.place(this.load());
    setHidden(this.root, false);
    if (!this.loaded) this.reload();
    this.root.focus({ preventScroll: true });
    for (const fn of listeners) fn(true);
  }

  close(): void {
    if (!this.open) return;
    setHidden(this.root, true);
    for (const fn of listeners) fn(false);
  }

  private wire(): void {
    q(this.root, '.fc-lw-close').addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || dragging() || !this.open || !this.root.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }, true);
    q(this.root, '.fc-lw-tabs').addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined;
      if (!id || id === this.tab) return;
      this.tab = id;
      for (const b of this.root.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
      const starter = id === 'starter';
      setHidden(this.grid.el, starter);
      setHidden(this.sgrid.el, !starter);
      for (const b of this.chips.querySelectorAll<HTMLElement>('[data-chip]')) {
        const c = CHIPS.find((x) => x.id === b.dataset.chip) as Chip;
        setHidden(b, !(c.id === 'all' || (starter ? c.starter.length : c.media)));
      }
      if (!starter && !CHIPS.find((c) => c.id === this.chip)?.media) this.setChip('all');
      this.reload();
    });
    this.chips.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-chip]')?.dataset.chip;
      if (!id || id === this.chip) return;
      this.setChip(id);
      this.reload();
    });
    this.qInput.addEventListener('input', () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.term = this.qInput.value.trim();
        this.reload();
      }, SEARCH_MS);
    });
    this.keep.addEventListener('change', () => writePref(KEEP_KEY, this.keep.checked ? '1' : '0'));
    q(this.root, '.fc-lw-head').addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      this.gesture(e, '');
    });
    for (const h of this.root.querySelectorAll<HTMLElement>('.fc-lw-edge')) h.addEventListener('pointerdown', (e) => e.button === 0 && this.gesture(e, h.dataset.edge ?? ''));
    window.addEventListener('resize', () => {
      if (!this.open || !this.geo) return;
      if (onAndroid()) this.roomy ??= this.geo;
      this.place(this.roomy ?? this.geo);
    });
    studios.on('active', () => {
      if (this.open && this.key() !== this.geoKey) this.place(this.load());
    });
  }

  private setChip(id: string): void {
    this.chip = id;
    for (const b of this.chips.querySelectorAll<HTMLElement>('[data-chip]')) b.setAttribute('aria-pressed', String(b.dataset.chip === id));
  }

  private key(): string {
    return GEO_KEY + (studios.activeRoot || 'home');
  }

  private load(): Geo {
    this.roomy = null;
    this.geoKey = this.key();
    try {
      const g = JSON.parse(readPref(this.geoKey) ?? '') as Geo;
      if ([g.x, g.y, g.w, g.h].every((n) => Number.isFinite(n))) return g;
    } catch {
      this.geoKey = this.key();
    }
    const w = Math.min(560, window.innerWidth - 48);
    const h = Math.min(620, window.innerHeight - 120);
    return { x: window.innerWidth - w - 24, y: 72, w, h };
  }

  private place(g: Geo): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.max(Math.min(MIN_W, vw), Math.min(g.w, vw));
    const h = Math.max(Math.min(MIN_H, vh), Math.min(g.h, vh));
    const next = { w, h, x: Math.min(Math.max(0, g.x), vw - w), y: Math.min(Math.max(0, g.y), vh - h) };
    this.geo = next;
    const s = this.root.style;
    s.translate = `${next.x}px ${next.y}px`;
    s.width = `${next.w}px`;
    s.height = `${next.h}px`;
  }

  private gesture(e: PointerEvent, edge: string): void {
    e.preventDefault();
    const start = this.geo ?? this.load();
    this.roomy = null;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      target.dataset.cap = '0';
    }
    setClass(this.root, 'is-moving', true);
    const move = (ev: PointerEvent): void => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!edge) return this.place({ ...start, x: start.x + dx, y: start.y + dy });
      const g = { ...start };
      if (edge.includes('e')) g.w = Math.max(MIN_W, start.w + dx);
      if (edge.includes('s')) g.h = Math.max(MIN_H, start.h + dy);
      if (edge.includes('w')) {
        g.w = Math.max(MIN_W, start.w - dx);
        g.x = start.x + start.w - g.w;
      }
      if (edge.includes('n')) {
        g.h = Math.max(MIN_H, start.h - dy);
        g.y = start.y + start.h - g.h;
      }
      this.place(g);
    };
    const up = (): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setClass(this.root, 'is-moving', false);
      if (this.geo) writePref(this.geoKey, JSON.stringify(this.geo));
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  private reload(): void {
    this.run++;
    this.loaded = 0;
    this.total = 0;
    this.busy = false;
    void this.pull(this.run, true);
  }

  private async pull(run: number, first = false): Promise<void> {
    if (this.busy || (!first && this.loaded >= this.total)) return;
    this.busy = true;
    const chip = CHIPS.find((c) => c.id === this.chip) as Chip;
    const starter = this.tab === 'starter';
    const grid = starter ? this.sgrid : this.grid;
    try {
      let list: Media[];
      let total: number;
      if (starter) {
        const page = await listStarter({ kinds: chip.starter, q: this.term, offset: this.loaded, limit: PAGE });
        if (run !== this.run) return;
        for (const item of page.items) this.starter.set(item.uid, item);
        wantThumbs(page.items);
        list = page.items.map(asMedia);
        total = page.total;
      } else {
        const query: MediaQuery = { q: this.term || undefined, kind: chip.media, offset: this.loaded, limit: PAGE, sort: 'new' };
        if (this.tab === 'outputs') query.source = 'generated';
        const page = await listMedia(query);
        if (run !== this.run) return;
        list = page.items;
        total = page.total;
      }
      if (first) grid.setItems(list, total);
      else grid.append(list, total);
      this.loaded += list.length;
      this.total = total;
      this.paintEmpty(first && !list.length ? (this.term ? 'Nothing matches the search.' : 'Nothing here yet.') : '');
    } catch (err) {
      if (run !== this.run) return;
      if (first) grid.setItems([], 0);
      this.paintEmpty(err instanceof Error ? err.message : 'The library could not be read.');
    } finally {
      if (run === this.run) this.busy = false;
    }
  }

  private paintEmpty(text: string): void {
    setText(this.empty, text ? t(text) : '');
    setHidden(this.empty, !text);
  }

  private async media(ids: string[], starter: boolean): Promise<{ items: Media[]; starter: StarterItem[] }> {
    if (!starter) return { items: ids.map((id) => this.grid.get(id)).filter((m): m is Media => !!m), starter: [] };
    const picked = ids.map((id) => this.starter.get(id)).filter((s): s is StarterItem => !!s);
    const items: Media[] = [];
    for (const s of picked) {
      const m = await addToLibrary(s, true);
      if (m) items.push(m);
    }
    return { items, starter: picked };
  }

  private done(ok: boolean): void {
    if (ok && !this.keep.checked) this.close();
  }

  private async use(m: Media, starter: boolean): Promise<void> {
    if (starter) {
      const item = this.starter.get(m.id);
      if (!item) return;
      await useInStudio(item);
      this.done(true);
      return;
    }
    this.done(await useMedia(m).catch(() => false));
  }

  private drag(e: PointerEvent, ids: string[], starter: boolean): void {
    const grid = starter ? this.sgrid : this.grid;
    const shown = ids.map((id) => grid.get(id)).filter((m): m is Media => !!m);
    if (!shown.length) return;
    const kinds = new Set<string>(starter ? shown.map((m) => this.starter.get(m.id)?.kind ?? '') : []);
    const special = starter && shown.length === 1 && (kinds.has('hdri') || kinds.has('texture'));
    const marked: HTMLElement[] = [];
    for (const h of HOSTS) {
      const node = document.querySelector<HTMLElement>(`.fc-host[data-host="${h}"]`);
      if (node && !node.hidden && node.dataset.drop === undefined) {
        node.dataset.drop = h;
        marked.push(node);
      }
    }
    for (const lane of document.querySelectorAll<HTMLElement>('.fc-host[data-host="edit"] .fc-etl-lane[data-track]')) {
      if (lane.dataset.drop !== undefined) continue;
      lane.dataset.drop = 'edit';
      marked.push(lane);
    }
    const rect = this.root.getBoundingClientRect();
    let x = e.clientX;
    let y = e.clientY;
    const track = (ev: PointerEvent): void => {
      x = ev.clientX;
      y = ev.clientY;
      setClass(this.root, 'is-through', x < rect.left || x > rect.right || y < rect.top || y > rect.bottom);
    };
    window.addEventListener('pointermove', track, true);
    window.addEventListener('pointerup', track, true);
    setClass(this.root, 'is-dragging', true);
    beginDrag(e, {
      thumbs: shown.filter((m) => thumbKind(m.kind)).slice(0, 3).map((m) => (starter ? starterThumbUrl(m.id, 128) : mediaThumbUrl(m.id, 128))),
      glyph: 'image',
      count: shown.length,
      copyable: false,
      accept: (zone) => {
        const host = zone as Host;
        if (special) return host === 'scene';
        return shown.some((m) => ACCEPT[host]?.has(m.kind));
      },
      tip: (zone) => t(special ? (kinds.has('hdri') ? 'Set as environment' : 'Apply material') : TIP[zone as Host]),
      drop: (zone) => {
        const host = hostOf(document.elementFromPoint(x, y)) ?? (zone as Host);
        void this.media(ids, starter)
          .then((got) => (got.items.length ? dropOn(host, got.items, got.starter, x, y) : false))
          .then((ok) => this.done(ok))
          .catch((err) => console.error('[library-window] drop', err));
      },
      end: () => {
        window.removeEventListener('pointermove', track, true);
        window.removeEventListener('pointerup', track, true);
        for (const node of marked) delete node.dataset.drop;
        setClass(this.root, 'is-dragging', false);
        setClass(this.root, 'is-through', false);
      },
    });
  }
}

let win: LibraryWindow | null = null;
const listeners = new Set<(open: boolean) => void>();

export function onLibraryWindow(fn: (open: boolean) => void): void {
  listeners.add(fn);
}

export function libraryWindow(): LibraryWindow {
  if (!win) {
    trackStudios();
    win = new LibraryWindow();
  }
  return win;
}

export function registerLibraryWindow(): void {
  if (commands.get('show-library')) return;
  const cmd = { id: 'show-library', label: 'Show Library', group: 'View', keys: ['Mod+Alt+KeyL'], checked: () => !!win?.open, run: () => libraryWindow().toggle() };
  commands.register(cmd);
  shortcuts.adopt([cmd]);
}
