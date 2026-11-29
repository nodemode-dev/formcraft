import type { EditStore } from '../../../engine/edit/store';
import type { EditElement, Tick } from '../../../engine/edit/types';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { evalArithmetic } from './arith';
import { epIcon } from './icons';
import { applyParam, insideClip, keyAt, keyValueOf, mapElement } from './link';
import { openColorPicker } from './color';

export type Gesture = ReturnType<EditStore['begin']>;

export interface Env {
  readonly store: EditStore;
  playhead(): Tick;
  id(): string | null;
  cur(): EditElement | null;
}

export interface Row {
  readonly el: HTMLElement;
  sync(e: EditElement): void;
}

export interface Writer<T> {
  preview(g: Gesture, v: T): void;
  commit(v: T): void;
}

let lastProp: { id: string; prop: string } | null = null;

export const lastKeyProp = (): { id: string; prop: string } | null => lastProp;

const noteProp = (id: string | null, prop: string): void => {
  if (id) lastProp = { id, prop };
};

export function paramWriter(env: Env, prop: string): Writer<number | string> {
  return {
    preview(g, v) {
      const id = env.id();
      if (id) g.preview((d) => applyParam(d, id, prop, v, env.playhead()));
    },
    commit(v) {
      const id = env.id();
      noteProp(id, prop);
      const kv = keyValueOf(v);
      if (id && kv !== null) env.store.setParam(id, prop, kv, env.playhead());
    },
  };
}

export function patchWriter<T>(env: Env, label: string, fn: (e: EditElement, v: T) => EditElement): Writer<T> {
  return {
    preview(g, v) {
      const id = env.id();
      if (id) g.preview((d) => mapElement(d, id, (e) => fn(e, v)));
    },
    commit(v) {
      const id = env.id();
      if (id) env.store.transact(label, (d) => mapElement(d, id, (e) => fn(e, v)));
    },
  };
}

const LABEL = (text: string): string => `<span class="fc-ep-label" data-en="${text}">${t(text)}</span>`;

export function rowShell(label: string, body: string, extra = ''): HTMLElement {
  return el(`<div class="fc-ep-row">${LABEL(label)}<span class="fc-ep-ctl">${body}</span><span class="fc-ep-side">${extra}</span></div>`);
}

export function section(title: string): HTMLElement {
  return el(`<div class="fc-ep-section" data-en="${title}">${t(title)}</div>`);
}

