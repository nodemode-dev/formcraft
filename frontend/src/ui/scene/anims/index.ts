import type { SceneContext } from '../context';
import { AnimationPanel } from './panel';

export { clipCardHandlers, type ClipCardHandlers } from './handlers';

const panels = new WeakMap<SceneContext, AnimationPanel>();

function panelOf(ctx: SceneContext): AnimationPanel {
  let panel = panels.get(ctx);
  if (!panel) {
    panel = new AnimationPanel(ctx);
    panels.set(ctx, panel);
  }
  return panel;
}

export function openAnimationLibrary(ctx: SceneContext): void {
  panelOf(ctx).show();
}

export function closeAnimationLibrary(ctx: SceneContext): void {
  panels.get(ctx)?.hide();
}

export function toggleAnimationLibrary(ctx: SceneContext): void {
  const panel = panelOf(ctx);
  if (panel.isOpen) panel.hide();
  else panel.show();
}
