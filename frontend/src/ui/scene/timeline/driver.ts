import { Emitter } from '../../../engine/emitter';
import { studios } from '../../../engine/studios';
import type { ClipSource, Strip } from '../../../engine/scene/types';
import { t as tr } from '../../i18n';
import type { SceneContext } from '../context';
import type { SkinnedInfo } from '../contract';
import { rawClip } from './clips';
import { Poser } from './poser';

const MAX_STEP_SEC = 0.5;
const FIT_SLACK = 1e-4;

export interface ClipInfo {
  length: number;
  loop: boolean | null;
}

export type DriverEvents = { 'strip-added': [objectId: string, stripId: string] };

export interface Driver {
  readonly events: Emitter<DriverEvents>;
  applyAt(time: number): void;
  applyTime(time: number): Promise<void>;
  describe(objectId: string, source: ClipSource): Promise<ClipInfo | null>;
  dispose(): void;
}

const drivers = new WeakMap<SceneContext, Driver>();

export const driverOf = (ctx: SceneContext): Driver | undefined => drivers.get(ctx);

export async function applyTime(ctx: SceneContext, t: number): Promise<void> {
  const driver = drivers.get(ctx);
  if (!driver) throw new Error('The timeline is not mounted.');
  await driver.applyTime(t);
}

export function mountDriver(ctx: SceneContext): Driver {
  const { store, editor, view, kit, toast } = ctx;
  const events = new Emitter<DriverEvents>();
  const posers = new Map<string, Poser>();
  let known = new Set(store.doc.timeline.strips.map((s) => s.id));
  let lastNow = 0;

  const dropPoser = (id: string, restore: boolean): void => {
    const poser = posers.get(id);
    if (!poser) return;
    posers.delete(id);
    if (restore) poser.restore();
    poser.dispose();
  };

  const poserFor = (id: string): Poser | null => {
    const info: SkinnedInfo | null = view.builtFor(id)?.skinned ?? null;
    const have = posers.get(id);
    if (have && have.info === info) return have;
    if (have) dropPoser(id, false);
    if (!info) return null;
    const next = new Poser(info);
    next.setPose(store.object(id)?.pose ?? null);
    posers.set(id, next);
    return next;
  };

  const poseObject = (id: string, t: number, force = false): void => {
    const strips = store.tl.strips(id);
    if (!strips.length) {
      if (posers.has(id) && (force || editor.poseTarget !== id)) dropPoser(id, true);
      return;
    }
    if (!force && editor.poseTarget === id) return;
    const poser = poserFor(id);
    if (!poser) return;
    const live = new Map<string, Strip>(strips.map((s) => [s.id, s]));
    poser.prune(new Set(live.keys()));
    const weights = store.tl.weights(id, t);
    for (const w of weights.strips) {
      const strip = live.get(w.stripId);
      if (!strip || !(w.weight > 0) || poser.ready(strip.id) || poser.broken(strip.id)) continue;
      void poser.load(strip, kit).then((entry) => {
        if (!entry) {
          toast(`${tr('Could not load the animation')} "${strip.name}".`, 'warning', { key: `tl-clip:${strip.id}` });
          return;
        }
        if (posers.get(id) === poser) poseObject(id, editor.playhead);
        view.requestRender();
      });
    }
    poser.pose(weights, live);
  };

  const poseIds = (): string[] => {
    const ids = new Set<string>(posers.keys());
    for (const s of store.doc.timeline.strips) ids.add(s.objectId);
    return [...ids];
  };

  const applyAt = (t: number): void => {
    store.applyTimeline(t);
    for (const id of poseIds()) poseObject(id, t);
    view.seek(t);
  };

  const applyExact = async (t: number): Promise<void> => {
    await view.settled();
    store.applyTimeline(t);
    const ids = poseIds();
    const waits: Array<Promise<unknown>> = [];
    for (const id of ids) {
      const strips = store.tl.strips(id);
      const poser = strips.length ? poserFor(id) : null;
      if (!poser) continue;
      const live = new Map<string, Strip>(strips.map((s) => [s.id, s]));
      for (const w of store.tl.weights(id, t).strips) {
        const strip = live.get(w.stripId);
        if (strip && w.weight > 0) waits.push(poser.load(strip, kit));
      }
    }
    await Promise.all(waits);
    for (const id of ids) poseObject(id, t, true);
    view.seek(t);
    await view.sync.settleBuilt();
  };

  const describe = async (objectId: string, source: ClipSource): Promise<ClipInfo | null> => {
    let info: SkinnedInfo | null = null;
    if ('embedded' in source) info = (await view.whenBuilt(objectId, 5000))?.skinned ?? null;
    const raw = await rawClip(kit, source, info).catch(() => null);
    return raw ? { length: raw.clip.duration, loop: raw.loop } : null;
  };

  const fit = async (strip: Strip): Promise<void> => {
    const info = await describe(strip.objectId, strip.source);
    if (!info) return;
    const now = store.tl.strips(strip.objectId).find((s) => s.id === strip.id);
    if (now && !now.fitted && now.length === strip.length && now.length > info.length + FIT_SLACK) store.tl.fitStrip(now.id, info.length);
  };

  const noteStrips = (): void => {
    const now = store.doc.timeline.strips;
    const fresh = now.filter((s) => !known.has(s.id));
    known = new Set(now.map((s) => s.id));
    if (!fresh.length || store.history.busy) return;
    if (!store.gesturing && store.undoLabel !== 'Add clip') return;
    for (const s of fresh) {
      events.emit('strip-added', s.objectId, s.id);
      if (!s.fitted) void fit(s);
    }
  };

  const offs: Array<() => void> = [
    view.onFrame(() => {
      if (!editor.playing) return;
      const now = performance.now();
      const gap = lastNow === 0 ? 0 : (now - lastNow) / 1000;
      lastNow = now;
      editor.advance(Math.min(gap, MAX_STEP_SEC));
    }),
    editor.on('playing', (on) => {
      lastNow = on ? performance.now() : 0;
    }),
    editor.on('playhead', () => applyAt(editor.playhead)),
    store.on('timeline', () => {
      applyAt(editor.playhead);
      noteStrips();
    }),
    store.on('reset', () => {
      for (const id of [...posers.keys()]) dropPoser(id, false);
      known = new Set(store.doc.timeline.strips.map((s) => s.id));
    }),
    store.on('removed', (id) => dropPoser(id, false)),
    store.on('changed', (id, keys) => {
      if (keys.includes('pose')) posers.get(id)?.setPose(store.object(id)?.pose ?? null);
    }),
    view.events.on('built', (id, built) => {
      editor.setRigged(id, !!built.skinned);
      dropPoser(id, false);
      poseObject(id, editor.playhead);
      built.seek?.(editor.playhead);
    }),
    view.events.on('gone', (id) => dropPoser(id, false)),
    studios.on('active', () => {
      if (studios.activeRoot !== 'scene' && editor.playing) editor.setPlaying(false);
    }),
  ];

  const driver: Driver = {
    events,
    applyAt,
    applyTime: applyExact,
    describe,
    dispose() {
      for (const off of offs) off();
      for (const id of [...posers.keys()]) dropPoser(id, false);
      drivers.delete(ctx);
    },
  };
  drivers.set(ctx, driver);
  return driver;
}
