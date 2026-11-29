import './icons';
import { shortcuts } from '../../../engine/shortcuts';
import { BRUSH_SIZE, ERASER_SIZE, MASK_SIZE, TEXT_FONTS, TEXT_SIZE, TEXT_WEIGHTS, type ShapeKind, type TextAlign } from '../../../engine/canvas/types';
import { CROP_ASPECTS } from './crop';
import { el, q, setAttr, setClass, setHidden, setHtml, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { CanvasContext } from '../context';

type PopName = 'shape' | 'brush' | 'eraser' | 'bg' | 'text';

const SHAPE_ICON: Record<ShapeKind, string> = { rect: 'cvRect', circle: 'cvCircle', triangle: 'cvTriangle', polygon: 'cvLasso' };
const SHAPE_LABEL: Record<ShapeKind, string> = { rect: 'Rectangle', circle: 'Circle', triangle: 'Triangle', polygon: 'Fill' };
const RAIL_KEY = 'formcraft.canvas.rail';
const TOOL_NAMES = ['select', 'shape', 'text', 'brush', 'mask', 'eraser', 'eyedropper', 'marquee', 'lasso', 'crop'] as const;
const TOOL_LABEL: Record<string, string> = {
  select: 'Select', text: 'Text', brush: 'Brush', mask: 'Mask', eraser: 'Eraser', eyedropper: 'Eyedropper',
  marquee: 'Rectangle selection', lasso: 'Lasso selection', crop: 'Crop and canvas size',
};

function textPop(): string {
  const fonts = TEXT_FONTS.map((f) => `<option value="${f}">${f}</option>`).join('');
  const aligns = (['left', 'center', 'right'] as const)
    .map((a) => `<button class="fc-cvt-segbtn" type="button" data-align="${a}" role="radio">${t(a === 'left' ? 'Left' : a === 'center' ? 'Centre' : 'Right')}</button>`)
    .join('');
  return (
    '<div class="fc-cvt-pop" data-pop="text" hidden>' +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Font')}</span><select class="fc-cvt-select" data-input="text-font" aria-label="${t('Font')}">${fonts}</select></label>` +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Weight')}</span><select class="fc-cvt-select" data-input="text-weight" aria-label="${t('Weight')}"></select></label>` +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Size')}</span><input class="fc-cvt-num" type="number" min="${TEXT_SIZE.min}" max="${TEXT_SIZE.max}" step="1" data-input="text-size" aria-label="${t('Text size')}"></label>` +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Line height')}</span><input class="fc-cvt-num" type="number" min="0.5" max="4" step="0.05" data-input="text-line" aria-label="${t('Line height')}"></label>` +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Colour')}</span><input class="fc-cvt-swatch" type="color" data-input="text-colour" aria-label="${t('Text colour')}"></label>` +
    `<div class="fc-cvt-seg" role="radiogroup" aria-label="${t('Alignment')}">${aligns}</div>` +
    '</div>'
  );
}

function cropBar(): string {
  const opts = CROP_ASPECTS.map((a) => `<option value="${a.id}">${t(a.label)}</option>`).join('');
  return (
    '<div class="fc-cvt-maskbar fc-cvt-cropbar" data-bar="crop" hidden role="group">' +
    `<select class="fc-cvt-select" data-input="crop-aspect" aria-label="${t('Aspect')}">${opts}</select>` +
    `<span class="fc-cvt-lab">${t('W')}</span><input class="fc-cvt-num" type="number" min="8" max="16384" step="1" data-input="crop-w" aria-label="${t('Width')}">` +
    `<span class="fc-cvt-lab">${t('H')}</span><input class="fc-cvt-num" type="number" min="8" max="16384" step="1" data-input="crop-h" aria-label="${t('Height')}">` +
    `<span class="fc-cvt-note" data-val="crop-note"></span>` +
    `<button class="fc-cvt-segbtn" type="button" data-crop="reset">${t('Reset')}</button>` +
    `<button class="fc-cvt-segbtn" type="button" data-crop="cancel">${t('Cancel')}</button>` +
    `<button class="fc-cvt-segbtn is-active" type="button" data-crop="apply">${t('Apply')}</button>` +
    '</div>'
  );
}

function regionBar(): string {
  return (
    '<div class="fc-cvt-maskbar fc-cvt-regionbar" data-bar="region" hidden role="group">' +
    `<button class="fc-cvt-segbtn" type="button" data-region="fill">${t('Fill')}</button>` +
    `<button class="fc-cvt-segbtn" type="button" data-region="clear">${t('Clear')}</button>` +
    `<button class="fc-cvt-segbtn" type="button" data-region="invert">${t('Invert')}</button>` +
    `<span class="fc-cvt-lab">${t('Feather')}</span>` +
    `<input class="fc-cvt-range" type="range" min="0" max="100" step="1" data-input="feather" aria-label="${t('Feather')}">` +
    '<output class="fc-cvt-val" data-val="feather"></output>' +
    `<button class="fc-cvt-segbtn" type="button" data-region="mask">${t('Selection to mask')}</button>` +
    `<button class="fc-cvt-mini" type="button" data-region="none" aria-label="${t('Deselect')}" title="${t('Deselect')}">${icon('close', 14)}</button>` +
    '</div>'
  );
}

const hex2 = (n: number): string => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');

function split(colour: string): { hex: string; alpha: number } {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(colour.trim());
  if (m) return { hex: `#${m[1].toLowerCase()}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  return { hex: '#000000', alpha: 1 };
}