export function note(text: string): HTMLElement {
  return el(`<p class="fc-ep-note" data-en="${text}">${t(text)}</p>`);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface NumberOpts {
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  mul?: number;
  prop?: string;
  live?: boolean;
  read(e: EditElement): number;
  writer: Writer<number>;
  gestureLabel?: string;
}

export function numberRow(env: Env, o: NumberOpts): Row {
  const mul = o.mul ?? 1;
  const dec = Math.min(4, Math.max(0, Math.ceil(-Math.log10(o.step * mul) - 1e-9)));
  const fmt = (v: number): string => String(Number((v * mul).toFixed(dec)));
  const key = o.prop ? `<button class="fc-ep-key" type="button" tabindex="-1" aria-label="${t('Keyframe')}">${epIcon('diamond', 14)}</button>` : '';
  const row = rowShell(o.label, `<input class="fc-ep-num" type="text" inputmode="decimal" spellcheck="false" autocomplete="off" aria-label="${t(o.label)}"><span class="fc-ep-unit">${o.unit ?? ''}</span>`, key);
  const input = q<HTMLInputElement>(row, 'input');
  const label = q(row, '.fc-ep-label');
  const keyBtn = o.prop ? q<HTMLButtonElement>(row, '.fc-ep-key') : null;
  let current = 0;
  let gesture: Gesture | null = null;

  const show = (v: number): void => {
    const s = fmt(v);
    if (input.value !== s && document.activeElement !== input) input.value = s;
  };
  const clampValue = (v: number): number => clamp(Number(v.toFixed(6)), o.min, o.max);

  const scrub = (target: HTMLElement, wasFocused: () => boolean): void => {
    target.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || wasFocused()) return;
      const e0 = env.cur();
      if (!e0) return;
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const v0 = current;
      const unitPerPx = o.step * Math.max(1, Math.min(10, (o.max - o.min) / 400));
      let moved = false;
      const move = (m: PointerEvent): void => {
        const dx = m.clientX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        const fine = m.altKey ? 0.1 : m.shiftKey ? 10 : 1;
        if (!moved) {
          moved = true;
          if (o.live !== false) gesture = env.store.begin(o.gestureLabel ?? o.label);
        }
        const raw = v0 + dx * unitPerPx * fine;
        const v = clampValue(Math.round(raw / o.step) * o.step);
        current = v;
        input.value = fmt(v);
        if (gesture) o.writer.preview(gesture, v);
      };
      const done = (u: PointerEvent): void => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', done);
        target.removeEventListener('pointercancel', done);
        if (target.hasPointerCapture(u.pointerId)) target.releasePointerCapture(u.pointerId);
        if (!moved) {
          input.focus();
          input.select();
          return;
        }
        if (gesture) {
          if (u.type === 'pointercancel') gesture.abort();
          else gesture.commit();
          gesture = null;
        } else if (u.type !== 'pointercancel') o.writer.commit(current);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', done);
      target.addEventListener('pointercancel', done);
    });
  };
  scrub(label, () => false);
  scrub(input, () => document.activeElement === input);
  label.classList.add('is-scrub');

  const submit = (): void => {
    const parsed = evalArithmetic(input.value);
    const e = env.cur();
    if (parsed === null || !e) {
      input.value = fmt(current);
      return;
    }
    const v = clampValue(parsed / mul);
    current = v;
    input.value = fmt(v);
    o.writer.commit(v);
  };
  input.addEventListener('change', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = fmt(current);
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = evalArithmetic(input.value) ?? current * mul;
      input.value = String(Number((base + (e.key === 'ArrowUp' ? 1 : -1) * o.step * mul * (e.shiftKey ? 10 : 1)).toFixed(dec)));
    }
  });
  input.addEventListener('focus', () => {
    input.select();
    if (o.prop) noteProp(env.id(), o.prop);
  });

  if (keyBtn && o.prop) {
    const prop = o.prop;
    keyBtn.addEventListener('click', () => {
      const id = env.id();
      noteProp(id, prop);
      if (id) env.store.toggleKey(id, prop, env.playhead());
    });
  }

  return {
    el: row,
    sync(e) {
      current = o.read(e);
      show(current);
      if (keyBtn && o.prop) {
        const inside = insideClip(e, env.playhead());
        const has = keyAt(e, o.prop, env.playhead(), env.store.doc.fps) !== null;
        setDisabled(keyBtn, !inside);
        setClass(keyBtn, 'is-on', has);
        setClass(keyBtn, 'is-anim', (e.anim[o.prop]?.keys.length ?? 0) > 0);
        setAttr(keyBtn, 'aria-pressed', String(has));
        setAttr(keyBtn, 'title', inside ? (has ? t('Remove keyframe') : t('Add keyframe')) : t('Move the playhead onto the clip to set a keyframe.'));
      }
    },
  };
}

export function toggleRow(label: string, read: (e: EditElement) => boolean, write: (on: boolean) => void): Row {
  const row = rowShell(label, `<button class="fc-ep-switch" type="button" role="switch" aria-checked="false" aria-label="${t(label)}"><span></span></button>`);
  const btn = q<HTMLButtonElement>(row, '.fc-ep-switch');
  btn.addEventListener('click', () => write(btn.getAttribute('aria-checked') !== 'true'));
  return {
    el: row,
    sync(e) {
      const on = read(e);
      setAttr(btn, 'aria-checked', String(on));
      setClass(btn, 'is-on', on);
    },
  };
}

export interface Choice {
  value: string;
  label: string;
  icon?: string;
}

