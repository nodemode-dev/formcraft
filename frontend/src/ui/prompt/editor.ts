import { el, escapeHtml, patchList, setAttr, setClass } from '../dom';
import { icon } from '../icons';
import { t } from '../i18n';
import { onAndroid } from '../android';
import { onWindowResize } from '../typing';
import '../../styles/prompt.css';

export type MentionKind = 'image' | 'video' | 'audio' | 'character';
export interface Mention { label: string; kind: MentionKind; thumb?: string }

export interface EditorHooks {
  placeholder: string;
  label: string;
  onInput(text: string): void;
  enter(e: KeyboardEvent): boolean;
  onPreview?(m: Mention): void;
  onError(err: unknown): void;
}

interface Entry { m: Mention; tone: number }
interface Hit extends Entry { length: number }
interface Context { node: Text; start: number; end: number; query: string }

const ZW = String.fromCharCode(0x200b);
const NBSP = String.fromCharCode(0xa0);
const WORD = /[A-Za-z0-9_]/;
const CONFIRM = /^[\s.,;:!?)\]}'"]$/;
const TONES: Record<MentionKind, number> = { image: 5, video: 3, audio: 2, character: 3 };
const KIND_WORD: Record<MentionKind, string> = { image: 'Image', video: 'Video', audio: 'Audio', character: 'Character' };
const pictured = (m: Mention | null | undefined): m is Mention & { thumb: string } => !!m && (m.kind === 'image' || m.kind === 'character') && !!m.thumb;
const chipped = (kind: MentionKind): boolean => kind === 'image' || kind === 'character';
const MAX_QUERY = 40;

class MentionIndex {
  list: Mention[] = [];
  private map = new Map<string, Entry>();
  private longest: Entry[] = [];

  set(items: readonly Mention[]): void {
    this.list = items.map((m) => ({ ...m }));
    this.map.clear();
    const seen: Record<MentionKind, number> = { image: 0, video: 0, audio: 0, character: 0 };
    for (const m of this.list) {
      const key = m.label.toLowerCase();
      if (!m.label || this.map.has(key)) continue;
      const order = seen[m.kind]++;
      const digits = /(\d+)\s*$/.exec(m.label);
      const n = digits ? Number(digits[1]) - 1 : order;
      const count = TONES[m.kind];
      this.map.set(key, { m, tone: (((n % count) + count) % count) + 1 });
    }
    this.longest = Array.from(this.map.values()).sort((a, b) => b.m.label.length - a.m.label.length);
  }

  get size(): number {
    return this.map.size;
  }

  get(label: string): Entry | undefined {
    return this.map.get(label.toLowerCase());
  }

  at(text: string, i: number): Hit | null {
    if (text[i] !== '@' || (i > 0 && WORD.test(text[i - 1]))) return null;
    const lower = text.slice(i + 1, i + 1 + MAX_QUERY + 8).toLowerCase();
    for (const e of this.longest) {
      const label = e.m.label.toLowerCase();
      if (!lower.startsWith(label)) continue;
      const next = text[i + 1 + label.length];
      if (next !== undefined && WORD.test(next)) continue;
      return { ...e, length: label.length + 1 };
    }
    return null;
  }

  filter(query: string): Mention[] {
    const q = query.toLowerCase();
    const all = Array.from(this.map.values()).map((e) => e.m);
    if (!q) return all;
    return [...all.filter((m) => m.label.toLowerCase().startsWith(q)), ...all.filter((m) => !m.label.toLowerCase().startsWith(q) && m.label.toLowerCase().includes(q))];
  }
}

export function mentioned(text: string, items: readonly Mention[]): Mention[] {
  const index = new MentionIndex();
  index.set(items);
  const out: Mention[] = [];
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    const hit = index.at(text, i);
    if (hit && !out.some((m) => m.label.toLowerCase() === hit.m.label.toLowerCase())) out.push(hit.m);
  }
  return out;
}

