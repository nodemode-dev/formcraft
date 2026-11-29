import { el, q, setStyleVar, setText } from './dom';
import { icon } from './icons';
import { relabel, t } from './i18n';

const SPOTS_KEY = 'formcraft.dialogSpots';
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

let openCount = 0;
let layer = 0;
let nextId = 1;

export const anyDialogOpen = (): boolean => openCount > 0;

export type ButtonKind = '' | 'primary' | 'ghost' | 'danger';

export class Dialog {
  readonly scrim: HTMLElement;
  readonly frame: HTMLElement;
  readonly body: HTMLElement;
  readonly foot: HTMLElement;
  onClose: (() => void) | null = null;

  private readonly title: HTMLElement;
  private english: string;
  private lastFocus: HTMLElement | null = null;
  private offset = { x: 0, y: 0 };

  private static spots: Record<string, { x: number; y: number }> = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(SPOTS_KEY) ?? '{}') as Record<string, { x?: unknown; y?: unknown }>;
      const out: Record<string, { x: number; y: number }> = {};
      for (const [k, v] of Object.entries(raw)) if (typeof v?.x === 'number' && typeof v.y === 'number') out[k] = { x: v.x, y: v.y };
      return out;
    } catch {
      return {};
    }
  })();

  constructor(title: string, width = 440) {
    const id = `cv-dlg-${nextId++}`;
    this.english = title;
    this.scrim = el(
      `<div class="cv-scrim" hidden><div class="cv-dialog" role="dialog" aria-modal="true" aria-labelledby="${id}" tabindex="-1">` +
        `<div class="cv-dialog-head"><span class="cv-dialog-title" id="${id}"></span>` +
        `<button class="cv-icon-btn" type="button" data-close data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 16)}</button></div>` +
        `<div class="cv-dialog-body"></div><div class="cv-dialog-foot"></div></div></div>`,
    );
    this.frame = q(this.scrim, '.cv-dialog');
    this.frame.style.setProperty('--cv-dialog-w', `${width}px`);
    this.title = q(this.scrim, '.cv-dialog-title');
    this.body = q(this.scrim, '.cv-dialog-body');
    this.foot = q(this.scrim, '.cv-dialog-foot');
    this.title.dataset.en = title;
    setText(this.title, t(title));
    q(this.scrim, '[data-close]').addEventListener('click', () => this.close());
    this.scrim.addEventListener('pointerdown', (e) => {
      if (e.target === this.scrim) this.close();
    });
    this.scrim.addEventListener('keydown', (e) => this.onKey(e));
    this.bindMove();
    document.getElementById('overlay-root')?.appendChild(this.scrim);
  }

  get isOpen(): boolean {
    return !this.scrim.hidden;
  }

  setTitle(title: string): void {
    this.english = title;
    this.title.dataset.en = title;
    setText(this.title, t(title));
  }

  open(focus?: HTMLElement | null): void {
    if (this.isOpen) return;
    relabel(this.scrim);
    this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!this.scrim.isConnected) document.getElementById('overlay-root')?.appendChild(this.scrim);
    setStyleVar(this.scrim, '--cv-dlg-layer', String(++layer));
    this.scrim.hidden = false;
    const spot = Dialog.spots[this.english];
    if (spot) this.moveTo(spot.x, spot.y);
    openCount++;
    const target = focus ?? this.body.querySelector<HTMLElement>('input, select, textarea') ?? this.foot.querySelector<HTMLElement>('.cv-btn-primary:not(:disabled)');
    target?.focus();
    if (!this.scrim.contains(document.activeElement)) this.frame.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.scrim.hidden = true;
    openCount = Math.max(0, openCount - 1);
    if (openCount === 0) layer = 0;
    this.onClose?.();
    if (this.scrim.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    if (this.lastFocus && typeof this.lastFocus.focus === 'function') this.lastFocus.focus();
  }

  button(label: string, kind: ButtonKind, run: () => void): HTMLButtonElement {
    const b = el<HTMLButtonElement>(`<button class="cv-btn${kind ? ` cv-btn-${kind}` : ''}" type="button"></button>`);
    b.dataset.en = label;
    setText(b, t(label));
    b.addEventListener('click', run);
    this.foot.appendChild(b);
    return b;
  }

  field(label: string, control: HTMLElement): HTMLElement {
    const row = el('<label class="cv-field"><span></span></label>');
    const span = q(row, 'span');
    span.dataset.en = label;
    setText(span, t(label));
    row.appendChild(control);
    this.body.appendChild(row);
    return row;
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
    const items = Array.from(this.frame.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (!items.length) {
      e.preventDefault();
      this.frame.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === this.frame)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  }

  private moveTo(x: number, y: number): void {
    const r = this.frame.getBoundingClientRect();
    if (!r.width) return;
    const left = r.left - this.offset.x;
    const top = r.top - this.offset.y;
    const nx = Math.min(Math.max(x, 48 - r.width - left), window.innerWidth - 48 - left);
    const ny = Math.min(Math.max(y, -top), window.innerHeight - 44 - top);
    this.offset = { x: nx, y: ny };
    Dialog.spots[this.english] = { x: nx, y: ny };
    const value = nx || ny ? `${nx}px ${ny}px` : '';
    if (this.frame.style.translate !== value) this.frame.style.translate = value;
  }

  private bindMove(): void {
    const head = q(this.scrim, '.cv-dialog-head');
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const at = { ...(Dialog.spots[this.english] ?? { x: 0, y: 0 }) };
      const sx = e.clientX;
      const sy = e.clientY;
      head.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => this.moveTo(at.x + ev.clientX - sx, at.y + ev.clientY - sy);
      const up = (): void => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
        try {
          localStorage.setItem(SPOTS_KEY, JSON.stringify(Dialog.spots));
        } catch {
          return;
        }
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
  }
}

