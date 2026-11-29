import { hooks } from '../../app';
import { priceSummary } from '../../engine/labels';
import { models } from '../../engine/models';
import type { Provider, WindowModel } from '../../io/api';
import { el, patchList, q, setAttr, setClass, setHidden, setHtml, setText, setTitle } from '../dom';
import { onLanguage, t, tn } from '../i18n';
import { icon } from '../icons';
import { openKeySheet } from './key-sheet';
import { PickPop } from './pick-pop';
import '../../styles/picker.css';

const STYLE_KEY = 'formcraft.pickerStyle';
const GROUP_FROM = 8;
const KIND_ICON: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', mesh: 'cube', splat: 'globe' };
const PROVIDER_NAME: Record<Provider, string> = { fal: 'fal', worldlabs: 'World Labs' };
const BUFFER_MS = 700;

type PickerStyle = 'grouped' | 'flat';

type Entry = { key: string; head: string; model?: undefined } | { key: string; model: WindowModel; head?: undefined };

interface RowRefs {
  node: HTMLElement;
  name: HTMLElement;
  maker: HTMLElement;
  blurb: HTMLElement;
  price: HTMLElement;
  add: HTMLButtonElement;
  addText: HTMLElement;
  badges: HTMLElement;
  tags: HTMLElement;
  fav: HTMLButtonElement;
  tile: HTMLElement;
  haystack: string;
}

function readStyle(): PickerStyle {
  try {
    return localStorage.getItem(STYLE_KEY) === 'flat' ? 'flat' : 'grouped';
  } catch {
    return 'grouped';
  }
}

function writeStyle(style: PickerStyle): void {
  try {
    localStorage.setItem(STYLE_KEY, style);
  } catch {
    return;
  }
}

const FAVS_KEY = 'formcraft.picker.favs';
const RECENT_KEY = 'formcraft.picker.recent.';
const RECENT_MAX = 3;
const NEW_DAYS = 120;
const FAST_SEC: Record<string, number> = { image: 8, video: 45, audio: 20, mesh: 45, splat: 90 };

function readIds(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    return;
  }
}

function tagsOf(m: WindowModel, recommended: boolean): string[] {
  const out: string[] = [];
  if (recommended) out.push('Recommended');
  if (m.expectedSec > 0 && m.expectedSec <= (FAST_SEC[m.kind] ?? 30)) out.push('Fast');
  const at = m.released ? Date.parse(m.released) : NaN;
  if (Number.isFinite(at) && Date.now() - at < NEW_DAYS * 86400000) out.push('New');
  return out;
}

function badgesOf(m: WindowModel): Array<{ name: string; title: string }> {
  const out: Array<{ name: string; title: string }> = [];
  if (m.options.some((o) => o.key === 'audio')) out.push({ name: 'volume', title: 'Sound' });
  if (m.inputs.startFrame && m.inputs.startFrame.max > 0) out.push({ name: 'frameStart', title: 'Start frame' });
  if (m.inputs.endFrame && m.inputs.endFrame.max > 0) out.push({ name: 'frameEnd', title: 'End frame' });
  const refs = [m.inputs.referenceImages, m.inputs.referenceVideos, m.inputs.referenceAudios].some((l) => !!l && l.max > 0);
  if (refs) out.push({ name: 'layers', title: 'Reference media' });
  return out;
}

let serial = 0;

export class ModelPicker {
  readonly el: HTMLElement;

  private readonly page: string;
  private readonly onChange: (model: WindowModel) => void;
  private readonly pop: PickPop;
  private readonly glyph: HTMLElement;
  private readonly label: HTMLElement;
  private readonly find: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly state: HTMLElement;
  private readonly stateText: HTMLElement;
  private readonly retry: HTMLButtonElement;
  private readonly empty: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly count: HTMLElement;
  private readonly seg: HTMLElement;
  private readonly rows = new Map<string, RowRefs>();
  private readonly listId = `fc-mp-list-${++serial}`;
  private style: PickerStyle = readStyle();
  private picked = '';
  private query = '';
  private typed = '';
  private typedAt = 0;
  private pinned = 0;