function chipHtml(m: Mention, tone: number): string {
  const label = escapeHtml(m.label);
  const thumb =
    !chipped(m.kind) ? '' : m.thumb ? `<img class="fc-mn-th" alt="" draggable="false" src="${escapeHtml(m.thumb)}">` : '<span class="fc-mn-th fc-mn-none"></span>';
  const text = chipped(m.kind) ? label : `@${label}`;
  return (
    `<span class="fc-mn fc-mn-${m.kind} fc-t${tone}" contenteditable="false" data-label="${label}" data-kind="${m.kind}" title="${escapeHtml(t('Click for options'))}">` +
    `${thumb}<span class="fc-mn-x">${text}</span></span>`
  );
}

function patchChip(chip: HTMLElement, m: Mention, tone: number): void {
  const cls = `fc-mn fc-mn-${m.kind} fc-t${tone}`;
  if (chip.className !== cls) chip.className = cls;
  setAttr(chip, 'data-label', m.label);
  setAttr(chip, 'data-kind', m.kind);
  const text = chipped(m.kind) ? m.label : `@${m.label}`;
  const x = chip.querySelector('.fc-mn-x');
  if (x && x.textContent !== text) x.textContent = text;
  const img = chip.querySelector('img');
  if (img && m.thumb && img.getAttribute('src') !== m.thumb) img.setAttribute('src', m.thumb);
}

function raw(root: Node): string {
  let out = '';
  let pending = false;
  const walk = (node: Node): void => {
    for (const c of Array.from(node.childNodes)) {
      if (c.nodeType === 3) {
        if (pending && out && !out.endsWith('\n')) out += '\n';
        pending = false;
        out += (c as Text).data;
      } else if (c.nodeType === 1) {
        const e = c as HTMLElement;
        if (e.classList.contains('fc-mn')) {
          if (pending && out && !out.endsWith('\n')) out += '\n';
          pending = false;
          out += `@${e.dataset.label ?? ''}`;
        } else if (e.tagName === 'BR') {
          out += '\n';
        } else if (/^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(e.tagName)) {
          if (out && !out.endsWith('\n')) out += '\n';
          walk(e);
          pending = true;
        } else {
          walk(e);
        }
      }
    }
  };
  walk(root);
  return out.split(ZW).join('').split(NBSP).join(' ');
}

