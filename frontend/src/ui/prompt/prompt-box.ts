import { Emitter } from '../../engine/emitter';
import { anyDialogOpen, confirmAction } from '../dialogs';
import { delayedIndicator, el, q, setAttr, setClass, setHidden, setStyleVar, setText, type Disposer } from '../dom';
import { icon } from '../icons';
import { language, onLanguage, relabel, t, tn } from '../i18n';
import { loadPrefs, onPrefs } from '../prefs';
import { toast } from '../toasts';
import { MentionEditor, type EditorHooks, type Mention } from './editor';
import { FullscreenEditor } from './fullscreen';
import '../../styles/prompt.css';

export type { Mention } from './editor';

export type HintKind = 'info' | 'warning' | 'error';
export interface PromptCost { usd: number | null; basis?: string; exact?: boolean; perJob?: number | null }

export interface PromptBoxOptions {
  page: string;
  placeholder: string;
  onSubmit(): void;
  onClear(): void;
  onFiles?(files: File[]): void;
  accepts?(kinds: Set<string>): boolean;
  onPreviewMention?(m: Mention): void;
  onCostClick?(anchor: HTMLElement): void;
  onBlocked?(reason: string): void;
  onRecall?(): void;
  onAddKey?(): void;
}

interface BoxEvents { input: [string]; release: [] }

interface Parts {
  bar: HTMLElement;
  spot: HTMLElement;
  cost: HTMLElement;
  gen: HTMLButtonElement;
  foot: HTMLElement;
  hint: HTMLElement;
  hintText: HTMLElement;
  count: HTMLElement;
  clear: HTMLButtonElement;
}

interface Dropper { host: HTMLElement; layer: HTMLElement | null; depth: number }

type Blocker = 'busy' | 'blank' | 'limit' | 'host' | null;

const MOD_ENTER = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Cmd+Enter' : 'Ctrl+Enter';
const BUSY_MS = 10000;
const SUBMIT_GAP_MS = 400;
const EXPANDED_KEY = 'formcraft.prompt.expanded';
const KINDS = ['image', 'video', 'audio'] as const;
const EXT_KIND: Record<string, string> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image', avif: 'image',
  mp4: 'video', mov: 'video', webm: 'video', mkv: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', ogg: 'audio', flac: 'audio', aac: 'audio', opus: 'audio',
};
const STOP = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart'] as const;
const KEYS = ['keydown', 'keyup', 'keypress'] as const;
const DRAG = ['dragenter', 'dragover', 'dragleave', 'drop'] as const;

const kindOfType = (type: string): string => (type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : 'other');

function kindOfFile(f: File): string {
  const byType = kindOfType(f.type);
  if (byType !== 'other') return byType;
  const dot = f.name.lastIndexOf('.');
  return (dot >= 0 && EXT_KIND[f.name.slice(dot + 1).toLowerCase()]) || 'other';
}

const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');

