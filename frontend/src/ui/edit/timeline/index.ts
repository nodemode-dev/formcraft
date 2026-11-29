import '../../../styles/edit-timeline.css';
import { TICKS_PER_SECOND, type Tick } from '../../../engine/edit/types';
import { mountOnce, setClass, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import type { SlotMount } from '../context';
import { createActions } from './actions';
import { openAddMenu } from './add';
import { createBookmarks } from './bookmarks';
import { Clips } from './clips';
import { closePopover, trackPointer, type Core } from './core';
import { syncCuts } from './cuts';
import { setTrack } from './ops';
import { setDissolveOp } from '../../../engine/edit/transitions';
import { attachDrops, dropTimeAt } from './drops';
import { attachGestures } from './gestures';
import { openGraph } from './graph';
import { attachKeys } from './keys';
import { Lanes } from './lanes';
import { closeMenu, openList, openMenu } from './menu';
import { BOOK_H, Geo, LANE_MAX, LANE_MIN, PX_PER_SEC, RULER_H, SCROLL_DEBOUNCE, buildRows, clamp, formatClock, zoomBounds, zoomToSlider } from './model';
import { createRuler } from './ruler';
import { openSpeed } from './speed';
import { createToolbar } from './toolbar';

export { FX_MIME, MASK_MIME } from './drops';

const TEMPLATE = `<div class="fc-etl" tabindex="-1">
<div class="fc-etl-bar"></div>
<div class="fc-etl-body">
<div class="fc-etl-corner"></div>
<div class="fc-etl-top"><canvas class="fc-etl-ruler"></canvas><i class="fc-etl-range" hidden></i><div class="fc-etl-bm-row"></div></div>
<div class="fc-etl-labels"><div class="fc-etl-labels-in"></div></div>
<div class="fc-etl-scroll" tabindex="0"><div class="fc-etl-canvas"></div></div>
<div class="fc-etl-empty" hidden><p data-en="Drop video, images or sound here, or add them from your files.">Drop video, images or sound here, or add them from your files.</p><button class="cv-btn cv-btn-primary" type="button" data-act="add-media" data-en="Add media...">Add media...</button><button class="fc-demo-link" type="button" data-demo-for="edit" data-en="Open the demo">Open the demo</button><button class="fc-demo-link" type="button" data-tour-for="edit" data-en="Take the tour">Take the tour</button></div>
<div class="fc-etl-over"><div class="fc-etl-head"><i></i></div><i class="fc-etl-snap" hidden></i><i class="fc-etl-drop" hidden></i></div>
</div>
</div>`;

let live: Core | null = null;

export function timelineDropAt(clientX: number, clientY: number): { at: Tick } | null {
  if (!live) return null;
  const r = live.scroll.getBoundingClientRect();
  if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
  return { at: dropTimeAt(live, clientX) };
}

export const mountTimeline: SlotMount = (slot, ctx) => {
  mountOnce(slot, TEMPLATE);
  const root = slot.firstElementChild as HTMLElement;
  const q = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const bar = q('.fc-etl-bar');
  const top = q('.fc-etl-top');
  const rulerCanvas = q<HTMLCanvasElement>('.fc-etl-ruler');
  const bmRow = q('.fc-etl-bm-row');
  const labels = q('.fc-etl-labels');
  const labelsIn = q('.fc-etl-labels-in');
  const scroll = q('.fc-etl-scroll');
  const canvas = q('.fc-etl-canvas');
  const over = q('.fc-etl-over');
  const head = q('.fc-etl-head');
  const snapLine = q('.fc-etl-snap');
  const dropLine = q('.fc-etl-drop');
  const rangeBand = q('.fc-etl-range');
  const empty = q('.fc-etl-empty');
  const { store } = ctx;
  const geo = new Geo();
  geo.set(store.doc.view.zoom || 1);

  let vw = 0;
  let selStamp = 0;
  let snapAt: Tick | null = null;
  let drop: { x: number; y: number; h: number } | null = null;
  let dropTrack: string | null = null;
  let targetClip: string | null = null;
  let rulerKey = '';
  let saveTimer = 0;
  let syncing = false;

  const core: Core = {
    store,
    ctx,
    geo,
    root,
    scroll,
    canvas,
    over,
    keep: new Set(),
    rows: [],
    open: new Set(),
    scrollX: () => scroll.scrollLeft,
    scrollY: () => scroll.scrollTop,
    viewW: () => vw,
    playhead: () => ctx.transport.playhead,
    seek(tk) {
      ctx.transport.seek(tk);
      queueSave();
    },
    sync: () => sync(),
    point(e) {
      const r = scroll.getBoundingClientRect();
      return { x: e.clientX - r.left + scroll.scrollLeft, y: e.clientY - r.top + scroll.scrollTop };
    },
    showSnap(tk) {
      snapAt = tk;
      paintOver();
    },
    showDrop(x, y = 0, h = 0) {
      drop = x === null ? null : { x, y, h };
      paintOver();
    },
    markDrop(id) {
      if (dropTrack === id) return;
      if (dropTrack) setClass(lanes.lanes.get(dropTrack) ?? null, 'is-drop', false);
      dropTrack = id;
      if (id) setClass(lanes.lanes.get(id) ?? null, 'is-drop', true);
    },
    markTarget(id) {
      if (targetClip === id) return;
      if (targetClip) setClass(clips.views.get(targetClip)?.node ?? null, 'is-target', false);
      targetClip = id;
      if (id) setClass(clips.views.get(id)?.node ?? null, 'is-target', true);
    },
    zoomTo(z, anchorX) {
      const { min, max } = zoomBounds(store.duration(), vw);
      const next = clamp(z, min, max);
      if (next === geo.zoom) return;
      let off: number;
      const pos = zoomToSlider(geo.zoom, min, max);
      const px = geo.x(core.playhead()) - scroll.scrollLeft;
      if (anchorX !== undefined) off = anchorX;
      else if (pos > 0.15 && px >= 0 && px <= vw) off = px;
      else off = vw / 2;
      const anchor = geo.t(scroll.scrollLeft + off);
      geo.set(next);
      const sx = Math.max(0, Math.round(geo.x(anchor) - off));
      resize();
      scroll.scrollLeft = sx;
      store.setView({ zoom: next, scrollX: scroll.scrollLeft });
      sync();
    },
    fit() {
      const sec = Math.max(1, store.duration() / TICKS_PER_SECOND);
      core.zoomTo(Math.max(0.0001, (vw - 40) / (PX_PER_SEC * sec)));
      scroll.scrollLeft = 0;
      store.setView({ scrollX: 0 });
      sync();
    },
    clipEl: (id) => store.elementById(id)?.el ?? null,
    openGraph: (anchor) => openGraph(core, anchor),
    openSpeed: (id, at) => openSpeed(core, id, at),
    openBookmark: (id, anchor) => bookmarks.edit(id, anchor),
  };
  live = core;

  const lanes = new Lanes(core, canvas, labelsIn);
  const clips = new Clips(core);
  const actions = createActions(core);
  const toolbar = createToolbar(core, bar, actions);
  const bookmarks = createBookmarks(core, bmRow);
  const drawRuler = createRuler(rulerCanvas);

  function resize(): void {
    const { total } = buildRows(store.scene.tracks, core.open);
    const end = Math.max(store.duration(), core.playhead());
    const width = Math.max(vw, Math.ceil(geo.x(end) + Math.max(240, vw * 0.3)));
    setStyleVar(canvas, 'width', `${width}px`);
    setStyleVar(canvas, 'height', `${Math.max(total, 0)}px`);
  }

  function paintPlayhead(): void {
    const x = Math.round(geo.x(core.playhead()) - scroll.scrollLeft);
    setHidden(head, x < -1 || x > vw + 1);
    setStyleVar(head, 'transform', `translateX(${x}px)`);
  }

  let held = '';
  function paintHint(): void {
    const node = bar.querySelector('.fc-etl-hint');
    const { in: a, out: b } = ctx.transport.range;
    let text: string;
    if (held === 'alt') text = t('Alt: drag inside a clip to slip its footage. Add Shift to slide the clip between its neighbours.');
    else if (held === 'shift') text = t('Shift: snapping is off while you drag. Shift-click adds to the selection.');
    else if (held === 'mod') text = t('Ctrl or Cmd: click adds to the selection, the wheel zooms around the pointer.');
    else text = t('Drag clips to move, drag their edges to trim, Alt-drag to slip. Hold Shift to skip snapping. Drag on empty space to box-select.');
    if (a !== null || b !== null) text = `${t('In')} ${a === null ? '-' : formatClock(a / TICKS_PER_SECOND)}  ${t('Out')} ${b === null ? '-' : formatClock(b / TICKS_PER_SECOND)}${ctx.transport.looping ? `  ${t('Looping')}` : ''}  ·  ${text}`;
    setText(node, text);
  }

  function paintRange(): void {
    const { in: a, out: b } = ctx.transport.range;
    if (a === null && b === null) {
      setHidden(rangeBand, true);
      return;
    }
    const sx = scroll.scrollLeft;
    const x0 = Math.round(geo.x(a ?? 0) - sx);
    const x1 = Math.round(geo.x(b ?? store.duration()) - sx);
    setHidden(rangeBand, false);
    setStyleVar(rangeBand, 'transform', `translateX(${x0}px)`);
    setStyleVar(rangeBand, 'width', `${Math.max(2, x1 - x0)}px`);
  }

  function paintOver(): void {
    paintRange();
    setHidden(empty, store.scene.tracks.some((tr) => tr.elements.length > 0));
    const sx = scroll.scrollLeft;
    const sy = scroll.scrollTop;
    const header = RULER_H + BOOK_H;
    if (snapAt === null) setHidden(snapLine, true);
    else {
      setHidden(snapLine, false);
      setStyleVar(snapLine, 'transform', `translateX(${Math.round(geo.x(snapAt) - sx) - 1}px)`);
    }
    if (!drop) setHidden(dropLine, true);
    else {
      setHidden(dropLine, false);
      setStyleVar(dropLine, 'transform', `translate(${Math.round(drop.x - sx) - 1}px, ${header + drop.y - sy}px)`);
      setStyleVar(dropLine, 'height', `${drop.h}px`);
    }
  }

  function sync(): void {
    if (syncing) return;
    syncing = true;
    try {
      const scene = store.scene;
      const built = buildRows(scene.tracks, core.open);
      core.rows = built.rows;
      for (const id of Array.from(core.open)) if (!built.rows.some((r) => r.id === id && r.props.length)) core.open.delete(id);
      const end = Math.max(store.duration(), core.playhead());
      const width = Math.max(vw, Math.ceil(geo.x(end) + Math.max(240, vw * 0.3)));
      lanes.layout(built.rows, built.total, width);
      const sx = scroll.scrollLeft;
      const selected = new Set(store.selection.clips);
      const keySel = new Set(store.selection.keyframes.map((k) => `${k.element}:${k.prop}:${k.key}`));
      const x0 = sx - 300;
      const x1 = sx + vw + 300;
      clips.sync(built.rows, lanes.lanes, x0, x1, selected, keySel, { geo: geo.version, keys: selStamp }, core.keep);
      syncCuts(core, built.rows, lanes.lanes, x0, x1);
      lanes.keyRows(built.rows, x0, x1, keySel);
      const key = `${sx}|${vw}|${geo.zoom}|${store.doc.fps.num}/${store.doc.fps.den}`;
      if (key !== rulerKey) {
        rulerKey = key;
        drawRuler(sx, Math.max(1, vw), geo.pps, store.doc.fps);
      }
      bookmarks.paint();
      paintPlayhead();
      paintOver();
      toolbar.paint();
      setStyleVar(labelsIn, 'transform', `translateY(${-scroll.scrollTop}px)`);
      core.markDrop(dropTrack);
    } finally {
      syncing = false;
    }
  }

  function queueSave(): void {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      store.setView({ scrollX: scroll.scrollLeft, scrollY: scroll.scrollTop, playhead: core.playhead() });
    }, SCROLL_DEBOUNCE);
  }

  scroll.addEventListener('scroll', () => {
    sync();
    clips.paintAllWaves();
    queueSave();
  }, { passive: true });

  const measure = (): void => {
    vw = scroll.clientWidth;
    setStyleVar(labels, '--sb', `${scroll.offsetHeight - scroll.clientHeight}px`);
    setStyleVar(rulerCanvas, 'width', `${vw}px`);
    rulerKey = '';
    sync();
  };
  const resizer = new ResizeObserver(measure);
  resizer.observe(scroll);

  const applyView = (): void => {
    const v = store.doc.view;
    if (v.zoom && geo.set(v.zoom)) {
      resize();
    }
    if (Math.abs(scroll.scrollLeft - v.scrollX) > 1) scroll.scrollLeft = v.scrollX;
    if (Math.abs(scroll.scrollTop - v.scrollY) > 1) scroll.scrollTop = v.scrollY;
    sync();
    paintHint();
  };

  const offs = [
    store.on('change', () => sync()),
    store.on('selection', () => {
      selStamp++;
      sync();
    }),
    store.on('view', applyView),
    store.on('history', () => toolbar.paint()),
    ctx.transport.onState(() => {
      paintRange();
      paintHint();
      toolbar.paint();
    }),
  ];
  const modKeys = (e: KeyboardEvent): void => {
    const next = e.altKey ? 'alt' : e.shiftKey ? 'shift' : e.ctrlKey || e.metaKey ? 'mod' : '';
    if (next === held) return;
    held = next;
    paintHint();
  };
  const blurKeys = (): void => {
    if (!held) return;
    held = '';
    paintHint();
  };
  window.addEventListener('keydown', modKeys);
  window.addEventListener('keyup', modKeys);
  window.addEventListener('blur', blurKeys);
  offs.push(() => {
    window.removeEventListener('keydown', modKeys);
    window.removeEventListener('keyup', modKeys);
    window.removeEventListener('blur', blurKeys);
  });
  empty.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-act="add-media"]')) openAddMenu(core, e.target as HTMLElement);
  });
  paintHint();
  let lastBar = 0;
  offs.push(ctx.transport.onTick(() => {
    paintPlayhead();
    const now = performance.now();
    if (!ctx.transport.playing || now - lastBar > 200) {
      lastBar = now;
      toolbar.paint();
    }
    if (ctx.transport.playing) {
      const x = geo.x(core.playhead());
      if (x > scroll.scrollLeft + vw - 24 || x < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, x - 40);
    }
  }));

  labels.addEventListener('wheel', (e) => {
    scroll.scrollTop += e.deltaY;
  }, { passive: true });
  const wheel = (e: WheelEvent): void => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = scroll.getBoundingClientRect();
    core.zoomTo(geo.zoom * Math.exp(-e.deltaY * 0.002), e.clientX - r.left);
  };
  scroll.addEventListener('wheel', wheel, { passive: false });
  top.addEventListener('wheel', wheel, { passive: false });

  labels.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const label = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-label');
    if (!b || !label) return;
    const id = label.dataset.track as string;
    if (b.dataset.act === 'expand') {
      if (core.open.has(id)) core.open.delete(id);
      else core.open.add(id);
      resize();
      sync();
    } else if (b.dataset.act === 'mute') actions.trackFlag(id, 'muted');
    else if (b.dataset.act === 'hide') actions.trackFlag(id, 'hidden');
    else if (b.dataset.act === 'solo') actions.trackFlag(id, 'solo');
    else if (b.dataset.act === 'lock') actions.trackFlag(id, 'locked');
  });

  labels.addEventListener('pointerdown', (e) => {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-lgrip');
    const label = grip?.closest<HTMLElement>('.fc-etl-label');
    const row = label ? core.rows.find((r) => r.id === label.dataset.track) : null;
    if (e.button !== 0 || !grip || !row) return;
    e.preventDefault();
    const id = row.id;
    const y0 = e.clientY;
    const h0 = row.base;
    const lo = LANE_MIN[row.track.type];
    const g = store.begin('Track height');
    let h = h0;
    trackPointer(core, e, {
      move(ev) {
        h = Math.round(clamp(h0 + ev.clientY - y0, lo, LANE_MAX));
        g.preview((d) => setTrack(d, id, { height: h }));
      },
      end() {
        g.abort();
        if (h !== h0) store.transact('Track height', (d) => setTrack(d, id, { height: h }));
      },
      cancel() {
        g.abort();
      },
    }, false);
  });

  scroll.addEventListener('contextmenu', (e) => {
    const xd = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-xd.is-on');
    if (xd) {
      e.preventDefault();
      const id = xd.dataset.id as string;
      const set = (len: Tick | undefined) => (): void => store.transact(len === undefined ? 'Remove cross dissolve' : 'Cross dissolve length', (d) => setDissolveOp(d, id, len));
      openList(
        [
          { label: t('Half a second'), run: set(TICKS_PER_SECOND / 2) },
          { label: t('One second'), run: set(TICKS_PER_SECOND) },
          { label: t('Two seconds'), run: set(2 * TICKS_PER_SECOND) },
          '-',
          { label: t('Remove cross dissolve'), danger: true, run: set(undefined) },
        ],
        e.clientX,
        e.clientY,
      );
      return;
    }
    const clip = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-clip');
    if (!clip) return;
    e.preventDefault();
    const id = clip.dataset.id as string;
    if (!store.selection.clips.includes(id)) store.select([id], 'replace');
    openMenu(core, actions, id, e.clientX, e.clientY);
  });
  root.addEventListener('pointerdown', () => {
    closeMenu();
  }, true);

  attachGestures(core, rulerCanvas);
  attachDrops(core);
  offs.push(attachKeys(core, actions));

  vw = scroll.clientWidth;
  resize();
  sync();
  scroll.scrollLeft = store.doc.view.scrollX;
  scroll.scrollTop = store.doc.view.scrollY;
  if (store.doc.view.playhead > 0 && ctx.transport.playhead === 0) ctx.transport.seek(store.doc.view.playhead);
  sync();
  return () => {
    for (const off of offs) off();
    resizer.disconnect();
    window.clearTimeout(saveTimer);
    closePopover();
    closeMenu();
    if (live === core) live = null;
  };
};