class Confirm extends Dialog {
  private readonly note = el('<p class="cv-note cv-dialog-note"></p>');
  private readonly check = el('<label class="cv-field cv-check" hidden><span></span><input type="checkbox"></label>');
  private readonly box = q<HTMLInputElement>(this.check, 'input');
  private readonly ok: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private resolve: ((v: boolean) => void) | null = null;

  constructor() {
    super('Confirm', 400);
    this.body.append(this.note, this.check);
    this.cancel = this.button('Cancel', 'ghost', () => this.finish(false));
    this.ok = this.button('OK', 'primary', () => this.finish(true));
    this.onClose = () => this.finish(false);
  }

  get checked(): boolean {
    return !this.check.hidden && this.box.checked;
  }

  ask(title: string, text: string, okLabel: string, danger: boolean, cancelLabel: string, checkLabel = ''): Promise<boolean> {
    this.setTitle(title);
    setText(this.note, text);
    setText(q(this.check, 'span'), checkLabel);
    this.box.checked = false;
    this.check.hidden = !checkLabel;
    this.ok.dataset.en = okLabel;
    this.cancel.dataset.en = cancelLabel;
    setText(this.ok, t(okLabel));
    setText(this.cancel, t(cancelLabel));
    this.ok.className = danger ? 'cv-btn cv-btn-danger' : 'cv-btn cv-btn-primary';
    this.open(danger ? this.cancel : this.ok);
    return new Promise<boolean>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(v: boolean): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

class Prompt extends Dialog {
  private readonly input = el<HTMLInputElement>('<input class="cv-input" type="text" spellcheck="false" autocomplete="off">');
  private readonly ok: HTMLButtonElement;
  private resolve: ((v: string | null) => void) | null = null;

  constructor() {
    super('Name', 400);
    this.field('Name', this.input);
    this.button('Cancel', 'ghost', () => this.finish(null));
    this.ok = this.button('OK', 'primary', () => this.finish(this.input.value.trim() || null));
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.ok.click();
      }
    });
    this.onClose = () => this.finish(null);
  }

  ask(title: string, value: string, okLabel: string): Promise<string | null> {
    this.setTitle(title);
    this.ok.dataset.en = okLabel;
    setText(this.ok, t(okLabel));
    this.input.value = value;
    this.open(this.input);
    this.input.select();
    return new Promise<string | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(v: string | null): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

let confirmDlg: Confirm | null = null;
let promptDlg: Prompt | null = null;

const hasOverlayRoot = (): boolean => !!document.getElementById('overlay-root');

/** An optional tick box under the text; onChecked runs only when the person confirms with it ticked. */
export interface ConfirmCheck { label: string; onChecked(): void }

export function confirmAction(title: string, text: string, okLabel = 'OK', danger = false, cancelLabel = 'Cancel', check?: ConfirmCheck): Promise<boolean> {
  try {
    if (!hasOverlayRoot()) throw new Error('no overlay root');
    const dlg = (confirmDlg ??= new Confirm());
    const asked = dlg.ask(title, text, okLabel, danger, cancelLabel, check?.label ?? '');
    if (!check) return asked;
    return asked.then((ok) => {
      if (ok && dlg.checked) check.onChecked();
      return ok;
    });
  } catch {
    return Promise.resolve(window.confirm(`${title}\n\n${text}`));
  }
}

export function promptName(title: string, value: string, okLabel = 'OK'): Promise<string | null> {
  try {
    if (!hasOverlayRoot()) throw new Error('no overlay root');
    promptDlg ??= new Prompt();
    return promptDlg.ask(title, value, okLabel);
  } catch {
    return Promise.resolve(window.prompt(title, value)?.trim() || null);
  }
}