function plain(text: string): string {
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

function place(pop: HTMLElement, anchor: DOMRect): void {
  const vv = window.visualViewport;
  const vw = vv?.width ?? window.innerWidth;
  const vh = vv?.height ?? window.innerHeight;
  const ox = vv?.offsetLeft ?? 0;
  const oy = vv?.offsetTop ?? 0;
  const pad = 8;
  const above = anchor.top - oy - pad;
  const below = oy + vh - anchor.bottom - pad;
  pop.style.maxHeight = `${Math.max(120, Math.min(288, Math.max(above, below)))}px`;
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const up = h <= above || above >= below;
  const top = up ? anchor.top - h - 4 : anchor.bottom + 4;
  const left = Math.min(Math.max(anchor.left, ox + pad), Math.max(ox + pad, ox + vw - w - pad));
  const clampedTop = Math.min(Math.max(top, oy + pad), Math.max(oy + pad, oy + vh - h - pad));
  const a = `${Math.round(left)}px`;
  const b = `${Math.round(clampedTop)}px`;
  if (pop.style.left !== a) pop.style.left = a;
  if (pop.style.top !== b) pop.style.top = b;
}

function overlayRoot(): HTMLElement {
  return document.getElementById('overlay-root') ?? document.body;
}

class MentionMenu {
  readonly el = el('<div class="cv-dd-pop fc-mnm" role="listbox" hidden></div>');
  owner: MentionEditor | null = null;
  private items: Mention[] = [];
  private tones = new Map<string, number>();
  private active = 0;
  private anchor: DOMRect | null = null;

  constructor() {
    this.el.addEventListener('pointerdown', (e) => e.preventDefault());
    this.el.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      const row = (e.target as Element).closest<HTMLElement>('.fc-mnm-row');
      if (!row) return;
      const at = Number(row.dataset.at);
      const owner = this.owner;
      if (owner && this.items[at]) owner.pick(this.items[at]);
    });
    this.el.addEventListener('pointermove', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('.fc-mnm-row');
      if (row) this.mark(Number(row.dataset.at));
    });
    window.addEventListener('resize', () => this.reposition());
    window.addEventListener('scroll', () => this.reposition(), true);
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  show(owner: MentionEditor, items: Mention[], tones: Map<string, number>, anchor: DOMRect): void {
    if (!this.el.isConnected) overlayRoot().appendChild(this.el);
    this.owner = owner;
    const same = items.length === this.items.length && items.every((m, i) => m.label === this.items[i].label);
    this.items = items;
    this.tones = tones;
    this.anchor = anchor;
    if (!same || !this.isOpen) this.active = 0;
    this.paint();
    this.el.hidden = false;
    this.reposition();
  }

  close(owner?: MentionEditor): void {
    if (owner && this.owner !== owner) return;
    if (!this.el.hidden) this.el.hidden = true;
    this.owner = null;
  }

  move(delta: number): void {
    if (!this.items.length) return;
    this.mark((this.active + delta + this.items.length) % this.items.length);
  }

  current(): Mention | null {
    return this.items[this.active] ?? null;
  }

  private mark(at: number): void {
    this.active = at;
    for (const row of Array.from(this.el.children) as HTMLElement[]) {
      const on = Number(row.dataset.at) === at;
      setClass(row, 'is-active', on);
      setAttr(row, 'aria-selected', on ? 'true' : 'false');
      if (on) row.scrollIntoView({ block: 'nearest' });
    }
  }

  private paint(): void {
    patchList(this.el, this.items, {
      key: (m) => m.label,
      create: () => el(`<div class="fc-mnm-row" role="option"><span class="fc-mnm-th"></span><span class="fc-mnm-label"></span><span class="fc-mnm-kind"></span></div>`),
      update: (row, m) => {
        const at = this.items.indexOf(m);
        row.dataset.at = String(at);
        row.className = `fc-mnm-row fc-t${this.tones.get(m.label.toLowerCase()) ?? 1}${at === this.active ? ' is-active' : ''}`;
        row.dataset.kind = m.kind;
        setAttr(row, 'aria-selected', at === this.active ? 'true' : 'false');
        const th = row.children[0] as HTMLElement;
        const want = pictured(m) ? m.thumb : '';
        if (th.dataset.src !== want) {
          th.dataset.src = want;
          th.replaceChildren();
          if (want) {
            const img = document.createElement('img');
            img.alt = '';
            img.draggable = false;
            img.src = want;
            th.appendChild(img);
          }
        }
        setClass(th, 'is-dot', !want);
        const label = row.children[1] as HTMLElement;
        if (label.textContent !== m.label) label.textContent = m.label;
        const kind = row.children[2] as HTMLElement;
        const word = t(KIND_WORD[m.kind]);
        if (kind.textContent !== word) kind.textContent = word;
      },
    });
    this.mark(this.active);
  }

  private reposition(): void {
    if (!this.isOpen || !this.anchor) return;
    const fresh = this.owner?.anchorRect();
    if (fresh) this.anchor = fresh;
    place(this.el, this.anchor);
  }
}

class ChipMenu {
  readonly el = el(
    `<div class="cv-dd-pop fc-cmenu" role="menu" hidden>` +
      `<div class="fc-cm-main"><div class="fc-cm-head"><span class="fc-cm-th"></span><span class="fc-cm-name"></span></div>` +
      `<button class="fc-cm-row" type="button" data-act="replace" data-en="Replace">${t('Replace')}</button>` +
      `<button class="fc-cm-row" type="button" data-act="preview" data-en="Preview">${t('Preview')}</button>` +
      `<button class="fc-cm-row is-danger" type="button" data-act="remove" data-en="Remove">${t('Remove')}</button></div>` +
      `<div class="fc-cm-alt" hidden><button class="fc-cm-back" type="button">${icon('chevronLeft', 14)}<span data-en="Back">${t('Back')}</span></button><div class="fc-cm-list"></div></div></div>`,
  );
  private owner: MentionEditor | null = null;
  private chip: HTMLElement | null = null;
  private alts: Mention[] = [];
  private readonly main: HTMLElement;
  private readonly alt: HTMLElement;
  private readonly list: HTMLElement;
  private preview: ((m: Mention) => void) | undefined;