const EDIT_CODES = new Set(['KeyA', 'KeyC', 'KeyV', 'KeyX', 'KeyZ', 'KeyY', 'KeyB', 'KeyI', 'KeyU', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', 'NumpadEnter']);

const appChord = (e: KeyboardEvent): boolean => (e.ctrlKey || e.metaKey) && !e.altKey && !EDIT_CODES.has(e.code);

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

function usd(n: number): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

function whole(n: number): string {
  try {
    return new Intl.NumberFormat(language()).format(n);
  } catch {
    return String(n);
  }
}

function joinList(items: string[]): string {
  try {
    return new Intl.ListFormat(language(), { type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

const calm = (): boolean => document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

function readExpanded(): boolean {
  try {
    return localStorage.getItem(EXPANDED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeExpanded(on: boolean): void {
  try {
    localStorage.setItem(EXPANDED_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

export class PromptBox {
  readonly el: HTMLElement;
  readonly toolbar: HTMLElement;
  readonly deckSlot: HTMLElement;

  private readonly opts: PromptBoxOptions;
  private readonly events = new Emitter<BoxEvents>();
  private readonly err: HTMLElement;
  private readonly offs: Array<() => void> = [];
  private inner!: HTMLElement;
  private main!: Parts;
  private editor!: MentionEditor;
  private chev!: HTMLButtonElement;
  private fsBtn!: HTMLButtonElement;
  private drops: Dropper[] = [];
  private fs: FullscreenEditor | null = null;
  private fsParts: Parts | null = null;
  private fsEditor: MentionEditor | null = null;
  private fsMark: Comment | null = null;

  private value = '';
  private len = 0;
  private max: number | null = 1000;
  private mentions: Mention[] = [];
  private refs = 0;
  private busy = false;
  private spinner = false;
  private busyTimer = 0;
  private busyOff: Disposer | null = null;
  private hostOk = true;
  private hostReason = '';
  private needsKey = false;
  private blankOk = false;
  private cost: PromptCost | null = null;
  private hintText = '';
  private hintKind: HintKind = 'info';
  private expanded = readExpanded();
  private enterToGenerate = false;
  private lastSubmit = -Infinity;
  private frame = 0;
  private dead = false;

  constructor(opts: PromptBoxOptions) {
    this.opts = opts;
    this.enterToGenerate = loadPrefs().enterToGenerate;
    this.toolbar = el('<div class="fc-pb-toolbar"></div>');
    this.deckSlot = el('<div class="fc-pb-deck"></div>');
    this.err = el(
      `<div class="fc-pb-err" role="alert" hidden><span class="fc-pb-err-i">${icon('error', 16)}</span><span class="fc-pb-err-t" data-en="Something went wrong with the prompt box.">${t('Something went wrong with the prompt box.')}</span>` +
        `<button class="cv-btn fc-pb-err-b" type="button" data-en="Try again">${t('Try again')}</button></div>`,
    );
    this.el = el(`<section class="fc-pb" role="group" data-page="${opts.page}" aria-label="${t('Prompt')}"></section>`);
    this.el.append(this.err);
    q(this.err, '.fc-pb-err-b').addEventListener('click', () => this.retry());
    this.isolate();
    this.attempt(() => this.build());
    this.watch();
    this.layout();
  }

  get text(): string {
    return this.value;
  }

  set text(v: string) {
    this.setText(v);
  }

  on<K extends keyof BoxEvents>(event: K, fn: (...args: BoxEvents[K]) => void): () => void {
    return this.events.on(event, fn);
  }

  setText(s: string): void {
    this.attempt(() => {
      this.editor.setText(s);
      this.fsEditor?.setText(s);
      this.take(this.editor.text, false);
    });
  }

  setLimit(max: number | null): void {
    this.attempt(() => {
      this.max = max !== null && Number.isFinite(max) ? max : null;
      this.paint();
    });
  }

  setMentions(items: Mention[]): void {
    this.attempt(() => {
      this.mentions = items.map((m) => ({ ...m }));
      this.editor.setMentions(this.mentions);
      this.fsEditor?.setMentions(this.mentions);
      this.take(this.editor.text);
    });
  }

  setReferenceCount(n: number): void {
    this.attempt(() => {
      this.refs = Math.max(0, Math.floor(n));
      this.paint();
    });
  }

  setBusy(on: boolean): void {
    this.attempt(() => {
      window.clearTimeout(this.busyTimer);
      if (!on) {
        this.settle();
        return;
      }
      this.busy = true;
      this.busyOff ??= delayedIndicator(
        () => {
          this.spinner = true;
          this.paint();
        },
        () => {
          this.spinner = false;
          this.paint();
        },
      );
      this.busyTimer = window.setTimeout(() => {
        this.settle();
        this.events.emit('release');
      }, BUSY_MS);
      this.paint();
    });
  }

  setCanSubmit(ok: boolean, reason?: string): void {
    this.attempt(() => {
      this.hostOk = ok;
      this.hostReason = ok ? '' : reason ?? '';
      this.paint();
    });
  }

  setNeedsKey(on: boolean): void {
    if (this.needsKey === on || !this.opts.onAddKey) return;
    this.needsKey = on;
    this.paint();
  }

  setBlankOk(ok: boolean): void {
    this.attempt(() => {
      if (this.blankOk === ok) return;
      this.blankOk = ok;
      this.paint();
    });
  }

  setCost(cost: PromptCost | null): void {
    this.attempt(() => {
      this.cost = cost;
      this.paint();
    });
  }

  setHint(text: string | null, kind: HintKind = 'info'): void {
    this.attempt(() => {
      this.hintText = text ?? '';
      this.hintKind = kind;
      this.paint();
    });
  }

  focus(): void {
    this.attempt(() => (this.fs?.isOpen ? this.fsEditor : this.editor)?.focus());
  }

  destroy(): void {
    this.dead = true;
    window.clearTimeout(this.busyTimer);
    window.cancelAnimationFrame(this.frame);
    this.busyOff?.();
    for (const fn of this.offs.splice(0)) fn();
    this.editor.destroy();
    this.fsEditor?.destroy();
    if (this.fs?.isOpen) this.fs.close();
    this.fs?.scrim.remove();
    this.el.remove();
  }

  private attempt(fn: () => void): void {
    if (this.dead) return;
    try {
      fn();
    } catch (err) {
      this.fail(err);
    }
  }

  private safe<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
    return (...a: A) => this.attempt(() => fn(...a));
  }

  private fail(err: unknown): void {
    console.error('[prompt-box]', err);
    setHidden(this.err, false);
    if (this.inner) setHidden(this.inner, true);
  }

  private retry(): void {
    try {
      if (this.fs?.isOpen) this.fs.close();
      this.editor?.destroy();
      this.fsEditor?.destroy();
      this.fsEditor = null;
      this.fsParts = null;
      this.fs?.scrim.remove();
      this.fs = null;
      this.drops = this.drops.filter((d) => d.host === this.el);
      this.inner?.remove();
      this.build();
      setHidden(this.err, true);
      this.editor.setMentions(this.mentions);
      this.editor.setText(this.value);
      this.take(this.editor.text, false);
    } catch (err) {
      this.fail(err);
    }
  }

  private editorHooks(): EditorHooks {
    return {
      placeholder: this.opts.placeholder,
      label: 'Prompt',
      onInput: (text) => this.take(text),
      enter: (e) => this.onEnter(e),
      onPreview: this.opts.onPreviewMention,
      onError: (err) => this.fail(err),
    };
  }

  private makeParts(): Parts {
    const bar = el(
      `<div class="fc-pb-bar"><div class="fc-pb-spot"></div><button class="fc-pb-cost" type="button" aria-haspopup="dialog" aria-expanded="false" aria-disabled="true" tabindex="-1"></button>` +
        `<button class="fc-pb-gen" type="button" aria-disabled="true" aria-label="${t('Generate')}" data-en-title="Generate"><span class="fc-pb-gen-a">${icon('pbSend', 16)}<span class="fc-pb-gen-l"><span data-l="gen" data-en="Generate">${t('Generate')}</span><span data-l="key" data-en="Add key">${t('Add key')}</span></span></span><span class="fc-pb-gen-s">${icon('loading', 18)}</span></button></div>`,
    );
    const foot = el(
      `<div class="fc-pb-foot"><div class="fc-pb-hint" data-kind="info"><span class="fc-pb-hi" data-k="info">${icon('info', 14)}</span><span class="fc-pb-hi" data-k="warning">${icon('warning', 14)}</span>` +
        `<span class="fc-pb-hi" data-k="error">${icon('error', 14)}</span><span class="fc-pb-hint-t"></span></div><span class="fc-pb-count"></span>` +
        `<button class="fc-pb-clear" type="button" aria-disabled="true" data-en="Clear all">${t('Clear all')}</button></div>`,
    );
    const parts: Parts = {
      bar,
      spot: q(bar, '.fc-pb-spot'),
      cost: q(bar, '.fc-pb-cost'),
      gen: q<HTMLButtonElement>(bar, '.fc-pb-gen'),
      foot,
      hint: q(foot, '.fc-pb-hint'),
      hintText: q(foot, '.fc-pb-hint-t'),
      count: q(foot, '.fc-pb-count'),
      clear: q<HTMLButtonElement>(foot, '.fc-pb-clear'),
    };
    parts.gen.addEventListener('click', this.safe(() => this.press()));
    parts.cost.addEventListener('click', this.safe(() => (this.cost ? this.opts.onCostClick?.(parts.cost) : undefined)));
    parts.clear.addEventListener('click', () => void this.clearAll().catch((err) => this.fail(err)));
    return parts;
  }

  private build(): void {
    this.main = this.makeParts();
    this.editor = new MentionEditor(this.editorHooks());
    const inner = el(
      `<div class="fc-pb-in"><button class="fc-pb-chev" type="button" aria-expanded="false"><span class="fc-pb-chev-u">${icon('chevronUp', 14)}</span><span class="fc-pb-chev-d">${icon('chevronDown', 14)}</span></button>` +
        `<div class="fc-pb-main"><button class="fc-pb-fs cv-icon-btn" type="button" aria-label="${t('Fullscreen editor')}" data-en-title="Fullscreen editor" title="${t('Fullscreen editor')}">${icon('pbFullscreen', 16)}</button></div>` +
        `<div class="fc-pb-drop" hidden><div class="fc-pb-drop-in"><span class="fc-pb-drop-i" data-ok="1">${icon('upload', 18)}</span><span class="fc-pb-drop-i" data-ok="0">${icon('error', 18)}</span><span class="fc-pb-drop-t"></span></div></div></div>`,
    );
    const mainEl = q(inner, '.fc-pb-main');
    mainEl.insertBefore(this.editor.root, mainEl.firstChild);
    this.editor.root.addEventListener('keydown', this.safe((e: KeyboardEvent) => this.onRecallKey(e)));
    inner.insertBefore(this.deckSlot, mainEl);
    inner.insertBefore(this.main.bar, q(inner, '.fc-pb-drop'));
    inner.insertBefore(this.main.foot, q(inner, '.fc-pb-drop'));
    this.main.spot.appendChild(this.toolbar);
    this.chev = q<HTMLButtonElement>(inner, '.fc-pb-chev');
    this.fsBtn = q<HTMLButtonElement>(inner, '.fc-pb-fs');
    this.chev.addEventListener('click', this.safe(() => this.setExpanded(!this.expanded, true)));
    this.fsBtn.addEventListener('click', this.safe(() => this.openFullscreen()));
    mainEl.addEventListener('click', this.safe((e: MouseEvent) => {
      const t0 = e.target as Element;
      if (t0 === mainEl || t0.classList.contains('fc-ed-root')) this.editor.focus();
    }));
    this.el.insertBefore(inner, this.err);
    this.inner = inner;
    this.plug(this.el, q(inner, '.fc-pb-drop'));
    setClass(this.el, 'is-expanded', this.expanded);
    this.paint();
  }

  private isolate(): void {
    for (const type of STOP) this.el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    for (const type of KEYS) this.el.addEventListener(type, (e) => (typing(e.target) && !appChord(e as KeyboardEvent) ? e.stopPropagation() : undefined));
  }

  private watch(): void {
    const paste = this.safe((e: ClipboardEvent) => this.onPaste(e));
    window.addEventListener('paste', paste, true);
    this.offs.push(() => window.removeEventListener('paste', paste, true));
    const drag = (e: DragEvent): void => this.guardDrag(e);
    for (const type of DRAG) window.addEventListener(type, drag, true);
    this.offs.push(() => DRAG.forEach((type) => window.removeEventListener(type, drag, true)));
    const resize = (): void => {
      window.cancelAnimationFrame(this.frame);
      this.frame = window.requestAnimationFrame(() => this.layout());
    };
    window.addEventListener('resize', resize);
    this.offs.push(() => window.removeEventListener('resize', resize));
    this.offs.push(onPrefs((p) => {
      this.enterToGenerate = p.enterToGenerate;
      this.attempt(() => this.paint());
    }));
    this.offs.push(onLanguage(() => this.attempt(() => {
      relabel(this.el);
      this.editor.setPlaceholder(this.opts.placeholder, 'Prompt');
      this.fsEditor?.setPlaceholder(this.opts.placeholder, 'Prompt');
      setAttr(this.el, 'aria-label', t('Prompt'));
      this.paint();
    })));
  }

  private layout(): void {
    const h = Math.min(500, Math.max(120, window.innerHeight - 700));
    setStyleVar(this.el, '--fc-pb-exp', `${h}px`);
  }

  private active(): boolean {
    if (!this.el.isConnected || this.el.getClientRects().length === 0) return false;
    return !anyDialogOpen() || !!this.fs?.isOpen;
  }

  private take(text: string, emit = true): void {
    const changed = text !== this.value;
    this.value = text;
    this.len = Array.from(text).length;
    this.paint();
    if (changed && emit) this.events.emit('input', text);
  }

  private settle(): void {
    window.clearTimeout(this.busyTimer);
    this.busy = false;
    this.busyOff?.();
    this.busyOff = null;
    this.paint();
  }

  private over(): number {
    return this.max !== null && this.len > this.max ? this.len - this.max : 0;
  }

  private overText(): string {
    const n = this.over();
    return tn(n, 'This prompt is {n} character over the limit of {max}.', 'This prompt is {n} characters over the limit of {max}.').replace('{max}', whole(this.max ?? 0));
  }

  private blocker(): Blocker {
    if (this.busy) return 'busy';
    if (this.value.trim() === '' && !this.blankOk) return 'blank';
    if (this.over() > 0) return 'limit';
    if (!this.hostOk) return 'host';
    return null;
  }

  private all(): Parts[] {
    return this.fsParts ? [this.main, this.fsParts] : [this.main];
  }

  private paint(): void {
    if (!this.main) return;
    const why = this.blocker();
    const over = this.over();
    const count = `${whole(this.len)} / ${this.max === null ? '∞' : whole(this.max)}`;
    const width = this.max === null ? 8 : String(this.max).length * 2 + 4;
    const costText = this.cost ? (this.cost.usd === null ? t('price not published') : t('est. {price}').replace('{price}', usd(this.cost.usd))) : '';
    const costName = this.cost ? (this.cost.usd === null ? t('Estimated cost: price not published, show details') : t('Estimated cost about {price}, show details').replace('{price}', usd(this.cost.usd))) : '';
    const costTitle = this.cost ? (this.cost.basis ? `${t('Estimate')}: ${this.cost.basis}` : t('Estimate')) : '';
    const tip =
      why === 'busy' ? t('Starting')
      : why === 'blank' ? t('Write a prompt first')
      : why === 'limit' ? this.overText()
      : why === 'host' ? this.hostReason || t('Generate')
      : this.enterToGenerate ? `${t('Generate')} (Enter)` : `${t('Generate')} (${MOD_ENTER})`;
    const hint = over > 0 ? this.overText() : this.hintText;
    const kind: HintKind = over > 0 ? 'error' : this.hintKind;
    const idle = this.value === '' && this.refs === 0 && this.deckMentions() === 0;
    for (const p of this.all()) {
      setText(p.count, count);
      setStyleVar(p.count, 'min-width', `${width}ch`);
      setClass(p.count, 'is-over', over > 0);
      setText(p.cost, costText);
      setAttr(p.cost, 'title', costTitle || null);
      setAttr(p.cost, 'aria-label', costName || null);
      setAttr(p.cost, 'aria-disabled', this.cost ? null : 'true');
      setAttr(p.cost, 'tabindex', this.cost ? null : '-1');
      setAttr(p.gen, 'aria-disabled', why && !this.needsKey ? 'true' : 'false');
      setAttr(p.gen, 'aria-busy', this.busy ? 'true' : null);
      setAttr(p.gen, 'title', this.needsKey ? t('Add your key in Preferences, Connections') : tip);
      setAttr(p.gen, 'aria-label', t(this.needsKey ? 'Add key' : 'Generate'));
      setClass(p.gen, 'is-key', this.needsKey);
      setClass(p.gen, 'is-disabled', why !== null && !this.needsKey);
      setClass(p.gen, 'is-pending', this.busy && this.spinner);
      setText(p.hintText, hint);
      setClass(p.hint, 'is-empty', hint === '');
      setAttr(p.hint, 'data-kind', kind);
      setAttr(p.hint, 'title', hint || null);
      setAttr(p.clear, 'aria-disabled', idle ? 'true' : 'false');
      setClass(p.clear, 'is-disabled', idle);
    }
    setClass(this.el, 'is-busy', this.busy);
    const label = t(this.expanded ? 'Collapse' : 'Expand');
    if (this.chev) {
      setAttr(this.chev, 'aria-expanded', this.expanded ? 'true' : 'false');
      setAttr(this.chev, 'title', label);
      setAttr(this.chev, 'aria-label', label);
    }
  }

  private press(): void {
    if (this.needsKey && this.opts.onAddKey) {
      this.opts.onAddKey();
      return;
    }
    const why = this.blocker();
    if (why === 'limit') toast(this.overText(), 'error', { key: 'prompt-limit' });
    else if (why === 'host' && this.hostReason) {
      if (this.opts.onBlocked) this.opts.onBlocked(this.hostReason);
      else toast(this.hostReason, 'info', { key: 'prompt-blocked' });
    } else if (why === null) this.submit();
  }

  private onEnter(e: KeyboardEvent): boolean {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const chord = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
    if (!chord && (!this.enterToGenerate || coarse || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey)) return false;
    if (chord) {
      this.press();
      return true;
    }
    const why = this.blocker();
    if (why === 'limit') toast(this.overText(), 'error', { key: 'prompt-limit' });
    else if (why === null) this.submit();
    return true;
  }

  private onRecallKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowUp' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (this.value !== '' || !this.opts.onRecall) return;
    e.preventDefault();
    this.opts.onRecall();
  }

  private submit(): void {
    const now = performance.now();
    if (now - this.lastSubmit < SUBMIT_GAP_MS) return;
    this.lastSubmit = now;
    if (this.fs?.isOpen) this.fs.close();
    this.opts.onSubmit();
  }

  private deckMentions(): number {
    return this.mentions.filter((m) => m.kind !== 'character').length;
  }

  private async clearAll(): Promise<void> {
    if (this.value === '' && this.refs === 0 && this.deckMentions() === 0) return;
    if (Math.max(this.refs, this.deckMentions()) > 0) {
      const ok = await confirmAction('Clear all?', 'This removes the prompt and every reference.', 'Clear all', true);
      if (!ok) return;
    }
    this.attempt(() => {
      this.editor.setText('');
      this.fsEditor?.setText('');
      this.take('');
      this.opts.onClear();
      (this.fs?.isOpen ? this.fsEditor : this.editor)?.focus();
    });
  }

  private setExpanded(on: boolean, animate: boolean): void {
    if (on === this.expanded) return;
    const node = this.editor.el;
    const from = node.offsetHeight;
    this.expanded = on;
    writeExpanded(on);
    setClass(this.el, 'is-expanded', on);
    this.paint();
    const to = node.offsetHeight;
    if (!animate || from === to || calm()) return;
    const ease = getComputedStyle(document.documentElement).getPropertyValue('--ease-glass').trim() || 'ease';
    node.animate(
      [
        { height: `${from}px`, minHeight: `${from}px`, maxHeight: `${from}px` },
        { height: `${to}px`, minHeight: `${to}px`, maxHeight: `${to}px` },
      ],
      { duration: 180, easing: ease },
    );
  }

  private openFullscreen(): void {
    if (this.fs?.isOpen) return;
    if (!this.fs) this.buildFullscreen();
    const fs = this.fs;
    const ed = this.fsEditor;
    const parts = this.fsParts;
    if (!fs || !ed || !parts) return;
    this.editor.focus(false);
    ed.setMentions(this.mentions);
    ed.setText(this.value);
    const box = this.el.getBoundingClientRect();
    this.el.style.minHeight = `${Math.round(box.height)}px`;
    this.fsMark ??= document.createComment('deck');
    this.deckSlot.before(this.fsMark);
    fs.deckSpot.appendChild(this.deckSlot);
    parts.spot.appendChild(this.toolbar);
    this.paint();
    fs.open(ed.el);
    ed.focus();
  }

  private closeFullscreen(): void {
    const mark = this.fsMark;
    if (mark?.parentNode) {
      mark.parentNode.insertBefore(this.deckSlot, mark);
      mark.remove();
    }
    this.main.spot.appendChild(this.toolbar);
    this.el.style.minHeight = '';
    this.attempt(() => {
      this.editor.setText(this.value);
      this.paint();
    });
    queueMicrotask(() => this.attempt(() => this.editor.focus()));
  }

  private buildFullscreen(): void {
    const parts = this.makeParts();
    const ed = new MentionEditor(this.editorHooks());
    const holder = el('<div class="fc-pbfs-main"></div>');
    holder.appendChild(ed.root);
    const fs = new FullscreenEditor({ editor: holder, bar: parts.bar, foot: parts.foot });
    const layer = el(`<div class="fc-pb-drop" hidden><div class="fc-pb-drop-in"><span class="fc-pb-drop-i" data-ok="1">${icon('upload', 18)}</span><span class="fc-pb-drop-i" data-ok="0">${icon('error', 18)}</span><span class="fc-pb-drop-t"></span></div></div>`);
    fs.frame.appendChild(layer);
    fs.onClose = () => this.closeFullscreen();
    this.fs = fs;
    this.fsParts = parts;
    this.fsEditor = ed;
    this.plug(fs.frame, layer);
    holder.addEventListener('click', this.safe((e: MouseEvent) => {
      const t0 = e.target as Element;
      if (t0 === holder || t0.classList.contains('fc-ed-root')) ed.focus();
    }));
  }

  private plug(host: HTMLElement, layer: HTMLElement): void {
    const known = this.drops.find((d) => d.host === host);
    if (known) {
      known.layer = layer;
      known.depth = 0;
      return;
    }
    const drop: Dropper = { host, layer, depth: 0 };
    this.drops.push(drop);
    const show = (e: DragEvent): void => {
      const layer = drop.layer;
      if (!layer) return;
      const kinds = new Set<string>();
      let unknown = false;
      for (const it of Array.from(e.dataTransfer?.items ?? [])) {
        if (it.kind !== 'file') continue;
        const k = kindOfType(it.type);
        if (k === 'other') unknown = unknown || it.type === '';
        else kinds.add(k);
      }
      const ok = !!this.opts.onFiles && (unknown && kinds.size === 0 ? true : kinds.size > 0 && (this.opts.accepts ? this.opts.accepts(kinds) : true));
      const text = ok ? t('Drop to add') : kinds.size || !unknown ? t('This model cannot use these files') : t('Drop to add');
      layer.dataset.ok = ok ? '1' : '0';
      setText(q(layer, '.fc-pb-drop-t'), text);
      setHidden(layer, false);
      if (e.dataTransfer) e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
    };
    host.addEventListener('dragenter', this.safe((e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      drop.depth++;
      show(e);
    }));
    host.addEventListener('dragover', this.safe((e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      show(e);
    }));
    host.addEventListener('dragleave', this.safe((e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      drop.depth = Math.max(0, drop.depth - 1);
      if (drop.depth === 0 && drop.layer) setHidden(drop.layer, true);
    }));
    host.addEventListener('drop', this.safe((e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      drop.depth = 0;
      if (drop.layer) setHidden(drop.layer, true);
      this.route(Array.from(e.dataTransfer?.files ?? []));
    }));
  }

  private guardDrag(e: DragEvent): void {
    if (this.dead || !hasFiles(e) || !this.active()) return;
    const target = e.target instanceof Node ? e.target : null;
    if (target && (this.el.contains(target) || this.fs?.frame.contains(target))) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  }

  private onPaste(e: ClipboardEvent): void {
    if (!this.active()) return;
    const data = e.clipboardData;
    if (!data) return;
    const files: File[] = [];
    for (const it of Array.from(data.items ?? [])) {
      if (it.kind !== 'file') continue;
      const f = it.getAsFile();
      if (f) files.push(f);
    }
    if (!files.length) return;
    this.route(files);
    if (!(e.target instanceof HTMLElement && e.target.isContentEditable) && data.getData('text/plain') === '') e.preventDefault();
  }

  private route(files: File[]): void {
    if (!files.length) return;
    const give: File[] = [];
    let refused = 0;
    for (const f of files) {
      const k = kindOfFile(f);
      if (this.opts.onFiles && k !== 'other' && (this.opts.accepts ? this.opts.accepts(new Set([k])) : true)) give.push(f);
      else refused++;
    }
    if (give.length) this.opts.onFiles?.(give);
    if (!refused) return;
    const ok = KINDS.filter((k) => (this.opts.accepts ? this.opts.accepts(new Set([k])) : true));
    const names: Record<string, string> = { image: t('images'), video: t('videos'), audio: t('audio') };
    const msg = !this.opts.onFiles || !ok.length ? t('This model does not take reference files.') : t('Only {kinds} can be added here.').replace('{kinds}', joinList(ok.map((k) => names[k])));
    toast(msg, 'warning', { key: 'prompt-files' });
  }
}
