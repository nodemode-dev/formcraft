import { patchElementOp, trimOp } from '../../../engine/edit/ops-clip';
import { slideOp, slideRange, slipOp, slipRange } from '../../../engine/edit/ops-time';
import { DISSOLVE_DEFAULT, setDissolveOp } from '../../../engine/edit/transitions';
import { frameTicks, snapToFrame } from '../../../engine/edit/time';
import { currentScene, trackAccepts } from '../../../engine/edit/tracks';
import type { EditElement, Tick } from '../../../engine/edit/types';
import { el as html, setStyleVar } from '../../dom';
import { trackPointer, type Core } from './core';
import { CLICK_MS, DRAG_PX, clamp, isMedia, nearestRow, rowAtY } from './model';
import { placeAbsolute, placeKeys, type Place } from './ops';
import { candidates, snapPoints } from './snapping';

const additive = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean => e.ctrlKey || e.metaKey || e.shiftKey;

type KeyRef = { element: string; prop: string; key: string };

export function attachGestures(core: Core, ruler: HTMLElement): void {
  const { store } = core;
  const fps = (): ReturnType<typeof frameTicks> => frameTicks(store.doc.fps);
  const duration = (): Tick => Math.max(0, store.duration());
  const snapOn = (e: { shiftKey: boolean }): boolean => store.doc.view.snapping && !e.shiftKey;

  const scrub = (e: PointerEvent): void => {
    const cands = candidates(currentScene(store.doc), -1, new Set());
    const at = (ev: PointerEvent): Tick => {
      let t = snapToFrame(clamp(core.geo.t(core.point(ev).x), 0, duration()), store.doc.fps);
      const hit = snapOn(ev) ? snapPoints([t], cands, core.geo.ppt) : null;
      if (hit) t = clamp(hit.at, 0, duration());
      core.showSnap(hit ? hit.at : null);
      return t;
    };
    core.seek(at(e));
    trackPointer(core, e, {
      move: (ev) => core.seek(at(ev)),
      end: () => core.showSnap(null),
      cancel: () => core.showSnap(null),
    });
  };
  ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.fc-etl-bm-row')) return;
    e.preventDefault();
    scrub(e);
  });

  const infoOf = (ids: readonly string[]): { el: EditElement; index: number }[] => {
    const out: { el: EditElement; index: number }[] = [];
    for (const id of ids) {
      const f = store.elementById(id);
      if (f) out.push({ el: f.el, index: f.trackIndex });
    }
    return out;
  };

  const unlocked = (): string[] => store.selection.clips.filter((x) => !store.elementById(x)?.track.locked);

  const move = (e: PointerEvent, primaryId: string): void => {
    const ids = unlocked();
    const items = infoOf(ids);
    const primary = items.find((i) => i.el.id === primaryId);
    if (!primary) return;
    const exclude = new Set(ids);
    const rows0 = core.rows.slice();
    const cands = candidates(currentScene(store.doc), core.playhead(), exclude);
    const x0 = e.clientX;
    const origin = core.scrollX();
    const minStart = Math.min(...items.map((i) => i.el.start));
    const minIdx = Math.min(...items.map((i) => i.index));
    const maxIdx = Math.max(...items.map((i) => i.index));
    let g: ReturnType<typeof store.begin> | null = null;
    let dt = 0;
    let dTrack = 0;
    const apply = (ev: PointerEvent): void => {
      const raw = (ev.clientX - x0 + (core.scrollX() - origin)) / core.geo.ppt;
      dt = snapToFrame(primary.el.start + raw, store.doc.fps) - primary.el.start;
      let at: Tick | null = null;
      if (snapOn(ev)) {
        const pts: Tick[] = [];
        for (const i of items) pts.push(i.el.start + dt, i.el.start + i.el.duration + dt);
        const hit = snapPoints(pts, cands, core.geo.ppt);
        if (hit) {
          dt += hit.delta;
          at = hit.at;
        }
      }
      dt = Math.max(dt, -minStart);
      core.showSnap(at);
      const row = nearestRow(rows0, core.point(ev).y);
      dTrack = row ? clamp(row.index - primary.index, -minIdx, rows0.length - 1 - maxIdx) : 0;
      const map = new Map<string, Place>();
      for (const i of items) {
        const target = rows0[i.index + dTrack]?.track;
        map.set(i.el.id, { start: Math.max(0, i.el.start + dt), trackId: target && !target.locked && trackAccepts(target, i.el) ? target.id : undefined });
      }
      g?.preview((d) => placeAbsolute(d, map));
    };
    const finish = (): void => {
      core.showSnap(null);
      for (const id of ids) core.keep.delete(id);
    };
    for (const id of ids) core.keep.add(id);
    trackPointer(core, e, {
      move(ev) {
        if (!g) g = store.begin('Move clips');
        apply(ev);
      },
      end() {
        finish();
        if (!g) return;
        g.abort();
        if (dt !== 0 || dTrack !== 0) store.moveElements(ids, dt, dTrack);
        core.sync();
      },
      cancel() {
        finish();
        g?.abort();
        core.sync();
      },
    });
  };

  const fade = (e: PointerEvent, id: string, key: 'fadeIn' | 'fadeOut'): void => {
    const found = store.elementById(id);
    if (!found) return;
    const el = found.el;
    const base = el[key] ?? 0;
    const x0 = e.clientX;
    const g = store.begin(key === 'fadeIn' ? 'Fade in' : 'Fade out');
    core.keep.add(id);
    let next = base;
    trackPointer(core, e, {
      move(ev) {
        const raw = ((ev.clientX - x0) / core.geo.ppt) * (key === 'fadeIn' ? 1 : -1);
        next = clamp(snapToFrame(base + raw, store.doc.fps), 0, el.duration);
        g.preview((d) => patchElementOp(d, id, { [key]: next > 0 ? next : undefined }));
      },
      end() {
        core.keep.delete(id);
        g.abort();
        if (next !== base) store.patchElement(id, { [key]: next > 0 ? next : undefined });
        core.sync();
      },
      cancel() {
        core.keep.delete(id);
        g.abort();
        core.sync();
      },
    }, false);
  };

  const trim = (e: PointerEvent, id: string, edge: 'start' | 'end'): void => {
    if (!store.selection.clips.includes(id)) store.select([id], 'replace');
    const ids = unlocked();
    const items = infoOf(ids);
    const primary = items.find((i) => i.el.id === id);
    if (!primary) return;
    const frame = Math.max(1, Math.round(fps()));
    const cands = candidates(currentScene(store.doc), core.playhead(), new Set(ids));
    const x0 = e.clientX;
    const origin = core.scrollX();
    const pos = (el: EditElement): Tick => (edge === 'start' ? el.start : el.start + el.duration);
    let lo = -Infinity;
    let hi = Infinity;
    const ripple = store.doc.view.ripple;
    for (const { el } of items) {
      const sp = isMedia(el) ? el.speed : 1;
      const room = (atStart: boolean): number => (isMedia(el) ? Math.floor((atStart !== !!el.reverse ? el.trimStart : el.trimEnd) / sp) : Infinity);
      if (edge === 'start') {
        hi = Math.min(hi, el.duration - frame);
        lo = Math.max(lo, ripple ? -Infinity : -el.start, -room(true));
      } else {
        lo = Math.max(lo, -(el.duration - frame));
        hi = Math.min(hi, room(false));
      }
    }
    const g = store.begin('Trim clips');
    for (const i of items) core.keep.add(i.el.id);
    let dt = 0;
    const finish = (): void => {
      core.showSnap(null);
      for (const i of items) core.keep.delete(i.el.id);
    };
    trackPointer(core, e, {
      move(ev) {
        const raw = (ev.clientX - x0 + (core.scrollX() - origin)) / core.geo.ppt;
        dt = snapToFrame(pos(primary.el) + raw, store.doc.fps) - pos(primary.el);
        let at: Tick | null = null;
        if (snapOn(ev)) {
          const hit = snapPoints(items.map((i) => pos(i.el) + dt), cands, core.geo.ppt);
          if (hit) {
            dt += hit.delta;
            at = hit.at;
          }
        }
        dt = clamp(dt, lo, hi);
        core.showSnap(at);
        g.preview((d) => trimOp(d, ids, edge, dt));
      },
      end() {
        finish();
        g.abort();
        if (dt !== 0) store.trim(ids, edge, dt);
        core.sync();
      },
      cancel() {
        finish();
        g.abort();
        core.sync();
      },
    });
  };

  const dissolveDrag = (e: PointerEvent, id: string, cut: Tick): void => {
    const g = store.begin('Cross dissolve length');
    let len = store.elementById(id)?.el.dissolveIn ?? 0;
    const base = len;
    trackPointer(core, e, {
      move(ev) {
        len = Math.round(2 * Math.abs(core.geo.t(core.point(ev).x) - cut));
        g.preview((d) => setDissolveOp(d, id, len));
      },
      end() {
        g.abort();
        if (len !== base) store.transact('Cross dissolve length', (d) => setDissolveOp(d, id, len));
        core.sync();
      },
      cancel() {
        g.abort();
        core.sync();
      },
    }, false);
  };

  const slip = (e: PointerEvent, id: string): void => {
    const found = store.elementById(id);
    if (!found || !isMedia(found.el) || !slipRange(found.el)) return;
    const el = found.el;
    const x0 = e.clientX;
    const g = store.begin('Slip clip');
    core.keep.add(id);
    let src = 0;
    trackPointer(core, e, {
      move(ev) {
        src = Math.round(((x0 - ev.clientX) / core.geo.ppt) * el.speed);
        src = snapToFrame(src, store.doc.fps);
        g.preview((d) => slipOp(d, id, src));
      },
      end() {
        core.keep.delete(id);
        g.abort();
        if (src !== 0) store.transact('Slip clip', (d) => slipOp(d, id, src));
        core.sync();
      },
      cancel() {
        core.keep.delete(id);
        g.abort();
        core.sync();
      },
    }, false);
  };

  const slide = (e: PointerEvent, id: string): void => {
    if (!slideRange(store.doc, id)) return;
    const x0 = e.clientX;
    const origin = core.scrollX();
    const g = store.begin('Slide clip');
    core.keep.add(id);
    let dt = 0;
    trackPointer(core, e, {
      move(ev) {
        dt = snapToFrame((ev.clientX - x0 + (core.scrollX() - origin)) / core.geo.ppt, store.doc.fps);
        g.preview((d) => slideOp(d, id, dt));
      },
      end() {
        core.keep.delete(id);
        g.abort();
        if (dt !== 0) store.transact('Slide clip', (d) => slideOp(d, id, dt));
        core.sync();
      },
      cancel() {
        core.keep.delete(id);
        g.abort();
        core.sync();
      },
    });
  };

  const keysAt = (clipId: string, t: Tick): KeyRef[] => {
    const f = store.elementById(clipId);
    if (!f) return [];
    const out: KeyRef[] = [];
    for (const [prop, curve] of Object.entries(f.el.anim)) for (const k of curve.keys) if (k.t === t) out.push({ element: clipId, prop, key: k.id });
    return out;
  };

  const dragKeys = (e: PointerEvent, pressed: KeyRef[]): void => {
    const was = new Set(store.selection.keyframes.map((k) => `${k.element}:${k.prop}:${k.key}`));
    const add = additive(e);
    if (add) store.selectKeys(pressed, 'toggle');
    else if (!pressed.every((k) => was.has(`${k.element}:${k.prop}:${k.key}`))) store.selectKeys(pressed, 'replace');
    const keys = store.selection.keyframes.slice();
    if (!keys.length) return;
    const orig = new Map<string, Map<string, Tick>>();
    let lo = -Infinity;
    let hi = Infinity;
    for (const k of keys) {
      const f = store.elementById(k.element);
      const t = f?.el.anim[k.prop]?.keys.find((x) => x.id === k.key)?.t;
      if (!f || t === undefined) continue;
      let m = orig.get(k.element);
      if (!m) orig.set(k.element, (m = new Map()));
      m.set(k.key, t);
      lo = Math.max(lo, -t);
      hi = Math.min(hi, f.el.duration - t);
    }
    const x0 = e.clientX;
    const origin = core.scrollX();
    let g: ReturnType<typeof store.begin> | null = null;
    let dt = 0;
    trackPointer(core, e, {
      move(ev) {
        if (!g) {
          if (Math.abs(ev.clientX - x0) < DRAG_PX) return;
          g = store.begin('Move keyframes');
        }
        const raw = (ev.clientX - x0 + (core.scrollX() - origin)) / core.geo.ppt;
        dt = clamp(snapToFrame(Math.abs(raw), store.doc.fps) * Math.sign(raw), lo, hi);
        g.preview((d) => {
          let out = d;
          for (const [elementId, m] of orig) out = placeKeys(out, elementId, new Map(Array.from(m, ([id, t]) => [id, t + dt])));
          return out;
        });
      },
      end() {
        if (!g) {
          const first = keys[0];
          const f = store.elementById(first.element);
          const t = f?.el.anim[first.prop]?.keys.find((x) => x.id === first.key)?.t;
          if (f && t !== undefined) core.seek(clamp(f.el.start + t, 0, duration()));
          return;
        }
        g.abort();
        if (dt !== 0) store.moveKeys(keys, dt);
        core.sync();
      },
      cancel() {
        g?.abort();
        core.sync();
      },
    });
  };

  const background = (e: PointerEvent): void => {
    const add = additive(e);
    const start = core.point(e);
    const t0 = performance.now();
    const base = new Set(add ? store.selection.clips : []);
    const box = html<HTMLElement>('<div class="fc-etl-marq" hidden></div>');
    core.canvas.appendChild(box);
    let marquee = false;
    let last = '';
    const x0 = e.clientX;
    const y0 = e.clientY;
    const update = (ev: PointerEvent): void => {
      const p = core.point(ev);
      const l = Math.min(start.x, p.x);
      const r = Math.max(start.x, p.x);
      const tp = Math.min(start.y, p.y);
      const b = Math.max(start.y, p.y);
      box.hidden = false;
      setStyleVar(box, 'left', `${l}px`);
      setStyleVar(box, 'top', `${tp}px`);
      setStyleVar(box, 'width', `${r - l}px`);
      setStyleVar(box, 'height', `${b - tp}px`);
      const t1 = core.geo.t(l);
      const t2 = core.geo.t(r);
      const hit = new Set(base);
      for (const row of core.rows) {
        if (row.top > b || row.top + row.base < tp) continue;
        for (const el of row.track.elements) if (el.start <= t2 && el.start + el.duration >= t1) hit.add(el.id);
      }
      const sig = Array.from(hit).sort().join(',');
      if (sig === last) return;
      last = sig;
      store.select(Array.from(hit), 'replace');
    };
    const done = (): void => box.remove();
    trackPointer(core, e, {
      move(ev) {
        if (!marquee) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_PX) return;
          marquee = true;
        }
        update(ev);
      },
      end(ev) {
        done();
        if (marquee) return;
        if (performance.now() - t0 > CLICK_MS) return;
        if (!add) {
          store.select([], 'replace');
          if (store.selection.keyframes.length) store.selectKeys([], 'replace');
        }
        core.seek(snapToFrame(clamp(core.geo.t(core.point(ev).x), 0, duration()), store.doc.fps));
      },
      cancel() {
        done();
        if (marquee) store.select(Array.from(base), 'replace');
      },
    });
  };

  core.scroll.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    core.scroll.focus({ preventScroll: true });
    const clip = target.closest<HTMLElement>('.fc-etl-clip');
    const handle = target.closest<HTMLElement>('.fc-etl-handle');
    const dia = target.closest<HTMLElement>('.fc-etl-dia');
    if (dia) {
      e.preventDefault();
      if (clip && dia.parentElement?.classList.contains('fc-etl-keys')) dragKeys(e, keysAt(clip.dataset.id as string, Number(dia.dataset.t)));
      else if (dia.dataset.element) dragKeys(e, [{ element: dia.dataset.element, prop: dia.dataset.prop as string, key: dia.dataset.kid as string }]);
      return;
    }
    const xd = target.closest<HTMLElement>('.fc-etl-xd');
    if (xd) {
      e.preventDefault();
      const part = target.closest<HTMLElement>('[data-xd]')?.dataset.xd;
      if (part === 'add') store.transact('Add cross dissolve', (d) => setDissolveOp(d, xd.dataset.id as string, DISSOLVE_DEFAULT));
      else if (part === 'grip') dissolveDrag(e, xd.dataset.id as string, Number(xd.dataset.at));
      return;
    }
    const lockedClip = clip ? !!store.elementById(clip.dataset.id as string)?.track.locked : false;
    if (clip && lockedClip) {
      e.preventDefault();
      const id = clip.dataset.id as string;
      store.select([id], additive(e) ? 'toggle' : 'replace');
      return;
    }
    if (clip && e.altKey && !handle && !target.closest('.fc-etl-fade')) {
      e.preventDefault();
      const id = clip.dataset.id as string;
      if (!store.selection.clips.includes(id)) store.select([id], 'replace');
      if (e.shiftKey) slide(e, id);
      else slip(e, id);
      return;
    }
    const fadeGrip = target.closest<HTMLElement>('.fc-etl-fade');
    if (clip && fadeGrip) {
      e.preventDefault();
      fade(e, clip.dataset.id as string, fadeGrip.dataset.fade === 'in' ? 'fadeIn' : 'fadeOut');
      return;
    }
    if (clip && handle) {
      e.preventDefault();
      trim(e, clip.dataset.id as string, handle.dataset.edge === 'start' ? 'start' : 'end');
      return;
    }
    if (clip) {
      e.preventDefault();
      const id = clip.dataset.id as string;
      const was = store.selection.clips.includes(id);
      if (additive(e)) {
        store.select([id], 'toggle');
        if (!store.selection.clips.includes(id)) return;
      } else if (!was) store.select([id], 'replace');
      const x0 = e.clientX;
      const y0 = e.clientY;
      let moved = false;
      const onMove = (ev: PointerEvent): void => {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) >= DRAG_PX) {
          moved = true;
          drop();
          move(e, id);
        }
      };
      const drop = (): void => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', drop, true);
      };
      const onUp = (): void => {
        drop();
        if (!moved && !additive(e) && was && store.selection.clips.length > 1) store.select([id], 'replace');
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', drop, true);
      return;
    }
    if (rowAtY(core.rows, core.point(e).y) || target === core.scroll || target === core.canvas || target.classList.contains('fc-etl-lane') || target.classList.contains('fc-etl-krow') || target.classList.contains('fc-etl-krows')) {
      e.preventDefault();
      background(e);
    }
  });
}
