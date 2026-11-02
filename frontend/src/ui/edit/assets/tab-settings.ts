import { COLOR_PRESETS, GRADIENT_PRESETS } from '../../../engine/edit/presets';
import { FPS_CHOICES, sameFps } from '../../../engine/edit/time';
import type { BackgroundKind, EditDoc, GuideKind, Rational } from '../../../engine/edit/types';
import { el, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { openColorPicker } from '../props/color';
import { evalArithmetic } from '../props/arith';
import type { TabBuild } from './util';

const PRESETS: ReadonlyArray<readonly [number, number]> = [[1920, 1080], [1080, 1920], [1080, 1080], [1440, 1080]];
const BLURS: ReadonlyArray<readonly [number, string]> = [[100, 'Light'], [200, 'Medium'], [500, 'Heavy']];
const MIN_EDGE = 16;
const MAX_EDGE = 8192;

const fpsText = (f: Rational): string => String(Number((f.num / f.den).toFixed(3)));
const evenEdge = (v: number): number => Math.min(MAX_EDGE, Math.max(MIN_EDGE, Math.round(v / 2) * 2));

export const buildSettings: TabBuild = (page, ctx) => {
  const store = ctx.store;
  page.innerHTML =
    `<div class="fc-ea-scroll">` +
    `<div class="fc-ep-section">${t('Frame rate')}</div>` +
    `<div class="fc-ep-row"><span class="fc-ep-label">${t('FPS')}</span><span class="fc-ep-ctl"><select class="fc-ep-select" data-k="fps" aria-label="${t('Frames per second')}">` +
    FPS_CHOICES.map((f, i) => `<option value="${i}">${fpsText(f)}</option>`).join('') +
    `<option value="-1" hidden></option></select></span><span class="fc-ep-side"></span></div>` +
    `<div class="fc-ep-section">${t('Canvas size')}</div>` +
    `<div class="fc-ea-canvasgrid" data-k="presets">` +
    PRESETS.map(([w, h]) => `<button class="fc-ea-chip" type="button" data-w="${w}" data-h="${h}">${w} x ${h}</button>`).join('') +
    `<button class="fc-ea-chip" type="button" data-custom="1">${t('Custom')}</button></div>` +
    `<div class="fc-ea-pair" data-k="custom"><input class="fc-ep-num" type="text" data-k="cw" inputmode="numeric" aria-label="${t('Width')}"><span class="fc-ea-times">x</span>` +
    `<input class="fc-ep-num" type="text" data-k="ch" inputmode="numeric" aria-label="${t('Height')}"></div>` +
    `<p class="fc-ea-err" data-k="cerr" aria-live="polite"></p>` +
    `<div class="fc-ep-section">${t('Background')}</div>` +
    `<span class="fc-ep-seg" data-k="bgkind" role="group" aria-label="${t('Background')}">` +
    (['color', 'gradient', 'blur', 'transparent'] as BackgroundKind[])
      .map((k) => `<button class="fc-ep-seg-btn" type="button" data-bg="${k}">${t(k === 'color' ? 'Colour' : k === 'gradient' ? 'Gradient' : k === 'blur' ? 'Blur' : 'None')}</button>`)
      .join('') +
    `</span>` +
    `<div data-k="bg-color"><div class="fc-ep-row"><span class="fc-ep-label">${t('Colour')}</span><span class="fc-ep-ctl"><button class="fc-ep-swatch" type="button" aria-label="${t('Background colour')}"><span class="fc-ep-swatch-fill"></span></button></span><span class="fc-ep-side"></span></div>` +
    `<div class="fc-ea-swatches">` +
    COLOR_PRESETS.map((p) => `<button class="fc-ea-swatch" type="button" data-color="${p.color}" style="--c:${p.color}" title="${p.name}" aria-label="${p.name}"></button>`).join('') +
    `</div></div>` +
    `<div data-k="bg-gradient" class="fc-ea-grads">` +
    GRADIENT_PRESETS.map((p, i) => `<button class="fc-ea-grad" type="button" data-grad="${i}" style="--c:${p.css.replace(/"/g, '&quot;')}" title="${p.name}" aria-label="${p.name}"></button>`).join('') +
    `</div>` +
    `<div data-k="bg-blur" class="fc-ea-canvasgrid">` +
    BLURS.map(([v, l]) => `<button class="fc-ea-chip" type="button" data-blur="${v}">${t(l)} ${v}</button>`).join('') +
    `</div>` +
    `<div class="fc-ep-section">${t('Guides')}</div>` +
    `<span class="fc-ep-seg" data-k="guides" role="group" aria-label="${t('Guides')}">` +
    (['none', 'grid', 'safe'] as GuideKind[]).map((k) => `<button class="fc-ep-seg-btn" type="button" data-guide="${k}">${t(k === 'none' ? 'Off' : k === 'grid' ? 'Grid' : 'Safe zones')}</button>`).join('') +
    `</span>` +
    `<div class="fc-ea-pair" data-k="gridsize"><input class="fc-ep-num" type="text" data-k="cols" inputmode="numeric" aria-label="${t('Columns')}"><span class="fc-ea-times">x</span>` +
    `<input class="fc-ep-num" type="text" data-k="rows" inputmode="numeric" aria-label="${t('Rows')}"></div></div>`;

  const fps = q<HTMLSelectElement>(page, '[data-k="fps"]');
  const presets = q(page, '[data-k="presets"]');
  const cw = q<HTMLInputElement>(page, '[data-k="cw"]');
  const ch = q<HTMLInputElement>(page, '[data-k="ch"]');
  const cerr = q(page, '[data-k="cerr"]');
  const bgKind = q(page, '[data-k="bgkind"]');
  const bgColor = q(page, '[data-k="bg-color"]');
  const bgGrad = q(page, '[data-k="bg-gradient"]');
  const bgBlur = q(page, '[data-k="bg-blur"]');
  const swatch = q<HTMLButtonElement>(bgColor, '.fc-ep-swatch');
  const swFill = q(bgColor, '.fc-ep-swatch-fill');
  const guides = q(page, '[data-k="guides"]');
  const gridSize = q(page, '[data-k="gridsize"]');
  const cols = q<HTMLInputElement>(page, '[data-k="cols"]');
  const rows = q<HTMLInputElement>(page, '[data-k="rows"]');
  const optHidden = q<HTMLOptionElement>(fps, 'option[value="-1"]');

  const paint = (): void => {
    const d: EditDoc = store.doc;
    const idx = FPS_CHOICES.findIndex((f) => sameFps(f, d.fps));
    if (idx < 0) {
      optHidden.textContent = fpsText(d.fps);
      optHidden.hidden = false;
    }
    const want = String(idx);
    if (fps.value !== want && document.activeElement !== fps) fps.value = want;

    const c = d.canvas;
    for (const b of Array.from(presets.children) as HTMLElement[]) {
      const custom = b.dataset.custom === '1';
      const match = !custom && c.mode !== 'custom' && Number(b.dataset.w) === c.width && Number(b.dataset.h) === c.height;
      setClass(b, 'is-on', custom ? c.mode === 'custom' || !PRESETS.some(([w, h]) => w === c.width && h === c.height) : match);
    }
    if (document.activeElement !== cw) cw.value = String(c.width);
    if (document.activeElement !== ch) ch.value = String(c.height);

    const bg = d.background;
    for (const b of Array.from(bgKind.children) as HTMLElement[]) {
      const on = b.dataset.bg === bg.kind;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', String(on));
    }
    setHidden(bgColor, bg.kind !== 'color');
    setHidden(bgGrad, bg.kind !== 'gradient');
    setHidden(bgBlur, bg.kind !== 'blur');
    if (swFill.style.getPropertyValue('--c') !== bg.color) swFill.style.setProperty('--c', bg.color);
    for (const b of Array.from(bgGrad.children) as HTMLElement[]) setClass(b, 'is-on', GRADIENT_PRESETS[Number(b.dataset.grad)]?.css === bg.gradient);
    for (const b of Array.from(bgBlur.children) as HTMLElement[]) setClass(b, 'is-on', Number(b.dataset.blur) === bg.blur);

    const g = d.guides;
    for (const b of Array.from(guides.children) as HTMLElement[]) {
      const on = b.dataset.guide === g.kind;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', String(on));
    }
    setHidden(gridSize, g.kind !== 'grid');
    if (document.activeElement !== cols) cols.value = String(g.cols);
    if (document.activeElement !== rows) rows.value = String(g.rows);
  };

  fps.addEventListener('change', () => {
    const f = FPS_CHOICES[Number(fps.value)];
    if (f) store.setFps({ ...f });
  });

  presets.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.fc-ea-chip');
    if (!b) return;
    if (b.dataset.custom) {
      const last = store.doc.canvas.lastCustom ?? { width: store.doc.canvas.width, height: store.doc.canvas.height };
      store.setCanvas({ width: last.width, height: last.height, mode: 'custom' });
      cw.focus();
      return;
    }
    store.setCanvas({ width: Number(b.dataset.w), height: Number(b.dataset.h), mode: 'preset' });
  });

  const commitSize = (): void => {
    const w = evalArithmetic(cw.value);
    const h = evalArithmetic(ch.value);
    if (w === null || h === null || w <= 0 || h <= 0) {
      setText(cerr, t('Enter a number, or a sum such as 1920/2.'));
      paint();
      return;
    }
    setText(cerr, '');
    const width = evenEdge(w);
    const height = evenEdge(h);
    cw.value = String(width);
    ch.value = String(height);
    store.setCanvas({ width, height, mode: 'custom', lastCustom: { width, height } });
  };
  for (const input of [cw, ch]) {
    input.addEventListener('change', commitSize);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  }

  bgKind.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-bg]');
    if (b) store.setBackground({ kind: b.dataset.bg as BackgroundKind });
  });
  bgColor.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-color]');
    if (b?.dataset.color) store.setBackground({ kind: 'color', color: b.dataset.color });
  });
  swatch.addEventListener('click', () => {
    let gesture: ReturnType<typeof store.begin> | null = null;
    openColorPicker(swatch, store.doc.background.color, {
      begin: () => {
        if (!gesture) gesture = store.begin('Background colour');
      },
      change: (css) => {
        if (!gesture) gesture = store.begin('Background colour');
        gesture.preview((d) => ({ ...d, background: { ...d.background, kind: 'color', color: css } }));
      },
      end: () => {
        gesture?.commit();
        gesture = null;
      },
    });
  });
  bgGrad.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-grad]');
    const p = b ? GRADIENT_PRESETS[Number(b.dataset.grad)] : undefined;
    if (p) store.setBackground({ kind: 'gradient', gradient: p.css });
  });
  bgBlur.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-blur]');
    if (b) store.setBackground({ kind: 'blur', blur: Number(b.dataset.blur) });
  });

  guides.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-guide]');
    if (b) store.setGuides({ kind: b.dataset.guide as GuideKind });
  });
  const commitGrid = (): void => {
    const c = evalArithmetic(cols.value);
    const r = evalArithmetic(rows.value);
    const clampN = (v: number | null, fb: number): number => (v === null ? fb : Math.min(24, Math.max(1, Math.round(v))));
    const g = store.doc.guides;
    store.setGuides({ cols: clampN(c, g.cols), rows: clampN(r, g.rows) });
    paint();
  };
  for (const input of [cols, rows]) {
    input.addEventListener('change', commitGrid);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  }

  const offs = [store.on('change', paint), store.on('history', paint)];
  paint();
  return {
    dispose() {
      for (const off of offs) off();
    },
  };
};

export { el };
