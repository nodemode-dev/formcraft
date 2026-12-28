import { getMedia, type Media } from '../../io/api';
import { listTags, patchMedia, setMediaTags, tidyMedia, type TagCount } from '../../io/api-library';
import { onLibrary, onRegained } from '../../io/events';
import { el, patchList, q, setAttr, setClass, setHidden, setHtml, setStyleVar, setText, setTitle } from '../dom';
import { onAndroid } from '../android';
import { onLanguage, relabel, t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { typingIn } from '../typing';
import '../../styles/characters.css';

const SAVE_MS = 450;
const FRESH_MS = 250;
const TAG_MAX = 40;
const SUGGEST_MAX = 8;
const NAMES_TTL_MS = 30000;
const ECHO_MS = 1500;

const cleanTag = (s: string): string => s.replace(/[\u0000-\u001f,]+/g, ' ').replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, TAG_MAX);
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function unique(list: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const name = cleanTag(raw);
    if (name && !out.some((x) => same(x, name))) out.push(name);
  }
  return out;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.some((y) => same(x, y)));
}

type Fresh = (m: Media, fresh: Media) => void;

const subscribers = new Set<Fresh>();
let shown: Media | null = null;
let freshTimer = 0;
let lastWrite = 0;

function pull(m: Media): void {
  window.clearTimeout(freshTimer);
  freshTimer = window.setTimeout(() => {
    getMedia(m.id).then(
      (raw) => {
        const fresh = tidyMedia(raw);
        for (const fn of Array.from(subscribers)) fn(m, fresh);
      },
      () => undefined,
    );
  }, FRESH_MS);
}

onLibrary((ev) => {
  if (ev.op === 'changed' && shown && ev.id === shown.id && Date.now() - lastWrite > ECHO_MS) pull(shown);
});
onRegained(() => {
  if (shown && Date.now() - lastWrite > ECHO_MS) pull(shown);
});

export class FavouriteToggle {
  readonly el: HTMLButtonElement;

  private media: Media | null = null;
  private todo: { media: Media; value: boolean; prev: boolean } | null = null;
  private busy = false;

  constructor() {
    this.el = el<HTMLButtonElement>('<button class="cv-icon-btn fc-fav" type="button" aria-pressed="false" hidden></button>');
    this.el.addEventListener('click', () => this.toggle());
    subscribers.add((m, fresh) => {
      if (m !== this.media || this.busy || this.todo) return;
      m.favorite = fresh.favorite;
      this.paint();
    });
    onLanguage(() => this.paint());
  }

  show(m: Media): void {
    this.media = m;
    this.paint();
    pull(m);
  }

  private paint(): void {
    const m = this.media;
    setHidden(this.el, !m);
    if (!m) return;
    const on = m.favorite === true;
    const glyph = on ? 'starFilled' : 'star';
    setHtml(this.el, icon(glyph, 16), glyph);
    setClass(this.el, 'is-on', on);
    setAttr(this.el, 'aria-pressed', on ? 'true' : 'false');
    const label = t(on ? 'Remove from favourites' : 'Add to favourites');
    setTitle(this.el, label);
    setAttr(this.el, 'aria-label', label);
  }

  private toggle(): void {
    const m = this.media;
    if (!m) return;
    const prev = this.todo?.prev ?? m.favorite === true;
    const value = !(m.favorite === true);
    m.favorite = value;
    this.todo = { media: m, value, prev };
    this.paint();
    void this.send();
  }

  private async send(): Promise<void> {
    if (this.busy || !this.todo) return;
    const job = this.todo;
    this.todo = null;
    this.busy = true;
    lastWrite = Date.now();
    try {
      const res = await patchMedia(job.media.id, { favorite: job.value });
      if (!this.todo) job.media.favorite = res.favorite === true;
    } catch {
      this.todo = null;
      job.media.favorite = job.prev;
      toast(t('The favourite could not be saved.'), 'error', { key: 'favourite-save' });
    } finally {
      this.busy = false;
      lastWrite = Date.now();
      if (this.media === job.media) this.paint();
      if (this.todo) void this.send();
    }
  }
}

export class TagsEditor {
  readonly el: HTMLElement;

  private readonly box: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly sug: HTMLElement;
  private readonly sugId: string;
  private media: Media | null = null;
  private tags: string[] = [];
  private names: TagCount[] = [];
  private namesAt = 0;
  private namesBusy = false;
  private options: TagCount[] = [];
  private at = -1;
  private open = false;
  private pending: { media: Media; tags: string[] } | null = null;
  private busy = false;
  private saveTimer = 0;