  constructor(opts: { page: string; onChange(model: WindowModel): void }) {
    this.page = opts.page;
    this.onChange = opts.onChange;
    this.el = el(
      `<button class="fc-pill fc-mp-pill" type="button" aria-haspopup="listbox" aria-expanded="false" data-en-title="Model">` +
        `<span class="fc-mp-glyph"></span><span class="fc-mp-label"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>`,
    );
    this.glyph = q(this.el, '.fc-mp-glyph');
    this.label = q(this.el, '.fc-mp-label');
    setTitle(this.el, t('Model'));

    this.pop = new PickPop({
      anchor: this.el,
      label: 'Select model',
      className: 'fc-mp-pop',
      prefer: 'up',
      onOpen: () => this.onOpen(),
      onClose: () => this.onClose(),
    });
    this.pop.el.innerHTML =
      `<div class="fc-mp-find" hidden><span class="fc-mp-find-icon">${icon('search', 14)}</span>` +
      `<input class="fc-mp-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${this.listId}" spellcheck="false" autocomplete="off" data-en-ph="Search models"></div>` +
      `<div class="fc-mp-list" id="${this.listId}" role="listbox" tabindex="-1"></div>` +
      `<div class="fc-mp-state" hidden><span class="fc-mp-state-text"></span><button class="cv-btn fc-mp-retry" type="button" data-en="Try again"></button></div>` +
      `<div class="fc-mp-empty" hidden data-en="No model matches."></div>` +
      `<div class="fc-mp-foot"><span class="fc-mp-count"></span><span class="fc-mp-seg" role="group" data-en-title="Model list style">` +
      `<button type="button" data-style="grouped" data-en="By family"></button><button type="button" data-style="flat" data-en="Flat"></button></span></div>`;
    this.find = q(this.pop.el, '.fc-mp-find');
    this.input = q(this.pop.el, '.fc-mp-input');
    this.list = q(this.pop.el, '.fc-mp-list');
    this.state = q(this.pop.el, '.fc-mp-state');
    this.stateText = q(this.pop.el, '.fc-mp-state-text');
    this.retry = q(this.pop.el, '.fc-mp-retry');
    this.empty = q(this.pop.el, '.fc-mp-empty');
    this.foot = q(this.pop.el, '.fc-mp-foot');
    this.count = q(this.pop.el, '.fc-mp-count');
    this.seg = q(this.pop.el, '.fc-mp-seg');
    this.localise();

    this.el.addEventListener('click', () => this.pop.toggle(() => this.focusTarget()));
    this.el.addEventListener('keydown', (e) => this.onPillKey(e));
    this.input.addEventListener('input', () => this.onQuery(this.input.value));
    this.pop.el.addEventListener('keydown', (e) => this.onKey(e));
    this.retry.addEventListener('click', () => void models.load());
    this.seg.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-style]') : null;
      if (!b) return;
      this.style = b.dataset.style === 'flat' ? 'flat' : 'grouped';
      writeStyle(this.style);
      this.render();
      this.markPicked(this.currentId(), true);
    });
    this.list.addEventListener('click', (e) => this.onListClick(e));
    this.list.addEventListener('pointermove', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-mp-row') : null;
      if (row && row.dataset.id && row.dataset.id !== this.picked) this.markPicked(row.dataset.id, false);
    });

    models.on('change', () => this.refresh());
    models.on('selected', (page) => {
      if (page === this.page) this.refresh();
    });
    onLanguage(() => {
      this.localise();
      this.refresh();
    });
    this.refresh();
    void models.load();
  }

  set(id: string): void {
    models.select(this.page, id);
    this.refresh();
  }

  refresh(): void {
    this.paintPill();
    this.render();
    if (this.pop.isOpen) this.markPicked(this.picked || this.currentId(), false);
  }

  private currentId(): string {
    return models.selected(this.page)?.id ?? '';
  }

  private localise(): void {
    for (const n of Array.from(this.pop.el.querySelectorAll<HTMLElement>('[data-en]'))) setText(n, t(n.dataset.en ?? ''));
    for (const n of Array.from(this.pop.el.querySelectorAll<HTMLInputElement>('[data-en-ph]'))) setAttr(n, 'placeholder', t(n.dataset.enPh ?? ''));
    for (const n of Array.from(this.pop.el.querySelectorAll<HTMLElement>('[data-en-title]'))) setAttr(n, 'aria-label', t(n.dataset.enTitle ?? ''));
    setAttr(this.el, 'aria-label', t('Model'));
  }

  private paintPill(): void {
    const m = models.selected(this.page);
    let text: string;
    let kind = '';
    if (m) {
      text = m.label;
      kind = m.kind;
    } else if (models.failed) {
      text = t('Models unavailable');
    } else if (!models.ready) {
      text = t('Loading models');
    } else {
      text = t('No model');
    }
    const glyph = KIND_ICON[kind] ?? KIND_ICON[this.kindGuess()] ?? 'image';
    setHtml(this.glyph, icon(glyph, 14), glyph);
    setText(this.label, text);
    setTitle(this.el, m ? `${t('Model')}: ${m.label}` : t('Model'));
    setClass(this.el, 'is-muted', !m);
    setClass(this.el, 'has-warn', !!m && !m.available);
    setAttr(this.el, 'aria-busy', models.ready || models.failed ? null : 'true');
  }

  private kindGuess(): string {
    const first = models.list(this.page)[0];
    if (first) return first.kind;
    return this.page === 'video' ? 'video' : this.page === 'audio' ? 'audio' : this.page === 'object' ? 'mesh' : this.page === 'world' ? 'splat' : 'image';
  }

  private entries(all: WindowModel[], grouped: boolean): Entry[] {
    const out: Entry[] = [];
    const byId = new Map(all.map((m) => [m.id, m]));
    const taken = new Set<string>();
    const pin = (key: string, head: string, ids: string[]): void => {
      const hits = ids.map((id) => byId.get(id)).filter((m): m is WindowModel => !!m && !taken.has(m.id));
      if (!hits.length) return;
      out.push({ key: `p:${key}`, head });
      for (const m of hits) {
        taken.add(m.id);
        out.push({ key: `m:${m.id}`, model: m });
      }
    };
    if (all.length >= GROUP_FROM) {
      pin('favs', 'Favourites', readIds(FAVS_KEY));
      pin('recent', 'Recently used', readIds(RECENT_KEY + this.page));
      const rec = models.defaultFor(this.page);
      pin('rec', 'Recommended', rec ? [rec] : []);
      if (taken.size) out.push({ key: 'p:all', head: 'All models' });
    }
    const list = all.filter((m) => !taken.has(m.id));
    const current = list.filter((m) => m.tier !== 'older');
    const older = list.filter((m) => m.tier === 'older');
    const push = (group: WindowModel[], byFamily: boolean): void => {
      let last = '';
      for (const m of group) {
        if (byFamily && m.family !== last) {
          out.push({ key: `f:${m.family}`, head: m.family });
          last = m.family;
        }
        out.push({ key: `m:${m.id}`, model: m });
      }
    };
    push(current, grouped);
    if (older.length) {
      if (current.length) out.push({ key: 'o:older', head: 'Older models' });
      push(older, false);
    }
    return out;
  }

  private render(): void {
    const list = models.list(this.page);
    const grouped = this.style === 'grouped' && list.length >= GROUP_FROM;
    patchList(this.list, this.entries(list, grouped), {
      key: (e) => e.key,
      create: (e) => (e.model ? this.createRow(e.model) : this.createHead(e)),
      update: (node, e) => {
        if (e.model) this.paintRow(e.model);
        else this.paintHead(node, e.head);
      },
    });
    for (const [id] of Array.from(this.rows)) if (!list.some((m) => m.id === id)) this.rows.delete(id);

    const stateText = models.failed ? t('The model list could not be loaded.') : !models.ready ? t('Loading models...') : list.length === 0 ? t('No models are listed for this page yet.') : '';
    setText(this.stateText, stateText);
    setHidden(this.state, !stateText);
    setHidden(this.retry, !models.failed);
    setAttr(this.list, 'aria-busy', models.ready ? null : 'true');
    setHidden(this.find, list.length < 6);
    setText(this.count, list.length ? tn(list.length, '{n} model', '{n} models') : '');
    setHidden(this.seg, list.length < GROUP_FROM);
    for (const b of Array.from(this.seg.querySelectorAll<HTMLElement>('[data-style]'))) setAttr(b, 'aria-pressed', String(b.dataset.style === this.style));
    this.filter();
  }

  private createHead(e: Entry): HTMLElement {
    const node = el('<div class="fc-mp-head" role="presentation"></div>');
    this.paintHead(node, e.head ?? '');
    return node;
  }

  private paintHead(node: HTMLElement, text: string): void {
    setText(node, t(text));
  }

  private createRow(m: WindowModel): HTMLElement {
    const node = el(
      `<div class="fc-mp-row" role="option" aria-selected="false" id="${this.listId}-${this.rows.size + 1}-${++serial}">` +
        `<span class="fc-mp-tile"></span>` +
        `<span class="fc-mp-main"><span class="fc-mp-line"><span class="fc-mp-name"></span><span class="fc-mp-maker"></span>` +
        `<span class="fc-mp-price"></span><button class="fc-mp-add" type="button" hidden><span></span></button></span>` +
        `<span class="fc-mp-line"><span class="fc-mp-tags"></span><span class="fc-mp-blurb"></span><span class="fc-mp-badges"></span></span></span>` +
        `<button class="fc-mp-fav" type="button" aria-pressed="false">${icon('star', 14)}</button>` +
        `<span class="fc-mp-tick">${icon('check', 14)}</span></div>`,
    );
    node.dataset.id = m.id;
    const refs: RowRefs = {
      node,
      name: q(node, '.fc-mp-name'),
      maker: q(node, '.fc-mp-maker'),
      blurb: q(node, '.fc-mp-blurb'),
      price: q(node, '.fc-mp-price'),
      add: q(node, '.fc-mp-add'),
      addText: q(node, '.fc-mp-add span'),
      badges: q(node, '.fc-mp-badges'),
      tags: q(node, '.fc-mp-tags'),
      fav: q<HTMLButtonElement>(node, '.fc-mp-fav'),
      tile: q(node, '.fc-mp-tile'),
      haystack: '',
    };
    this.rows.set(m.id, refs);
    this.paintRow(m);
    return node;
  }

  private paintRow(m: WindowModel): void {
    const r = this.rows.get(m.id);
    if (!r) return;
    const glyph = KIND_ICON[m.kind] ?? 'image';
    setHtml(r.tile, icon(glyph, 16), glyph);
    setText(r.name, m.label);
    setText(r.maker, m.maker);
    setText(r.blurb, m.blurb);
    const price = priceSummary(m.price);
    setText(r.price, t(price));
    setAttr(r.node, 'title', `${m.label} (${m.maker})\n${m.blurb}\n${t(price)}`);
    const badges = badgesOf(m);
    const sig = badges.map((b) => b.name).join('|');
    setHtml(r.badges, badges.map((b) => `<span class="fc-mp-badge" title="${t(b.title)}">${icon(b.name, 13)}</span>`).join(''), sig);
    const tags = tagsOf(m, m.id === models.defaultFor(this.page));
    setHtml(r.tags, tags.map((x) => `<span class="fc-mp-tag" data-tag="${x.toLowerCase()}">${t(x)}</span>`).join(''), `${tags.join('|')}|${t('New')}`);
    const fav = readIds(FAVS_KEY).includes(m.id);
    setHtml(r.fav, icon(fav ? 'starFilled' : 'star', 14), fav ? 'on' : 'off');
    setAttr(r.fav, 'aria-pressed', String(fav));
    setClass(r.fav, 'is-on', fav);
    const favLabel = t(fav ? 'Remove from favourites' : 'Add to favourites');
    setAttr(r.fav, 'aria-label', favLabel);
    setAttr(r.fav, 'title', favLabel);
    const off = !m.available;
    setClass(r.node, 'is-off', off);
    setHidden(r.price, off);
    setHidden(r.add, !off);
    if (off) setText(r.addText, t('Add your {provider} key').replace('{provider}', PROVIDER_NAME[m.provider] ?? m.provider));
    const on = m.id === this.currentId();
    setClass(r.node, 'is-chosen', on);
    setAttr(r.node, 'aria-selected', String(on));
    r.haystack = `${m.label} ${m.family} ${m.maker} ${m.blurb} ${tags.map((x) => t(x)).join(' ')}`.toLowerCase();
  }

  private onListClick(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const row = target.closest<HTMLElement>('.fc-mp-row');
    if (!row?.dataset.id) return;
    if (target.closest('.fc-mp-fav')) {
      e.stopPropagation();
      const id = row.dataset.id;
      const favs = readIds(FAVS_KEY);
      writeIds(FAVS_KEY, favs.includes(id) ? favs.filter((x) => x !== id) : [id, ...favs]);
      this.render();
      this.markPicked(id, false);
      return;
    }
    if (target.closest('.fc-mp-add')) {
      e.stopPropagation();
      this.pop.close();
      const id = row.dataset.id;
      const m = models.get(id);
      const box = this.el.closest<HTMLElement>('.fc-pb');
      if (m && box) openKeySheet(box, m.provider, { onSaved: () => this.choose(id) });
      else hooks.openPreferences?.('connections');
      return;
    }
    this.choose(row.dataset.id);
  }

  private choose(id: string): void {
    const m = models.get(id);
    if (!m) return;
    const changed = this.currentId() !== m.id;
    const key = RECENT_KEY + this.page;
    writeIds(key, [m.id, ...readIds(key).filter((x) => x !== m.id)].slice(0, RECENT_MAX));
    this.pop.close(true);
    if (!changed) return;
    models.select(this.page, m.id);
    this.refresh();
    this.onChange(m);
  }

  private visibleRows(): HTMLElement[] {
    return Array.from(this.list.querySelectorAll<HTMLElement>('.fc-mp-row')).filter((n) => !n.hidden);
  }

  private markPicked(id: string, scroll: boolean): void {
    const rows = this.visibleRows();
    const hit = rows.find((n) => n.dataset.id === id) ?? rows[0] ?? null;
    this.picked = hit?.dataset.id ?? '';
    for (const n of Array.from(this.list.querySelectorAll<HTMLElement>('.fc-mp-row'))) setClass(n, 'is-picked', n === hit);
    const target = this.find.hidden ? this.list : this.input;
    setAttr(target, 'aria-activedescendant', hit?.id ?? null);
    if (hit && scroll) hit.scrollIntoView({ block: 'nearest' });
  }

  private onQuery(value: string): void {
    this.query = value.trim().toLowerCase();
    if (this.query && !this.pinned) {
      this.pinned = this.pop.el.offsetHeight;
      this.pop.el.style.minHeight = `${this.pinned}px`;
    }
    this.filter();
    this.markPicked(this.picked, true);
  }

  private filter(): void {
    const tokens = this.query.split(/\s+/).filter(Boolean);
    const rows = Array.from(this.list.children) as HTMLElement[];
    let any = false;
    let head: HTMLElement | null = null;
    let headHasRow = false;
    const closeHead = (): void => {
      if (head) setHidden(head, !headHasRow);
    };
    for (const n of rows) {
      if (n.classList.contains('fc-mp-head')) {
        closeHead();
        head = n;
        headHasRow = false;
        continue;
      }
      const refs = n.dataset.id ? this.rows.get(n.dataset.id) : undefined;
      const hit = !tokens.length || (!!refs && tokens.every((tok) => refs.haystack.includes(tok)));
      setHidden(n, !hit);
      if (hit) {
        any = true;
        headHasRow = true;
      }
    }
    closeHead();
    setHidden(this.empty, any || !models.ready || models.list(this.page).length === 0);
  }

  private focusTarget(): HTMLElement {
    return this.find.hidden ? this.list : this.input;
  }

  private onOpen(): void {
    this.style = readStyle();
    this.query = '';
    this.typed = '';
    if (this.input.value) this.input.value = '';
    this.releasePin();
    this.render();
    this.markPicked(this.currentId(), false);
    requestAnimationFrame(() => {
      if (this.pop.isOpen) this.rows.get(this.picked)?.node.scrollIntoView({ block: 'nearest' });
    });
    if (!models.ready && !models.loading) void models.load();
  }

  private onClose(): void {
    this.releasePin();
  }

  private releasePin(): void {
    if (!this.pinned) return;
    this.pinned = 0;
    this.pop.el.style.minHeight = '';
  }

  private onPillKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (!this.pop.isOpen) this.pop.open(() => this.focusTarget());
      return;
    }
    if (e.key.length === 1 && e.key !== ' ' && !this.pop.isOpen) {
      e.preventDefault();
      e.stopPropagation();
      this.pop.open(() => this.focusTarget());
      if (!this.find.hidden) {
        this.input.value = e.key;
        this.onQuery(e.key);
      } else {
        this.typeAhead(e.key);
      }
    }
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target instanceof HTMLElement ? e.target : null;
    const onButton = !!target?.closest('button');
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 };
    if (!onButton && (e.key in moves || e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      const rows = this.visibleRows();
      if (!rows.length) return;
      const at = Math.max(0, rows.findIndex((n) => n.dataset.id === this.picked));
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, at + moves[e.key]));
      this.markPicked(rows[next].dataset.id ?? '', true);
      return;
    }
    if (e.key === 'Enter' && !onButton) {
      e.preventDefault();
      if (this.picked) this.choose(this.picked);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace' && !this.find.hidden && target !== this.input && this.input.value) {
      this.input.focus();
      return;
    }
    if (e.key.length === 1 && e.key !== ' ' && !onButton && target !== this.input) {
      if (!this.find.hidden) {
        this.input.focus();
        return;
      }
      e.preventDefault();
      this.typeAhead(e.key);
    }
  }

  private typeAhead(ch: string): void {
    const now = performance.now();
    this.typed = now - this.typedAt > BUFFER_MS ? ch.toLowerCase() : this.typed + ch.toLowerCase();
    this.typedAt = now;
    const rows = this.visibleRows();
    const hit = rows.find((n) => (this.rows.get(n.dataset.id ?? '')?.haystack ?? '').startsWith(this.typed));
    if (hit?.dataset.id) this.markPicked(hit.dataset.id, true);
  }
}
