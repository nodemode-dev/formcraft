import '../../styles/canvas.css';
import '../../styles/canvas-tools.css';
import { defineCanvasShortcuts } from '../../engine/canvas/actions';
import { blankCanvas } from '../../engine/canvas/doc';
import { CanvasStore } from '../../engine/canvas/store';
import { commands } from '../../engine/commands';
import { shortcuts } from '../../engine/shortcuts';
import { el, q, setText } from '../dom';
import { icon } from '../icons';
import { t } from '../i18n';
import { toast } from '../toasts';
import { SLOT_NAMES, type CanvasContext, type SlotName, type Slots } from './context';
import { Baker } from './stage/bake';
import { CanvasStage, type Insets } from './stage/stage';
import { registerCanvasCommands } from './tools/commands';
import { wireInput } from './tools/input';
import { createContextMenu } from './tools/menu';
import { ToolState } from './tools/state';
import { mountToolbar } from './tools/toolbar';

type Listener = (ctx: CanvasContext) => void;

let current: CanvasContext | null = null;
const waiting = new Set<Listener>();

export const canvasLoaded = (): boolean => current !== null;

export function canvasContext(): CanvasContext | null {
  return current;
}

export function canvasApi(): Promise<CanvasContext> {
  return current ? Promise.resolve(current) : Promise.reject(new Error('The Canvas studio is not mounted.'));
}

export function onCanvasReady(fn: Listener): () => void {
  if (current) {
    fn(current);
    return () => undefined;
  }
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
  };
}

const slot = (name: SlotName): string => `<div class="fc-cv-slot" data-slot="${name}"></div>`;

function skeleton(): string {
  return (
    '<div class="fc-cv" data-empty="true">' +
    '<div class="fc-cv-stage">' +
    '<div class="fc-cv-zoom" role="group">' +
    `<button class="fc-cv-zbtn" type="button" data-z="out" aria-label="${t('Zoom out')}" title="${t('Zoom out')}">${icon('minus', 14)}</button>` +
    `<button class="fc-cv-zval" type="button" data-z="reset" aria-label="${t('Actual size')}" title="${t('Actual size')}">100%</button>` +
    `<button class="fc-cv-zbtn" type="button" data-z="in" aria-label="${t('Zoom in')}" title="${t('Zoom in')}">${icon('plus', 14)}</button>` +
    `<button class="fc-cv-zbtn" type="button" data-z="fit" aria-label="${t('Fit canvas to screen')}" title="${t('Fit canvas to screen')}">${icon('fit', 14)}</button>` +
    '</div>' +
    `${slot('overlay')}</div>` +
    `${slot('left')}${slot('right')}${slot('top')}${slot('bottom')}${slot('modal')}` +
    '</div>'
  );
}

function collect(root: HTMLElement): Slots {
  const slots = {} as Record<SlotName, HTMLElement>;
  for (const name of SLOT_NAMES) slots[name] = q(root, `[data-slot="${name}"]`);
  return slots;
}

function insetsOf(root: HTMLElement, slots: Slots): Insets {
  const box = root.getBoundingClientRect();
  const edge = (node: HTMLElement): DOMRect | null => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  };
  const left = edge(slots.left);
  const right = edge(slots.right);
  const bottom = edge(slots.bottom);
  return {
    left: left ? Math.max(0, left.right - box.left) : 0,
    right: right ? Math.max(0, box.right - right.left) : 0,
    top: 0,
    bottom: bottom ? Math.max(0, box.bottom - bottom.top) : 0,
  };
}

const PARTS = import.meta.glob<Record<string, unknown>>(
  ['./base/index.ts', './files/index.ts', './generate/index.ts', './model3d/index.ts', './results/index.ts'],
  { eager: true },
);

export function mountCanvas(host: HTMLElement): void {
  if (host.querySelector('.fc-cv')) return;
  defineCanvasShortcuts(shortcuts);
  const root = el<HTMLElement>(skeleton());
  host.replaceChildren(root);
  const slots = collect(root);
  const stageEl = q(root, '.fc-cv-stage');
  const store = new CanvasStore(blankCanvas());
  const stage = new CanvasStage(stageEl, store);
  const tools = new ToolState();
  const baker = new Baker(store, stage.images);

  const ctx: CanvasContext = {
    store,
    stage,
    tools,
    host,
    root,
    slots,
    toast,
    commands,
    bake: (opts) => baker.bake(opts),
    maskCapable: () => false,
    capabilityChanged: () => {
      tools.revalidate();
      stage.invalidate();
      commands.refresh();
    },
    edit3dOpen: () => false,
    busy: () => false,
  };

  stage.setMaskVisible(() => ctx.maskCapable());
  stage.setInsets(() => insetsOf(root, slots));
  tools.bindMask(
    () => ctx.maskCapable(),
    () => toast(t('The mask tool needs a model that can inpaint. Pick one in the prompt box.'), 'info', { key: 'canvas-mask-model' }),
  );

  const empty = (): void => {
    const none = store.base === null;
    if (root.dataset.empty !== String(none)) root.dataset.empty = String(none);
    if (none) tools.setTool('select');
  };
  store.on('base', empty);
  store.on('reset', empty);
  empty();

  const zoomVal = q(root, '.fc-cv-zval');
  const paintZoom = (): void => setText(zoomVal, `${Math.round(stage.zoom * 100)}%`);
  stage.on('view', paintZoom);
  paintZoom();
  q(root, '.fc-cv-zoom').addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-z]') : null;
    if (!b) return;
    const z = b.dataset.z;
    if (z === 'fit') stage.fit();
    else if (z === 'reset') stage.setZoom(1);
    else stage.zoomCentre(z === 'in' ? 1.25 : 0.8);
  });

  registerCanvasCommands(ctx);
  wireInput(stageEl, stage, store, tools, createContextMenu(ctx), () => store.base !== null);
  mountToolbar(ctx);

  current = ctx;
  for (const [path, mod] of Object.entries(PARTS)) {
    for (const [name, fn] of Object.entries(mod)) {
      if (!/^mount[A-Z]/.test(name) || typeof fn !== 'function') continue;
      try {
        (fn as (c: CanvasContext) => void)(ctx);
      } catch (err) {
        console.error('[canvas] part', path, name, err);
      }
    }
  }
  for (const fn of Array.from(waiting)) {
    waiting.delete(fn);
    try {
      fn(ctx);
    } catch (err) {
      console.error('[canvas] ready', err);
    }
  }
  commands.refresh();
}
