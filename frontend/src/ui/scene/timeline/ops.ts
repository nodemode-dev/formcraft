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

export function nudgePick(ctx: SceneContext, frames: number): boolean {
  const { store, editor } = ctx;
  const pick = editor.timelinePick;
  if (!pick) return false;
  const tl = store.doc.timeline;
  const step = frames * frameLength(tl);
  if (pick.kind === 'strip') {
    const strip = tl.strips.find((s) => s.id === pick.id);
    if (!strip) return false;
    const row = store.tl.strips(strip.objectId);
    const at = row.findIndex((s) => s.id === strip.id);
    const floor = at > 0 ? row[at - 1].start + row[at - 1].length : 0;
    const ceiling = (at >= 0 && at < row.length - 1 ? row[at + 1].start : tl.duration) - strip.length;
    const to = Math.min(Math.max(ceiling, floor), Math.max(floor, strip.start + step));
    if (Math.abs(to - strip.start) < EPS) return false;
    return store.tl.moveStrip(strip.id, to).ok;
  }
  const track = tl.tracks.find((tr) => tr.objectId === pick.objectId);
  const key = track?.keys.find((k) => k.id === pick.id);
  if (!track || !key) return false;
  const to = frameTime(tl, Math.min(tl.duration, Math.max(0, key.time + step)));
  if (Math.abs(to - key.time) < EPS) return false;
  if (track.keys.some((k) => k.id !== key.id && Math.abs(k.time - to) < EPS)) {
    ctx.toast(t('A keyframe already sits on that frame.'), 'warning', { key: 'tl-nudge' });
    return false;
  }
  return store.tl.moveKey(pick.objectId, pick.id, to).ok;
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
  const clean = !store.tl.modified;
  store.begin('Add clip');
  const result = store.tl.addStrip(objectId, source, name, { start: opts.start, length, loop: info?.loop ?? true });
  if (result.ok && result.id && info) store.tl.fitStrip(result.id, info.length);
  store.commit();
  if (clean && result.ok) store.saveBaseline();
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
