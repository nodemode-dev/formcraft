import { optionLabel, unsetLabel, valueLabel } from '../../engine/labels';
import { models } from '../../engine/models';
import type { ModelOption, WindowModel } from '../../io/api';
import { el, patchList, q, setAttr, setChecked, setClass, setDisabled, setHidden, setHtml, setStyleVar, setText, setTitle, setValue } from '../dom';
import { onLanguage, relabel, t } from '../i18n';
import { icon } from '../icons';
import { PickPop } from './pick-pop';
import '../../styles/picker.css';

const COLS = 4;
const SLIDER_STEPS = 1000;
const UNSET = '_';

const OWNED = new Set([
  'aspectRatio',
  'resolution',
  'quality',
  'outputFormat',
  'count',
  'durationSec',
  'audio',
  'instrumental',
  'loop',
  'style',
  'lyrics',
  'bpm',
  'musicalKey',
  'sampleRate',
  'speed',
  'volume',
  'pitch',
  'horizontalAngle',
  'verticalAngle',
  'zoom',
]);

const MORE_ORDER = ['negativePrompt', 'seed', 'background', 'voice', 'bitrate', 'guidance', 'steps', 'strength', 'safetyTolerance', 'promptEnhance', 'cameraFixed', 'textured', 'pbr', 'topology', 'faceCount', 'outputMeshFormat', 'splatCount'];

const LONG_TEXT = new Set(['negativePrompt', 'lyrics']);

const FITS: Record<string, (o: ModelOption) => boolean> = {
  aspectRatio: (o) => o.type === 'enum',
  resolution: (o) => o.type === 'enum',
  quality: (o) => o.type === 'enum',
  outputFormat: (o) => o.type === 'enum',
  count: (o) => o.type === 'int' || o.type === 'enum',
  durationSec: (o) => o.type === 'int' || o.type === 'number' || o.type === 'enum',
  audio: (o) => o.type === 'bool',
  instrumental: (o) => o.type === 'bool',
  loop: (o) => o.type === 'bool',
  style: (o) => o.type === 'string',
  lyrics: (o) => o.type === 'string',
};

const claimed = (o: ModelOption): boolean => OWNED.has(o.key) && !o.advanced && (FITS[o.key]?.(o) ?? true);

interface Ctx {
  option(key: string): ModelOption | undefined;
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  shown(key: string): boolean;
  primary(key: string): boolean;
  model(): WindowModel | null;
}

interface Pill {
  readonly el: HTMLElement;
  sync(): void;
}

interface Row {
  readonly el: HTMLElement;
  sync(o: ModelOption, v: unknown): void;
}

interface Choice {
  id: string;
  value: unknown;
  label: string;
}

const same = (a: unknown, b: unknown): boolean => a === b || (typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b));

function labelFor(o: ModelOption, v: unknown): string {
  if (v === undefined) return t(unsetLabel(o.key, o.required === true));
  const custom = o.labels?.[String(v)];
  return custom ? t(custom) : t(valueLabel(o.key, v));
}

function titleFor(o: ModelOption): string {
  return t(o.label ?? optionLabel(o.key));
}

function paintLab(lab: HTMLElement, o: ModelOption, v: unknown): void {
  setText(lab, titleFor(o));
  setClass(lab, 'is-req', o.required === true);
  setClass(lab, 'is-need', o.required === true && v === undefined);
}

function choicesOf(o: ModelOption): Choice[] {
  const list: Choice[] = (o.values ?? []).map((v) => ({ id: String(v), value: v, label: labelFor(o, v) }));
  const hasAuto = list.some((c) => c.id === 'auto');
  if (o.default === undefined && o.key !== 'count' && !hasAuto && !o.required) list.unshift({ id: UNSET, value: undefined, label: labelFor(o, undefined) });
  return list;
}

function idOf(list: Choice[], v: unknown): string {
  if (v === undefined) return list.some((c) => c.id === UNSET) ? UNSET : '';
  return list.find((c) => same(c.value, v))?.id ?? '';
}

function ratioParts(value: unknown): [string, string] | null {
  const m = typeof value === 'string' ? /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value) : null;
  return m ? [m[1], m[2]] : null;
}

function shapeHtml(value: unknown): string {
  const r = ratioParts(value);
  return r
    ? `<span class="fc-ar-box"><span class="fc-ar" style="--w:${r[0]};--h:${r[1]}"></span></span>`
    : '<span class="fc-ar-box"><span class="fc-ar is-auto"></span></span>';
}

function isSet(o: ModelOption, v: unknown): boolean {
  return v !== undefined && !same(v, o.default);
}

