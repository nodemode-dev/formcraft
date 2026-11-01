import { frameLength, frameTime, EPS } from '../../../engine/scene/tl-core';
import type { SceneContext } from '../context';
import { LANE_PAD, timeAt } from './format';

const DRAG_PX = 3;

interface Handlers {
  move(ev: PointerEvent): void;
  end(ev: PointerEvent): void;
  cancel(): void;
}

function track(e: PointerEvent, h: Handlers): void {
  const id = e.pointerId;
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId === id) h.move(ev);
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    off();
    h.end(ev);
  };
  const abort = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    off();
    h.cancel();
  };
  const key = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    off();
    h.cancel();
  };
  const off = (): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', abort, true);
    window.removeEventListener('keydown', key, true);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', abort, true);
  window.addEventListener('keydown', key, true);
}

export interface GestureEnv {
  ctx: SceneContext;
  seek(time: number): void;
}

const spanOf = (rect: DOMRect): number => Math.max(1, rect.width - 2 * LANE_PAD);

export function startKeyDrag(env: GestureEnv, e: PointerEvent, objectId: string, keyId: string, lane: HTMLElement): void {
  const { store, editor } = env.ctx;
  const start = store.doc.timeline.tracks.find((t) => t.objectId === objectId)?.keys.find((k) => k.id === keyId);
  if (!start) return;
  editor.setTimelinePick({ kind: 'key', objectId, id: keyId });
  if (store.selected !== objectId) store.select(objectId);
  const span = spanOf(lane.getBoundingClientRect());
  const x0 = e.clientX;
  let began = false;
  let moved = false;
  track(e, {
    move(ev) {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      const tl = store.doc.timeline;
      const keys = tl.tracks.find((t) => t.objectId === objectId)?.keys ?? [];
      const target = frameTime(tl, Math.min(tl.duration, Math.max(0, start.time + ((ev.clientX - x0) / span) * tl.duration)));
      if (keys.some((k) => k.id !== keyId && Math.abs(k.time - target) < EPS)) return;
      if (!began) {
        store.begin('Move keyframe');
        began = true;
      }
      store.tl.moveKey(objectId, keyId, target);
    },
    end() {
      if (began) store.commit();
      else env.seek(start.time);
    },
    cancel() {
      if (began) store.cancel();
    },
  });
}

export function startStripDrag(env: GestureEnv, e: PointerEvent, stripId: string, lane: HTMLElement): void {
  const { store, editor } = env.ctx;
  const strip = store.doc.timeline.strips.find((s) => s.id === stripId);
  if (!strip) return;
  editor.setTimelinePick({ kind: 'strip', objectId: strip.objectId, id: stripId });
  if (store.selected !== strip.objectId) store.select(strip.objectId);
  const span = spanOf(lane.getBoundingClientRect());
  const x0 = e.clientX;
  let began = false;
  let moved = false;
  track(e, {
    move(ev) {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      if (!began) {
        store.begin('Move clip');
        began = true;
      }
      const tl = store.doc.timeline;
      store.tl.moveStrip(stripId, frameTime(tl, strip.start + ((ev.clientX - x0) / span) * tl.duration));
    },
    end() {
      if (began) store.commit();
    },
    cancel() {
      if (began) store.cancel();
    },
  });
}

export function startTrim(env: GestureEnv, e: PointerEvent, stripId: string, edge: 'l' | 'r', lane: HTMLElement): void {
  const { store, editor } = env.ctx;
  const strip = store.doc.timeline.strips.find((s) => s.id === stripId);
  if (!strip) return;
  editor.setTimelinePick({ kind: 'strip', objectId: strip.objectId, id: stripId });
  if (store.selected !== strip.objectId) store.select(strip.objectId);
  const span = spanOf(lane.getBoundingClientRect());
  const x0 = e.clientX;
  const start0 = strip.start;
  const end0 = strip.start + strip.length;
  const before = store.tl.strips(strip.objectId).filter((s) => s.id !== stripId && s.start + s.length <= start0 + EPS);
  const floor = before.reduce((m, s) => Math.max(m, s.start + s.length), 0);
  let began = false;
  let moved = false;
  track(e, {
    move(ev) {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      const tl = store.doc.timeline;
      const delta = ((ev.clientX - x0) / span) * tl.duration;
      if (!began) {
        store.begin('Trim clip');
        began = true;
      }
      if (edge === 'r') {
        store.tl.trimStrip(stripId, frameTime(tl, end0 - start0 + delta));
        return;
      }
      const wanted = Math.min(end0 - frameLength(tl), Math.max(floor, frameTime(tl, start0 + delta)));
      const now = store.doc.timeline.strips.find((s) => s.id === stripId);
      if (!now || Math.abs(wanted - now.start) < EPS) return;
      if (wanted > now.start) {
        store.tl.trimStrip(stripId, end0 - wanted);
        store.tl.moveStrip(stripId, wanted);
      } else {
        store.tl.moveStrip(stripId, wanted);
        store.tl.trimStrip(stripId, end0 - wanted);
      }
    },
    end() {
      if (began) store.commit();
    },
    cancel() {
      if (began) store.cancel();
    },
  });
}

export function startScrub(env: GestureEnv, e: PointerEvent, ruler: HTMLElement): void {
  const { store } = env.ctx;
  const rect = ruler.getBoundingClientRect();
  const seek = (x: number): void => {
    const tl = store.doc.timeline;
    env.seek(frameTime(tl, timeAt(x, rect, tl.duration)));
  };
  seek(e.clientX);
  track(e, {
    move: (ev) => seek(ev.clientX),
    end: () => undefined,
    cancel: () => undefined,
  });
}