function button(act: string, iconName: string, label: string, keyed: boolean): string {
  return (
    `<button class="fc-cvt-btn" type="button" data-act="${act}" data-en-title="${label}" aria-label="${t(label)}">` +
    `<span class="fc-cvt-ico">${icon(iconName, 20)}</span>` +
    (keyed ? '<span class="fc-cvt-key"></span>' : '') +
    '</button>'
  );
}

function slider(name: string, label: string, min: number, max: number): string {
  return (
    `<label class="fc-cvt-row" data-row="${name}"><span class="fc-cvt-lab">${t(label)}</span>` +
    `<input class="fc-cvt-range" type="range" min="${min}" max="${max}" step="1" data-input="${name}" aria-label="${t(label)}">` +
    `<output class="fc-cvt-val" data-val="${name}"></output></label>`
  );
}

function skeleton(): string {
  const shapes = (['rect', 'circle', 'triangle'] as const)
    .map((k) => `<button class="fc-cvt-chip" type="button" data-shape="${k}" aria-label="${t(SHAPE_LABEL[k])}" title="${t(SHAPE_LABEL[k])}">${icon(SHAPE_ICON[k], 18)}</button>`)
    .join('');
  return (
    '<div class="fc-cvt" role="toolbar" aria-orientation="vertical">' +
    `<button class="fc-cvt-btn fc-cvt-railbtn" type="button" data-act="rail" aria-expanded="true" aria-label="${t('Show or hide the tool rail')}" data-en-title="Show or hide the tool rail"><span class="fc-cvt-ico">${icon('cvRail', 18)}</span></button>` +
    `<div class="fc-cvt-shapecolour" hidden><input class="fc-cvt-swatch" type="color" data-input="shape-selected" aria-label="${t('Shape colour')}" title="${t('Shape colour')}"></div>` +
    '<div class="fc-cvt-strip">' +
    button('select', 'cvSelect', 'Select', true) +
    button('shape', 'cvRect', 'Shape', true) +
    button('text', 'cvText', 'Text', true) +
    button('upload', 'upload', 'Upload image', false) +
    '<span class="fc-cvt-sep"></span>' +
    button('brush', 'cvBrush', 'Brush', true) +
    button('mask', 'maskBrush', 'Mask', true) +
    button('eraser', 'maskEraser', 'Eraser', true) +
    button('eyedropper', 'cvEyedropper', 'Eyedropper', true) +
    '<span class="fc-cvt-sep"></span>' +
    button('marquee', 'cvMarquee', 'Rectangle selection', true) +
    button('lasso', 'cvLasso', 'Lasso selection', true) +
    button('crop', 'cvCrop', 'Crop and canvas size', true) +
    '<span class="fc-cvt-sep"></span>' +
    button('bg', 'cvBackground', 'Canvas background', false) +
    button('undo', 'undo', 'Undo', false) +
    button('redo', 'redo', 'Redo', false) +
    '</div>' +
    `<button class="fc-cvt-btn fc-cvt-reset" type="button" data-act="reset" aria-label="${t('Reset canvas')}" data-en-title="Reset canvas"><span class="fc-cvt-ico">${icon('cvReset', 18)}</span></button>` +
    '<div class="fc-cvt-pop" data-pop="shape" hidden>' +
    `<div class="fc-cvt-chips">${shapes}</div>` +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Fill')}</span><input class="fc-cvt-swatch" type="color" data-input="shape-colour" aria-label="${t('Shape colour')}"></label>` +
    '</div>' +
    '<div class="fc-cvt-pop" data-pop="brush" hidden>' +
    `<label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Colour')}</span><input class="fc-cvt-swatch" type="color" data-input="brush-colour" aria-label="${t('Brush colour')}"></label>` +
    slider('brush-alpha', 'Opacity', 0, 100) +
    slider('brush', 'Brush size', BRUSH_SIZE.min, BRUSH_SIZE.max) +
    '</div>' +
    `<div class="fc-cvt-pop" data-pop="eraser" hidden>${slider('eraser', 'Eraser size', ERASER_SIZE.min, ERASER_SIZE.max)}</div>` +
    textPop() +
    `<div class="fc-cvt-pop" data-pop="bg" hidden><label class="fc-cvt-row"><span class="fc-cvt-lab">${t('Background')}</span><input class="fc-cvt-swatch" type="color" data-input="bg" aria-label="${t('Canvas background')}"></label></div>` +
    '</div>'
  );
}