  constructor() {
    this.main = this.el.querySelector('.fc-cm-main') as HTMLElement;
    this.alt = this.el.querySelector('.fc-cm-alt') as HTMLElement;
    this.list = this.el.querySelector('.fc-cm-list') as HTMLElement;
    this.el.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element).closest('button')) e.preventDefault();
    });
    this.el.addEventListener('click', (e) => {
      const target = e.target as Element;
      const owner = this.owner;
      const chip = this.chip;
      if (!owner || !chip) return;
      if (target.closest('.fc-cm-back')) {
        this.view('main');
        return;
      }
      const row = target.closest<HTMLElement>('.fc-cm-item');
      if (row) {
        const m = this.alts[Number(row.dataset.at)];
        this.close();
        if (m) owner.replaceChip(chip, m);
        return;
      }
      const act = target.closest<HTMLElement>('.fc-cm-row')?.dataset.act;
      if (act === 'replace') this.view('alt');
      else if (act === 'preview') {
        const label = chip.dataset.label ?? '';
        const m = owner.mentionOf(label);
        this.close();
        if (m) this.preview?.(m);
      } else if (act === 'remove') {
        this.close();
        owner.removeChip(chip);
      }
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.isOpen || this.el.contains(e.target as Node)) return;
        this.close(false);
      },
      true,
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (!this.isOpen || e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        this.close();
      },
      true,
    );
    const again = (): void => {
      if (this.isOpen && this.chip) place(this.el, this.chip.getBoundingClientRect());
    };
    onWindowResize(() => this.close(false), again);
    window.addEventListener('scroll', (e) => {
      if (!this.isOpen || this.el.contains(e.target as Node)) return;
      if (onAndroid()) again();
      else this.close(false);
    }, true);
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(owner: MentionEditor, chip: HTMLElement, onPreview?: (m: Mention) => void): void {
    if (!this.el.isConnected) overlayRoot().appendChild(this.el);
    this.owner = owner;
    this.chip = chip;
    this.preview = onPreview;
    const m = owner.mentionOf(chip.dataset.label ?? '');
    const name = this.el.querySelector('.fc-cm-name') as HTMLElement;
    const th = this.el.querySelector('.fc-cm-th') as HTMLElement;
    name.textContent = chip.dataset.label ?? '';
    th.replaceChildren();
    if (pictured(m)) {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.src = m.thumb;
      th.appendChild(img);
    }
    setClass(th, 'is-dot', !pictured(m));
    this.alts = owner.mentionList().filter((x) => x.kind === (m?.kind ?? 'image') && x.label.toLowerCase() !== (chip.dataset.label ?? '').toLowerCase());
    (this.main.querySelector('[data-act="replace"]') as HTMLButtonElement).disabled = this.alts.length === 0;
    (this.main.querySelector('[data-act="preview"]') as HTMLElement).hidden = !onPreview || !m;
    this.list.replaceChildren(
      ...this.alts.map((a, i) => {
        const row = el<HTMLButtonElement>(`<button class="fc-cm-item" type="button"><span class="fc-cm-th"></span><span class="fc-cm-name"></span></button>`);
        row.dataset.at = String(i);
        (row.querySelector('.fc-cm-name') as HTMLElement).textContent = a.label;
        const rth = row.querySelector('.fc-cm-th') as HTMLElement;
        if (pictured(a)) {
          const img = document.createElement('img');
          img.alt = '';
          img.draggable = false;
          img.src = a.thumb;
          rth.appendChild(img);
        } else {
          rth.classList.add('is-dot');
        }
        return row;
      }),
    );
    this.el.hidden = false;
    this.view('main');
  }

  close(refocus = true): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    const owner = this.owner;
    this.owner = null;
    this.chip = null;
    if (refocus) owner?.focus(false);
  }

  closeFor(owner: MentionEditor): void {
    if (this.owner === owner) this.close(false);
  }

  private view(which: 'main' | 'alt'): void {
    this.main.hidden = which !== 'main';
    this.alt.hidden = which !== 'alt';
    if (this.chip) place(this.el, this.chip.getBoundingClientRect());
    const first = (which === 'alt' ? this.list.querySelector('button') : this.main.querySelector('.fc-cm-row:not(:disabled):not([hidden])')) as HTMLElement | null;
    first?.focus();
  }
}

