import { el, isMac, q } from '../../dom';
import { t } from '../../i18n';
import { acceptsText, readNumber, showNumber } from './numeric';

export interface NumHooks {
  type(value: number): void;
  close(): void;
  cancel(): void;
  history(direction: 'undo' | 'redo'): void;
}

export interface NumSpec {
  label: string;
  decimals: number;
  axis?: 'x' | 'y' | 'z';
}

const KEEPS_RUN = new Set(['KeyA', 'KeyC', 'KeyV', 'KeyX', 'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight']);

export class NumInput {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  private good = '';
  private held = false;
  private value = 0;
  private fresh = false;

  constructor(private readonly spec: NumSpec, private readonly hooks: NumHooks) {
    this.el = el('<label class="fc-sp-num"><span class="fc-sp-axis"></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"></label>');
    this.input = q<HTMLInputElement>(this.el, 'input');
    const axis = q(this.el, '.fc-sp-axis');
    if (spec.axis) {
      axis.textContent = spec.axis.toUpperCase();
      this.el.dataset.axis = spec.axis;
    } else {
      axis.hidden = true;
    }
    this.input.setAttribute('aria-label', t(spec.label));
    this.input.dataset.field = spec.label;
    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('keydown', this.onKey);
    this.input.addEventListener('blur', this.onBlur);
    this.input.addEventListener('mousedown', () => {
      this.fresh = document.activeElement !== this.input;
    });
    this.input.addEventListener('mouseup', () => {
      if (!this.fresh) return;
      this.fresh = false;
      this.input.select();
    });
    this.input.addEventListener('focus', () => {
      if (!this.fresh) this.input.select();
    });
  }

  get typing(): boolean {
    return this.held;
  }

  show(value: number): void {
    this.value = value;
    if (this.held) return;
    const text = showNumber(value, this.spec.decimals);
    if (this.input.value !== text) this.input.value = text;
    this.good = text;
  }

  release(): void {
    this.held = false;
  }

  setDisabled(off: boolean): void {
    if (this.input.disabled !== off) this.input.disabled = off;
    this.el.classList.toggle('is-disabled', off);
  }

  private settle(): void {
    this.held = false;
    this.show(this.value);
  }

  private readonly onInput = (): void => {
    const text = this.input.value;
    if (!acceptsText(text, this.spec.decimals)) {
      const caret = Math.max(0, (this.input.selectionStart ?? text.length) - (text.length - this.good.length));
      this.input.value = this.good;
      this.input.setSelectionRange(caret, caret);
      return;
    }
    this.good = text;
    this.held = true;
    const n = readNumber(text);
    if (n !== null) this.hooks.type(n);
  };

  private readonly onBlur = (): void => {
    this.hooks.close();
    this.settle();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.hooks.close();
      this.input.blur();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.hooks.cancel();
      this.settle();
      this.input.blur();
      return;
    }
    if (!(isMac ? e.metaKey : e.ctrlKey)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyY') {
      e.preventDefault();
      this.hooks.close();
      this.held = false;
      this.hooks.history(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (!KEEPS_RUN.has(e.code)) this.hooks.close();
  };
}
