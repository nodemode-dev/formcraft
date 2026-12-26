import { hslToRgb, parseColor, rgbToHsl, toHex, type Rgba } from '../../../engine/edit/color';
import { el, q, setHidden } from '../../dom';
import { t } from '../../i18n';
import { onWindowResize } from '../../typing';
import { epIcon } from './icons';

export interface PickerHandlers {
  begin(): void;
  change(css: string): void;
  end(): void;
}

interface Hsva {
  h: number;
  s: number;
  v: number;
  a: number;
}

type Mode = 'rgb' | 'hsl' | 'hsv';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

const toRgba = (c: Hsva): Rgba => {
  const [r, g, b] = hsvToRgb(c.h, c.s, c.v);
  return [r, g, b, c.a];
};

const fromRgba = (c: Rgba, keepHue?: number): Hsva => {
  const [h, s, v] = rgbToHsv(c[0], c[1], c[2]);
  return { h: s === 0 && keepHue !== undefined ? keepHue : h, s, v, a: c[3] };
};

const FIELDS: Record<Mode, ReadonlyArray<readonly [string, number, number]>> = {
  rgb: [['R', 0, 255], ['G', 0, 255], ['B', 0, 255]],
  hsl: [['H', 0, 360], ['S', 0, 100], ['L', 0, 100]],
  hsv: [['H', 0, 360], ['S', 0, 100], ['V', 0, 100]],
};

let popover: HTMLElement | null = null;
let api: { open(anchor: HTMLElement, color: string, h: PickerHandlers): void; close(): void } | null = null;

