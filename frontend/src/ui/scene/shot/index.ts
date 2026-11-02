import '../../../styles/scene-generate.css';
import '../../../styles/scene-shot.css';
import type { Media } from '../../../io/api';
import { el, setHidden } from '../../dom';
import type { SceneContext } from '../context';
import { watchHands } from '../hand';
import { watchPortraits } from '../make/portrait';
import { ShotBar } from './bar';
import { mountLayout } from './layout';
import { ShotStore } from './store';
import { ShotFloat } from './strip';

interface Mounted {
  store: ShotStore;
}

const mounted = new WeakMap<SceneContext, Mounted>();

export function mountShot(ctx: SceneContext): void {
  if (mounted.has(ctx)) return;
  const store = new ShotStore(ctx);
  mounted.set(ctx, { store });
  const root = el<HTMLElement>('<div class="fc-shot"></div>');
  let bar: ShotBar | null = null;
  const float = new ShotFloat(ctx, store, { useReference: (media) => bar?.useReference(media) });
  bar = new ShotBar(ctx, store, float);
  root.append(float.el, bar.el);
  ctx.slots.modal.prepend(root);
  const sync = (): void => setHidden(root, ctx.editor.mode === 'record');
  ctx.editor.on('mode', sync);
  sync();
  mountLayout(ctx, root, bar.el);
  watchPortraits(ctx);
  watchHands(ctx);
}

export function shotIds(ctx: SceneContext): string[] {
  return mounted.get(ctx)?.store.libraryIds() ?? [];
}

export function restoreShots(ctx: SceneContext, ids: unknown): Promise<void> {
  const list = Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string') : [];
  return list.length ? (mounted.get(ctx)?.store.restore(list) ?? Promise.resolve()) : Promise.resolve();
}

export function addShotResult(ctx: SceneContext, media: Media): void {
  mounted.get(ctx)?.store.add(media);
}