let mentionMenu: MentionMenu | null = null;
let chipMenu: ChipMenu | null = null;
const menu = (): MentionMenu => (mentionMenu ??= new MentionMenu());
const chips = (): ChipMenu => (chipMenu ??= new ChipMenu());

export class MentionEditor {
  readonly root: HTMLElement;
  readonly el: HTMLElement;

  private readonly hooks: EditorHooks;
  private readonly ph: HTMLElement;
  private readonly index = new MentionIndex();
  private composing = false;
  private editing = false;
  private last = '';
  private readonly cleanups: Array<() => void> = [];

  constructor(hooks: EditorHooks) {
    this.hooks = hooks;
    this.root = el(`<div class="fc-ed-root is-empty"><div class="fc-ed-ph" aria-hidden="true"></div><div class="fc-ed" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true" autocapitalize="sentences"></div></div>`);
    this.ph = this.root.firstElementChild as HTMLElement;
    this.el = this.root.lastElementChild as HTMLElement;
    this.setPlaceholder(hooks.placeholder, hooks.label);
    this.wire();
  }

  get text(): string {
    return plain(raw(this.el));
  }

  get focused(): boolean {
    return document.activeElement === this.el;
  }

  setPlaceholder(text: string, label: string): void {
    const ph = t(text);
    if (this.ph.textContent !== ph) this.ph.textContent = ph;
    setAttr(this.el, 'aria-label', t(label));
  }

  setText(text: string): void {
    if (text === this.text) return;
    this.render(text);
    this.last = this.text;
    this.flag();
    if (this.focused) this.caretTo(this.last.length);
  }

  setMentions(items: readonly Mention[]): void {
    this.index.set(items);
    menu().close(this);
    chips().closeFor(this);
    for (const chip of Array.from(this.el.querySelectorAll<HTMLElement>('.fc-mn'))) {
      const hit = this.index.get(chip.dataset.label ?? '');
      if (hit) patchChip(chip, hit.m, hit.tone);
      else chip.replaceWith(document.createTextNode(`@${chip.dataset.label ?? ''}`));
    }
    this.convertAll();
    this.el.normalize();
    this.publish();
  }

  focus(atEnd = true): void {
    this.el.focus({ preventScroll: true });
    if (atEnd) this.caretTo(this.text.length);
  }

  insertPlain(input: string): void {
    const text = input.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
    if (!text) return;
    if (!this.focused) this.el.focus({ preventScroll: true });
    this.edit(() => {
      text.split('\n').forEach((line, i) => {
        if (i > 0) this.newline();
        if (line) this.exec('insertText', line);
      });
    });
    this.afterEdit();
  }

  pick(m: Mention): void {
    const ctx = this.context();
    const hit = this.index.get(m.label);
    menu().close(this);
    if (!ctx || !hit) return;
    const next = ctx.node.data[ctx.end];
    this.edit(() => this.chipOver(ctx.node, ctx.start, ctx.end, hit, next !== undefined && /\s/.test(next) ? '' : ' '));
    this.afterEdit();
  }

  replaceChip(chip: HTMLElement, m: Mention): void {
    const hit = this.index.get(m.label);
    if (!hit || !this.el.contains(chip)) return;
    this.el.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNode(chip);
    this.select(r);
    const to = this.indexAt(r.startContainer, r.startOffset) + 1 + hit.m.label.length;
    this.edit(() => {
      this.exec('insertHTML', chipHtml(hit.m, hit.tone));
      this.caretTo(to);
    });
    this.afterEdit();
  }

  removeChip(chip: HTMLElement): void {
    if (!this.el.contains(chip)) return;
    this.el.focus({ preventScroll: true });
    const r = document.createRange();
    r.setStartBefore(chip);
    const next = chip.nextSibling;
    if (next && next.nodeType === 3 && /^ /.test((next as Text).data)) r.setEnd(next, 1);
    else r.setEndAfter(chip);
    this.select(r);
    this.edit(() => this.exec('delete'));
    this.afterEdit();
  }

