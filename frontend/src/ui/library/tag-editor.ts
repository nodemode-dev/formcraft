import type { Media } from '../../io/api';
import { Dialog } from '../dialogs';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText } from '../dom';
import { relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { library } from './library-store';
import '../../styles/library-studio.css';

export interface TagEdit { add: string[]; remove: string[] }

type State = 'all' | 'some' | 'none';
interface Chip { key: string; name: string; state: State }

const MAX_TAG = 40;
const SUGGEST = 14;

const keyOf = (name: string): string => name.normalize('NFC').toLowerCase();

export function cleanTag(raw: string): string {
  return raw.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TAG).trim();
}

class TagEditor extends Dialog {
  private readonly box = el('<div class="fc-ls-tagbox"></div>');
  private readonly input = el<HTMLInputElement>(`<input class="fc-ls-taginput" type="text" spellcheck="false" autocomplete="off" maxlength="${MAX_TAG * 2}" data-en-ph="Add a tag" placeholder="${t('Add a tag')}">`);
  private readonly sugg = el('<div class="fc-ls-sugg"></div>');
  private readonly note = el('<p class="fc-ls-hint"></p>');
  private readonly ok: HTMLButtonElement;
  private chips = new Map<string, Chip>();
  private initial = new Map<string, State>();
  private total = 0;
  private resolve: ((v: TagEdit | null) => void) | null = null;
  private off: (() => void) | null = null;

  constructor() {
    super('Tags', 460);
    this.box.appendChild(this.input);
    this.body.append(this.box, this.sugg, this.note);
    this.button('Cancel', 'ghost', () => this.finish(null));
    this.ok = this.button('Save', 'primary', () => this.confirm());
    this.input.addEventListener('keydown', (e) => this.inputKey(e));
    this.input.addEventListener('input', () => {
      if (this.input.value.includes(',')) this.commit();
      this.paintSugg();
      this.paintNote();
    });
    this.box.addEventListener('pointerdown', (e) => {
      if (e.target === this.box) {
        e.preventDefault();
        this.input.focus();
      }
    });
    this.box.addEventListener('click', (e) => {
      const target = e.target as Element;
      const chip = target.closest<HTMLElement>('.fc-ls-chip');
      if (!chip?.dataset.key) return;
      const c = this.chips.get(chip.dataset.key);
      if (!c) return;
      if (target.closest('.fc-ls-chipx')) this.set(c.key, 'none');
      else if (c.state === 'some') this.set(c.key, 'all');
    });
    this.sugg.addEventListener('click', (e) => {
      const chip = (e.target as Element).closest<HTMLElement>('.fc-ls-chip');
      if (chip?.dataset.name) this.add(chip.dataset.name);
    });
    this.onClose = () => this.finish(null);
  }