function spanOf(o: ModelOption): { lo: number; hi: number; step: number } | null {
  if (o.min === undefined || o.max === undefined || !(o.max > o.min)) return null;
  const span = o.max - o.min;
  const step = o.step && o.step > 0 ? o.step : o.type === 'int' ? 1 : span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1;
  return { lo: o.min, hi: o.max, step };
}

function numberList(o: ModelOption): number[] {
  if (o.type === 'enum') {
    return Array.from(new Set((o.values ?? []).filter((v): v is number => typeof v === 'number'))).sort((a, b) => a - b);
  }
  const lo = o.min ?? 1;
  const hi = o.max ?? lo;
  const step = o.step && o.step > 0 ? o.step : 1;
  const out: number[] = [];
  for (let n = lo; n <= hi && out.length < 64; n += step) out.push(Number(n.toFixed(6)));
  return out;
}

class Stack {
  readonly el = el('<span class="fc-stack"><span class="fc-stack-g"></span><span class="fc-stack-cur"></span></span>');
  private readonly ghosts = q(this.el, '.fc-stack-g');
  private readonly cur = q(this.el, '.fc-stack-cur');

  set(candidates: readonly string[], current: string): void {
    patchList(this.ghosts, Array.from(new Set(candidates)), {
      key: (s) => s,
      create: (s) => {
        const n = el('<span></span>');
        n.textContent = s;
        return n;
      },
      update: () => undefined,
    });
    setText(this.cur, current);
  }
}

class ChoicePill implements Pill {
  readonly el: HTMLButtonElement;
  private readonly pop: PickPop;
  private readonly body: HTMLElement;
  private readonly stack = new Stack();
  private readonly pre: HTMLElement | null;
  private readonly shape: HTMLElement | null;
  private items: Choice[] = [];