  mentionOf(label: string): Mention | null {
    return this.index.get(label)?.m ?? null;
  }

  mentionList(): Mention[] {
    return this.index.list;
  }

  anchorRect(): DOMRect | null {
    const ctx = this.context();
    if (ctx) {
      const r = document.createRange();
      r.setStart(ctx.node, ctx.start);
      r.setEnd(ctx.node, ctx.start + 1);
      const b = r.getBoundingClientRect();
      if (b.height) return b;
    }
    return null;
  }

  destroy(): void {
    menu().close(this);
    chips().closeFor(this);
    for (const fn of this.cleanups.splice(0)) fn();
  }

  private edit(fn: () => void): void {
    const was = this.editing;
    this.editing = true;
    try {
      fn();
    } finally {
      this.editing = was;
    }
  }

  private guard<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
    return (...a: A) => {
      try {
        fn(...a);
      } catch (err) {
        this.hooks.onError(err);
      }
    };
  }

  private listen<K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void): void {
    this.el.addEventListener(type, this.guard(fn as (e: Event) => void) as EventListener);
  }

  private wire(): void {
    this.listen('keydown', (e) => this.onKey(e));
    this.listen('beforeinput', (e) => this.onBefore(e));
    this.listen('input', (e) => {
      if (this.editing) return;
      if (this.composing || e.isComposing) {
        this.publish();
        return;
      }
      this.afterEdit(e);
    });
    this.listen('compositionstart', () => {
      this.composing = true;
      menu().close(this);
    });
    this.listen('compositionend', () => {
      this.composing = false;
      this.afterEdit();
    });
    this.listen('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text) this.insertPlain(text);
    });
    this.listen('copy', (e) => this.onCopy(e, false));
    this.listen('cut', (e) => this.onCopy(e, true));
    this.listen('dragstart', (e) => e.preventDefault());
    this.listen('drop', (e) => {
      const dt = e.dataTransfer;
      if (!dt || Array.from(dt.types).includes('Files')) return;
      e.preventDefault();
      const text = dt.getData('text/plain');
      if (!text) return;
      const spot = document.caretRangeFromPoint?.(e.clientX, e.clientY);
      this.el.focus({ preventScroll: true });
      if (spot && this.el.contains(spot.startContainer)) this.select(spot);
      this.insertPlain(text);
    });
    this.listen('click', (e) => {
      const chip = (e.target as Element).closest<HTMLElement>('.fc-mn');
      if (!chip || !this.el.contains(chip) || this.composing) return;
      menu().close(this);
      chips().open(this, chip, this.hooks.onPreview);
    });
    this.listen('blur', () => {
      menu().close(this);
      if (this.composing) return;
      this.convertAll();
      this.el.normalize();
      this.publish();
    });
    const selection = this.guard(() => {
      if (!this.focused || !menu().isOpen || menu().owner !== this) return;
      this.evalMenu();
    });
    document.addEventListener('selectionchange', selection);
    this.cleanups.push(() => document.removeEventListener('selectionchange', selection));
  }

  private onKey(e: KeyboardEvent): void {
    const m = menu();
    if (m.isOpen && m.owner === this && !this.composing && !e.isComposing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        m.move(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const pick = m.current();
        if (pick) {
          e.preventDefault();
          e.stopPropagation();
          this.pick(pick);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        m.close(this);
        return;
      }
    }
    if (e.key !== 'Enter' || e.isComposing || this.composing || e.keyCode === 229) return;
    e.preventDefault();
    this.edit(() => this.confirmBeforeCaret(''));
    if (this.hooks.enter(e)) {
      this.publish();
      return;
    }
    this.edit(() => this.newline());
    this.afterEdit();
  }

  private onBefore(e: InputEvent): void {
    const type = e.inputType;
    if (/^format/.test(type) || type === 'insertOrderedList' || type === 'insertUnorderedList' || type === 'insertHorizontalRule' || type === 'insertLink') {
      e.preventDefault();
      return;
    }
    if (type === 'insertFromPaste' || type === 'insertFromPasteAsQuotation' || type === 'insertFromDrop' || type === 'insertFromYank') {
      e.preventDefault();
      const text = e.dataTransfer?.getData('text/plain') ?? '';
      if (text) this.insertPlain(text);
      return;
    }
    if (type === 'insertParagraph' && !this.editing && !this.composing) {
      e.preventDefault();
      this.edit(() => this.newline());
      this.afterEdit();
    }
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !this.el.contains(sel.anchorNode)) return;
    const text = raw(sel.getRangeAt(0).cloneContents());
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
    if (cut) {
      this.edit(() => this.exec('delete'));
      this.afterEdit();
    }
  }

  private exec(cmd: string, value?: string): boolean {
    const ok = document.execCommand(cmd, false, value);
    if (!ok && cmd === 'insertText' && value !== undefined) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return false;
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const node = document.createTextNode(value);
      r.insertNode(node);
      r.setStartAfter(node);
      r.collapse(true);
      this.select(r);
      return true;
    }
    return ok;
  }

  private newline(): void {
    if (!this.exec('insertLineBreak')) this.exec('insertText', '\n');
  }

  private select(r: Range): void {
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(r);
  }

  private afterEdit(e?: { inputType?: string; data?: string | null }): void {
    if (this.editing) return;
    this.edit(() => {
      this.tidy();
      if (e && e.inputType === 'insertText' && e.data && CONFIRM.test(e.data)) this.confirmBeforeCaret(e.data);
    });
    this.publish();
    this.evalMenu();
  }

  private publish(): void {
    const text = this.text;
    this.flag();
    if (text === this.last) return;
    this.last = text;
    this.hooks.onInput(text);
  }

  private flag(): void {
    setClass(this.root, 'is-empty', raw(this.el) === '');
  }

  private tidy(): void {
    const foreign = this.el.querySelector(':scope > :not(.fc-mn):not(br)') ?? this.el.querySelector('.fc-mn *:not(.fc-mn-th):not(.fc-mn-x)');
    const stray = this.el.querySelector('br') && !this.el.textContent;
    if (!foreign && !stray) return;
    const at = this.caretIndex();
    this.render(plain(raw(this.el)));
    if (at !== null && this.focused) this.caretTo(at);
  }

  private render(text: string): void {
    const frag = document.createDocumentFragment();
    let from = 0;
    for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
      const hit = this.index.at(text, i);
      if (!hit) continue;
      if (i > from) frag.appendChild(document.createTextNode(text.slice(from, i)));
      else if (i === 0) frag.appendChild(document.createTextNode(ZW));
      frag.appendChild(el(chipHtml(hit.m, hit.tone)));
      from = i + hit.length;
      i = from - 1;
    }
    const rest = text.slice(from);
    if (rest) frag.appendChild(document.createTextNode(rest.endsWith('\n') ? `${rest}\n` : rest));
    else if (from > 0) frag.appendChild(document.createTextNode(ZW));
    this.el.replaceChildren(frag);
  }

  private convertAll(): void {
    if (!this.index.size && !this.el.querySelector('.fc-mn')) return;
    const sel = window.getSelection();
    const active = this.focused && sel && sel.isCollapsed ? sel.anchorNode : null;
    const walker = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      if (node === active || node.parentElement?.closest('.fc-mn') || !node.data.includes('@')) continue;
      const data = node.data;
      const parts: Node[] = [];
      let from = 0;
      for (let i = data.indexOf('@'); i >= 0; i = data.indexOf('@', i + 1)) {
        const hit = this.index.at(data, i);
        if (!hit) continue;
        if (i > from) parts.push(document.createTextNode(data.slice(from, i)));
        parts.push(el(chipHtml(hit.m, hit.tone)));
        from = i + hit.length;
        i = from - 1;
      }
      if (!parts.length) continue;
      if (from < data.length) parts.push(document.createTextNode(data.slice(from)));
      else parts.push(document.createTextNode(ZW));
      if (!node.previousSibling && !(parts[0] instanceof Text)) parts.unshift(document.createTextNode(ZW));
      node.replaceWith(...parts);
    }
  }

  private confirmBeforeCaret(typed: string): void {
    if (!this.index.size) return;
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.anchorNode?.nodeType !== 3 || !this.el.contains(sel.anchorNode)) return;
    const node = sel.anchorNode as Text;
    if (node.parentElement?.closest('.fc-mn')) return;
    const end = sel.anchorOffset - typed.length;
    if (end <= 0 || node.data.slice(end, end + typed.length) !== typed) return;
    const m = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]+)$/.exec(node.data.slice(0, end));
    if (!m) return;
    const hit = this.index.get(m[2]);
    if (!hit) return;
    const start = end - m[2].length - 1;
    this.chipOver(node, start, end + typed.length, hit, typed);
  }

  private chipOver(node: Text, start: number, end: number, hit: Entry, trailing: string): void {
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    this.select(r);
    const to = this.indexAt(node, start) + 1 + hit.m.label.length + trailing.length;
    this.exec('insertHTML', `${chipHtml(hit.m, hit.tone)}${escapeHtml(trailing)}`);
    this.caretTo(to);
  }

  private context(): Context | null {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.anchorNode?.nodeType !== 3 || !this.el.contains(sel.anchorNode)) return null;
    const node = sel.anchorNode as Text;
    if (node.parentElement?.closest('.fc-mn')) return null;
    const end = sel.anchorOffset;
    const before = node.data.slice(0, end);
    const start = before.lastIndexOf('@');
    if (start < 0) return null;
    const query = before.slice(start + 1);
    if (query.length > MAX_QUERY || /[\n@]/.test(query) || /^\s/.test(query)) return null;
    if (start > 0 && WORD.test(before[start - 1])) return null;
    return { node, start, end, query };
  }

  private evalMenu(): void {
    const m = menu();
    if (this.composing || !this.focused || !this.index.size) {
      m.close(this);
      return;
    }
    const ctx = this.context();
    const items = ctx ? this.index.filter(ctx.query) : [];
    const anchor = ctx ? this.anchorRect() : null;
    if (!ctx || !items.length || !anchor) {
      m.close(this);
      return;
    }
    const tones = new Map<string, number>();
    for (const it of items) tones.set(it.label.toLowerCase(), this.index.get(it.label)?.tone ?? 1);
    m.show(this, items, tones, anchor);
  }

  private caretIndex(): number | null {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.focusNode || !this.el.contains(sel.focusNode)) return null;
    return this.indexAt(sel.focusNode, sel.focusOffset);
  }

  private indexAt(node: Node, offset: number): number {
    const r = document.createRange();
    r.selectNodeContents(this.el);
    r.setEnd(node, offset);
    return raw(r.cloneContents()).length;
  }

  private caretTo(index: number): void {
    let acc = 0;
    const kids = Array.from(this.el.childNodes);
    let spot: { node: Node; offset: number } | null = null;
    for (let k = 0; k < kids.length && !spot; k++) {
      const c = kids[k];
      if (c.nodeType === 3) {
        const d = (c as Text).data;
        for (let i = 0; i < d.length; i++) {
          if (d[i] === ZW) continue;
          if (acc === index) {
            spot = { node: c, offset: i };
            break;
          }
          acc++;
        }
      } else if (c instanceof HTMLElement && c.classList.contains('fc-mn')) {
        const len = 1 + (c.dataset.label ?? '').length;
        if (acc === index) spot = { node: this.el, offset: k };
        else if (index < acc + len) spot = { node: this.el, offset: k + 1 };
        acc += len;
      } else if (c.nodeName === 'BR') {
        if (acc === index) spot = { node: this.el, offset: k };
        acc++;
      }
    }
    if (!spot) {
      const tail = this.el.lastChild;
      spot = tail && tail.nodeType === 3 ? { node: tail, offset: (tail as Text).data.length } : { node: this.el, offset: this.el.childNodes.length };
    }
    const r = document.createRange();
    r.setStart(spot.node, spot.offset);
    r.collapse(true);
    this.select(r);
  }
}
