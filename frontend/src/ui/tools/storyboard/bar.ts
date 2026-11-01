import { el, q, setAttr, setClass, setDisabled, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import type { SaveState, Session } from './session';

export interface BarActions {
  rename(): void;
  create(): void;
  open(): void;
  exportFile(): void;
}

const SAVING_DELAY_MS = 400;

const STATE_TEXT: Record<SaveState, string> = {
  new: '',
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Unsaved changes',
  error: 'Not saved',
};

export class Bar {
  readonly el: HTMLElement;
  private readonly name: HTMLElement;
  private readonly state: HTMLElement;
  private readonly exportBtn: HTMLButtonElement;
  private timer = 0;
  private slow = false;

  constructor(
    private readonly session: Session,
    private readonly actions: BarActions,
  ) {
    this.el = el(
      `<header class="fc-sb-bar"><span class="fc-sb-bar-ic">${icon('storyboard', 18)}</span>` +
        `<button class="fc-sb-name" type="button" data-act="rename" data-en-title="Rename storyboard" title="${t('Rename storyboard')}" aria-label="${t('Rename storyboard')}">` +
        `<span class="fc-sb-name-t"></span>${icon('sbPencil', 13)}</button>` +
        `<span class="fc-sb-state" role="status"></span><span class="fc-sb-sp"></span>` +
        `<button class="cv-btn" type="button" data-act="create">${icon('newFile', 14)}<span data-en="New">${t('New')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="open">${icon('folderOpen', 14)}<span data-en="Open...">${t('Open...')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="exportFile">${icon('download', 14)}<span data-en="Export...">${t('Export...')}</span></button></header>`,
    );
    this.name = q(this.el, '.fc-sb-name-t');
    this.state = q(this.el, '.fc-sb-state');
    this.exportBtn = q<HTMLButtonElement>(this.el, '[data-act="exportFile"]');
    this.el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-act]') : null;
      if (b && !b.disabled) this.actions[b.dataset.act as keyof BarActions]();
    });
    session.on(() => this.paint());
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
    this.paint();
  }

  busy(on: boolean): void {
    setDisabled(this.exportBtn, on);
  }

  private paint(): void {
    const s = this.session.state;
    window.clearTimeout(this.timer);
    if (s === 'saving') {
      this.timer = window.setTimeout(() => {
        this.slow = true;
        this.paint();
      }, SAVING_DELAY_MS);
    } else {
      this.slow = false;
    }
    setText(this.name, this.session.name);
    const text = s === 'saving' && this.slow ? 'Saving...' : STATE_TEXT[s];
    setText(this.state, text ? t(text) : '');
    setClass(this.state, 'is-error', s === 'error');
    setClass(this.state, 'is-dirty', s === 'dirty' || s === 'saving');
    setAttr(this.state, 'data-state', s);
  }
}