  constructor(
    private readonly ctx: Ctx,
    private readonly key: string,
    private readonly cfg: { prefix?: string; grid?: boolean; shapes?: boolean },
  ) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill" type="button" aria-haspopup="menu" aria-expanded="false" hidden>` +
        (cfg.shapes ? '<span class="fc-ar-box"><span class="fc-ar"></span></span>' : '') +
        (cfg.prefix ? '<span class="fc-pill-pre"></span>' : '') +
        `<span class="fc-pill-val"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>`,
    );
    q(this.el, '.fc-pill-val').appendChild(this.stack.el);
    this.pre = cfg.prefix ? q(this.el, '.fc-pill-pre') : null;
    this.shape = cfg.shapes ? q(this.el, '.fc-ar') : null;
    this.body = el(`<div class="fc-choice${cfg.grid ? ' is-grid' : ''}" role="menu"></div>`);
    this.pop = new PickPop({ anchor: this.el, label: optionLabel(key), className: 'fc-choice-pop', prefer: 'up' });
    this.pop.el.appendChild(this.body);
    this.el.addEventListener('click', () => this.pop.toggle(() => this.current()));
    this.el.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !this.pop.isOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.pop.open(() => this.current());
      }
    });
    this.body.addEventListener('click', (e) => {
      const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-choice-item') : null;
      const hit = this.items.find((c) => c.id === item?.dataset.key);
      if (!hit) return;
      this.pop.close(true);
      this.ctx.set(this.key, hit.value);
    });
    this.body.addEventListener('keydown', (e) => this.onKey(e));
  }

  sync(): void {
    const o = this.ctx.option(this.key);
    this.items = o ? choicesOf(o) : [];
    const show = !!o && this.ctx.primary(this.key) && this.items.length >= 2;
    setHidden(this.el, !show);
    if (!o || !show) {
      this.pop.close();
      return;
    }
    const v = this.ctx.get(this.key);
    const chosen = idOf(this.items, v);
    patchList(this.body, this.items, {
      key: (c) => c.id,
      create: (c) => this.makeItem(c, chosen),
      update: (n, c) => this.paintItem(n, c, chosen),
    });
    const label = labelFor(o, v);
    this.stack.set(o.required ? [...this.items.map((c) => c.label), t(unsetLabel(o.key, true))] : this.items.map((c) => c.label), label);
    setClass(this.el, 'is-need', o.required === true && v === undefined);
    if (this.pre) setText(this.pre, t(this.cfg.prefix ?? ''));
    if (this.shape) {
      const r = ratioParts(v);
      setStyleVar(this.shape, '--w', r ? r[0] : '1');
      setStyleVar(this.shape, '--h', r ? r[1] : '1');
      setClass(this.shape, 'is-auto', !r);
    }
    setAttr(this.el, 'aria-label', `${titleFor(o)}: ${label}`);
    setTitle(this.el, `${titleFor(o)}: ${label}`);
  }

  private makeItem(c: Choice, chosen: string): HTMLElement {
    const n = el(
      `<button class="fc-choice-item" type="button" role="menuitemradio" aria-checked="false">${this.cfg.shapes ? shapeHtml(c.value) : ''}` +
        `<span class="fc-choice-lab"></span><span class="fc-choice-tick">${icon('check', 14)}</span></button>`,
    );
    this.paintItem(n, c, chosen);
    return n;
  }

  private paintItem(n: HTMLElement, c: Choice, chosen: string): void {
    setText(q(n, '.fc-choice-lab'), c.label);
    setAttr(n, 'aria-checked', String(c.id === chosen));
    setClass(n, 'is-chosen', c.id === chosen);
  }

  private current(): HTMLElement | null {
    return this.body.querySelector<HTMLElement>('[aria-checked="true"]') ?? this.body.querySelector<HTMLElement>('.fc-choice-item');
  }

  private onKey(e: KeyboardEvent): void {
    const items = Array.from(this.body.querySelectorAll<HTMLElement>('.fc-choice-item'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    const grid = !!this.cfg.grid;
    let next: number;
    switch (e.key) {
      case 'ArrowDown':
        next = at < 0 ? 0 : at + (grid ? COLS : 1);
        break;
      case 'ArrowUp':
        next = at < 0 ? 0 : at - (grid ? COLS : 1);
        break;
      case 'ArrowRight':
        next = at + 1;
        break;
      case 'ArrowLeft':
        next = at - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    items[Math.min(items.length - 1, Math.max(0, next))]?.focus();
  }
}

class CountPill implements Pill {
  readonly el: HTMLElement;
  private readonly stack = new Stack();
  private readonly less: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private list: number[] = [];
  private at = 0;

  constructor(private readonly ctx: Ctx) {
    this.el = el(
      `<span class="fc-pill fc-stepper" role="group" hidden>` +
        `<button class="fc-step" type="button" data-en-title="Fewer">${icon('minus', 12)}</button>` +
        `<span class="fc-pill-pre">×</span><span class="fc-pill-val" role="status"></span>` +
        `<button class="fc-step" type="button" data-en-title="More">${icon('plus', 12)}</button></span>`,
    );
    const [less, more] = Array.from(this.el.querySelectorAll<HTMLButtonElement>('.fc-step'));
    this.less = less;
    this.more = more;
    q(this.el, '.fc-pill-val').appendChild(this.stack.el);
    relabel(this.el);
    less.addEventListener('click', () => this.step(-1));
    more.addEventListener('click', () => this.step(1));
  }

  sync(): void {
    const o = this.ctx.option('count');
    this.list = o ? numberList(o) : [];
    const show = !!o && this.ctx.primary('count') && this.list.length >= 2;
    setHidden(this.el, !show);
    if (!o || !show) return;
    const v = this.ctx.get('count');
    const cur = typeof v === 'number' ? v : this.list[0];
    this.at = Math.max(0, this.list.findIndex((n) => n === cur));
    this.stack.set([String(this.list[0]), String(this.list[this.list.length - 1])], String(cur));
    setAttr(this.less, 'aria-disabled', this.at <= 0 ? 'true' : null);
    setAttr(this.more, 'aria-disabled', this.at >= this.list.length - 1 ? 'true' : null);
    setClass(this.less, 'is-off', this.at <= 0);
    setClass(this.more, 'is-off', this.at >= this.list.length - 1);
    setAttr(this.el, 'aria-label', `${titleFor(o)}: ${cur}`);
    setTitle(this.el, `${titleFor(o)}: ${cur}`);
  }

  private step(dir: number): void {
    const next = this.list[this.at + dir];
    if (next !== undefined) this.ctx.set('count', next);
  }
}

class DurationPill implements Pill {
  readonly el: HTMLButtonElement;
  private readonly pop: PickPop;
  private readonly stack = new Stack();
  private readonly range: HTMLInputElement;
  private readonly readout: HTMLElement;
  private readonly ends: HTMLElement;
  private readonly ticks: HTMLElement;
  private readonly auto: HTMLButtonElement;
  private list: number[] | null = null;

  constructor(private readonly ctx: Ctx) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill" type="button" aria-haspopup="dialog" aria-expanded="false" hidden>` +
        `<span class="fc-pill-ico fc-pill-pre">${icon('timer', 14)}</span><span class="fc-pill-val"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>`,
    );
    q(this.el, '.fc-pill-val').appendChild(this.stack.el);
    this.pop = new PickPop({ anchor: this.el, label: 'Duration', className: 'fc-slide-pop', prefer: 'up' });
    this.pop.el.innerHTML =
      `<div class="fc-slide"><div class="fc-slide-head"><span class="fc-pop-title" data-en="Duration"></span><span class="fc-slide-now"><button class="fc-slide-auto" type="button" data-en="Auto"></button><output class="fc-slide-val"></output></span></div>` +
      `<div class="fc-slide-track"><div class="fc-ticks"></div><input class="fc-range" type="range"></div>` +
      `<div class="fc-slide-ends"><span></span><span></span></div></div>`;
    relabel(this.pop.el);
    this.range = q(this.pop.el, '.fc-range');
    this.readout = q(this.pop.el, '.fc-slide-val');
    this.ends = q(this.pop.el, '.fc-slide-ends');
    this.ticks = q(this.pop.el, '.fc-ticks');
    this.auto = q(this.pop.el, '.fc-slide-auto');
    this.auto.addEventListener('click', () => {
      this.ctx.set('durationSec', undefined);
      this.range.focus();
    });
    this.el.addEventListener('click', () => this.pop.toggle(() => this.range));
    this.range.addEventListener('input', () => {
      const raw = this.range.valueAsNumber;
      this.ctx.set('durationSec', this.list ? this.list[Math.round(raw)] : raw);
    });
  }

  sync(): void {
    const o = this.ctx.option('durationSec');
    let lo = 0;
    let hi = 0;
    let step = 1;
    this.list = null;
    if (o) {
      if (o.type === 'enum') {
        const nums = numberList(o);
        if (nums.length >= 2) {
          this.list = nums;
          lo = nums[0];
          hi = nums[nums.length - 1];
        }
      } else {
        const s = spanOf(o);
        if (s) {
          lo = s.lo;
          hi = s.hi;
          step = s.step;
        }
      }
    }
    const show = !!o && this.ctx.primary('durationSec') && hi > lo;
    setHidden(this.el, !show);
    if (!o || !show) {
      this.pop.close();
      return;
    }
    const raw = this.ctx.get('durationSec');
    const cur = typeof raw === 'number' ? raw : typeof o.default === 'number' ? o.default : lo;
    const bare = o.default === undefined;
    const need = bare && o.required === true;
    const unsettable = bare && !need;
    const unset = bare && typeof raw !== 'number';
    const loText = t(valueLabel('durationSec', lo));
    const hiText = t(valueLabel('durationSec', hi));
    const bareText = t(unsetLabel('durationSec', need));
    const curText = unset ? bareText : t(valueLabel('durationSec', cur));
    setClass(this.auto, 'is-ghost', !unsettable || unset);
    setAttr(this.auto, 'tabindex', !unsettable || unset ? '-1' : null);
    setClass(this.el, 'is-need', need && unset);
    this.stack.set(bare ? [loText, hiText, bareText] : [loText, hiText], curText);
    setAttr(this.el, 'aria-label', `${titleFor(o)}: ${curText}`);
    setTitle(this.el, `${titleFor(o)}: ${curText}`);
    const list = this.list;
    const min = list ? 0 : lo;
    const max = list ? list.length - 1 : hi;
    const pos = list ? Math.max(0, list.findIndex((n) => n === cur)) : cur;
    setAttr(this.range, 'min', String(min));
    setAttr(this.range, 'max', String(max));
    setAttr(this.range, 'step', String(list ? 1 : step));
    if (this.range.valueAsNumber !== pos) this.range.value = String(pos);
    setStyleVar(this.range, '--f', String(max > min ? (pos - min) / (max - min) : 0));
    setText(this.readout, curText);
    const spans = Array.from(this.ends.children) as HTMLElement[];
    setText(spans[0], loText);
    setText(spans[1], hiText);
    setAttr(this.range, 'aria-label', titleFor(o));
    setAttr(this.range, 'aria-valuetext', curText);
    const values = list ?? ((hi - lo) / step <= 16 ? numberList({ ...o, type: 'int', min: lo, max: hi, step }) : []);
    const marks = values.map((n, i) => ({ id: String(n), p: list ? (i / (list.length - 1)) * 100 : ((n - lo) / (hi - lo)) * 100 }));
    patchList(this.ticks, marks, {
      key: (m) => m.id,
      create: (m) => {
        const d = el('<i></i>');
        setStyleVar(d, '--p', String(m.p));
        return d;
      },
      update: (d, m) => setStyleVar(d, '--p', String(m.p)),
    });
  }
}

