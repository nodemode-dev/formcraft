import type { InputMode } from '../../engine/prompt-store';
import { el, setAttr, setClass, setHidden } from '../dom';
import { onLanguage, relabel, t } from '../i18n';

export class ModeSwitch {
  readonly el: HTMLElement;
  private readonly buttons: Record<InputMode, HTMLButtonElement>;

  constructor(private readonly onPick: (mode: InputMode) => void) {
    this.el = el(
      `<span class="fc-seg" role="group" data-en-title="Input mode" title="${t('Input mode')}" aria-label="${t('Input mode')}" hidden>` +
        `<button class="fc-seg-b" type="button" data-mode="keyframe" data-en="Keyframes" aria-pressed="false">${t('Keyframes')}</button>` +
        `<button class="fc-seg-b" type="button" data-mode="reference" data-en="References" aria-pressed="false">${t('References')}</button></span>`,
    );
    this.buttons = {
      keyframe: this.el.querySelector<HTMLButtonElement>('[data-mode="keyframe"]') as HTMLButtonElement,
      reference: this.el.querySelector<HTMLButtonElement>('[data-mode="reference"]') as HTMLButtonElement,
    };
    this.el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-mode]') : null;
      const mode = b?.dataset.mode;
      if (mode === 'keyframe' || mode === 'reference') this.onPick(mode);
    });
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Input mode'));
    });
  }

  set(mode: InputMode, offered: boolean): void {
    setHidden(this.el, !offered);
    for (const [key, button] of Object.entries(this.buttons) as Array<[InputMode, HTMLButtonElement]>) {
      setClass(button, 'is-on', key === mode);
      setAttr(button, 'aria-pressed', key === mode ? 'true' : 'false');
    }
  }
}