export function selectRow(label: string, choices: readonly Choice[], read: (e: EditElement) => string, write: (v: string) => void): Row {
  const options = choices.map((c) => `<option value="${c.value}">${t(c.label)}</option>`).join('');
  const row = rowShell(label, `<select class="fc-ep-select" aria-label="${t(label)}">${options}</select>`);
  const select = q<HTMLSelectElement>(row, 'select');
  select.addEventListener('change', () => write(select.value));
  return {
    el: row,
    sync(e) {
      const v = read(e);
      if (select.value !== v && document.activeElement !== select) select.value = v;
    },
  };
}

export function segRow(label: string, choices: readonly Choice[], read: (e: EditElement) => string, write: (v: string) => void, host?: HTMLElement): Row {
  const buttons = choices
    .map((c) => `<button class="fc-ep-seg-btn" type="button" data-v="${c.value}" aria-pressed="false" title="${t(c.label)}" aria-label="${t(c.label)}">${c.icon ? epIcon(c.icon, 14) : `<span>${t(c.label)}</span>`}</button>`)
    .join('');
  const row = host ?? rowShell(label, `<span class="fc-ep-seg" role="group" aria-label="${t(label)}">${buttons}</span>`);
  const seg = q(row, '.fc-ep-seg');
  seg.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLElement>('.fc-ep-seg-btn');
    if (b?.dataset.v) write(b.dataset.v);
  });
  return {
    el: row,
    sync(e) {
      const v = read(e);
      for (const b of Array.from(seg.children) as HTMLElement[]) {
        const on = b.dataset.v === v;
        setClass(b, 'is-on', on);
        setAttr(b, 'aria-pressed', String(on));
      }
    },
  };
}

export function iconToggles(label: string, items: ReadonlyArray<{ id: string; icon: string; label: string; read(e: EditElement): boolean; write(on: boolean): void }>): Row {
  const buttons = items.map((i) => `<button class="fc-ep-seg-btn" type="button" data-id="${i.id}" aria-pressed="false" title="${t(i.label)}" aria-label="${t(i.label)}">${epIcon(i.icon, 14)}</button>`).join('');
  const row = rowShell(label, `<span class="fc-ep-seg" role="group" aria-label="${t(label)}">${buttons}</span>`);
  const seg = q(row, '.fc-ep-seg');
  seg.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLElement>('.fc-ep-seg-btn');
    const item = items.find((i) => i.id === b?.dataset.id);
    if (b && item) item.write(b.getAttribute('aria-pressed') !== 'true');
  });
  return {
    el: row,
    sync(e) {
      for (const b of Array.from(seg.children) as HTMLElement[]) {
        const item = items.find((i) => i.id === b.dataset.id);
        const on = item ? item.read(e) : false;
        setClass(b, 'is-on', on);
        setAttr(b, 'aria-pressed', String(on));
      }
    },
  };
}

export function textRow(env: Env, label: string, multiline: boolean, read: (e: EditElement) => string, writer: Writer<string>): Row {
  const body = multiline
    ? `<textarea class="fc-ep-text" rows="3" spellcheck="false" aria-label="${t(label)}"></textarea>`
    : `<input class="fc-ep-text" type="text" spellcheck="false" autocomplete="off" aria-label="${t(label)}">`;
  const row = rowShell(label, body);
  row.classList.toggle('is-block', multiline);
  const field = q<HTMLInputElement | HTMLTextAreaElement>(row, '.fc-ep-text');
  let gesture: Gesture | null = null;
  let before = '';
  field.addEventListener('focus', () => {
    before = field.value;
    gesture = null;
  });
  field.addEventListener('input', () => {
    if (!gesture) gesture = env.store.begin(label);
    writer.preview(gesture, field.value);
  });
  const finish = (): void => {
    if (!gesture) return;
    if (field.value === before) gesture.abort();
    else gesture.commit();
    gesture = null;
  };
  field.addEventListener('blur', finish);
  field.addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent;
    if (e.key === 'Escape') {
      field.value = before;
      if (gesture) {
        gesture.abort();
        gesture = null;
      }
      field.blur();
    } else if (e.key === 'Enter' && !multiline) {
      e.preventDefault();
      field.blur();
    }
  });
  return {
    el: row,
    sync(e) {
      const v = read(e);
      if (field.value !== v && document.activeElement !== field) field.value = v;
    },
  };
}

