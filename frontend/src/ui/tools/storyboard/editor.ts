import { el, q, setAttr, setClass, setDisabled, setText, setValue } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { MAX_SEC, MIN_SEC, TEXT_MAX, TITLE_MAX, type TextField } from './model';
import type { Store } from './store';

export interface EditorActions {
  file(): void;
  library(): void;
  sketch(): void;
  clearImage(): void;
  remove(): void;
}

const FIELDS: ReadonlyArray<{ key: TextField; label: string; hint: string; rows: number }> = [
  { key: 'title', label: 'Title', hint: 'Name this shot', rows: 0 },
  { key: 'dialogue', label: 'Dialogue', hint: 'What is said', rows: 2 },
  { key: 'action', label: 'Action', hint: 'What happens on screen', rows: 2 },
  { key: 'notes', label: 'Notes', hint: 'Anything the crew should know', rows: 2 },
];

export class Editor {
  readonly el: HTMLElement;
  private readonly inputs = new Map<TextField, HTMLInputElement | HTMLTextAreaElement>();
  private readonly length: HTMLInputElement;
  private readonly head: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly controls: HTMLButtonElement[];
  private bound: string | null = null;

  constructor(
    private readonly store: Store,
    private readonly actions: EditorActions,
  ) {
    const rows = FIELDS.map((f) => {
      const control =
        f.rows === 0
          ? `<input class="cv-input" type="text" maxlength="${TITLE_MAX}" spellcheck="false" autocomplete="off" data-field="${f.key}" data-en-ph="${f.hint}" placeholder="${t(f.hint)}">`
          : `<textarea class="cv-input fc-sb-area" rows="${f.rows}" maxlength="${TEXT_MAX}" data-field="${f.key}" data-en-ph="${f.hint}" placeholder="${t(f.hint)}"></textarea>`;
      return `<label class="fc-sb-f"><span data-en="${f.label}">${t(f.label)}</span>${control}</label>`;
    }).join('');
    this.el = el(
      `<aside class="fc-sb-meta is-idle" aria-label="${t('Shot details')}">` +
        `<div class="fc-sb-meta-head"><span class="fc-sb-meta-n"></span>` +
        `<button class="cv-icon-btn fc-sb-remove" type="button" data-act="remove" data-en-title="Remove shot" title="${t('Remove shot')}" aria-label="${t('Remove shot')}">${icon('trash', 15)}</button></div>${rows}` +
        `<label class="fc-sb-f fc-sb-f-len"><span data-en="Length in seconds">${t('Length in seconds')}</span>` +
        `<input class="cv-input" type="number" step="0.5" min="${MIN_SEC}" max="${MAX_SEC}" data-field="length"></label>` +
        `<div class="fc-sb-f"><span data-en="Picture">${t('Picture')}</span><div class="fc-sb-imgbtns">` +
        `<button class="cv-btn" type="button" data-act="file">${icon('upload', 14)}<span data-en="From file...">${t('From file...')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="library">${icon('library', 14)}<span data-en="From library...">${t('From library...')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="sketch">${icon('sbPencil', 14)}<span data-en="Sketch">${t('Sketch')}</span></button>` +
        `<button class="cv-btn cv-btn-ghost" type="button" data-act="clearImage">${icon('close', 14)}<span data-en="Clear picture">${t('Clear picture')}</span></button></div></div></aside>`,
    );
    this.head = q(this.el, '.fc-sb-meta-n');
    this.length = q<HTMLInputElement>(this.el, '[data-field="length"]');
    this.clear = q<HTMLButtonElement>(this.el, '[data-act="clearImage"]');
    this.controls = Array.from(this.el.querySelectorAll<HTMLButtonElement>('button'));
    for (const f of FIELDS) this.inputs.set(f.key, q<HTMLInputElement | HTMLTextAreaElement>(this.el, `[data-field="${f.key}"]`));
    this.el.addEventListener('input', (e) => this.typed(e));
    this.el.addEventListener('change', (e) => this.settled(e));
    this.el.addEventListener('focusin', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) this.store.pause();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.target.blur();
    });
    this.el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-act]') : null;
      if (!b || b.disabled) return;
      this.actions[b.dataset.act as keyof EditorActions]();
    });
    store.on('reset', () => this.fill(true));
    store.on('select', () => this.fill(false));
    store.on('shots', (kind, id) => {
      if (id !== this.bound) return;
      if (kind === 'duration' || kind === 'image') this.fill(false);
    });
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Shot details'));
      this.fill(false);
    });
    this.fill(true);
  }

  focusTitle(): void {
    this.inputs.get('title')?.focus();
  }

  private fill(force: boolean): void {
    const shot = this.store.selected;
    const changed = (shot?.id ?? null) !== this.bound;
    this.bound = shot?.id ?? null;
    setClass(this.el, 'is-idle', !shot);
    if (!shot) {
      setText(this.head, t('No shot selected'));
      for (const input of this.inputs.values()) setValue(input, '');
      setValue(this.length, '');
      for (const b of this.controls) setDisabled(b, true);
      return;
    }
    setText(this.head, t('Shot {n}').replace('{n}', String(this.store.index + 1)));
    for (const [key, input] of this.inputs) {
      if (changed || force) input.value = shot[key];
      else setValue(input, shot[key]);
    }
    if (changed || force) this.length.value = String(shot.duration);
    else setValue(this.length, String(shot.duration));
    for (const b of this.controls) setDisabled(b, false);
    setDisabled(this.clear, !shot.image);
  }

  private typed(e: Event): void {
    const target = e.target;
    if (!this.bound || !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const key = target.dataset.field;
    if (key === 'length') {
      const v = (target as HTMLInputElement).valueAsNumber;
      if (Number.isFinite(v) && v >= MIN_SEC) this.store.setDuration(this.bound, v);
      return;
    }
    if (key === 'title' || key === 'dialogue' || key === 'action' || key === 'notes') this.store.setText(this.bound, key, target.value);
  }

  private settled(e: Event): void {
    if (!this.bound || e.target !== this.length) return;
    const v = this.length.valueAsNumber;
    if (Number.isFinite(v)) this.store.setDuration(this.bound, v);
    const shot = this.store.selected;
    if (shot) this.length.value = String(shot.duration);
  }
}
