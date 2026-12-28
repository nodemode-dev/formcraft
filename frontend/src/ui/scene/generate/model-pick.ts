import { hooks } from '../../../app';
import { priceSummary } from '../../../engine/labels';
import { models } from '../../../engine/models';
import type { Provider, WindowModel } from '../../../io/api';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t, tn } from '../../i18n';
import { icon } from '../../icons';
import { PickPop } from '../../prompt/pick-pop';
import { toast } from '../../toasts';
import { chooseModel, frameModels } from './frame-models';

const PROVIDER_NAME: Record<Provider, string> = { fal: 'fal', worldlabs: 'World Labs' };
const GROUP_FROM = 8;
const SEARCH_FROM = 6;

type Entry = { key: string; head: string; model?: undefined } | { key: string; model: WindowModel; head?: undefined };

let serial = 0;

export class ModelPick {
  readonly el: HTMLButtonElement;

  private readonly pop: PickPop;
  private readonly glyph: HTMLElement;
  private readonly label: HTMLElement;
  private readonly find: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly state: HTMLElement;
  private readonly stateText: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly count: HTMLElement;
  private readonly listId = `fc-gen-mp-${++serial}`;
  private wanted: string;
  private picked = '';
  private query = '';

  constructor(private readonly opts: { modelId: string; onChange(model: WindowModel): void; onAddKey?(model: WindowModel): void }) {
    this.wanted = opts.modelId;
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill fc-mp-pill fc-gen-model" type="button" aria-haspopup="listbox" aria-expanded="false" data-en-title="Model">` +
        `<span class="fc-mp-glyph">${icon('image', 14)}</span><span class="fc-mp-label"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>`,
    );
    this.glyph = q(this.el, '.fc-mp-glyph');
    this.label = q(this.el, '.fc-mp-label');
    this.pop = new PickPop({ anchor: this.el, label: 'Select model', className: 'fc-mp-pop', prefer: 'up', onOpen: () => this.onOpen() });
    this.pop.el.innerHTML =
      `<div class="fc-mp-find" hidden><span class="fc-mp-find-icon">${icon('search', 14)}</span>` +
      `<input class="fc-mp-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${this.listId}" spellcheck="false" autocomplete="off" data-en-ph="Search models"></div>` +
      `<div class="fc-mp-list" id="${this.listId}" role="listbox" tabindex="-1"></div>` +
      `<div class="fc-mp-state" hidden><span class="fc-mp-state-text"></span></div>` +
      `<div class="fc-mp-empty" hidden data-en="No model matches."></div>` +
      `<div class="fc-mp-foot"><span class="fc-mp-count"></span><span class="fc-gen-mp-note" data-en="Models that take a picture to work from"></span></div>`;
    this.find = q(this.pop.el, '.fc-mp-find');
    this.input = q(this.pop.el, '.fc-mp-input');
    this.list = q(this.pop.el, '.fc-mp-list');
    this.state = q(this.pop.el, '.fc-mp-state');
    this.stateText = q(this.pop.el, '.fc-mp-state-text');
    this.empty = q(this.pop.el, '.fc-mp-empty');
    this.count = q(this.pop.el, '.fc-mp-count');
    relabel(this.pop.el);

