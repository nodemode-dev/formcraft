import type { Folder } from '../../io/api-library';
import { el, patchList, q, setAttr, setClass, setHidden, setHtml, setStyleVar, setText } from '../dom';
import { relabel, t } from '../i18n';
import { icon } from '../icons';
import { PickPop } from '../prompt/pick-pop';
import type { ContextMenu, MenuRow } from './context-menu';
import { beginDrag, justDragged } from './drag';
import { DRAG_PX, folderColor, readPref, writePref, zoomOf } from './grid-shared';
import type { LibraryActions } from './library-actions';
import { library } from './library-store';
import { showAllTags } from './tag-editor';
import '../../styles/library-studio.css';

export const KEY_FOLDERS = 'formcraft.library.studio.folders';

export interface SidebarHooks {
  select(view: string): void;
  characters(): void;
  menu(): ContextMenu;
}

interface NavItem { view: string; label: string; icon: string }
interface FRow { folder: Folder; depth: number; kids: boolean; open: boolean }
interface TagRow { name: string; count: number }

const NAV: NavItem[][] = [
  [
    { view: 'all', label: 'All', icon: 'library' },
    { view: 'kind:image', label: 'Images', icon: 'image' },
    { view: 'kind:video', label: 'Videos', icon: 'video' },
    { view: 'kind:audio', label: 'Audio', icon: 'audio' },
    { view: 'kind:model', label: '3D models', icon: 'cube' },
    { view: 'kind:splat', label: 'Worlds', icon: 'globe' },
  ],
  [{ view: 'favorites', label: 'Favourites', icon: 'star' }],
  [
    { view: 'source:generated', label: 'Generated', icon: 'create' },
    { view: 'source:import', label: 'Uploads', icon: 'upload' },
  ],
];

const TOP_TAGS = 5;
const key = (name: string): string => name.normalize('NFC').toLowerCase();

function navRow(n: NavItem): string {
  return `<button class="fc-ls-row" type="button" data-view="${n.view}"><span class="fc-ls-ico">${icon(n.icon, 16)}</span><span class="fc-ls-lbl" data-en="${n.label}">${t(n.label)}</span></button>`;
}

export class LibrarySidebar {
  readonly el: HTMLElement;
  private readonly tree: HTMLElement;
  private readonly tagsEl: HTMLElement;
  private readonly noFolders: HTMLElement;
  private readonly noTags: HTMLElement;
  private active = 'all';
  private expanded = new Set<string>();
  private renaming = '';
  private pop: PickPop | null = null;
  private proxy: HTMLElement | null = null;
  private colorFor = '';
  private swatches: HTMLButtonElement[] = [];
  private custom: HTMLInputElement | null = null;