class TogglePill implements Pill {
  readonly el: HTMLButtonElement;
  private readonly on: HTMLElement | null;
  private readonly off: HTMLElement | null;
  private readonly lab: HTMLElement;

  constructor(
    private readonly ctx: Ctx,
    private readonly key: string,
    glyph?: [string, string],
  ) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill fc-toggle-pill" type="button" aria-pressed="false" hidden>` +
        (glyph ? `<span class="fc-pill-ico" data-state="on">${icon(glyph[0], 14)}</span><span class="fc-pill-ico" data-state="off">${icon(glyph[1], 14)}</span>` : '') +
        '<span class="fc-pill-lab"></span></button>',
    );
    this.on = glyph ? q(this.el, '[data-state="on"]') : null;
    this.off = glyph ? q(this.el, '[data-state="off"]') : null;
    this.lab = q(this.el, '.fc-pill-lab');
    this.el.addEventListener('click', () => this.ctx.set(this.key, this.ctx.get(this.key) !== true));
  }

  sync(): void {
    const o = this.ctx.option(this.key);
    const show = !!o && o.type === 'bool' && this.ctx.primary(this.key);
    setHidden(this.el, !show);
    if (!o || !show) return;
    const on = this.ctx.get(this.key) === true;
    setText(this.lab, titleFor(o));
    setClass(this.el, 'is-on', on);
    setClass(this.el, 'is-need', o.required === true && this.ctx.get(this.key) === undefined);
    setAttr(this.el, 'aria-pressed', String(on));
    setTitle(this.el, `${titleFor(o)}: ${t(on ? 'On' : 'Off')}`);
    if (this.on && this.off) {
      setHidden(this.on, !on);
      setHidden(this.off, on);
    }
  }
}