    this.el.addEventListener('click', () => this.pop.toggle(() => this.focusTarget()));
    this.el.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (!this.pop.isOpen) this.pop.open(() => this.focusTarget());
      }
    });
    this.input.addEventListener('input', () => {
      this.query = this.input.value.trim().toLowerCase();
      this.filter();
      this.mark(this.picked, true);
    });
    this.pop.el.addEventListener('keydown', (e) => this.onKey(e));
    this.list.addEventListener('click', (e) => this.onClick(e));
    this.list.addEventListener('pointermove', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-mp-row') : null;
      if (row?.dataset.id && row.dataset.id !== this.picked) this.mark(row.dataset.id, false);
    });
    models.on('change', () => this.refresh());
    onLanguage(() => {
      relabel(this.pop.el);
      this.refresh();
    });
    this.refresh();
    void models.load();
  }

  current(): WindowModel | null {
    return chooseModel(this.wanted);
  }

  set(id: string): void {
    this.wanted = id;
    this.refresh();
  }

  refresh(): void {
    const m = this.current();
    if (m && this.wanted && models.ready && !models.get(this.wanted)) {
      toast(t('The model you used here last is no longer offered. {model} is chosen instead.').replace('{model}', () => m.label), 'info', { key: 'gen-pick-gone' });
      this.wanted = m.id;
      queueMicrotask(() => this.opts.onChange(m));
    }
    let text: string;
    if (m) text = m.label;
    else if (models.failed) text = t('Models unavailable');
    else if (!models.ready) text = t('Loading models');
    else text = t('No model');
    setText(this.label, text);
    setTitle(this.el, m ? `${t('Model')}: ${m.label}` : t('Model'));
    setAttr(this.el, 'aria-label', m ? `${t('Model')}: ${m.label}` : t('Model'));
    setClass(this.el, 'is-muted', !m);
    setClass(this.el, 'has-warn', !!m && !m.available);
    setAttr(this.el, 'aria-busy', models.ready || models.failed ? null : 'true');
    this.render();
  }

  private entries(list: WindowModel[]): Entry[] {
    const grouped = list.length >= GROUP_FROM;
    const out: Entry[] = [];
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
    const current = list.filter((m) => m.tier !== 'older');
    const older = list.filter((m) => m.tier === 'older');
    push(current, grouped);
    if (older.length) {
      if (current.length) out.push({ key: 'o:older', head: 'Older models' });
      push(older, false);
    }
    return out;
  }

  private render(): void {
    const list = frameModels();
    patchList(this.list, this.entries(list), {
      key: (e) => e.key,
      create: (e) => (e.model ? this.makeRow(e.model) : this.makeHead(e.head ?? '')),
      update: (node, e) => {
        if (e.model) this.paintRow(node, e.model);
        else setText(node, t(e.head ?? ''));
      },
    });
    const text = models.failed ? t('The model list could not be loaded.') : !models.ready ? t('Loading models...') : list.length === 0 ? t('No image model takes a picture to work from.') : '';
    setText(this.stateText, text);
    setHidden(this.state, !text);
    setHidden(this.find, list.length < SEARCH_FROM);
    setText(this.count, list.length ? tn(list.length, '{n} model', '{n} models') : '');
    this.filter();
  }

  private makeHead(text: string): HTMLElement {
    const node = el('<div class="fc-mp-head" role="presentation"></div>');
    setText(node, t(text));
    return node;
  }

  private makeRow(m: WindowModel): HTMLElement {
    const node = el(
      `<div class="fc-mp-row" role="option" aria-selected="false" id="${this.listId}-${++serial}"><span class="fc-mp-tile">${icon('image', 16)}</span>` +
        `<span class="fc-mp-main"><span class="fc-mp-line"><span class="fc-mp-name"></span><span class="fc-mp-maker"></span><span class="fc-mp-price"></span>` +
        `<button class="fc-mp-add" type="button" hidden><span></span></button></span><span class="fc-mp-line"><span class="fc-mp-blurb"></span></span></span>` +
        `<span class="fc-mp-tick">${icon('check', 14)}</span></div>`,
    );
    node.dataset.id = m.id;
    this.paintRow(node, m);
    return node;
  }

  private paintRow(node: HTMLElement, m: WindowModel): void {
    setText(q(node, '.fc-mp-name'), m.label);
    setText(q(node, '.fc-mp-maker'), m.maker);
    setText(q(node, '.fc-mp-blurb'), m.blurb);
    const price = t(priceSummary(m.price));
    setText(q(node, '.fc-mp-price'), price);
    setAttr(node, 'title', `${m.label} (${m.maker})\n${m.blurb}\n${price}`);
    const off = !m.available;
    setClass(node, 'is-off', off);
    setHidden(q(node, '.fc-mp-price'), off);
    setHidden(q(node, '.fc-mp-add'), !off);
    if (off) setText(q(node, '.fc-mp-add span'), t('Add your {provider} key').replace('{provider}', PROVIDER_NAME[m.provider] ?? m.provider));
    const on = m.id === this.current()?.id;
    setClass(node, 'is-chosen', on);
    setAttr(node, 'aria-selected', String(on));
    node.dataset.hay = `${m.label} ${m.family} ${m.maker} ${m.blurb}`.toLowerCase();
  }

  private rows(): HTMLElement[] {
    return Array.from(this.list.querySelectorAll<HTMLElement>('.fc-mp-row')).filter((n) => !n.hidden);
  }

  private filter(): void {
    const tokens = this.query.split(/\s+/).filter(Boolean);
    let any = false;
    let head: HTMLElement | null = null;
    let headHas = false;
    const close = (): void => {
      if (head) setHidden(head, !headHas);
    };
    for (const n of Array.from(this.list.children) as HTMLElement[]) {
      if (n.classList.contains('fc-mp-head')) {
        close();
        head = n;
        headHas = false;
        continue;
      }
      const hay = n.dataset.hay ?? '';
      const hit = !tokens.length || tokens.every((tok) => hay.includes(tok));
      setHidden(n, !hit);
      if (hit) {
        any = true;
        headHas = true;
      }
    }
    close();
    setHidden(this.empty, any || !models.ready || frameModels().length === 0);
  }

  private mark(id: string, scroll: boolean): void {
    const rows = this.rows();
    const hit = rows.find((n) => n.dataset.id === id) ?? rows[0] ?? null;
    this.picked = hit?.dataset.id ?? '';
    for (const n of Array.from(this.list.querySelectorAll<HTMLElement>('.fc-mp-row'))) setClass(n, 'is-picked', n === hit);
    setAttr(this.find.hidden ? this.list : this.input, 'aria-activedescendant', hit?.id ?? null);
    if (hit && scroll) hit.scrollIntoView({ block: 'nearest' });
  }

  private focusTarget(): HTMLElement {
    return this.find.hidden ? this.list : this.input;
  }

  private onOpen(): void {
    this.query = '';
    if (this.input.value) this.input.value = '';
    this.render();
    this.mark(this.current()?.id ?? '', false);
    requestAnimationFrame(() => {
      if (this.pop.isOpen) this.list.querySelector<HTMLElement>('.fc-mp-row.is-picked')?.scrollIntoView({ block: 'nearest' });
    });
    if (!models.ready && !models.loading) void models.load();
  }

  private onClick(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const row = target?.closest<HTMLElement>('.fc-mp-row');
    if (!target || !row?.dataset.id) return;
    if (target.closest('.fc-mp-add')) {
      e.stopPropagation();
      this.pop.close();
      const m = models.get(row.dataset.id);
      if (m && this.opts.onAddKey) this.opts.onAddKey(m);
      else hooks.openPreferences?.('connections');
      return;
    }
    this.choose(row.dataset.id);
  }

  private choose(id: string): void {
    const m = models.get(id);
    if (!m) return;
    const changed = this.current()?.id !== m.id;
    this.pop.close(true);
    if (!changed) return;
    this.wanted = m.id;
    this.refresh();
    this.opts.onChange(m);
  }

  private onKey(e: KeyboardEvent): void {
    const onButton = e.target instanceof HTMLElement && !!e.target.closest('button');
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 };
    if (!onButton && (e.key in moves || e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      const rows = this.rows();
      if (!rows.length) return;
      const at = Math.max(0, rows.findIndex((n) => n.dataset.id === this.picked));
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, at + moves[e.key]));
      this.mark(rows[next].dataset.id ?? '', true);
      return;
    }
    if (e.key === 'Enter' && !onButton) {
      e.preventDefault();
      if (this.picked) this.choose(this.picked);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !onButton && e.target !== this.input && !this.find.hidden) this.input.focus();
  }
}