function build(): NonNullable<typeof api> {
  const root = el<HTMLElement>(
    `<div class="fc-ep-picker" role="dialog" aria-label="${t('Colour')}" hidden>` +
      `<div class="fc-ep-area" tabindex="0" role="slider" aria-label="${t('Saturation and brightness')}"><span class="fc-ep-area-dot"></span></div>` +
      `<div class="fc-ep-pick-row"><div class="fc-ep-pick-sliders">` +
      `<input class="fc-ep-range fc-ep-hue" type="range" min="0" max="360" step="1" aria-label="${t('Hue')}">` +
      `<input class="fc-ep-range fc-ep-alpha" type="range" min="0" max="100" step="1" aria-label="${t('Alpha')}"></div>` +
      `<button class="fc-ep-eye" type="button" title="${t('Pick from screen')}" aria-label="${t('Pick from screen')}">${epIcon('eyedropper', 14)}</button></div>` +
      `<div class="fc-ep-pick-row"><label class="fc-ep-pick-hex"><span>HEX</span><input class="fc-ep-pickhex" type="text" maxlength="9" spellcheck="false" autocomplete="off"></label>` +
      `<span class="fc-ep-seg fc-ep-modes" role="group">` +
      (['rgb', 'hsl', 'hsv'] as Mode[]).map((m) => `<button class="fc-ep-seg-btn" type="button" data-mode="${m}">${m.toUpperCase()}</button>`).join('') +
      `</span></div>` +
      `<div class="fc-ep-pick-row fc-ep-pick-nums">` +
      [0, 1, 2].map((i) => `<label class="fc-ep-pick-num"><span data-i="${i}"></span><input type="text" inputmode="numeric" data-i="${i}" spellcheck="false" autocomplete="off"></label>`).join('') +
      `<label class="fc-ep-pick-num"><span>A</span><input type="text" inputmode="numeric" data-i="3" spellcheck="false" autocomplete="off"></label></div></div>`,
  );
  const area = q(root, '.fc-ep-area');
  const dot = q(root, '.fc-ep-area-dot');
  const hue = q<HTMLInputElement>(root, '.fc-ep-hue');
  const alpha = q<HTMLInputElement>(root, '.fc-ep-alpha');
  const hexIn = q<HTMLInputElement>(root, '.fc-ep-pickhex');
  const eye = q<HTMLButtonElement>(root, '.fc-ep-eye');
  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const nums = Array.from(root.querySelectorAll<HTMLInputElement>('.fc-ep-pick-num input'));
  const numLabels = Array.from(root.querySelectorAll<HTMLElement>('.fc-ep-pick-num span[data-i]'));
  setHidden(eye, !('EyeDropper' in window));

  let state: Hsva = { h: 0, s: 0, v: 0, a: 1 };
  let mode: Mode = 'rgb';
  let handlers: PickerHandlers | null = null;
  let anchor: HTMLElement | null = null;
  let dragging = false;

  const css = (): string => toHex(toRgba(state));

  const paint = (): void => {
    const rgba = toRgba(state);
    area.style.setProperty('--hue', `hsl(${state.h}deg 100% 50%)`);
    dot.style.left = `${state.s * 100}%`;
    dot.style.top = `${(1 - state.v) * 100}%`;
    root.style.setProperty('--picked', `rgb(${Math.round(rgba[0])} ${Math.round(rgba[1])} ${Math.round(rgba[2])})`);
    if (document.activeElement !== hue) hue.value = String(Math.round(state.h));
    if (document.activeElement !== alpha) alpha.value = String(Math.round(state.a * 100));
    if (document.activeElement !== hexIn) hexIn.value = toHex(rgba).toUpperCase();
    const [r, g, b] = rgba;
    let vals: number[];
    if (mode === 'rgb') vals = [r, g, b];
    else if (mode === 'hsl') {
      const [h, s, l] = rgbToHsl(r, g, b);
      vals = [h, s * 100, l * 100];
    } else vals = [state.h, state.s * 100, state.v * 100];
    FIELDS[mode].forEach((f, i) => {
      numLabels[i].textContent = f[0];
      if (document.activeElement !== nums[i]) nums[i].value = String(Math.round(vals[i]));
    });
    if (document.activeElement !== nums[3]) nums[3].value = String(Math.round(state.a * 100));
    for (const b2 of modeBtns) b2.classList.toggle('is-on', b2.dataset.mode === mode);
  };

  const emit = (): void => {
    paint();
    handlers?.change(css());
  };

  const oneShot = (next: Hsva): void => {
    handlers?.begin();
    state = next;
    emit();
    handlers?.end();
  };

  const place = (e: PointerEvent): void => {
    const r = area.getBoundingClientRect();
    state = { ...state, s: clamp((e.clientX - r.left) / r.width, 0, 1), v: 1 - clamp((e.clientY - r.top) / r.height, 0, 1) };
    emit();
  };
  area.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    area.setPointerCapture(e.pointerId);
    dragging = true;
    handlers?.begin();
    place(e);
  });
  area.addEventListener('pointermove', (e) => {
    if (dragging) place(e);
  });
  const release = (e: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    if (area.hasPointerCapture(e.pointerId)) area.releasePointerCapture(e.pointerId);
    handlers?.end();
  };
  area.addEventListener('pointerup', release);
  area.addEventListener('pointercancel', release);
  area.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    oneShot({ ...state, s: clamp(state.s + dx, 0, 1), v: clamp(state.v + dy, 0, 1) });
  });

  const slide = (input: HTMLInputElement, apply: (v: number) => void): void => {
    input.addEventListener('pointerdown', () => handlers?.begin());
    input.addEventListener('input', () => {
      apply(Number(input.value));
      emit();
    });
    input.addEventListener('change', () => handlers?.end());
    input.addEventListener('keydown', () => handlers?.begin());
    input.addEventListener('keyup', () => handlers?.end());
  };
  slide(hue, (v) => (state = { ...state, h: v }));
  slide(alpha, (v) => (state = { ...state, a: v / 100 }));

  hexIn.addEventListener('change', () => {
    const raw = hexIn.value.trim();
    const c = parseColor(raw.startsWith('#') ? raw : `#${raw}`);
    if (!c) {
      paint();
      return;
    }
    oneShot(fromRgba(c, state.h));
  });
  hexIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') hexIn.blur();
  });

  for (const input of nums) {
    input.addEventListener('change', () => {
      const vals = nums.map((n) => Number(n.value));
      if (vals.some((v) => !Number.isFinite(v))) {
        paint();
        return;
      }
      const a = clamp(vals[3], 0, 100) / 100;
      const f = FIELDS[mode];
      const [v0, v1, v2] = [clamp(vals[0], f[0][1], f[0][2]), clamp(vals[1], f[1][1], f[1][2]), clamp(vals[2], f[2][1], f[2][2])];
      if (mode === 'rgb') oneShot(fromRgba([v0, v1, v2, a], state.h));
      else if (mode === 'hsl') {
        const [r, g, b] = hslToRgb(v0, v1 / 100, v2 / 100);
        oneShot(fromRgba([r, g, b, a], v0));
      } else oneShot({ h: v0, s: v1 / 100, v: v2 / 100, a });
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  }
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-mode]');
    if (b) {
      mode = b.dataset.mode as Mode;
      paint();
    }
  });
  eye.addEventListener('click', () => {
    const Ctor = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!Ctor) return;
    void new Ctor()
      .open()
      .then((r) => {
        const c = parseColor(r.sRGBHex);
        if (c) oneShot(fromRgba([c[0], c[1], c[2], state.a], state.h));
      })
      .catch(() => undefined);
  });

  const onDown = (e: PointerEvent): void => {
    const target = e.target as Node;
    if (root.contains(target) || anchor?.contains(target)) return;
    close();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      anchor?.focus();
    }
  };

  function close(): void {
    if (root.hidden) return;
    setHidden(root, true);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    handlers = null;
    anchor = null;
  }

  function seat(a: HTMLElement): void {
    const r = a.getBoundingClientRect();
    const w = root.offsetWidth;
    const ht = root.offsetHeight;
    const left = clamp(r.left, 8, window.innerWidth - w - 8);
    const top = r.bottom + ht + 8 > window.innerHeight ? Math.max(8, Math.min(r.top, window.innerHeight - 4) - ht - 4) : r.bottom + 4;
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  }

  onWindowResize(() => undefined, () => {
    if (!root.hidden && anchor) seat(anchor);
  });

  function open(a: HTMLElement, color: string, h: PickerHandlers): void {
    if (!root.hidden && anchor === a) {
      close();
      return;
    }
    close();
    handlers = h;
    anchor = a;
    const c = parseColor(color) ?? [0, 0, 0, 1];
    state = fromRgba(c as Rgba, state.h);
    setHidden(root, false);
    paint();
    seat(a);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  }

  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  popover = root;
  return { open, close };
}

export function openColorPicker(anchor: HTMLElement, color: string, handlers: PickerHandlers): void {
  if (!api) api = build();
  api.open(anchor, color, handlers);
}

export function closeColorPicker(): void {
  api?.close();
}

export const pickerElement = (): HTMLElement | null => popover;