class TextPill implements Pill {
  readonly el: HTMLButtonElement;
  private readonly pop: PickPop;
  private readonly field: HTMLInputElement | HTMLTextAreaElement;
  private readonly lab: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly title: HTMLElement;

  constructor(
    private readonly ctx: Ctx,
    private readonly key: string,
    private readonly cfg: { long: boolean; hint: string },
  ) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill" type="button" aria-haspopup="dialog" aria-expanded="false" hidden><span class="fc-pill-lab"></span><span class="fc-pill-dot"></span></button>`,
    );
    this.lab = q(this.el, '.fc-pill-lab');
    this.pop = new PickPop({ anchor: this.el, label: optionLabel(key), className: 'fc-text-pop', prefer: 'up' });
    this.pop.el.innerHTML =
      `<div class="fc-textbox"><span class="fc-pop-title"></span>${cfg.long ? '<textarea class="cv-input fc-area" rows="8" spellcheck="false"></textarea>' : '<input class="cv-input" type="text" spellcheck="false" autocomplete="off">'}` +
      `<div class="fc-pop-foot"><button class="cv-btn cv-btn-ghost" type="button" data-en="Clear"></button></div></div>`;
    relabel(this.pop.el);
    this.field = q(this.pop.el, cfg.long ? 'textarea' : 'input');
    this.field.dataset.enPh = cfg.hint;
    this.title = q(this.pop.el, '.fc-pop-title');
    this.clear = q(this.pop.el, '[data-en="Clear"]');
    this.el.addEventListener('click', () => this.pop.toggle(() => this.field));
    this.field.addEventListener('input', () => this.ctx.set(this.key, this.field.value === '' ? undefined : this.field.value));
    this.clear.addEventListener('click', () => {
      this.field.value = '';
      this.ctx.set(this.key, undefined);
      this.field.focus();
    });
    (this.field as HTMLElement).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.cfg.long) {
        e.preventDefault();
        this.pop.close(true);
      }
    });
  }

  sync(): void {
    const o = this.ctx.option(this.key);
    const show = !!o && o.type === 'string' && this.ctx.primary(this.key);
    setHidden(this.el, !show);
    if (!o || !show) {
      this.pop.close();
      return;
    }
    const v = this.ctx.get(this.key);
    const has = typeof v === 'string' && v !== '';
    setText(this.lab, titleFor(o));
    setText(this.title, titleFor(o));
    setAttr(this.field, 'placeholder', t(this.cfg.hint));
    setValue(this.field, has ? (v as string) : '');
    setClass(this.el, 'is-set', has);
    setClass(this.el, 'is-need', o.required === true && !has);
    setDisabled(this.clear, !has);
    setTitle(this.el, `${titleFor(o)}: ${has ? t('Set') : t('Not set')}`);
    setAttr(this.el, 'aria-label', `${titleFor(o)}: ${has ? t('Set') : t('Not set')}`);
  }
}

class ToggleRow implements Row {
  readonly el: HTMLElement;
  private readonly lab: HTMLElement;
  private readonly box: HTMLInputElement;

  constructor(ctx: Ctx, key: string) {
    this.el = el(
      '<label class="cv-field cv-toggle-row fc-row"><span class="fc-row-lab"></span><span class="cv-toggle"><input type="checkbox"><span class="cv-toggle-track"><span class="cv-toggle-knob"></span></span></span></label>',
    );
    this.lab = q(this.el, '.fc-row-lab');
    this.box = q(this.el, 'input');
    this.box.addEventListener('change', () => ctx.set(key, this.box.checked));
  }

