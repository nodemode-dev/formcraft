import type { TlResult } from '../../../engine/scene/store-timeline';
import { EPS, fail, frameLength, frameTime } from '../../../engine/scene/tl-core';
import { DEFAULT_STRIP_SEC, type ClipSource, type Strip } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { driverOf } from './driver';

export function keyAtPlayhead(ctx: SceneContext, objectId: string): boolean {
  const { store, editor } = ctx;
  if (!store.object(objectId)) return false;
  const result = store.tl.addKey(objectId, frameTime(store.doc.timeline, editor.playhead));
  if (!result.ok) {
    ctx.toast(t(result.reason), 'warning', { key: 'tl-key' });
    return false;
  }
  if (result.id) editor.setTimelinePick({ kind: 'key', objectId, id: result.id });
  return true;
}

export function deletePick(ctx: SceneContext): boolean {
  const { store, editor } = ctx;
  const pick = editor.timelinePick;
  if (!pick) return false;
  const result = pick.kind === 'key' ? store.tl.deleteKey(pick.objectId, pick.id) : store.tl.removeStrip(pick.id);
  editor.setTimelinePick(null);
  return result.ok;
}

function largestGap(duration: number, row: readonly Strip[]): number {
  let best = 0;
  let at = 0;
  for (const s of row) {
    best = Math.max(best, s.start - at);
    at = Math.max(at, s.start + s.length);
  }
  return Math.max(best, duration - at);
}

export async function addClip(ctx: SceneContext, objectId: string, source: ClipSource, name: string, opts: { start?: number } = {}): Promise<TlResult> {
  const { store, editor } = ctx;
  const info = await driverOf(ctx)?.describe(objectId, source).catch(() => null);
  if (!store.object(objectId)) return fail('missing');
  const tl = store.doc.timeline;
  const want = info ? info.length : DEFAULT_STRIP_SEC;
  const gap = largestGap(tl.duration, store.tl.strips(objectId));
  const length = Math.max(frameLength(tl), Math.min(want, tl.duration, gap > EPS ? gap : want));
  store.begin('Add clip');
  const result = store.tl.addStrip(objectId, source, name, { start: opts.start, length, loop: info?.loop ?? true });
  if (result.ok && result.id && info) store.tl.fitStrip(result.id, info.length);
  store.commit();
  if (!result.ok) {
    ctx.toast(t(result.reason), 'warning', { key: 'tl-clip' });
    return result;
  }
  if (result.id) {
    store.select(objectId);
    editor.setTimelinePick({ kind: 'strip', objectId, id: result.id });
  }
  return result;
}
