import { el, q, setChecked, setHtml, setText, setTitle, setValue } from './dom';
import { icon } from './icons';
import { t } from './i18n';

export interface Row<T> { el: HTMLElement; set(v: T): void }

export const fmt = (v: number): string => String(Number(v.toFixed(3)));

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function labelled(root: HTMLElement, label: string): HTMLElement {
  const span = q(root, 'span');
  span.dataset.en = label;
  setText(span, t(label));
  return span;
}

export interface SliderLimits { min?: number; max?: number; def?: number; log?: boolean }

export function sliderRow(label: string, min: number, max: number, step: number, onInput: (v: number) => void, limits: SliderLimits = {}): Row<number> {
  const lo = limits.min ?? min;
  const hi = limits.max ?? max;
  const log = limits.log === true && min > 0 && max > min;
  const toPos = (v: number): number => (log ? Math.round((1000 * Math.log(clamp(v, min, max) / min)) / Math.log(max / min)) : v);
  const fromPos = (p: number): number => (log ? clamp(Number((min * Math.pow(max / min, p / 1000)).toPrecision(3)), min, max) : p);
  const root = el(
    `<div class="cv-field cv-slider"><span></span><div class="cv-slider-ctl"><input type="range" min="${log ? 0 : min}" max="${log ? 1000 : max}" step="${log ? 1 : step}">` +
      `<input class="cv-num" type="number" min="${lo}" max="${hi}" step="${step}"></div></div>`,
  );
  const lab = labelled(root, label);
  const range = q<HTMLInputElement>(root, 'input[type="range"]');
  const box = q<HTMLInputElement>(root, 'input.cv-num');
  range.setAttribute('aria-label', t(label));
  box.setAttribute('aria-label', `${t(label)} ${t('value')}`);
  const fill = (): void => {
    const base = Number(range.min);
    const span = Number(range.max) - base;
    const pct = `${span > 0 ? clamp(((range.valueAsNumber - base) / span) * 100, 0, 100) : 0}%`;
    if (range.style.getPropertyValue('--pct') !== pct) range.style.setProperty('--pct', pct);
  };
  range.addEventListener('input', () => {
    fill();
    const v = fromPos(range.valueAsNumber);
    box.value = fmt(v);
    onInput(v);
  });
  box.addEventListener('change', () => {
    const raw = box.valueAsNumber;
    if (!Number.isFinite(raw)) return;
    const v = clamp(raw, lo, hi);
    box.value = fmt(v);
    range.value = String(toPos(v));
    fill();
    onInput(v);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      box.blur();
    }
  });
  if (limits.def !== undefined) {
    const def = limits.def;
    const reset = (): void => {
      range.value = String(toPos(def));
      fill();
      box.value = fmt(def);
      onInput(def);
    };
    lab.addEventListener('dblclick', reset);
    range.addEventListener('dblclick', reset);
    lab.dataset.enTitle = 'Double-click to reset';
    setTitle(lab, t('Double-click to reset'));
  }
  let scrub: { x: number; v: number; id: number; on: boolean } | null = null;
  lab.classList.add('cv-scrub');
  lab.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    scrub = { x: e.clientX, v: range.valueAsNumber, id: e.pointerId, on: false };
    lab.setPointerCapture(e.pointerId);
  });
  lab.addEventListener('pointermove', (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    const dx = e.clientX - scrub.x;
    if (!scrub.on) {
      if (Math.abs(dx) < 3) return;
      scrub.on = true;
    }
    const per = ((log ? 1000 : max - min) / 250) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
    range.value = log ? String(clamp(Math.round(scrub.v + dx * per), 0, 1000)) : String(clamp(Number((Math.round((scrub.v + dx * per) / step) * step).toFixed(6)), min, max));
    range.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const endScrub = (e: PointerEvent): void => {
    if (lab.hasPointerCapture(e.pointerId)) lab.releasePointerCapture(e.pointerId);
    scrub = null;
  };
  lab.addEventListener('pointerup', endScrub);
  lab.addEventListener('pointercancel', endScrub);
  fill();
  return {
    el: root,
    set(v) {
      const pos = String(toPos(v));
      if (range.value !== pos) range.value = pos;
      fill();
      setValue(box, fmt(v));
    },
  };
}

export function selectRow(label: string, options: ReadonlyArray<readonly [string, string]>, onChange: (v: string) => void): Row<string> {
  const root = el('<label class="cv-field"><span></span><select class="cv-input"></select></label>');
  labelled(root, label);
  const sel = q<HTMLSelectElement>(root, 'select');
  for (const [value, text] of options) {
    const o = document.createElement('option');
    o.value = value;
    o.dataset.en = text;
    o.textContent = t(text);
    sel.append(o);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return {
    el: root,
    set(v) {
      if (sel.value !== v) sel.value = v;
    },
  };
}

export function checkRow(label: string, onChange: (v: boolean) => void): Row<boolean> {
  const root = el('<label class="cv-field cv-check"><span></span><input type="checkbox"></label>');
  labelled(root, label);
  const box = q<HTMLInputElement>(root, 'input');
  box.addEventListener('change', () => onChange(box.checked));
  return { el: root, set: (v) => setChecked(box, v) };
}

const TOGGLE_TRACK = '<span class="cv-toggle-track"><span class="cv-toggle-knob"></span></span>';

export function toggleRow(label: string, onChange: (v: boolean) => void): Row<boolean> {
  const root = el(`<label class="cv-field cv-toggle-row"><span></span><span class="cv-toggle"><input type="checkbox">${TOGGLE_TRACK}</span></label>`);
  labelled(root, label);
  const box = q<HTMLInputElement>(root, 'input');
  box.addEventListener('change', () => onChange(box.checked));
  return { el: root, set: (v) => setChecked(box, v) };
}

export function colorRow(label: string, onChange: (hex: string) => void): Row<string> {
  const root = el('<label class="cv-field"><span></span><input class="cv-input cv-color" type="color"></label>');
  labelled(root, label);
  const input = q<HTMLInputElement>(root, 'input');
  input.addEventListener('input', () => onChange(input.value));
  return { el: root, set: (v) => setValue(input, v) };
}

export function numberRow(label: string, min: number, max: number, step: number, onChange: (v: number) => void): Row<number> & { input: HTMLInputElement } {
  const root = el(`<label class="cv-field"><span></span><input class="cv-input" type="number" min="${min}" max="${max}" step="${step}"></label>`);
  labelled(root, label);
  const input = q<HTMLInputElement>(root, 'input');
  input.addEventListener('input', () => {
    const v = input.valueAsNumber;
    if (Number.isFinite(v)) onChange(v);
  });
  return { el: root, input, set: (v) => setValue(input, fmt(v)) };
}

export interface TextOptions { placeholder?: string; maxLength?: number; live?: boolean }

export function textRow(label: string, onChange: (v: string) => void, opts: TextOptions = {}): Row<string> & { input: HTMLInputElement; setPlaceholder(text: string): void } {
  const root = el('<label class="cv-field"><span></span><input class="cv-input" type="text" spellcheck="false" autocomplete="off"></label>');
  labelled(root, label);
  const input = q<HTMLInputElement>(root, 'input');
  if (opts.maxLength) input.maxLength = opts.maxLength;
  const setPlaceholder = (text: string): void => {
    input.dataset.enPh = text;
    if (input.placeholder !== t(text)) input.placeholder = t(text);
  };
  if (opts.placeholder) setPlaceholder(opts.placeholder);
  input.addEventListener(opts.live ? 'input' : 'change', () => onChange(input.value));
  return { el: root, input, set: (v) => setValue(input, v), setPlaceholder };
}

export function passwordRow(label: string, onChange: (v: string) => void, opts: TextOptions = {}): Row<string> & { input: HTMLInputElement; setPlaceholder(text: string): void } {
  const root = el(
    '<div class="cv-field"><span></span><div class="cv-pw"><input class="cv-input" type="password" spellcheck="false" autocomplete="off" autocapitalize="off">' +
      '<button class="cv-icon-btn" type="button" data-reveal></button></div></div>',
  );
  labelled(root, label);
  const input = q<HTMLInputElement>(root, 'input');
  const reveal = q<HTMLButtonElement>(root, '[data-reveal]');
  input.setAttribute('aria-label', t(label));
  if (opts.maxLength) input.maxLength = opts.maxLength;
  const paint = (): void => {
    const shown = input.type === 'text';
    setHtml(reveal, icon(shown ? 'eyeOff' : 'eye', 16), shown ? 'off' : 'on');
    reveal.dataset.enTitle = shown ? 'Hide' : 'Show';
    setTitle(reveal, t(shown ? 'Hide' : 'Show'));
    reveal.setAttribute('aria-label', t(shown ? 'Hide' : 'Show'));
    reveal.setAttribute('aria-pressed', String(shown));
  };
  reveal.addEventListener('click', () => {
    input.type = input.type === 'text' ? 'password' : 'text';
    paint();
  });
  const setPlaceholder = (text: string): void => {
    input.dataset.enPh = text;
    if (input.placeholder !== t(text)) input.placeholder = t(text);
  };
  if (opts.placeholder) setPlaceholder(opts.placeholder);
  input.addEventListener(opts.live ? 'input' : 'change', () => onChange(input.value));
  paint();
  return {
    el: root,
    input,
    set(v) {
      setValue(input, v);
      if (!v && input.type === 'text') {
        input.type = 'password';
        paint();
      }
    },
    setPlaceholder,
  };
}
