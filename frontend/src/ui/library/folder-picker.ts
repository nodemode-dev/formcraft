import { createFolder, type Folder } from '../../io/api-library';
import { ApiError } from '../../io/api';
import { Dialog, promptName } from '../dialogs';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText } from '../dom';
import { relabel, t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { folderColor } from './grid-shared';
import { library } from './library-store';
import '../../styles/library-studio.css';

export interface PickResult { id: string | null }

export interface PickOptions {
  title: string;
  okLabel: string;
  current?: ReadonlySet<string>;
  disabled?: ReadonlySet<string>;
  top?: boolean;
}

interface Row { folder: Folder | null; depth: number }

const TOP = '__top__';

class FolderPicker extends Dialog {
  private readonly search = el<HTMLInputElement>(`<input class="cv-input" type="search" spellcheck="false" autocomplete="off" data-en-ph="Search folders" placeholder="${t('Search folders')}">`);
  private readonly list = el('<div class="fc-ls-plist" role="listbox"></div>');
  private readonly none = el(`<div class="fc-ls-pnone" hidden><span data-en="No folders yet">${t('No folders yet')}</span></div>`);
  private readonly ok: HTMLButtonElement;
  private choice = '';
  private opts: PickOptions = { title: '', okLabel: '' };
  private resolve: ((v: PickResult | null) => void) | null = null;
  private off: (() => void) | null = null;

  constructor() {
    super('Add to folder', 420);
    const wrap = el('<div class="fc-ls-pick"></div>');
    wrap.append(this.search, this.list);
    this.list.appendChild(this.none);
    this.body.appendChild(wrap);
    const make = this.button('New folder', 'ghost', () => void this.make());
    make.classList.add('cv-btn-apart');
    this.button('Cancel', 'ghost', () => this.finish(null));
    this.ok = this.button('Add', 'primary', () => this.confirm());
    this.search.addEventListener('input', () => this.paint());
    this.search.addEventListener('keydown', (e) => this.searchKey(e));
    this.list.addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('.fc-ls-prow');
      if (row && !(row as HTMLButtonElement).disabled) this.select(row.dataset.id ?? '');
    });
    this.list.addEventListener('dblclick', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('.fc-ls-prow');
      if (row && !(row as HTMLButtonElement).disabled) {
        this.select(row.dataset.id ?? '');
        this.confirm();
      }
    });
    this.onClose = () => this.finish(null);
  }

  ask(opts: PickOptions): Promise<PickResult | null> {
    this.opts = opts;
    this.setTitle(opts.title);
    this.ok.dataset.en = opts.okLabel;
    setText(this.ok, t(opts.okLabel));
    this.search.value = '';
    this.choice = '';
    this.off?.();
    this.off = library.on('change', () => this.paint());
    void library.ensure();
    this.paint();
    relabel(this.scrim);
    this.open(this.search);
    return new Promise<PickResult | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  private rows(): Row[] {
    const term = this.search.value.trim().toLowerCase();
    const out: Row[] = [];
    if (this.opts.top && !term) out.push({ folder: null, depth: 0 });
    const all = library.flat();
    for (const { folder, depth } of all) {
      if (term && !folder.name.toLowerCase().includes(term)) continue;
      out.push({ folder, depth: term ? 0 : depth });
    }
    return out;
  }

  private paint(): void {
    const rows = this.rows();
    patchList(this.list, rows, {
      key: (r) => r.folder?.id ?? TOP,
      create: (r) => this.build(r),
      update: (n, r) => this.fill(n as HTMLButtonElement, r),
    });
    setHidden(this.none, rows.length > 0);
    if (this.choice && !rows.some((r) => (r.folder?.id ?? TOP) === this.choice)) this.choice = '';
    setDisabled(this.ok, !this.choice);
  }

  private build(r: Row): HTMLElement {
    const n = el<HTMLButtonElement>(
      `<button class="fc-ls-prow" type="button" role="option"><span class="fc-ls-ico is-folder"></span><span class="fc-ls-lbl"></span><span class="fc-ls-mark">${icon('check', 14)}</span></button>`,
    );
    n.dataset.id = r.folder?.id ?? TOP;
    this.fill(n, r);
    return n;
  }

  private fill(n: HTMLButtonElement, r: Row): void {
    const f = r.folder;
    const id = f?.id ?? TOP;
    setStyleVar(n, '--depth', String(r.depth));
    setText(q(n, '.fc-ls-lbl'), f ? f.name : t('Top level'));
    const ico = q(n, '.fc-ls-ico');
    setStyleVar(ico, '--fc-folder-color', f ? folderColor(f.color) : '');
    if (!ico.firstElementChild) ico.innerHTML = icon('folder', 16);
    const off = !!f && !!this.opts.disabled?.has(f.id);
    setDisabled(n, off);
    setClass(n, 'is-on', this.choice === id);
    setAttr(n, 'aria-selected', String(this.choice === id));
    const here = !!f && !!this.opts.current?.has(f.id);
    setAttr(n, 'title', here ? t('Already in this folder') : null);
  }

  private select(id: string): void {
    this.choice = id;
    for (const n of Array.from(this.list.querySelectorAll<HTMLElement>('.fc-ls-prow'))) {
      const on = n.dataset.id === id;
      setClass(n, 'is-on', on);
      setAttr(n, 'aria-selected', String(on));
    }
    setDisabled(this.ok, !id);
  }

  private searchKey(e: KeyboardEvent): void {
    const rows = Array.from(this.list.querySelectorAll<HTMLButtonElement>('.fc-ls-prow')).filter((n) => !n.disabled);
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!this.choice && rows.length) this.select(rows[0].dataset.id ?? '');
      if (this.choice) this.confirm();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!rows.length) return;
    const at = rows.findIndex((n) => n.dataset.id === this.choice);
    const to = e.key === 'ArrowDown' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
    this.select(rows[to].dataset.id ?? '');
    rows[to].scrollIntoView({ block: 'nearest' });
  }

  private async make(): Promise<void> {
    const name = await promptName('New folder', '', 'Create');
    if (!name) return;
    try {
      const parent = this.choice && this.choice !== TOP ? this.choice : null;
      const made = await createFolder({ name, parentId: parent });
      library.upsert(made);
      this.choice = made.id;
      this.search.value = '';
      this.paint();
      this.confirm();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('The folder could not be created.'), 'error', { key: 'folder-create' });
    }
  }

  private confirm(): void {
    if (!this.choice) return;
    this.finish({ id: this.choice === TOP ? null : this.choice });
  }

  private finish(v: PickResult | null): void {
    const done = this.resolve;
    this.resolve = null;
    this.off?.();
    this.off = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

let picker: FolderPicker | null = null;

export function pickFolder(opts: PickOptions): Promise<PickResult | null> {
  picker ??= new FolderPicker();
  return picker.ask(opts);
}
