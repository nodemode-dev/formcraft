import { BLEND_MODES, type BlendMode, type CanvasNode } from '../../../engine/canvas/types';
import '../tools/icons';
import { mediaThumbUrl } from '../../../io/api';
import { el, patchList, q, setAttr, setClass, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { PopupMenu } from '../../menu';
import type { CanvasContext } from '../context';
import { EXPORT_ITEMS } from '../tools/menu';

const LAYOUT_KEY = 'formcraft.canvas.layout';
const WIDTH = { min: 200, max: 420, initial: 264 } as const;

interface Layout {
  width: number;
  open: boolean;
}

function readLayout(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Partial<Layout>;
    const w = typeof raw.width === 'number' ? raw.width : WIDTH.initial;
    return { width: Math.min(WIDTH.max, Math.max(WIDTH.min, w)), open: raw.open !== false };
  } catch {
    return { width: WIDTH.initial, open: true };
  }
}

function writeLayout(l: Layout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(l));
  } catch {
    return;
  }
}

const KIND_LABEL: Record<CanvasNode['kind'], string> = { image: 'Image', line: 'Stroke', shape: 'Shape', model: '3D model', text: 'Text' };
const BLEND_LABEL: Record<BlendMode, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten' };

export const layerName = (n: Readonly<CanvasNode>, index: number): string => n.name ?? `${t(KIND_LABEL[n.kind])} ${index + 1}`;

function thumb(n: Readonly<CanvasNode>): string {
  if (n.kind === 'image') return `<img alt="" draggable="false" decoding="async" src="${mediaThumbUrl(n.asset.$media, 64)}">`;
  if (n.kind === 'model') return `<img alt="" draggable="false" decoding="async" src="${mediaThumbUrl(n.render.$media, 64)}">`;
  if (n.kind === 'line') return n.erase ? icon('minus', 14) : icon('pencil', 14);
  if (n.kind === 'text') return icon('cvText', 14);
  if (n.shape === 'polygon') return n.erase ? icon('minus', 14) : icon('cvLasso', 14);
  const shape = n.shape === 'circle' ? '<circle cx="8" cy="8" r="6"/>' : n.shape === 'triangle' ? '<path d="M8 2l6 12H2z"/>' : '<rect x="2" y="3" width="12" height="10" rx="1"/>';
  return `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${shape}</svg>`;
}

const STATUS_TOOL: Record<string, string> = {
  select: 'Select and move: drag to move, drag a handle to resize, Shift keeps proportions.',
  shape: 'Shape: drag to draw, Shift for a square or circle. Press 2 again for the next shape.',
  brush: 'Brush: paint on the canvas. Use Cmd or Ctrl with + and - to change the size.',
  eraser: 'Eraser: erase strokes and shapes. Use Cmd or Ctrl with + and - to change the size.',
  mask: 'Mask: paint the area the model may change. Only the masked area is sent as a mask.',
  text: 'Text: click to place, type, then click outside or press Esc. Double-click text to edit it.',
  eyedropper: 'Eyedropper: click to pick a colour from the canvas for the brush, shapes and text.',
  crop: 'Crop: drag the handles, or past the edge to extend. Alt resizes from the centre. Enter applies.',
  marquee: 'Rectangle selection: drag to select, Shift for a square. Then fill, clear, invert or make a mask.',
  lasso: 'Lasso selection: drag around an area. Then fill, clear, invert or make a mask.',
};

function mountStatus(ctx: CanvasContext): void {
  const bar = el(`<div class="fc-cv-status" role="status" aria-live="polite"><b class="fc-cv-status-tool"></b><span class="fc-cv-status-hint"></span><span class="fc-cv-status-nav"></span></div>`);
  const tool = q(bar, '.fc-cv-status-tool');
  const hint = q(bar, '.fc-cv-status-hint');
  const nav = q(bar, '.fc-cv-status-nav');
  setText(nav, t('Space-drag or scroll to pan, Cmd or Ctrl with scroll to zoom, Cmd or Ctrl+0 to fit.'));
  const paint = (): void => {
    const name = ctx.tools.tool;
    setText(tool, ctx.tools.tool === 'mask' ? t('Mask mode') : t(name.charAt(0).toUpperCase() + name.slice(1)));
    setText(hint, t(STATUS_TOOL[name] ?? ''));
  };
  ctx.tools.on('change', paint);
  paint();
  ctx.root.append(bar);
}

