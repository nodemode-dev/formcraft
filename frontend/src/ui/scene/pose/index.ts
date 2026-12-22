import '../../../styles/scene-pose.css';
import { t } from '../../i18n';
import { closeAnimationLibrary, openAnimationLibrary } from '../anims';
import type { SceneContext } from '../context';
import { registerOnce, sceneCommand } from '../view/commands';
import { PoseBar } from './bar';
import { PoseLibrary } from './library';
import { PoseMode } from './mode';
import { Overlays } from './overlays';
import { Rigs } from './rigs';

interface Parts {
  rigs: Rigs;
  overlays: Overlays;
  mode: PoseMode;
  library: PoseLibrary;
  bar: PoseBar;
}

const made = new WeakMap<SceneContext, Parts>();
const PANELS = ':scope > .fc-pz-pop:not([hidden]), :scope > .fc-an:not([hidden])';

function partsOf(ctx: SceneContext): Parts {
  let p = made.get(ctx);
  if (p) return p;
  const rigs = new Rigs(ctx);
  const overlays = new Overlays(ctx, rigs);
  const mode = new PoseMode(ctx, rigs);
  const library = new PoseLibrary(ctx, rigs);
  const bar = new PoseBar(ctx, mode, library, {
    toggle: () => togglePose(ctx),
    animations: () => {
      library.hide();
      openAnimationLibrary(ctx);
    },
  });
  library.onChange = () => {
    if (library.isOpen) closeAnimationLibrary(ctx);
    bar.paint();
    const id = library.isOpen ? library.target() : null;
    if (id) ctx.view.uncover(id);
  };
  ctx.view.panelReach = () => {
    const stage = ctx.view.canvas.getBoundingClientRect();
    const scale = stage.width > 0 ? ctx.view.canvas.clientWidth / stage.width : 1;
    const reach = Array.from(ctx.slots.modal.querySelectorAll<HTMLElement>(PANELS), (panel) => panel.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => (r.right - stage.left) * scale);
    return Math.max(0, ...reach);
  };
  ctx.editor.on('pose', (id) => {
    if (id) closeAnimationLibrary(ctx);
  });
  p = { rigs, overlays, mode, library, bar };
  made.set(ctx, p);
  return p;
}

export function mountPose(ctx: SceneContext): void {
  partsOf(ctx);
  registerOnce([
    sceneCommand(ctx, 'scene.togglePose', () => togglePose(ctx), {
      enabled: () => ctx.editor.poseTarget !== null || ctx.editor.canPose(ctx.store.selected),
      checked: () => ctx.editor.poseTarget !== null,
    }),
  ]);
}

function refusal(ctx: SceneContext, id: string | null): string | null {
  const { editor, store, view } = ctx;
  const obj = id ? store.object(id) : undefined;
  if (!id || !obj) return t('Select a character or rigged model first, then enter pose mode.');
  if (editor.mode !== 'build') return t('Pose mode is only available while building.');
  if (editor.cameraView) return t('Leave the camera view to pose a character.');
  if (!editor.canPose(id)) return t('Pose mode works on characters and rigged models.');
  if (obj.locked) return t('Unlock this object to pose it.');
  if (view.pending.has(id)) return t('Wait for the model to finish loading.');
  if (!partsOf(ctx).rigs.get(id)) return t('This model has no skeleton to pose.');
  return null;
}

export function togglePose(ctx: SceneContext): void {
  const { editor, store } = ctx;
  if (editor.poseTarget) {
    editor.setPoseTarget(null);
    return;
  }
  const id = store.selected;
  const why = refusal(ctx, id);
  if (why || !id) {
    ctx.toast(why ?? t('Select a character or rigged model first, then enter pose mode.'), 'info', { key: 'pose-refused' });
    return;
  }
  editor.setPoseTarget(id);
}

export const rigsOf = (ctx: SceneContext): Rigs => partsOf(ctx).rigs;

export function openPoseLibrary(ctx: SceneContext): void {
  const { library } = partsOf(ctx);
  library.show();
}

export function resetPose(ctx: SceneContext, id: string | null = ctx.store.selected): boolean {
  return !!id && partsOf(ctx).rigs.reset(id);
}