  sync(o: ModelOption, v: unknown): void {
    paintLab(this.lab, o, v);
    setChecked(this.box, v === true);
  }
}

class EnumRow implements Row {
  readonly el: HTMLElement;
  private readonly lab: HTMLElement;
  private readonly seg: HTMLElement;
  private readonly select: HTMLSelectElement;
  private choices: Choice[] = [];

  constructor(ctx: Ctx, key: string) {
    this.el = el(
      '<div class="cv-field fc-row"><span class="fc-row-lab"></span><div class="fc-row-ctl"><span class="fc-seg" role="radiogroup"></span><select class="cv-input fc-select" hidden></select></div></div>',
    );
    this.lab = q(this.el, '.fc-row-lab');
    this.seg = q(this.el, '.fc-seg');
    this.select = q(this.el, 'select');
    this.seg.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-key]') : null;
      const hit = this.choices.find((c) => c.id === b?.dataset.key);
      if (hit) ctx.set(key, hit.value);
    });
    this.select.addEventListener('change', () => {
      const hit = this.choices.find((c) => c.id === this.select.value);
      if (hit) ctx.set(key, hit.value);
    });
  }

  sync(o: ModelOption, v: unknown): void {
    this.choices = choicesOf(o);
    const chosen = idOf(this.choices, v);
    paintLab(this.lab, o, v);
    setAttr(this.seg, 'aria-label', titleFor(o));
    const useSeg = this.choices.length <= 5;
    setHidden(this.seg, !useSeg);
    setHidden(this.select, useSeg);
    if (useSeg) {
      patchList(this.seg, this.choices, {
        key: (c) => c.id,
        create: (c) => {
          const b = el('<button type="button" role="radio" aria-checked="false"></button>');
          this.paintSeg(b, c, chosen);
          return b;
        },
        update: (b, c) => this.paintSeg(b, c, chosen),
      });
    } else {
      patchList(this.select, this.choices, {
        key: (c) => c.id,
        create: (c) => {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = c.label;
          return opt;
        },
        update: (n, c) => setText(n, c.label),
      });
      if (this.select.value !== chosen) this.select.value = chosen;
    }
  }

  private paintSeg(b: HTMLElement, c: Choice, chosen: string): void {
    setText(b, c.label);
    setAttr(b, 'aria-checked', String(c.id === chosen));
    setClass(b, 'is-chosen', c.id === chosen);
  }
}

class RangeRow implements Row {
  readonly el: HTMLElement;
  private readonly lab: HTMLElement;
  private readonly auto: HTMLLabelElement;
  private readonly autoBox: HTMLInputElement;
  private readonly autoText: HTMLElement;
  private readonly range: HTMLInputElement;
  private readonly num: HTMLInputElement;
  private option: ModelOption | null = null;

  constructor(
    private readonly ctx: Ctx,
    private readonly key: string,
  ) {
    this.el = el(
      '<div class="cv-field fc-row"><span class="fc-row-lab"></span><div class="fc-row-ctl fc-row-range">' +
        '<label class="fc-auto" hidden><input type="checkbox"><span></span></label>' +
        '<input class="fc-range" type="range" hidden><input class="cv-num fc-num" type="number"></div></div>',
    );
    this.lab = q(this.el, '.fc-row-lab');
    this.auto = q(this.el, '.fc-auto');
    this.autoBox = q(this.auto, 'input');
    this.autoText = q(this.auto, 'span');
    this.range = q(this.el, '.fc-range');
    this.num = q(this.el, '.fc-num');
    this.range.addEventListener('input', () => this.commit(this.range.valueAsNumber));
    this.num.addEventListener('change', () => {
      const n = this.num.valueAsNumber;
      if (Number.isFinite(n)) this.commit(n);
      else this.sync(this.option as ModelOption, this.ctx.get(this.key));
    });
    this.num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.num.blur();
      }
    });
    this.autoBox.addEventListener('change', () => {
      const o = this.option;
      if (!o) return;
      if (this.autoBox.checked) this.ctx.set(this.key, undefined);
      else this.ctx.set(this.key, o.default ?? o.min ?? 0);
    });
  }

  sync(o: ModelOption, v: unknown): void {
    this.option = o;
    const s = spanOf(o);
    const slider = !!s && (s.hi - s.lo) / s.step <= SLIDER_STEPS;
    const unsettable = o.default === undefined && o.required !== true;
    const unset = unsettable && v === undefined;
    const blank = unset || (o.required === true && o.default === undefined && v === undefined);
    paintLab(this.lab, o, v);
    setHidden(this.auto, !unsettable);
    setText(this.autoText, t(unsetLabel(o.key)));
    setChecked(this.autoBox, unset);
    setHidden(this.range, !slider);
    const lo = o.min !== undefined ? String(o.min) : null;
    const hi = o.max !== undefined ? String(o.max) : null;
    const step = s ? String(s.step) : o.type === 'int' ? '1' : 'any';
    setAttr(this.num, 'min', lo);
    setAttr(this.num, 'max', hi);
    setAttr(this.num, 'step', step);
    if (slider && s) {
      setAttr(this.range, 'min', String(s.lo));
      setAttr(this.range, 'max', String(s.hi));
      setAttr(this.range, 'step', String(s.step));
    }
    const shown = typeof v === 'number' ? v : typeof o.default === 'number' ? o.default : (o.min ?? 0);
    if (slider && s) {
      if (this.range.valueAsNumber !== shown) this.range.value = String(shown);
      setStyleVar(this.range, '--f', String(Math.min(1, Math.max(0, (shown - s.lo) / (s.hi - s.lo)))));
    }
    setValue(this.num, blank ? '' : String(Number(shown.toFixed(4))));
    setAttr(this.num, 'placeholder', t(unsetLabel(o.key, o.required === true)));
    setDisabled(this.range, unset);
    setDisabled(this.num, unset);
    setAttr(this.range, 'aria-label', titleFor(o));
    setAttr(this.num, 'aria-label', titleFor(o));
  }

  private commit(n: number): void {
    if (!Number.isFinite(n)) return;
    this.ctx.set(this.key, n);
  }
}