function maskBar(): string {
  return (
    '<div class="fc-cvt-maskbar" hidden role="group">' +
    '<div class="fc-cvt-seg" role="radiogroup">' +
    `<button class="fc-cvt-segbtn" type="button" data-mode="add" role="radio">${t('Add')}</button>` +
    `<button class="fc-cvt-segbtn" type="button" data-mode="erase" role="radio">${t('Erase')}</button>` +
    '</div>' +
    `<span class="fc-cvt-lab">${t('Size')}</span>` +
    `<button class="fc-cvt-mini" type="button" data-step="-1" aria-label="${t('Smaller')}">${icon('minus', 14)}</button>` +
    `<input class="fc-cvt-range" type="range" min="${MASK_SIZE.min}" max="${MASK_SIZE.max}" step="1" data-input="mask" aria-label="${t('Mask size')}">` +
    `<button class="fc-cvt-mini" type="button" data-step="1" aria-label="${t('Larger')}">${icon('plus', 14)}</button>` +
    '<output class="fc-cvt-val" data-val="mask"></output>' +
    '</div>'
  );
}

export function mountToolbar(ctx: CanvasContext): () => void {
  const { store, tools } = ctx;
  const root = el<HTMLElement>(skeleton());
  const bar = el<HTMLElement>(maskBar());
  const crop = el<HTMLElement>(cropBar());
  const region = el<HTMLElement>(regionBar());
  ctx.slots.left.appendChild(root);
  ctx.slots.top.append(bar, crop, region);
  try {
    tools.setRail(localStorage.getItem(RAIL_KEY) !== 'closed');
  } catch {
    tools.setRail(true);
  }

  const btn = (act: string): HTMLButtonElement => q<HTMLButtonElement>(root, `[data-act="${act}"]`);
  const input = (name: string, scope: ParentNode = root): HTMLInputElement => q<HTMLInputElement>(scope, `[data-input="${name}"]`);
  const pops = {
    shape: q(root, '[data-pop="shape"]'),
    brush: q(root, '[data-pop="brush"]'),
    eraser: q(root, '[data-pop="eraser"]'),
    bg: q(root, '[data-pop="bg"]'),
    text: q(root, '[data-pop="text"]'),
  } as const;
  const shapeColourBox = q(root, '.fc-cvt-shapecolour');
  let openPop: PopName | null = null;
  let leaveTimer = 0;
  let recolouring = false;

  const TOOL_OF: Record<string, string> = {
    select: 'canvas.toolSelect', shape: 'canvas.toolShape', brush: 'canvas.toolBrush', mask: 'canvas.toolMask', eraser: 'canvas.toolEraser',
    text: 'canvas.toolText', eyedropper: 'canvas.toolEyedropper', marquee: 'canvas.toolMarquee', lasso: 'canvas.toolLasso', crop: 'canvas.toolCrop',
  };
  const POP_OF: Record<string, PopName> = { shape: 'shape', brush: 'brush', eraser: 'eraser', bg: 'bg', text: 'text' };

  const closePop = (): void => {
    if (!openPop) return;
    setHidden(pops[openPop], true);
    setAttr(btn(openPop === 'bg' ? 'bg' : openPop), 'aria-expanded', null);
    openPop = null;
  };

  const showPop = (name: PopName): void => {
    if (openPop === name) return;
    closePop();
    const anchor = btn(name);
    const pop = pops[name];
    pop.style.setProperty('--cvt-pop-top', `${anchor.offsetTop + anchor.offsetParent!.clientTop}px`);
    setHidden(pop, false);
    setAttr(anchor, 'aria-expanded', 'true');
    openPop = name;
  };

  const sync = (): void => {
    const tool = tools.tool;
    for (const name of TOOL_NAMES) {
      const b = btn(name);
      setClass(b, 'is-active', tool === name);
      setAttr(b, 'aria-pressed', String(tool === name));
      const id = TOOL_OF[name];
      const keys = shortcuts.label(id);
      setText(q(b, '.fc-cvt-key'), keys);
      const label = name === 'shape' ? SHAPE_LABEL[tools.shape] : TOOL_LABEL[name];
      const off = name === 'mask' && !tools.maskAllowed;
      setClass(b, 'is-off', off);
      setAttr(b, 'aria-disabled', off ? 'true' : null);
      setTitle(b, `${t(label)}${off ? ` (${t('Model unsupported')})` : ''}${keys ? ` (${keys})` : ''}`);
    }
    setHtml(q(btn('shape'), '.fc-cvt-ico'), icon(SHAPE_ICON[tools.shape], 20), tools.shape);
    for (const chip of root.querySelectorAll<HTMLElement>('[data-shape]')) setClass(chip, 'is-active', chip.dataset.shape === tools.shape);
    const brushIco = btn('brush');
    brushIco.style.setProperty('--cvt-ink', tools.brushColour);
    brushIco.style.setProperty('--cvt-ink-alpha', String(tools.brushOpacity));
    const bg = btn('bg');
    bg.style.setProperty('--cvt-ink', store.background);
    const undo = btn('undo');
    const redo = btn('redo');
    undo.disabled = !store.canUndo;
    redo.disabled = !store.canRedo;
    setTitle(undo, `${t('Undo')}${shortcuts.label('canvas.undo') ? ` (${shortcuts.label('canvas.undo')})` : ''}`);
    setTitle(redo, `${t('Redo')}${shortcuts.label('canvas.redo') ? ` (${shortcuts.label('canvas.redo')})` : ''}`);
    setTitle(btn('bg'), t('Canvas background'));
    setTitle(btn('upload'), t('Upload image'));
    setTitle(btn('reset'), t('Reset canvas'));
    btn('upload').disabled = !ctx.uploadImages;
    btn('reset').disabled = !ctx.resetCanvas;
    const brush = split(tools.brushColour);
    syncInput(input('brush-colour'), brush.hex);
    syncInput(input('brush-alpha'), String(Math.round(tools.brushOpacity * 100)));
    setText(q(root, '[data-val="brush-alpha"]'), `${Math.round(tools.brushOpacity * 100)}%`);
    syncInput(input('brush'), String(tools.brushSize));
    setText(q(root, '[data-val="brush"]'), String(tools.brushSize));
    syncInput(input('eraser'), String(tools.eraserSize));
    setText(q(root, '[data-val="eraser"]'), String(tools.eraserSize));
    syncInput(input('shape-colour'), split(tools.shapeColour).hex);
    syncInput(input('bg'), split(store.background).hex);
    const showBar = tool === 'mask';
    setHidden(bar, !showBar);
    syncInput(input('mask', bar), String(tools.maskSize));
    setText(q(bar, '[data-val="mask"]'), `${tools.maskSize}pt`);
    for (const seg of bar.querySelectorAll<HTMLElement>('[data-mode]')) {
      const on = seg.dataset.mode === tools.maskMode;
      setClass(seg, 'is-active', on);
      setAttr(seg, 'aria-checked', String(on));
    }
    const shapes = store.selectedNodes().filter((n) => n.kind === 'shape');
    setHidden(shapeColourBox, shapes.length === 0 || tool !== 'select');
    if (shapes.length && !recolouring) {
      const first = shapes[0];
      if (first.kind === 'shape') syncInput(input('shape-selected', shapeColourBox), split(first.fill).hex);
    }
    if (openPop === 'brush' && tool !== 'brush') closePop();
    if (openPop === 'eraser' && tool !== 'eraser') closePop();
    if (openPop === 'shape' && tool !== 'shape') closePop();
    const editingText = ctx.edit?.text.editing ?? false;
    const textSel = store.selectedNodes().some((n) => n.kind === 'text');
    if (openPop === 'text' && tool !== 'text' && !textSel && !editingText) closePop();
    const ts = tools.text;
    syncInput(input('text-font') as unknown as HTMLInputElement, ts.font);
    const wsel = q<HTMLSelectElement>(root, '[data-input="text-weight"]');
    const weights = TEXT_WEIGHTS[ts.font] ?? [400];
    const wsig = weights.join(',');
    if (wsel.dataset.sig !== wsig) {
      wsel.dataset.sig = wsig;
      wsel.innerHTML = weights.map((w) => `<option value="${w}">${w}</option>`).join('');
    }
    syncInput(wsel as unknown as HTMLInputElement, String(ts.weight));
    syncInput(input('text-size'), String(ts.size));
    syncInput(input('text-line'), String(ts.lineHeight));
    syncInput(input('text-colour'), split(ts.colour).hex);
    for (const seg of root.querySelectorAll<HTMLElement>('[data-align]')) {
      const on = seg.dataset.align === ts.align;
      setClass(seg, 'is-active', on);
      setAttr(seg, 'aria-checked', String(on));
    }
    const rail = btn('rail');
    setAttr(rail, 'aria-expanded', String(tools.railOpen));
    setTitle(rail, `${t('Show or hide the tool rail')}${shortcuts.label('canvas.toggleRail') ? ` (${shortcuts.label('canvas.toggleRail')})` : ''}`);
    if (ctx.root.dataset.rail !== (tools.railOpen ? 'open' : 'closed')) ctx.root.dataset.rail = tools.railOpen ? 'open' : 'closed';
    const cropOn = tool === 'crop';
    setHidden(crop, !cropOn);
    const cr = ctx.edit?.crop;
    if (cropOn && cr?.rect) {
      syncInput(q<HTMLInputElement>(crop, '[data-input="crop-w"]'), String(cr.rect.width));
      syncInput(q<HTMLInputElement>(crop, '[data-input="crop-h"]'), String(cr.rect.height));
      syncInput(q<HTMLSelectElement>(crop, '[data-input="crop-aspect"]') as unknown as HTMLInputElement, cr.aspect);
      const s = store.size;
      const r = cr.rect;
      const grows = r.x < 0 || r.y < 0 || r.x + r.width > s.width || r.y + r.height > s.height;
      setText(q(crop, '[data-val="crop-note"]'), grows ? t('New area is left clear for outpainting') : '');
    }
    const rg = ctx.edit?.region;
    setHidden(region, !rg?.active || tool === 'mask' || cropOn);
    if (rg) {
      syncInput(q<HTMLInputElement>(region, '[data-input="feather"]'), String(rg.feather));
      setText(q(region, '[data-val="feather"]'), `${rg.feather}px`);
      setClass(q(region, '[data-region="invert"]'), 'is-active', rg.inverted);
    }
  };

  const syncInput = (node: HTMLInputElement | HTMLSelectElement, value: string): void => {
    if (node.value !== value && document.activeElement !== node) node.value = value;
  };

  root.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const chip = target.closest<HTMLElement>('[data-shape]');
    if (chip) {
      tools.setShape(chip.dataset.shape as ShapeKind);
      return;
    }
    const align = target.closest<HTMLElement>('[data-align]');
    if (align) {
      setTextStyle({ align: align.dataset.align as TextAlign });
      return;
    }
    const b = target.closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act ?? '';
    if (act === 'mask' && !tools.maskAllowed) {
      ctx.toast(t('The mask tool needs a model that can inpaint. Pick one in the prompt box.'), 'info', { key: 'canvas-mask-model' });
      return;
    }
    if (act === 'rail') {
      void ctx.commands.run('canvas.toggleRail');
      return;
    }
    if (act === 'upload') ctx.uploadImages?.();
    else if (act === 'reset') ctx.resetCanvas?.();
    else if (act === 'undo') store.undo();
    else if (act === 'redo') store.redo();
    else if (act === 'bg') {
      if (openPop === 'bg') closePop();
      else showPop('bg');
    } else {
      const was = tools.tool === act;
      if (act === 'shape' && was) {
        if (openPop === 'shape') closePop();
        else showPop('shape');
        return;
      }
      void ctx.commands.run(TOOL_OF[act]);
      if (act === 'shape' || act === 'text') showPop(act);
      else if (was && POP_OF[act]) {
        if (openPop === POP_OF[act]) closePop();
        else showPop(POP_OF[act]);
      }
    }
  });

  root.addEventListener('pointerover', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    window.clearTimeout(leaveTimer);
    if (!b) return;
    const act = b.dataset.act ?? '';
    if ((act === 'brush' || act === 'eraser' || act === 'shape' || act === 'text') && tools.tool === act) showPop(act);
  });
  root.addEventListener('pointerleave', () => {
    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => {
      if (openPop && openPop !== 'bg' && !root.matches(':hover')) closePop();
    }, 320);
  });

  const setTextStyle = (patch: Partial<typeof tools.text>): void => {
    tools.setTextStyle(patch);
    const applied = { ...patch, weight: tools.text.weight };
    ctx.edit?.text.applyToSelection(patch.font ? applied : patch);
  };

  root.addEventListener('change', (e) => {
    const node = e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement ? e.target : null;
    const name = node?.dataset.input;
    if (!node || !name?.startsWith('text-')) return;
    if (name === 'text-font') setTextStyle({ font: node.value });
    else if (name === 'text-weight') setTextStyle({ weight: Number(node.value) });
    else if (name === 'text-size') setTextStyle({ size: Number(node.value) });
    else if (name === 'text-line') setTextStyle({ lineHeight: Number(node.value) });
    else if (name === 'text-colour') setTextStyle({ colour: node.value });
  });

  crop.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-crop]') : null;
    if (!b) return;
    const act = b.dataset.crop;
    if (act === 'apply') void ctx.commands.run('canvas.cropApply');
    else if (act === 'cancel') void ctx.commands.run('canvas.cropCancel');
    else ctx.edit?.crop.reset();
  });
  crop.addEventListener('change', (e) => {
    const node = e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement ? e.target : null;
    const cr = ctx.edit?.crop;
    if (!node || !cr) return;
    if (node.dataset.input === 'crop-aspect') cr.setAspect(node.value);
    else if (node.dataset.input === 'crop-w') cr.setSize(Number(node.value), cr.rect?.height ?? 0);
    else if (node.dataset.input === 'crop-h') cr.setSize(cr.rect?.width ?? 0, Number(node.value));
  });
  crop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      (e.target as HTMLElement).blur();
      void ctx.commands.run('canvas.cropApply');
    }
  });

  region.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-region]') : null;
    if (!b) return;
    const map: Record<string, string> = { fill: 'canvas.regionFill', clear: 'canvas.regionClear', invert: 'canvas.regionInvert', mask: 'canvas.regionMask', none: 'canvas.regionNone' };
    const id = map[b.dataset.region ?? ''];
    if (id) void ctx.commands.run(id);
  });
  region.addEventListener('input', (e) => {
    const node = e.target instanceof HTMLInputElement ? e.target : null;
    if (node?.dataset.input === 'feather') ctx.edit?.region.setFeather(Number(node.value));
  });

  root.addEventListener('input', (e) => {
    const node = e.target instanceof HTMLInputElement ? e.target : null;
    const name = node?.dataset.input;
    if (!node || !name) return;
    const v = Number(node.value);
    if (name === 'brush') tools.setSize('brush', v);
    else if (name === 'eraser') tools.setSize('eraser', v);
    else if (name === 'brush-alpha') tools.setBrush(tools.brushColour, v / 100);
    else if (name === 'brush-colour') tools.setBrush(node.value, tools.brushOpacity);
    else if (name === 'shape-colour') tools.setShapeColour(node.value);
    else if (name === 'bg') store.setBackground(node.value);
    else if (name === 'shape-selected') {
      if (!recolouring) {
        recolouring = true;
        store.begin('Recolour');
      }
      tools.setShapeColour(node.value);
      store.recolourShapes(node.value, store.selected);
    }
  });
  root.addEventListener('change', (e) => {
    const node = e.target instanceof HTMLInputElement ? e.target : null;
    if (node?.dataset.input === 'shape-selected' && recolouring) {
      recolouring = false;
      store.commit();
      sync();
    }
  });
  root.addEventListener('focusout', (e) => {
    const node = e.target instanceof HTMLInputElement ? e.target : null;
    if (node?.dataset.input === 'shape-selected' && recolouring) {
      recolouring = false;
      store.commit();
    }
  });

  bar.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const seg = target?.closest<HTMLElement>('[data-mode]');
    if (seg) {
      tools.setMaskMode(seg.dataset.mode === 'erase' ? 'erase' : 'add');
      return;
    }
    const step = target?.closest<HTMLElement>('[data-step]');
    if (step) tools.setSize('mask',tools.maskSize + 2 * Number(step.dataset.step));
  });
  bar.addEventListener('input', (e) => {
    const node = e.target instanceof HTMLInputElement ? e.target : null;
    if (node?.dataset.input === 'mask') tools.setSize('mask', Number(node.value));
  });

  const outside = (e: PointerEvent): void => {
    if (!openPop) return;
    if (e.target instanceof Node && root.contains(e.target)) return;
    closePop();
  };
  const esc = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && openPop) closePop();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc);

  const subs = [
    tools.on('change', sync),
    store.on('selection', sync),
    store.on('history', sync),
    store.on('scene', sync),
    store.on('reset', sync),
    shortcuts.on('change', sync),
    tools.on('change', () => {
      try {
        localStorage.setItem(RAIL_KEY, tools.railOpen ? 'open' : 'closed');
      } catch {
        return;
      }
    }),
  ];
  queueMicrotask(() => {
    const a = ctx.edit?.crop.on(sync);
    const b = ctx.edit?.region.on(sync);
    if (a) subs.push(a);
    if (b) subs.push(b);
    sync();
  });
  sync();
  return () => {
    for (const s of subs) s();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc);
    root.remove();
    bar.remove();
    crop.remove();
    region.remove();
  };
}