  constructor(private readonly hooks: SidebarHooks, private readonly actions: LibraryActions) {
    try {
      const raw = JSON.parse(readPref(KEY_FOLDERS) ?? '[]') as unknown;
      if (Array.isArray(raw)) for (const id of raw) if (typeof id === 'string') this.expanded.add(id);
    } catch {
      this.expanded.clear();
    }
    this.el = el(
      `<aside class="fc-ls-side" aria-label="${t('Library')}" data-dragscroll>` +
        NAV.map((g) => `<div class="fc-ls-grp">${g.map(navRow).join('')}</div>`).join('') +
        `<div class="fc-ls-grp"><div class="fc-ls-ghead" data-drop="root"><button class="fc-ls-gbtn" type="button" data-view="folders"><span data-en="Folders">${t('Folders')}</span></button>` +
        `<button class="fc-ls-ract" type="button" data-act="new" data-en-title="New folder" title="${t('New folder')}" aria-label="${t('New folder')}">${icon('folderPlus', 14)}</button></div>` +
        `<div class="fc-ls-tree" role="tree"></div>` +
        `<button class="fc-ls-row" type="button" data-view="nofolder" data-drop="none"><span class="fc-ls-ico">${icon('folderOpen', 16)}</span><span class="fc-ls-lbl" data-en="No folder">${t('No folder')}</span></button>` +
        `<p class="fc-ls-note" hidden data-en="No folders yet.">${t('No folders yet.')}</p></div>` +
        `<div class="fc-ls-grp"><div class="fc-ls-ghead"><span class="fc-ls-glabel" data-en="Tags">${t('Tags')}</span>` +
        `<button class="fc-ls-link" type="button" data-act="alltags" data-en="All tags">${t('All tags')}</button></div>` +
        `<div class="fc-ls-tags"></div><p class="fc-ls-note" hidden data-en="No tags yet.">${t('No tags yet.')}</p></div>` +
        `<div class="fc-ls-grp"><button class="fc-ls-row" type="button" data-starter-open=""><span class="fc-ls-ico">${icon('spShapes', 16)}</span><span class="fc-ls-lbl" data-en="Starter">${t('Starter')}</span></button>` +
        `<button class="fc-ls-row" type="button" data-act="characters"><span class="fc-ls-ico">${icon('user', 16)}</span><span class="fc-ls-lbl" data-en="Characters">${t('Characters')}</span></button>` +
        navRow({ view: 'hidden', label: 'Hidden', icon: 'eyeOff' }) +
        `</div></aside>`,
    );
    this.tree = q(this.el, '.fc-ls-tree');
    this.tagsEl = q(this.el, '.fc-ls-tags');
    const notes = this.el.querySelectorAll<HTMLElement>('.fc-ls-note');
    this.noFolders = notes[0];
    this.noTags = notes[1];
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('contextmenu', (e) => this.context(e));
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('keydown', (e) => this.key(e));
    library.on('change', () => this.paint());
    this.paint();
  }

  setActive(view: string): void {
    this.active = view;
    if (view.startsWith('folder:')) {
      let grew = false;
      for (const f of library.path(view.slice(7)).slice(0, -1)) {
        if (!this.expanded.has(f.id)) {
          this.expanded.add(f.id);
          grew = true;
        }
      }
      if (grew) this.saveExpanded();
    }
    this.paint();
  }

  beginRename(id: string): void {
    const node = this.rowNode(id);
    const f = library.folder(id);
    if (!node || !f) return;
    this.renaming = id;
    const input = q<HTMLInputElement>(node, '.fc-ls-rename');
    setHidden(q(node, '.fc-ls-fmain'), true);
    setHidden(input, false);
    input.value = f.name;
    input.focus();
    input.select();
  }