export interface ColorOpts {
  label: string;
  prop?: string;
  read(e: EditElement): string;
  writer: Writer<string>;
}

export function colorRow(env: Env, o: ColorOpts): Row {
  const key = o.prop ? `<button class="fc-ep-key" type="button" tabindex="-1" aria-label="${t('Keyframe')}">${epIcon('diamond', 14)}</button>` : '';
  const row = rowShell(o.label, `<button class="fc-ep-swatch" type="button" aria-label="${t(o.label)}"><span class="fc-ep-swatch-fill"></span></button><input class="fc-ep-hex" type="text" spellcheck="false" autocomplete="off" maxlength="9" aria-label="${t(o.label)} HEX">`, key);
  const swatch = q<HTMLButtonElement>(row, '.fc-ep-swatch');
  const fill = q(row, '.fc-ep-swatch-fill');
  const hex = q<HTMLInputElement>(row, '.fc-ep-hex');
  const keyBtn = o.prop ? q<HTMLButtonElement>(row, '.fc-ep-key') : null;
  let current = '#000000';
  let gesture: Gesture | null = null;
  const paint = (c: string): void => {
    current = c;
    if (fill.style.getPropertyValue('--c') !== c) fill.style.setProperty('--c', c);
    if (hex.value !== c && document.activeElement !== hex) hex.value = c.toUpperCase();
  };
  const handlers = {
    begin: (): void => {
      if (!gesture) gesture = env.store.begin(o.label);
    },
    change: (c: string): void => {
      if (!gesture) gesture = env.store.begin(o.label);
      o.writer.preview(gesture, c);
      paint(c);
    },
    end: (): void => {
      gesture?.commit();
      gesture = null;
    },
  };
  swatch.addEventListener('click', () => openColorPicker(swatch, current, handlers));
  hex.addEventListener('change', () => {
    const v = hex.value.trim();
    const norm = /^#?[0-9a-fA-F]{3,8}$/.test(v) ? (v.startsWith('#') ? v : `#${v}`) : null;
    if (!norm || ![4, 5, 7, 9].includes(norm.length)) {
      hex.value = current.toUpperCase();
      return;
    }
    handlers.begin();
    handlers.change(norm.toLowerCase());
    handlers.end();
  });
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') hex.blur();
  });
  if (keyBtn && o.prop) {
    const prop = o.prop;
    keyBtn.addEventListener('click', () => {
      const id = env.id();
      if (id) env.store.toggleKey(id, prop, env.playhead());
    });
  }
  return {
    el: row,
    sync(e) {
      paint(o.read(e));
      if (keyBtn && o.prop) {
        const inside = insideClip(e, env.playhead());
        const has = keyAt(e, o.prop, env.playhead(), env.store.doc.fps) !== null;
        setDisabled(keyBtn, !inside);
        setClass(keyBtn, 'is-on', has);
        setClass(keyBtn, 'is-anim', (e.anim[o.prop]?.keys.length ?? 0) > 0);
        setAttr(keyBtn, 'title', inside ? (has ? t('Remove keyframe') : t('Add keyframe')) : t('Move the playhead onto the clip to set a keyframe.'));
      }
    },
  };
}

export function buttonRow(label: string, text: string, run: () => void): { el: HTMLElement; button: HTMLButtonElement } {
  const row = rowShell(label, `<button class="fc-ep-btn" type="button">${t(text)}</button>`);
  const button = q<HTMLButtonElement>(row, 'button');
  button.addEventListener('click', run);
  return { el: row, button };
}

export function showIf(row: Row | HTMLElement, on: boolean): void {
  setHidden(row instanceof HTMLElement ? row : row.el, !on);
}

export { setText };
