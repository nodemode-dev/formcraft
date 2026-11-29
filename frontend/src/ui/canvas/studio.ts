import { blankCanvas } from '../../engine/canvas/doc';
import { CanvasStore } from '../../engine/canvas/store';
import { commands } from '../../engine/commands';
import { q, setText } from '../dom';
import { t } from '../i18n';
import { toast } from '../toasts';
import type { CanvasContext, Slots } from './context';
import { Baker } from './stage/bake';
import { CanvasStage, type Insets } from './stage/stage';
import { registerCanvasCommands } from './tools/commands';
import { wireInput } from './tools/input';
import { createContextMenu } from './tools/menu';
import { ToolState } from './tools/state';
import { mountToolbar } from './tools/toolbar';

export interface CanvasShell {
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  readonly slots: Slots;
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
  ['./base/index.ts', './files/index.ts', './generate/index.ts', './model3d/index.ts', './results/index.ts', './layers/index.ts'],
  { eager: true },
);

export function startStudio(shell: CanvasShell): CanvasContext {
  const { host, root, slots } = shell;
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
  stage.setInsets(() => insetsOf(stageEl, slots));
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
  const input = wireInput(stageEl, stage, store, tools, createContextMenu(ctx), () => store.base !== null);
  ctx.edit = { text: input.text, region: input.region, crop: input.crop };
  mountToolbar(ctx);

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
  commands.refresh();
  return ctx;
}
