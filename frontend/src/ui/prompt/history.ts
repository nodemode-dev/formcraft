import { recreate } from '../../engine/handoff';
import { mediaThumbUrl } from '../../io/api';
import { listPrompts, type PromptEntry } from '../../io/api-characters';
import type { CreatePageId } from '../../engine/prompt-store';
import { delayedIndicator, el, patchList, q, setAttr, setClass, setHidden, setHtml, setText, setTitle } from '../dom';
import { ago } from '../feed/model';
import { onLanguage, relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { PickPop } from './pick-pop';
import '../../styles/picker.css';
import '../../styles/characters.css';

const LIMIT = 20;
const TYPE_MS = 250;
const PAGE_ICON: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', object: 'cube', world: 'globe' };
const STATUS: Record<string, { word: string; tone: string }> = {
  succeeded: { word: 'Completed', tone: 'is-ok' },
  failed: { word: 'Failed', tone: 'is-bad' },
  timed_out: { word: 'Timed out', tone: 'is-bad' },
  cancelled: { word: 'Cancelled', tone: '' },
  queued: { word: 'Queued', tone: 'is-run' },
  running: { word: 'Running', tone: 'is-run' },
};

let serial = 0;

export class PromptHistory {
  readonly el: HTMLButtonElement;

  private readonly page: CreatePageId;
  private readonly pop: PickPop;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly state: HTMLElement;
  private readonly stateText: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly count: HTMLElement;
  private readonly listId = `fc-hx-list-${++serial}`;
  private items: PromptEntry[] = [];
  private loaded = false;
  private failed = false;
  private query = '';
  private shown = '';
  private active = 0;
  private seq = 0;
  private ctl: AbortController | null = null;
  private typing = 0;

  constructor(opts: { page: CreatePageId }) {
    this.page = opts.page;
    this.el = el<HTMLButtonElement>(`<button class="fc-pill fc-tb-btn fc-hx-btn" type="button" aria-haspopup="dialog" aria-expanded="false">${icon('history', 16)}</button>`);
    this.pop = new PickPop({
      anchor: this.el,
      label: 'Prompt history',
      className: 'fc-hx-pop',
      prefer: 'up',
      onOpen: () => this.onOpen(),
      onClose: () => this.onClose(),
    });
    this.pop.el.innerHTML =
      `<div class="fc-mp-find"><span class="fc-mp-find-icon">${icon('search', 14)}</span>` +
      `<input class="fc-mp-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${this.listId}" spellcheck="false" autocomplete="off" data-en-ph="Search past prompts"></div>` +
      `<div class="fc-hx-list" id="${this.listId}" role="listbox" tabindex="-1"></div>` +
      `<div class="fc-mp-state" hidden><span class="fc-mp-state-text"></span><button class="cv-btn fc-mp-retry" type="button" data-en="Try again"></button></div>` +
      `<div class="fc-mp-empty" hidden></div>` +
      `<div class="fc-hx-foot"><span class="fc-hx-count"></span></div>`;
    this.input = q<HTMLInputElement>(this.pop.el, '.fc-mp-input');
    this.list = q(this.pop.el, '.fc-hx-list');
    this.state = q(this.pop.el, '.fc-mp-state');
    this.stateText = q(this.pop.el, '.fc-mp-state-text');
    this.empty = q(this.pop.el, '.fc-mp-empty');
    this.count = q(this.pop.el, '.fc-hx-count');
    this.localise();

    this.el.addEventListener('click', () => this.pop.toggle(() => this.input));
    this.input.addEventListener('input', () => {
      window.clearTimeout(this.typing);
      this.typing = window.setTimeout(() => void this.fetch(this.input.value.trim()), TYPE_MS);
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    q(this.pop.el, '.fc-mp-retry').addEventListener('click', () => void this.fetch(this.query));
    this.list.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-hx-row') : null;
      const entry = row ? this.items.find((x) => x.jobId === row.dataset.key) : undefined;
      if (entry) this.choose(entry);
    });
    this.list.addEventListener('pointermove', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-hx-row') : null;
      const at = row ? this.items.findIndex((x) => x.jobId === row.dataset.key) : -1;
      if (at >= 0 && at !== this.active) this.mark(at, false);
    });
    onLanguage(() => {
      this.localise();
      this.paint();
    });
  }

  private localise(): void {
    relabel(this.pop.el);
    setTitle(this.el, t('Prompt history'));
    setAttr(this.el, 'aria-label', t('Prompt history'));
  }

  private onOpen(): void {
    this.input.value = '';
    this.query = '';
    this.active = 0;
    this.paint();
    void this.fetch('');
  }

  private onClose(): void {
    window.clearTimeout(this.typing);
    this.ctl?.abort();
    this.ctl = null;
    this.seq++;
  }

  private async fetch(query: string): Promise<void> {
    this.query = query;
    this.ctl?.abort();
    const ctl = new AbortController();
    this.ctl = ctl;
    const seq = ++this.seq;
    const off = delayedIndicator(
      () => setClass(this.list, 'is-wait', true),
      () => setClass(this.list, 'is-wait', false),
    );
    try {
      const res = await listPrompts({ q: query, page: this.page, limit: LIMIT }, { signal: ctl.signal });
      if (seq !== this.seq) return;
      this.items = res.items.slice(0, LIMIT);
      this.shown = query;
      this.failed = false;
      this.active = 0;
    } catch (err) {
      if (seq !== this.seq || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.failed = true;
      if (query !== this.shown) this.items = [];
    } finally {
      off();
    }
    this.loaded = true;
    this.paint();
  }

  private paint(): void {
    const dead = this.failed && this.items.length === 0;
    patchList(this.list, this.items, {
      key: (x) => x.jobId,
      create: (x) => this.makeRow(x),
      update: (node, x) => this.paintRow(node, x),
    });
    const none = this.loaded && !this.failed && this.items.length === 0;
    setHidden(this.list, dead || none);
    setHidden(this.state, !dead);
    if (dead) setText(this.stateText, t('The prompt history could not be loaded.'));
    setHidden(this.empty, !none);
    if (none) setText(this.empty, t(this.query ? 'No past prompt matches.' : 'No past prompts yet.'));
    const total = this.items.length ? tn(this.items.length, '{n} prompt', '{n} prompts') : '';
    setText(this.count, this.failed && this.items.length ? t('Could not refresh. Showing earlier results.') : this.loaded ? total : '');
    this.mark(Math.min(this.active, Math.max(0, this.items.length - 1)), false);
  }

  private makeRow(x: PromptEntry): HTMLElement {
    const node = el(
      `<div class="fc-hx-row" role="option"><span class="fc-hx-th"><span class="fc-hx-ico"></span><img alt="" draggable="false" hidden></span>` +
        `<span class="fc-hx-main"><span class="fc-hx-text"></span><span class="fc-hx-meta"><span class="fc-hx-model"></span><span class="fc-hx-when"></span><span class="fc-hx-status"></span></span></span></div>`,
    );
    const img = q<HTMLImageElement>(node, 'img');
    img.addEventListener('error', () => {
      setHidden(img, true);
      img.removeAttribute('src');
    });
    this.paintRow(node, x);
    return node;
  }

  private paintRow(node: HTMLElement, x: PromptEntry): void {
    const glyph = PAGE_ICON[x.page] ?? 'image';
    setHtml(q(node, '.fc-hx-ico'), icon(glyph, 16), glyph);
    const img = q<HTMLImageElement>(node, 'img');
    const first = x.results[0] ?? '';
    const src = first ? mediaThumbUrl(first, 128) : '';
    if (src && img.dataset.src !== src) {
      img.dataset.src = src;
      img.setAttribute('src', src);
      setHidden(img, false);
    } else if (!src && img.dataset.src) {
      img.dataset.src = '';
      img.removeAttribute('src');
      setHidden(img, true);
    }
    setText(q(node, '.fc-hx-text'), x.prompt);
    setAttr(q(node, '.fc-hx-text'), 'title', x.prompt);
    setText(q(node, '.fc-hx-model'), x.label || x.model);
    const at = Date.parse(x.createdAt);
    const when = q(node, '.fc-hx-when');
    setText(when, Number.isFinite(at) ? ago(at) : '');
    setAttr(when, 'title', Number.isFinite(at) ? new Date(at).toLocaleString() : null);
    const status = STATUS[x.status] ?? { word: x.status, tone: '' };
    const badge = q(node, '.fc-hx-status');
    setText(badge, t(status.word));
    badge.className = `fc-hx-status${status.tone ? ` ${status.tone}` : ''}`;
  }

  private mark(at: number, scroll: boolean): void {
    this.active = at;
    const rows = Array.from(this.list.children) as HTMLElement[];
    rows.forEach((row, i) => {
      const on = i === at;
      setClass(row, 'is-active', on);
      setAttr(row, 'aria-selected', on ? 'true' : 'false');
      if (on && scroll) row.scrollIntoView({ block: 'nearest' });
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!this.items.length) return;
      e.preventDefault();
      const n = this.items.length;
      this.mark((this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true);
    } else if (e.key === 'Enter') {
      const entry = this.items[this.active];
      if (!entry) return;
      e.preventDefault();
      this.choose(entry);
    }
  }

  private choose(x: PromptEntry): void {
    this.pop.close(true);
    const done = recreate({ page: this.page, prompt: x.prompt, model: x.model, options: x.options, media: x.media }, this.page);
    if (!done.modelFound) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'create-model-gone' });
  }
}
