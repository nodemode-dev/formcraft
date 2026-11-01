import type { ClipSource } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { justDragged, startDrag } from './drag';
import { inspectClip, type ClipInfo } from './inspect';
import { MISMATCH, NO_SELECTION, addClip, boneNames, fits, resolveTarget } from './place';

export interface ClipCardHandlers {
  click(): void;
  pointerDown(e: PointerEvent): void;
}

async function addToSelected(ctx: SceneContext, source: ClipSource, name: string): Promise<void> {
  if (justDragged()) return;
  const id = ctx.store.selected;
  const target = id ? resolveTarget(ctx, id) : null;
  if (!id || !target) {
    const lone = id ? ctx.store.object(id) : undefined;
    const bare = lone?.kind === 'model' && !boneNames(ctx, id ?? '');
    ctx.toast(bare ? t('This model has no skeleton, so it cannot play animations.') : NO_SELECTION(), 'info', { key: 'anim-select' });
    return;
  }
  let info: ClipInfo;
  try {
    info = await inspectClip(ctx.kit, source);
  } catch {
    ctx.toast(`${t('Could not read an animation from')} ${name}.`, 'error', { key: 'anim-read' });
    return;
  }
  if (!ctx.store.has(target)) return;
  if (!fits(ctx, target, info)) {
    ctx.toast(MISMATCH(), 'warning', { key: 'anim-mismatch' });
    return;
  }
  const r = addClip(ctx, target, source, name, info);
  if (!r.ok) ctx.toast(r.reason, 'warning', { key: 'anim-room' });
}

export function clipCardHandlers(ctx: SceneContext, source: ClipSource, name: string): ClipCardHandlers {
  return {
    click: () => {
      void addToSelected(ctx, source, name);
    },
    pointerDown: (e) => startDrag(ctx, e, source, name),
  };
}