  ask(items: readonly Media[]): Promise<TagEdit | null> {
    this.total = items.length;
    this.chips = new Map();
    this.initial = new Map();
    const counts = new Map<string, { name: string; n: number }>();
    for (const m of items) {
      for (const name of m.tags) {
        const key = keyOf(name);
        const hit = counts.get(key);
        if (hit) hit.n++;
        else counts.set(key, { name, n: 1 });
      }
    }
    for (const [key, { name, n }] of counts) {
      const state: State = n === items.length ? 'all' : 'some';
      this.chips.set(key, { key, name, state });
      this.initial.set(key, state);
    }
    this.input.value = '';
    this.off?.();
    this.off = library.on('change', () => this.paintSugg());
    void library.ensure();
    this.paint();
    relabel(this.scrim);
    this.open(this.input);
    return new Promise<TagEdit | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  private visible(): Chip[] {
    return Array.from(this.chips.values()).filter((c) => c.state !== 'none');
  }

  private paint(): void {
    const list = this.visible();
    const nodes = Array.from(this.box.querySelectorAll<HTMLElement>('.fc-ls-chip'));
    const wanted = new Set(list.map((c) => c.key));
    for (const n of nodes) if (!wanted.has(n.dataset.key ?? '')) n.remove();
    const have = new Map<string, HTMLElement>();
    for (const n of Array.from(this.box.querySelectorAll<HTMLElement>('.fc-ls-chip'))) have.set(n.dataset.key ?? '', n);
    for (const c of list) {
      let n = have.get(c.key);
      if (!n) {
        n = el(
          `<span class="fc-ls-chip"><span class="fc-ls-lbl"></span><button class="fc-ls-chipx" type="button" tabindex="-1" data-en-title="Remove" title="${t('Remove')}" aria-label="${t('Remove')}">${icon('close', 10)}</button></span>`,
        );
        n.dataset.key = c.key;
        this.box.insertBefore(n, this.input);
      }
      setText(q(n, '.fc-ls-lbl'), c.name);
      setClass(n, 'is-partial', c.state === 'some');
      setAttr(n, 'title', c.state === 'some' ? t('On some of the selected items. Click to add to all.') : null);
    }
    this.paintSugg();
    this.paintNote();
  }

  private paintSugg(): void {
    const term = keyOf(this.input.value.trim());
    const rows = library.tags
      .filter((x) => {
        const c = this.chips.get(keyOf(x.name));
        return (!c || c.state === 'none') && (!term || keyOf(x.name).includes(term));
      })
      .slice(0, SUGGEST);
    patchList(this.sugg, rows, {
      key: (x) => keyOf(x.name),
      create: (x) => {
        const n = el('<button class="fc-ls-chip" type="button"><span class="fc-ls-lbl"></span><span class="fc-ls-chipn"></span></button>');
        n.dataset.name = x.name;
        this.fillSugg(n, x.name, x.count);
        return n;
      },
      update: (n, x) => this.fillSugg(n, x.name, x.count),
    });
  }

  private fillSugg(n: HTMLElement, name: string, count: number): void {
    n.dataset.name = name;
    setText(q(n, '.fc-ls-lbl'), name);
    setText(q(n, '.fc-ls-chipn'), String(count));
  }

  private paintNote(): void {
    const edit = this.diff();
    const changed = edit.add.length + edit.remove.length;
    setDisabled(this.ok, changed === 0 && this.input.value.trim() === '');
    const text = this.total > 1 ? tn(this.total, 'Editing tags on {n} item', 'Editing tags on {n} items') : '';
    setText(this.note, text);
    setHidden(this.note, !text);
  }

  private set(key: string, state: State): void {
    const c = this.chips.get(key);
    if (!c) return;
    c.state = state;
    this.paint();
    this.input.focus();
  }

  private add(raw: string): void {
    const name = cleanTag(raw);
    if (!name) return;
    const key = keyOf(name);
    const known = this.chips.get(key);
    if (known) known.state = 'all';
    else this.chips.set(key, { key, name: library.tagExists(name)?.name ?? name, state: 'all' });
    this.paint();
  }

  private commit(): void {
    const parts = this.input.value.split(',');
    const rest = parts.pop() ?? '';
    for (const p of parts) this.add(p);
    this.input.value = rest;
    this.paint();
  }

  private inputKey(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.input.value.trim()) {
        this.add(this.input.value);
        this.input.value = '';
        this.paint();
      } else if (!this.ok.disabled) this.confirm();
      return;
    }
    if (e.key === 'Backspace' && !this.input.value) {
      const list = this.visible();
      const last = list[list.length - 1];
      if (last) this.set(last.key, 'none');
    }
  }

  private diff(): TagEdit {
    const add: string[] = [];
    const remove: string[] = [];
    for (const c of this.chips.values()) {
      const was = this.initial.get(c.key) ?? 'none';
      if (c.state === 'all' && was !== 'all') add.push(c.name);
      else if (c.state === 'none' && was !== 'none') remove.push(c.name);
    }
    return { add, remove };
  }

  private confirm(): void {
    if (this.input.value.trim()) {
      this.add(this.input.value);
      this.input.value = '';
    }
    const edit = this.diff();
    this.finish(edit.add.length || edit.remove.length ? edit : null);
  }

  private finish(v: TagEdit | null): void {
    const done = this.resolve;
    this.resolve = null;
    this.off?.();
    this.off = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

class TagCloud extends Dialog {
  private readonly search = el<HTMLInputElement>(`<input class="cv-input" type="search" spellcheck="false" autocomplete="off" data-en-ph="Search tags" placeholder="${t('Search tags')}">`);
  private readonly cloud = el('<div class="fc-ls-cloud"></div>');
  private readonly empty = el(`<p class="fc-ls-hint" hidden data-en="No tags yet">${t('No tags yet')}</p>`);
  private pick: ((name: string) => void) | null = null;
  private off: (() => void) | null = null;

  constructor() {
    super('All tags', 560);
    this.body.append(this.search, this.cloud, this.empty);
    this.button('Close', 'ghost', () => this.close());
    this.search.addEventListener('input', () => this.paint());
    this.cloud.addEventListener('click', (e) => {
      const n = (e.target as Element).closest<HTMLElement>('.fc-ls-cloudtag');
      const name = n?.dataset.name;
      if (!name) return;
      const run = this.pick;
      this.close();
      run?.(name);
    });
    this.onClose = () => {
      this.off?.();
      this.off = null;
    };
  }

  show(pick: (name: string) => void): void {
    this.pick = pick;
    this.search.value = '';
    this.off?.();
    this.off = library.on('change', () => this.paint());
    void library.ensure();
    this.paint();
    relabel(this.scrim);
    this.open(this.search);
  }

  private paint(): void {
    const term = keyOf(this.search.value.trim());
    const all = library.tags;
    const rows = all.filter((x) => !term || keyOf(x.name).includes(term));
    const top = all.reduce((m, x) => Math.max(m, x.count), 1);
    patchList(this.cloud, rows, {
      key: (x) => keyOf(x.name),
      create: (x) => {
        const n = el('<button class="fc-ls-cloudtag" type="button"></button>');
        this.fill(n, x.name, x.count, top);
        return n;
      },
      update: (n, x) => this.fill(n, x.name, x.count, top),
    });
    setHidden(this.empty, all.length > 0);
  }

  private fill(n: HTMLElement, name: string, count: number, top: number): void {
    n.dataset.name = name;
    setText(n, name);
    setStyleVar(n, '--w', (Math.sqrt(count) / Math.sqrt(top)).toFixed(3));
    setAttr(n, 'title', tn(count, '{n} item', '{n} items'));
  }
}

let editor: TagEditor | null = null;
let cloud: TagCloud | null = null;

export function editTags(items: readonly Media[]): Promise<TagEdit | null> {
  editor ??= new TagEditor();
  return editor.ask(items);
}

export function showAllTags(pick: (name: string) => void): void {
  cloud ??= new TagCloud();
  cloud.show(pick);
}