class TextRow implements Row {
  readonly el: HTMLElement;
  private readonly lab: HTMLElement;
  private readonly field: HTMLInputElement | HTMLTextAreaElement;

  constructor(ctx: Ctx, key: string) {
    const long = LONG_TEXT.has(key);
    this.el = el(
      `<div class="cv-field fc-row${long ? ' is-stack' : ''}"><span class="fc-row-lab"></span>` +
        (long ? '<textarea class="cv-input fc-area" rows="3" spellcheck="false"></textarea>' : '<input class="cv-input" type="text" spellcheck="false" autocomplete="off">') +
        '</div>',
    );
    this.lab = q(this.el, '.fc-row-lab');
    this.field = q(this.el, long ? 'textarea' : 'input');
    this.field.addEventListener('input', () => ctx.set(key, this.field.value === '' ? undefined : this.field.value));
  }

  sync(o: ModelOption, v: unknown): void {
    paintLab(this.lab, o, v);
    setValue(this.field, typeof v === 'string' ? v : '');
    setAttr(this.field, 'aria-label', titleFor(o));
  }
}

function makeRow(ctx: Ctx, o: ModelOption): Row {
  switch (o.type) {
    case 'bool':
      return new ToggleRow(ctx, o.key);
    case 'enum':
      return new EnumRow(ctx, o.key);
    case 'int':
    case 'number':
      return new RangeRow(ctx, o.key);
    default:
      return new TextRow(ctx, o.key);
  }
}

class RowPill implements Pill {
  readonly el: HTMLButtonElement;
  private readonly pop: PickPop;
  private readonly list: HTMLElement;
  private readonly rows = new Map<string, Row>();

  constructor(
    private readonly ctx: Ctx,
    private readonly cfg: { label: string; glyph: string; keys: () => string[]; className: string },
  ) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill" type="button" aria-haspopup="dialog" aria-expanded="false" hidden>${icon(cfg.glyph, 14)}` +
        `<span class="fc-pill-lab" data-en="${cfg.label}"></span><span class="fc-pill-dot"></span></button>`,
    );
    relabel(this.el);
    this.pop = new PickPop({ anchor: this.el, label: cfg.label, className: `fc-rows-pop ${cfg.className}`, prefer: 'up' });
    this.pop.el.innerHTML = `<span class="fc-pop-title" data-en="${cfg.label}"></span><div class="fc-rows"></div>`;
    relabel(this.pop.el);
    this.list = q(this.pop.el, '.fc-rows');
    this.el.addEventListener('click', () => this.pop.toggle(() => this.list.querySelector<HTMLElement>('input:not([hidden]), select:not([hidden]), textarea, button')));
  }

  sync(): void {
    const keys = this.cfg.keys();
    const rkeys = keys.map((k) => `${k}|${this.ctx.option(k)?.type ?? ''}`);
    const show = keys.length > 0;
    setHidden(this.el, !show);
    if (!show) {
      this.pop.close();
      return;
    }
    patchList(this.list, rkeys, {
      key: (k) => k,
      create: (k) => this.rowFor(k).el,
      update: () => undefined,
    });
    let set = false;
    let need = false;
    keys.forEach((k, i) => {
      const o = this.ctx.option(k);
      if (!o) return;
      const v = this.ctx.get(k);
      this.rowFor(rkeys[i]).sync(o, v);
      if (isSet(o, v)) set = true;
      if (o.required === true && v === undefined) need = true;
    });
    setClass(this.el, 'is-set', set);
    setClass(this.el, 'is-need', need);
  }

  private rowFor(rkey: string): Row {
    let row = this.rows.get(rkey);
    if (!row) {
      const key = rkey.slice(0, rkey.lastIndexOf('|'));
      const o = this.ctx.option(key) as ModelOption;
      row = makeRow(this.ctx, o);
      this.rows.set(rkey, row);
    }
    return row;
  }
}