export function mountLayers(ctx: CanvasContext): void {
  const { store, root } = ctx;
  const right = ctx.slots.right;
  let layout = readLayout();
  const apply = (): void => {
    root.style.setProperty('--cv-right-w', `${layout.width}px`);
    root.dataset.right = layout.open ? 'open' : 'closed';
  };
  apply();

  const bar = el(
    `<div class="fc-cv-colbar"><span class="fc-cv-colbar-title">${t('Layers')}</span>` +
      `<button class="fc-cv-zbtn" type="button" data-act="export" title="${t('Export or copy the canvas')}" aria-label="${t('Export or copy the canvas')}" aria-haspopup="menu">${icon('download', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="reset" title="${t('Reset layout')}" aria-label="${t('Reset layout')}">${icon('refresh', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="toggle" title="${t('Hide or show the side panel')}" aria-label="${t('Hide or show the side panel')}" aria-expanded="true">${icon('sidebar', 14)}</button></div>`,
  );
  const grip = el(`<div class="fc-cv-grip" role="separator" aria-orientation="vertical" aria-label="${t('Resize the side panel')}"></div>`);
  const panel = el(
    `<section class="fc-cv-layers" aria-label="${t('Layers')}">` +
      `<div class="fc-cv-layer-props">` +
      `<select class="fc-cv-layer-blend" data-input="blend" aria-label="${t('Blend mode')}" title="${t('Blend mode')}">${BLEND_MODES.map((m) => `<option value="${m}">${t(BLEND_LABEL[m])}</option>`).join('')}</select>` +
      `<input class="fc-cv-layer-alpha" type="range" min="0" max="100" step="1" data-input="alpha" aria-label="${t('Layer opacity')}" title="${t('Layer opacity')}">` +
      `<output class="fc-cv-layer-alphaval"></output></div>` +
      `<div class="fc-cv-layer-list" role="listbox" aria-multiselectable="true" tabindex="0"></div>` +
      `<p class="fc-cv-layer-empty">${t('Paint, add a shape or drop a picture to make a layer.')}</p>` +
      `<div class="fc-cv-layer-acts">` +
      `<button class="fc-cv-zbtn" type="button" data-act="dup" title="${t('Duplicate')}" aria-label="${t('Duplicate')}">${icon('copy', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="up" title="${t('Bring forward')}" aria-label="${t('Bring forward')}">${icon('plus', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="down" title="${t('Send backward')}" aria-label="${t('Send backward')}">${icon('minus', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="group" title="${t('Group')}" aria-label="${t('Group')}">${icon('cvGroup', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="ungroup" title="${t('Ungroup')}" aria-label="${t('Ungroup')}">${icon('cvSelect', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="merge" title="${t('Merge down')}" aria-label="${t('Merge down')}">${icon('cvMerge', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="flipH" title="${t('Flip horizontal')}" aria-label="${t('Flip horizontal')}">${icon('cvFlipH', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="flipV" title="${t('Flip vertical')}" aria-label="${t('Flip vertical')}">${icon('cvFlipV', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="del" title="${t('Delete')}" aria-label="${t('Delete')}">${icon('trash', 14)}</button>` +
      `<button class="fc-cv-zbtn" type="button" data-act="mergeAll" data-always="true" title="${t('Merge visible')}" aria-label="${t('Merge visible')}">${icon('layers', 14)}</button>` +
      `</div></section>`,
  );
  right.prepend(bar, panel);
  right.append(grip);
  const list = q(panel, '.fc-cv-layer-list');
  const empty = q(panel, '.fc-cv-layer-empty');
  const blend = q<HTMLSelectElement>(panel, '[data-input="blend"]');
  const alpha = q<HTMLInputElement>(panel, '[data-input="alpha"]');
  const alphaVal = q(panel, '.fc-cv-layer-alphaval');
  let sliding = false;
  blend.addEventListener('change', () => {
    store.updateNodes(store.selected.map((id) => ({ id, patch: { blend: blend.value as BlendMode } })), 'Blend mode');
  });
  alpha.addEventListener('input', () => {
    if (!sliding) {
      sliding = true;
      store.begin('Layer opacity');
    }
    const v = Number(alpha.value) / 100;
    setText(alphaVal, `${alpha.value}%`);
    store.updateNodes(store.selected.map((id) => ({ id, patch: { alpha: v } })), 'Layer opacity');
  });
  const endSlide = (): void => {
    if (!sliding) return;
    sliding = false;
    store.commit();
    paint();
  };
  alpha.addEventListener('change', endSlide);
  alpha.addEventListener('pointerup', endSlide);
  alpha.addEventListener('blur', endSlide);
  const toggle = q<HTMLButtonElement>(bar, '[data-act="toggle"]');
  let exportMenu: PopupMenu | null = null;

  bar.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    if (!b) return;
    if (b.dataset.act === 'export') {
      exportMenu ??= new PopupMenu(null, true);
      exportMenu.panel.classList.add('fc-cv-menu');
      exportMenu.setItems(EXPORT_ITEMS);
      const r = b.getBoundingClientRect();
      exportMenu.openAt(r.left, r.bottom + 4);
      return;
    }
    if (b.dataset.act === 'toggle') layout = { ...layout, open: !layout.open };
    else layout = { width: WIDTH.initial, open: true };
    setAttr(toggle, 'aria-expanded', String(layout.open));
    writeLayout(layout);
    apply();
  });

  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('is-drag');
    const startX = e.clientX;
    const startW = layout.width;
    const move = (m: PointerEvent): void => {
      layout = { ...layout, width: Math.min(WIDTH.max, Math.max(WIDTH.min, startW + (startX - m.clientX))) };
      apply();
    };
    const up = (): void => {
      grip.classList.remove('is-drag');
      grip.removeEventListener('pointermove', move);
      writeLayout(layout);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
    grip.addEventListener('pointercancel', up, { once: true });
  });

  const row = (): HTMLElement =>
    el(
      `<div class="fc-cv-layer" role="option" draggable="true"><span class="fc-cv-layer-thumb"></span><span class="fc-cv-layer-name"></span>` +
        `<button class="fc-cv-layer-btn" type="button" data-act="eye"></button><button class="fc-cv-layer-btn" type="button" data-act="lock"></button></div>`,
    );

  const update = (node: HTMLElement, n: Readonly<CanvasNode>): void => {
    const i = store.nodes.indexOf(n);
    const sig = n.kind === 'image' ? n.asset.$media : n.kind === 'model' ? n.render.$media : n.kind === 'shape' ? `${n.shape}:${n.fill}` : `${n.kind}:${n.kind === 'line' && n.erase}`;
    const th = q(node, '.fc-cv-layer-thumb');
    if (th.dataset.sig !== sig) {
      th.dataset.sig = sig;
      th.innerHTML = thumb(n);
      if (n.kind === 'shape') th.style.color = n.fill;
    }
    const name = q(node, '.fc-cv-layer-name');
    if (!name.isContentEditable) setText(name, layerName(n, i));
    setClass(node, 'is-on', store.isSelected(n.id));
    setAttr(node, 'aria-selected', String(store.isSelected(n.id)));
    setClass(node, 'is-hidden', !!n.hidden);
    setClass(node, 'is-grouped', !!n.group);
    if (node.dataset.group !== (n.group ?? '')) node.dataset.group = n.group ?? '';
    const eye = q(node, '[data-act="eye"]');
    const lock = q(node, '[data-act="lock"]');
    if (eye.dataset.on !== String(!n.hidden)) {
      eye.dataset.on = String(!n.hidden);
      eye.innerHTML = icon('eye', 14);
      setAttr(eye, 'title', t(n.hidden ? 'Show layer' : 'Hide layer'));
      setAttr(eye, 'aria-label', t(n.hidden ? 'Show layer' : 'Hide layer'));
    }
    if (lock.dataset.on !== String(n.locked)) {
      lock.dataset.on = String(n.locked);
      lock.innerHTML = icon(n.locked ? 'lock' : 'unlock', 14);
      setAttr(lock, 'title', t(n.locked ? 'Unlock' : 'Lock'));
      setAttr(lock, 'aria-label', t(n.locked ? 'Unlock' : 'Lock'));
    }
  };

  const paint = (): void => {
    const items = [...store.nodes].reverse();
    patchList(list, items, {
      key: (n) => n.id,
      create: (n) => {
        const node = row();
        update(node, n);
        return node;
      },
      update,
    });
    empty.hidden = items.length > 0;
    const picked = store.hasSelection;
    for (const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('.fc-cv-layer-acts button'))) b.disabled = b.dataset.always ? items.length < 2 : !picked;
    const sel = store.selectedNodes();
    const first = sel[0];
    blend.disabled = !first;
    alpha.disabled = !first;
    if (first && !sliding) {
      const a = Math.round((first.alpha ?? 1) * 100);
      if (document.activeElement !== alpha) alpha.value = String(a);
      setText(alphaVal, `${a}%`);
      if (document.activeElement !== blend) blend.value = first.blend ?? 'normal';
    } else if (!first) setText(alphaVal, '');
  };
  store.on('scene', paint);
  store.on('selection', paint);
  store.on('reset', paint);
  store.on('base', paint);
  paint();

  const idOf = (e: Event): string | null => {
    const r = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-cv-layer') : null;
    return r?.dataset.key ?? null;
  };
  let anchor: string | null = null;

  list.addEventListener('click', (e) => {
    const id = idOf(e);
    if (!id) return;
    const n = store.node(id);
    if (!n) return;
    const act = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]')?.dataset.act : undefined;
    if (act === 'eye') {
      store.updateNode(id, { hidden: !n.hidden });
      return;
    }
    if (act === 'lock') {
      if (n.locked) store.unlock([id]);
      else store.lock([id]);
      return;
    }
    if (e.shiftKey && anchor) {
      const ids = [...store.nodes].reverse().map((x) => x.id);
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      if (a >= 0 && b >= 0) store.select(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
      return;
    }
    if (e.metaKey || e.ctrlKey) store.toggleSelection(id);
    else store.select([id]);
    anchor = id;
  });

  list.addEventListener('dblclick', (e) => {
    const id = idOf(e);
    const name = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-cv-layer-name') : null;
    if (!id || !name) return;
    name.contentEditable = 'plaintext-only';
    name.focus();
    getSelection()?.selectAllChildren(name);
    const done = (keep: boolean): void => {
      name.contentEditable = 'false';
      const value = (name.textContent ?? '').trim();
      if (keep) store.updateNode(id, { name: value });
      paint();
    };
    name.addEventListener('keydown', function key(k) {
      if (k.key === 'Enter' || k.key === 'Escape') {
        k.preventDefault();
        k.stopPropagation();
        name.removeEventListener('keydown', key);
        name.blur();
        done(k.key === 'Enter');
      }
    });
    name.addEventListener('blur', () => {
      if (name.isContentEditable) done(true);
    }, { once: true });
  });

  list.addEventListener('contextmenu', (e) => {
    const id = idOf(e);
    if (!id) return;
    e.preventDefault();
    if (!store.isSelected(id)) store.select([id]);
    ctx.stage.view.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
  });

  let dragging: string | null = null;
  list.addEventListener('dragstart', (e) => {
    dragging = idOf(e);
    if (dragging && !store.isSelected(dragging)) store.select([dragging]);
    e.dataTransfer?.setData('text/plain', '');
  });
  list.addEventListener('dragover', (e) => {
    if (!dragging) return;
    e.preventDefault();
  });
  list.addEventListener('drop', (e) => {
    if (!dragging) return;
    e.preventDefault();
    const target = idOf(e);
    dragging = null;
    if (!target) return;
    const r = (e.target as Element).closest<HTMLElement>('.fc-cv-layer');
    const box = r?.getBoundingClientRect();
    const below = box ? e.clientY > box.top + box.height / 2 : false;
    const idx = store.nodes.findIndex((n) => n.id === target);
    store.moveTo(store.selected, below ? idx : idx + 1);
  });
  list.addEventListener('dragend', () => {
    dragging = null;
  });

  panel.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-cv-layer-acts [data-act]') : null;
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'dup') store.duplicate();
    else if (act === 'up') store.moveUp();
    else if (act === 'down') store.moveDown();
    else if (act === 'del') store.delete();
    else if (act === 'group') void ctx.commands.run('canvas.group');
    else if (act === 'ungroup') void ctx.commands.run('canvas.ungroup');
    else if (act === 'merge') void ctx.commands.run('canvas.mergeDown');
    else if (act === 'mergeAll') void ctx.commands.run('canvas.mergeVisible');
    else if (act === 'flipH') store.flip('x');
    else if (act === 'flipV') store.flip('y');
  });

  mountStatus(ctx);
}