  constructor() {
    this.sugId = `fc-tg-sug-${Math.random().toString(36).slice(2, 8)}`;
    this.el = el(
      `<section class="fc-lb-sec fc-tg" hidden><div class="fc-lb-sec-head"><span data-en="Tags">${t('Tags')}</span></div>` +
        `<div class="fc-tg-box"><span class="fc-tg-chips"></span>` +
        `<input class="fc-tg-input" type="text" maxlength="${TAG_MAX}" spellcheck="false" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${this.sugId}" data-en-ph="Add a tag"></div></section>`,
    );
    this.box = q(this.el, '.fc-tg-box');
    this.chips = q(this.el, '.fc-tg-chips');
    this.input = q<HTMLInputElement>(this.el, '.fc-tg-input');
    this.sug = el(`<div class="cv-dd-pop fc-tg-sug" id="${this.sugId}" role="listbox" hidden></div>`);
    relabel(this.el);

    this.box.addEventListener('pointerdown', (e) => {
      if (e.target instanceof Element && e.target.closest('.fc-tg-x')) return;
      if (e.target !== this.input) {
        e.preventDefault();
        this.input.focus();
      }
    });
    this.chips.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-tg-x') : null;
      const name = btn?.closest<HTMLElement>('.fc-tg-chip')?.dataset.name;
      if (name) this.remove(name);
    });
    this.input.addEventListener('focus', () => {
      this.loadNames();
      this.suggest();
    });
    this.input.addEventListener('blur', () => {
      this.closeSug();
      this.commit(this.input.value);
    });
    this.input.addEventListener('input', () => {
      if (this.input.value.includes(',')) {
        const parts = this.input.value.split(',');
        const rest = parts.pop() ?? '';
        this.input.value = rest;
        this.add(parts);
      }
      this.suggest();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.sug.addEventListener('pointerdown', (e) => e.preventDefault());
    this.sug.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-tg-opt') : null;
      if (row?.dataset.key) this.pick(row.dataset.key);
    });
    this.sug.addEventListener('pointermove', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-tg-opt') : null;
      const at = row ? this.options.findIndex((x) => x.name === row.dataset.key) : -1;
      if (at >= 0 && at !== this.at) this.mark(at, false);
    });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || e.target !== this.input || (!this.open && this.input.value === '')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.open) this.closeSug();
        else this.input.value = '';
      },
      true,
    );
    const away = (): void => {
      if (!this.open) return;
      if (onAndroid() && typingIn(this.box)) requestAnimationFrame(() => this.open && this.place());
      else this.closeSug();
    };
    window.addEventListener('resize', away);
    window.addEventListener(
      'scroll',
      (e) => {
        if (!this.sug.contains(e.target as Node)) away();
      },
      true,
    );
    subscribers.add((m, fresh) => {
      if (m !== this.media || this.busy || this.pending || this.input.value !== '' || Date.now() - lastWrite < ECHO_MS) return;
      const next = unique(fresh.tags);
      m.tags = next.slice();
      if (next.join('\n') !== this.tags.join('\n')) {
        this.tags = next;
        this.paint();
      }
    });
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
  }

  show(m: Media): void {
    if (this.media && this.media !== m) {
      this.commit(this.input.value);
      void this.flush();
    }
    const again = this.media === m;
    this.media = m;
    shown = m;
    if (!again) {
      this.input.value = '';
      this.closeSug();
    }
    if (!again || !this.pending) this.tags = unique(Array.isArray(m.tags) ? m.tags : []);
    setHidden(this.el, false);
    this.paint();
    pull(m);
  }

  private paint(): void {
    patchList(this.chips, this.tags, {
      key: (name) => name.toLowerCase(),
      create: (name) => {
        const node = el(`<span class="fc-tg-chip"><span class="fc-tg-name"></span><button class="fc-tg-x" type="button">${icon('close', 10)}</button></span>`);
        this.paintChip(node, name);
        return node;
      },
      update: (node, name) => this.paintChip(node, name),
    });
  }

  private paintChip(node: HTMLElement, name: string): void {
    node.dataset.name = name;
    setText(q(node, '.fc-tg-name'), name);
    const label = `${t('Remove tag')}: ${name}`;
    const x = q(node, '.fc-tg-x');
    setAttr(x, 'aria-label', label);
    setTitle(x, label);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const row = this.open ? this.options[this.at] : undefined;
      if (row) this.pick(row.name);
      else this.commit(this.input.value);
    } else if (e.key === ',') {
      e.preventDefault();
      this.commit(this.input.value);
    } else if (e.key === 'Backspace' && this.input.value === '' && this.tags.length) {
      e.preventDefault();
      this.remove(this.tags[this.tags.length - 1]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!this.open) this.suggest();
      if (!this.options.length) return;
      e.preventDefault();
      const n = this.options.length;
      const down = e.key === 'ArrowDown';
      const base = this.at < 0 ? (down ? -1 : 0) : this.at;
      this.mark((base + (down ? 1 : -1) + n) % n, true);
    } else if (e.key === 'Tab' && this.open && this.at >= 0 && this.input.value !== '') {
      const row = this.options[this.at];
      if (row) {
        e.preventDefault();
        this.pick(row.name);
      }
    }
  }

  private commit(text: string): void {
    if (text === '' && this.input.value === '') return;
    this.input.value = '';
    this.add([text]);
    this.closeSug();
  }

  private pick(name: string): void {
    this.input.value = '';
    this.add([name]);
    this.suggest();
  }

  private add(parts: readonly string[]): void {
    const next = unique([...this.tags, ...parts]);
    if (next.length === this.tags.length) return;
    this.tags = next;
    this.paint();
    this.schedule();
  }

  private remove(name: string): void {
    const next = this.tags.filter((x) => !same(x, name));
    if (next.length === this.tags.length) return;
    this.tags = next;
    this.paint();
    this.schedule();
    if (this.open) this.suggest();
  }

  private schedule(): void {
    if (!this.media) return;
    this.pending = { media: this.media, tags: this.tags.slice() };
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flush(), SAVE_MS);
  }

  private async flush(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    if (this.busy || !this.pending) return;
    const job = this.pending;
    this.pending = null;
    this.busy = true;
    lastWrite = Date.now();
    try {
      const res = tidyMedia(await setMediaTags(job.media.id, job.tags));
      const saved = unique(res.tags);
      job.media.tags = saved.slice();
      for (const x of saved) if (!this.names.some((n) => same(n.name, x))) this.names.push({ name: x, count: 1 });
      if (this.media === job.media && !this.pending) {
        if (!sameSet(saved, this.tags)) this.tags = saved;
        this.paint();
      }
    } catch {
      toast(t('The tags could not be saved.'), 'error', { key: 'tags-save' });
      if (this.media === job.media && !this.pending) {
        this.tags = unique(Array.isArray(job.media.tags) ? job.media.tags : []);
        this.paint();
      }
    } finally {
      this.busy = false;
      lastWrite = Date.now();
      if (this.pending) void this.flush();
    }
  }

  private loadNames(): void {
    if (this.namesBusy || Date.now() - this.namesAt < NAMES_TTL_MS) return;
    this.namesBusy = true;
    listTags().then(
      (list) => {
        this.names = list;
        this.namesAt = Date.now();
        this.namesBusy = false;
        if (document.activeElement === this.input) this.suggest();
      },
      () => {
        this.namesBusy = false;
        this.namesAt = Date.now() - NAMES_TTL_MS + 5000;
      },
    );
  }

  private suggest(): void {
    const query = this.input.value.trim().toLowerCase();
    const free = this.names.filter((x) => !this.tags.some((tag) => same(tag, x.name)));
    const starts = free.filter((x) => x.name.toLowerCase().startsWith(query));
    const has = query ? free.filter((x) => !x.name.toLowerCase().startsWith(query) && x.name.toLowerCase().includes(query)) : [];
    this.options = [...starts, ...has].slice(0, SUGGEST_MAX);
    if (!this.options.length || document.activeElement !== this.input) {
      this.closeSug();
      return;
    }
    this.at = -1;
    if (!this.sug.isConnected) (document.getElementById('overlay-root') ?? document.body).appendChild(this.sug);
    patchList(this.sug, this.options, {
      key: (x) => x.name,
      create: (x) => {
        const node = el('<div class="fc-tg-opt" role="option"><span class="fc-tg-opt-name"></span><span class="fc-tg-opt-n"></span></div>');
        this.paintOption(node, x);
        return node;
      },
      update: (node, x) => this.paintOption(node, x),
    });
    this.mark(this.at, false);
    this.sug.hidden = false;
    this.open = true;
    setAttr(this.input, 'aria-expanded', 'true');
    this.place();
  }

  private paintOption(node: HTMLElement, x: TagCount): void {
    setText(q(node, '.fc-tg-opt-name'), x.name);
    setText(q(node, '.fc-tg-opt-n'), x.count > 0 ? String(x.count) : '');
  }

  private mark(at: number, scroll: boolean): void {
    this.at = at;
    Array.from(this.sug.children).forEach((row, i) => {
      const on = i === at;
      setClass(row as HTMLElement, 'is-active', on);
      setAttr(row, 'aria-selected', on ? 'true' : 'false');
      if (on && scroll) (row as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
  }

  private place(): void {
    const r = this.box.getBoundingClientRect();
    setStyleVar(this.sug, 'width', `${Math.round(r.width)}px`);
    const h = this.sug.offsetHeight;
    const below = window.innerHeight - r.bottom - 8;
    const up = h > below && r.top > below;
    const top = up ? Math.max(8, r.top - h - 4) : r.bottom + 4;
    setStyleVar(this.sug, 'left', `${Math.round(r.left)}px`);
    setStyleVar(this.sug, 'top', `${Math.round(top)}px`);
  }

  private closeSug(): void {
    if (this.open) {
      this.open = false;
      this.sug.hidden = true;
      setAttr(this.input, 'aria-expanded', 'false');
    }
    this.at = -1;
  }
}