  private rowNode(id: string): HTMLElement | null {
    return this.tree.querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`);
  }

  private saveExpanded(): void {
    writePref(KEY_FOLDERS, JSON.stringify(Array.from(this.expanded)));
  }

  private rows(): FRow[] {
    const out: FRow[] = [];
    const walk = (parent: string | null, depth: number): void => {
      for (const f of library.children(parent)) {
        const kids = library.children(f.id).length > 0;
        const open = this.expanded.has(f.id);
        out.push({ folder: f, depth, kids, open });
        if (kids && open) walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  private tagRows(): TagRow[] {
    const top = library.tags.slice(0, TOP_TAGS);
    if (this.active.startsWith('tag:')) {
      const name = this.active.slice(4);
      if (!top.some((x) => key(x.name) === key(name))) top.push(library.tagExists(name) ?? { name, count: 0 });
    }
    return top;
  }

  private paint(): void {
    const rows = this.rows();
    patchList(this.tree, rows, {
      key: (r) => r.folder.id,
      create: (r) => this.build(r),
      update: (n, r) => this.fill(n, r),
    });
    setHidden(this.noFolders, rows.length > 0 || !library.ready);
    const tags = this.tagRows();
    patchList(this.tagsEl, tags, {
      key: (x) => key(x.name),
      create: (x) => {
        const n = el('<button class="fc-ls-chip" type="button"><span class="fc-ls-lbl"></span><span class="fc-ls-chipn"></span></button>');
        this.fillTag(n, x);
        return n;
      },
      update: (n, x) => this.fillTag(n, x),
    });
    setHidden(this.noTags, tags.length > 0 || !library.ready);
    this.paintActive();
  }

  private paintActive(): void {
    for (const n of Array.from(this.el.querySelectorAll<HTMLElement>('[data-view]'))) {
      const on = n.dataset.view === this.active;
      setClass(n.closest('.fc-ls-frow') ?? n, 'is-active', on);
      setAttr(n, 'aria-current', on ? 'page' : null);
    }
  }

  private fillTag(n: HTMLElement, x: TagRow): void {
    n.dataset.view = `tag:${x.name}`;
    setText(q(n, '.fc-ls-lbl'), x.name);
    setText(q(n, '.fc-ls-chipn'), x.count ? String(x.count) : '');
  }

  private build(r: FRow): HTMLElement {
    const f = r.folder;
    const n = el(
      `<div class="fc-ls-row fc-ls-frow" role="treeitem" data-drop="folder:${f.id}" data-spring>` +
        `<button class="fc-ls-caret" type="button" tabindex="-1" aria-hidden="true">${icon('chevronRight', 12)}</button>` +
        `<button class="fc-ls-fmain" type="button" data-view="folder:${f.id}"><span class="fc-ls-ico is-folder">${icon('folder', 16)}</span><span class="fc-ls-lbl"></span></button>` +
        `<input class="fc-ls-rename" type="text" hidden spellcheck="false" autocomplete="off" maxlength="120" aria-label="${t('Folder name')}">` +
        `<span class="fc-ls-star" aria-hidden="true">${icon('star', 12)}</span><span class="fc-ls-cnt"></span>` +
        `<span class="fc-ls-racts"><button class="fc-ls-ract" type="button" data-act="star"></button>` +
        `<button class="fc-ls-ract" type="button" data-act="more" data-en-title="More" title="${t('More')}" aria-label="${t('More')}">${icon('more', 14)}</button></span></div>`,
    );
    const input = q<HTMLInputElement>(n, '.fc-ls-rename');
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.endRename(f.id, true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.endRename(f.id, false);
      }
    });
    input.addEventListener('blur', () => this.endRename(f.id, true));
    this.fill(n, r);
    return n;
  }

  private fill(n: HTMLElement, r: FRow): void {
    const f = r.folder;
    setStyleVar(n, '--depth', String(r.depth));
    setStyleVar(n, '--fc-folder-color', folderColor(f.color));
    if (this.renaming !== f.id) setText(q(n, '.fc-ls-lbl'), f.name);
    setText(q(n, '.fc-ls-cnt'), f.count ? String(f.count) : '');
    setClass(n, 'is-starred', f.starred);
    setAttr(n, 'aria-level', String(r.depth + 1));
    setAttr(n, 'aria-expanded', r.kids ? String(r.open) : null);
    const caret = q(n, '.fc-ls-caret');
    setClass(caret, 'is-open', r.open);
    setClass(caret, 'is-leaf', !r.kids);
    const star = q(n, '[data-act="star"]');
    setHtml(star, icon(f.starred ? 'starFilled' : 'star', 14), f.starred ? 'on' : 'off');
    const label = f.starred ? t('Unstar folder') : t('Star folder');
    star.dataset.enTitle = f.starred ? 'Unstar folder' : 'Star folder';
    setAttr(star, 'title', label);
    setAttr(star, 'aria-label', label);
  }

  private endRename(id: string, commit: boolean): void {
    if (this.renaming !== id) return;
    this.renaming = '';
    const node = this.rowNode(id);
    const f = library.folder(id);
    if (!node || !f) return;
    const input = q<HTMLInputElement>(node, '.fc-ls-rename');
    const value = input.value.trim();
    setHidden(input, true);
    setHidden(q(node, '.fc-ls-fmain'), false);
    setText(q(node, '.fc-ls-lbl'), f.name);
    if (commit && value && value !== f.name) void this.actions.patchFolder(id, { name: value });
  }

  private idOf(target: EventTarget | null): string {
    const row = target instanceof Element ? target.closest<HTMLElement>('.fc-ls-frow') : null;
    return row?.dataset.key ?? '';
  }

  private click(e: MouseEvent): void {
    if (justDragged()) return;
    const target = e.target as Element;
    const act = target.closest<HTMLElement>('[data-act]');
    if (act) {
      const id = this.idOf(act);
      const what = act.dataset.act;
      if (what === 'new') void this.create(null);
      else if (what === 'alltags') showAllTags((name) => this.hooks.select(`tag:${name}`));
      else if (what === 'characters') this.hooks.characters();
      else if (what === 'star' && id) {
        const f = library.folder(id);
        if (f) void this.actions.patchFolder(id, { starred: !f.starred });
      } else if (what === 'more' && id) {
        const r = act.getBoundingClientRect();
        this.openMenu(id, r.left, r.bottom + 4);
      }
      return;
    }
    const caret = target.closest('.fc-ls-caret');
    if (caret) {
      const id = this.idOf(caret);
      if (id) this.toggle(id);
      return;
    }
    const view = target.closest<HTMLElement>('[data-view]')?.dataset.view;
    if (view) this.hooks.select(view);
  }

  private toggle(id: string): void {
    if (this.expanded.has(id)) this.expanded.delete(id);
    else this.expanded.add(id);
    this.saveExpanded();
    this.paint();
  }

  private async create(parent: string | null): Promise<void> {
    const made = await this.actions.newFolder(parent);
    if (!made) return;
    if (parent && !this.expanded.has(parent)) {
      this.expanded.add(parent);
      this.saveExpanded();
    }
    this.hooks.select(`folder:${made.id}`);
  }

  private key(e: KeyboardEvent): void {
    const id = this.idOf(e.target);
    if (!id || this.renaming) return;
    if (e.key === 'F2') {
      e.preventDefault();
      this.beginRename(id);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      const f = library.folder(id);
      if (f) void this.actions.removeFolder(f);
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = (e.target as Element).getBoundingClientRect();
      this.openMenu(id, r.left + 24, r.bottom);
    }
  }

  private context(e: MouseEvent): void {
    const id = this.idOf(e.target);
    if (!id) return;
    e.preventDefault();
    this.openMenu(id, e.clientX, e.clientY);
  }

  openMenu(id: string, x: number, y: number): void {
    const f = library.folder(id);
    if (!f) return;
    const rows: MenuRow[] = [
      { id: 'sub', label: 'New subfolder', icon: 'folderPlus', run: () => void this.create(f.id) },
      { id: 'rename', label: 'Rename', icon: 'pencil', keys: 'F2', run: () => this.beginRename(f.id) },
      { id: 'color', label: 'Folder colour', icon: 'palette', run: () => this.openColor(f.id) },
      { id: 'star', label: f.starred ? 'Unstar folder' : 'Star folder', icon: f.starred ? 'starFilled' : 'star', run: () => void this.actions.patchFolder(f.id, { starred: !f.starred }) },
      { id: 'cover', label: 'Set cover image', icon: 'image', run: () => void this.actions.chooseCover(f) },
      { id: 'move', label: 'Move to', icon: 'folderMove', run: () => void this.actions.moveFolder(f) },
      '-',
      { id: 'delete', label: 'Delete folder', icon: 'trash', danger: true, keys: 'Del', run: () => void this.actions.removeFolder(f) },
    ];
    this.hooks.menu().open(x, y, rows, this.rowNode(id)?.querySelector<HTMLElement>('.fc-ls-fmain') ?? null);
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0 || this.renaming) return;
    const main = (e.target as Element).closest<HTMLElement>('.fc-ls-fmain');
    const id = main ? this.idOf(main) : '';
    const f = id ? library.folder(id) : undefined;
    if (!main || !f) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const pointer = e.pointerId;
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer || Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_PX) return;
      stop();
      this.dragFolder(ev, f);
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', stop, true);
      window.removeEventListener('pointercancel', stop, true);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('pointercancel', stop, true);
  }

  private dragFolder(e: PointerEvent, f: Folder): void {
    const blocked = new Set([f.id, ...library.descendants(f.id)]);
    const node = this.rowNode(f.id);
    setClass(node, 'is-lifted', true);
    beginDrag(e, {
      thumbs: [],
      glyph: 'folder',
      count: 1,
      copyable: false,
      accept: (zone) => {
        if (zone === 'root') return f.parentId !== null;
        if (!zone.startsWith('folder:')) return false;
        const id = zone.slice(7);
        return !blocked.has(id) && id !== f.parentId;
      },
      tip: (zone) => (zone === 'root' ? t('Move to top level') : `${t('Move into')} ${library.folder(zone.slice(7))?.name ?? ''}`),
      drop: (zone) => {
        const parentId = zone === 'root' ? null : zone.slice(7);
        if (parentId) {
          this.expanded.add(parentId);
          this.saveExpanded();
        }
        void this.actions.patchFolder(f.id, { parentId });
      },
      spring: (zone) => this.springOpen(zone),
      end: () => setClass(node, 'is-lifted', false),
    });
  }

  springOpen(zone: string): void {
    const id = zone.startsWith('folder:') ? zone.slice(7) : '';
    if (!id || this.expanded.has(id) || !library.children(id).length) return;
    this.expanded.add(id);
    this.saveExpanded();
    this.paint();
  }

  private openColor(id: string): void {
    const f = library.folder(id);
    const row = this.rowNode(id);
    if (!f || !row) return;
    const pop = this.colorPop();
    this.colorFor = id;
    const root = getComputedStyle(document.documentElement);
    const current = (f.color ?? '').toLowerCase();
    this.swatches.forEach((s, i) => {
      const value = root.getPropertyValue(`--fc-folder-${i + 1}`).trim();
      s.dataset.color = value;
      setStyleVar(s, '--sw', value);
      setClass(s, 'is-on', !!value && value.toLowerCase() === current);
    });
    if (this.custom && /^#[0-9a-f]{6}$/i.test(current)) this.custom.value = current;
    const r = row.getBoundingClientRect();
    const z = zoomOf();
    const p = this.proxy as HTMLElement;
    p.style.left = `${r.left / z}px`;
    p.style.top = `${r.top / z}px`;
    p.style.width = `${r.width / z}px`;
    p.style.height = `${r.height / z}px`;
    pop.open();
  }

  private colorPop(): PickPop {
    if (this.pop) return this.pop;
    this.proxy = el('<span class="fc-ls-proxy" aria-hidden="true"></span>');
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.proxy);
    const pop = new PickPop({ anchor: this.proxy, label: 'Folder colour', className: 'fc-ls-colors', prefer: 'down', align: 'start' });
    pop.el.innerHTML =
      `<span class="fc-pop-title" data-en="Folder colour">${t('Folder colour')}</span><div class="fc-ls-swatches">` +
      Array.from({ length: 8 }, (_, i) => `<button class="fc-ls-swatch" type="button" aria-label="${t('Colour')} ${i + 1}"></button>`).join('') +
      `</div><div class="fc-ls-colorrow"><span data-en="Custom">${t('Custom')}</span><input class="fc-ls-colorin" type="color" value="#7a64f2" aria-label="${t('Custom colour')}">` +
      `<button class="fc-ls-link" type="button" data-clear data-en="Clear">${t('Clear')}</button></div>`;
    this.swatches = Array.from(pop.el.querySelectorAll<HTMLButtonElement>('.fc-ls-swatch'));
    this.custom = q<HTMLInputElement>(pop.el, '.fc-ls-colorin');
    const apply = (color: string | null): void => {
      const id = this.colorFor;
      pop.close(false);
      if (id) void this.actions.patchFolder(id, { color });
    };
    for (const s of this.swatches) s.addEventListener('click', () => apply(s.dataset.color ?? null));
    this.custom.addEventListener('change', () => apply((this.custom as HTMLInputElement).value));
    q(pop.el, '[data-clear]').addEventListener('click', () => apply(null));
    relabel(pop.el);
    this.pop = pop;
    return pop;
  }
}
