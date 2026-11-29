import { el, q, setAttr, setClass, setText } from '../../dom';
import { relabel, t } from '../../i18n';
import type { Mode, Side } from './session';
import '../../../styles/canvas-review.css';

const MODES: ReadonlyArray<{ id: Mode; text: string }> = [
  { id: 'whole', text: 'Change the whole image' },
  { id: 'mask', text: 'Change only the masked area' },
  { id: 'extend', text: 'Extend the image' },
];

const SIDES: ReadonlyArray<{ id: Side; text: string }> = [
  { id: 'auto', text: 'Fill the transparent area' },
  { id: 'left', text: 'Left' },
  { id: 'right', text: 'Right' },
  { id: 'top', text: 'Top' },
  { id: 'bottom', text: 'Bottom' },
  { id: 'all', text: 'All sides' },
];

const AMOUNTS = [25, 50, 100] as const;

export interface ModeState {
  mode: Mode;
  side: Side;
  amount: number;
}

export class ModeBar {
  readonly el: HTMLElement;
  private readonly what: HTMLElement;
  private readonly side: HTMLSelectElement;
  private readonly amount: HTMLSelectElement;
  private state: ModeState = { mode: 'whole', side: 'auto', amount: 25 };

  constructor(private readonly onChange: (s: ModeState) => void) {
    const chips = MODES.map(
      (m) => `<button class="fc-cg-mode" type="button" role="radio" data-mode="${m.id}" aria-checked="false"><span data-en="${m.text}">${t(m.text)}</span></button>`,
    ).join('');
    const sides = SIDES.map((s) => `<option value="${s.id}" data-en="${s.text}">${t(s.text)}</option>`).join('');
    const amounts = AMOUNTS.map((n) => `<option value="${n}">${n}%</option>`).join('');
    this.el = el(
      `<div class="fc-cg-modes">` +
        `<div class="fc-cg-mode-row"><div class="fc-cg-mode-group" role="radiogroup" aria-label="${t('What to change')}" data-en-aria="What to change">${chips}</div>` +
        `<span class="fc-cg-ext" data-on="false"><select class="fc-cg-sel" data-k="side" aria-label="${t('Side to extend')}" data-en-aria="Side to extend">${sides}</select>` +
        `<select class="fc-cg-sel" data-k="amount" aria-label="${t('How far to extend')}" data-en-aria="How far to extend">${amounts}</select></span></div>` +
        `<p class="fc-cg-what" aria-live="polite"></p></div>`,
    );
    this.what = q(this.el, '.fc-cg-what');
    this.side = q<HTMLSelectElement>(this.el, '[data-k="side"]');
    this.amount = q<HTMLSelectElement>(this.el, '[data-k="amount"]');
    q(this.el, '.fc-cg-mode-group').addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-mode]') : null;
      if (b && !b.hasAttribute('aria-disabled')) this.set({ mode: b.dataset.mode as Mode });
    });
    this.side.addEventListener('change', () => this.set({ side: this.side.value as Side }));
    this.amount.addEventListener('change', () => this.set({ amount: Number(this.amount.value) || 25 }));
    this.paint();
  }

  get value(): ModeState {
    return this.state;
  }

  set(patch: Partial<ModeState>): void {
    this.state = { ...this.state, ...patch };
    this.paint();
    this.onChange(this.state);
  }

  describe(text: string): void {
    setText(this.what, text);
    setAttr(this.what, 'title', text);
  }

  relabel(): void {
    relabel(this.el);
  }

  private paint(): void {
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-mode]')) {
      const on = b.dataset.mode === this.state.mode;
      setAttr(b, 'aria-checked', on ? 'true' : 'false');
      setClass(b, 'is-on', on);
    }
    const ext = q(this.el, '.fc-cg-ext');
    const on = this.state.mode === 'extend';
    if (ext.dataset.on !== String(on)) ext.dataset.on = String(on);
    this.side.disabled = !on;
    this.amount.disabled = !on || this.state.side === 'auto';
    if (this.side.value !== this.state.side) this.side.value = this.state.side;
    if (this.amount.value !== String(this.state.amount)) this.amount.value = String(this.state.amount);
  }
}