export class OptionsBar {
  readonly el: HTMLElement;

  private model: WindowModel | null = null;
  private vals: Record<string, unknown> = {};
  private readonly pills: Pill[];

  constructor(private readonly opts: { onChange(values: Record<string, unknown>): void }) {
    this.el = el('<div class="fc-opts" role="toolbar"></div>');
    setAttr(this.el, 'aria-label', t('Generation options'));
    const ctx: Ctx = {
      option: (key) => this.model?.options.find((o) => o.key === key),
      get: (key) => this.vals[key],
      set: (key, value) => this.change(key, value),
      shown: (key) => this.shown(key),
      primary: (key) => {
        const o = this.model?.options.find((x) => x.key === key);
        return !!o && claimed(o) && this.shown(key);
      },
      model: () => this.model,
    };
    const group = (label: string, glyph: string, keys: string[], className: string): RowPill =>
      new RowPill(ctx, { label, glyph, className, keys: () => keys.filter((k) => ctx.primary(k)) });
    this.pills = [
      new ChoicePill(ctx, 'aspectRatio', { grid: true, shapes: true }),
      new ChoicePill(ctx, 'resolution', {}),
      new ChoicePill(ctx, 'quality', { prefix: 'Quality' }),
      new CountPill(ctx),
      new DurationPill(ctx),
      new ChoicePill(ctx, 'outputFormat', { prefix: 'Format' }),
      new TogglePill(ctx, 'audio', ['volume', 'volumeOff']),
      new TogglePill(ctx, 'instrumental'),
      new TogglePill(ctx, 'loop'),
      new TextPill(ctx, 'style', { long: false, hint: 'Genre, mood and instruments' }),
      new TextPill(ctx, 'lyrics', { long: true, hint: 'Type the lyrics, one line per row' }),
      group('Beat', 'audio', ['bpm', 'musicalKey'], 'is-beat'),
      group('Tuning', 'sliders', ['sampleRate', 'speed', 'volume', 'pitch'], 'is-tuning'),
      group('Angle', 'angles', ['horizontalAngle', 'verticalAngle', 'zoom'], 'is-angle'),
      new RowPill(ctx, {
        label: 'More',
        glyph: 'more',
        className: 'is-more',
        keys: () => {
          const m = this.model;
          if (!m) return [];
          const rank = (k: string): number => {
            const i = MORE_ORDER.indexOf(k);
            return i < 0 ? MORE_ORDER.length : i;
          };
          return m.options
            .filter((o) => !claimed(o) && this.shown(o.key))
            .map((o) => o.key)
            .sort((a, b) => rank(a) - rank(b));
        },
      }),
    ];
    this.el.append(...this.pills.map((p) => p.el));
    onLanguage(() => this.syncAll());
  }

  setModel(model: WindowModel, values: Record<string, unknown>): void {
    this.model = model;
    this.vals = models.reconcile(model, values);
    this.syncAll();
  }

  values(): Record<string, unknown> {
    return { ...this.vals };
  }

  missing(): string[] {
    return this.model ? models.missing(this.model, this.vals) : [];
  }

  reveal(): boolean {
    const hit = this.el.querySelector<HTMLElement>('.fc-pill.is-need:not([hidden])');
    if (!hit) return false;
    hit.focus();
    if (hit.getAttribute('aria-haspopup')) hit.click();
    return true;
  }

  private shown(key: string): boolean {
    const o = this.model?.options.find((x) => x.key === key);
    if (!o) return false;
    if (!o.requires) return true;
    return Object.entries(o.requires).every(([k, allowed]) => k in this.vals && allowed.some((a) => same(a, this.vals[k])));
  }

  private change(key: string, value: unknown): void {
    if (!this.model) return;
    const next = { ...this.vals };
    if (value === undefined) delete next[key];
    else next[key] = value;
    this.vals = models.reconcile(this.model, next);
    this.syncAll();
    this.opts.onChange({ ...this.vals });
  }

  private syncAll(): void {
    for (const p of this.pills) p.sync();
  }
}
