import '../../../styles/scene-timeline.css';
import { el, setAttr, setHidden, setStyleVar } from '../../dom';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { SIDE_RESERVE } from '../view/framing';
import { createBar } from './bar';
import { registerTimelineCommands } from './commands';
import { mountDriver } from './driver';
import { createDuration } from './duration';
import { createPanel, type Panel } from './panel';

export { applyTime } from './driver';
export { addClip } from './ops';

const INSET_GAP = 8;
const MARGIN = 12;
const GAP = 8;
const MIN_WIDTH = 480;
const BAR_WIDTH = 240;
const MAX_WIDTH = 1024;

let active: Panel | null = null;
let shown: (() => DOMRect) | null = null;
const watchers = new Set<() => void>();

export function timelineBox(): DOMRect | null {
  return shown ? shown() : null;
}

export function onTimelineBox(fn: () => void): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

export function rowAt(clientX: number, clientY: number): { objectId: string; time: number } | null {
  return active ? active.rowAt(clientX, clientY) : null;
}

export function markDropRow(objectId: string | null): void {
  active?.markDrop(objectId);
}

export function mountTimeline(ctx: SceneContext): void {
  const { store, editor, view, slots } = ctx;
  const driver = mountDriver(ctx);
  const root = el<HTMLElement>('<div class="fc-tl" data-mode="build"></div>');
  let armed = true;
  let queued = 0;

  const toggle = (): void => {
    armed = false;
    editor.toggleTimeline();
  };
  const bar = createBar(ctx, createDuration(ctx), toggle);
  const panel = createPanel(ctx, createDuration(ctx), () => {
    armed = false;
    editor.setTimelineOpen(false);
  });
  root.append(bar.node, panel.node);
  slots.bottom.append(root);
  active = panel;
  shown = () => (panel.node.hidden ? root : panel.node).getBoundingClientRect();
  const announce = (): void => {
    for (const fn of watchers) fn();
  };

  const reportInset = (): void => {
    if (!editor.timelineOpen) {
      setInset(ctx, 'timeline', null);
      return;
    }
    const host = ctx.host.getBoundingClientRect();
    const box = panel.node.getBoundingClientRect();
    setInset(ctx, 'timeline', { bottom: Math.max(0, Math.round(host.bottom - box.top + INSET_GAP)) });
  };

  let fitted = '';
  const fit = (force = false): void => {
    const edges = view.rig.insets();
    const open = editor.timelineOpen;
    const key = `${edges.left}|${edges.right}|${open}`;
    if (!force && key === fitted) return;
    fitted = key;
    const host = ctx.host.getBoundingClientRect();
    const slot = slots.bottom.getBoundingClientRect();
    const from = edges.left > SIDE_RESERVE ? edges.left + GAP : MARGIN;
    const to = Math.max(from, host.width - (edges.right > SIDE_RESERVE ? edges.right + GAP : MARGIN));
    const width = Math.min(Math.max(to - from, open ? MIN_WIDTH : BAR_WIDTH), MAX_WIDTH);
    const left = from + Math.max(0, (to - from - width) / 2);
    setStyleVar(root, '--tl-w', `${Math.round(width)}px`);
    setStyleVar(root, '--tl-x', `${Math.round(left - (slot.left - host.left))}px`);
    announce();
  };

  const paint = (): void => {
    const open = editor.timelineOpen;
    fit(true);
    setAttr(root, 'data-mode', editor.mode);
    root.classList.toggle('is-open', open);
    setHidden(panel.node, !open);
    bar.paint();
    if (open) panel.paint();
    reportInset();
    announce();
  };

  const schedule = (): void => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      paint();
    });
  };

  const autoOpen = (): void => {
    if (!armed) return;
    armed = false;
    if (editor.mode === 'build') editor.setTimelineOpen(true);
  };

  store.on('timeline', schedule);
  store.on('order', schedule);
  store.on('added', schedule);
  store.on('removed', schedule);
  store.on('history', schedule);
  store.on('selection', (id) => {
    const pick = editor.timelinePick;
    if (pick && pick.objectId !== id) editor.setTimelinePick(null);
    schedule();
  });
  store.on('changed', (_id, keys) => {
    if (keys.includes('name')) schedule();
  });
  store.on('reset', () => {
    armed = true;
    const tl = store.doc.timeline;
    if (tl.tracks.some((track) => track.keys.length > 0) || tl.strips.length > 0) autoOpen();
    schedule();
  });
  editor.on('panels', schedule);
  editor.on('mode', schedule);
  editor.on('playing', schedule);
  editor.on('busy', schedule);
  editor.on('playhead', () => {
    bar.paintTime();
    if (editor.timelineOpen) panel.paintTime();
  });
  view.events.on('built', (_id, built) => {
    if (built.skinned && built.skinned.clips.length > 0) autoOpen();
    schedule();
  });
  view.events.on('gone', schedule);
  view.events.on('size', () => fit(true));
  view.onFrame(() => fit());
  driver.events.on('strip-added', (objectId) => {
    armed = false;
    editor.setTimelineOpen(true);
    schedule();
    requestAnimationFrame(() => panel.reveal(objectId));
  });

  new ResizeObserver(() => {
    if (editor.timelineOpen) reportInset();
    announce();
  }).observe(panel.node);

  registerTimelineCommands(ctx, toggle);
  paint();
}
