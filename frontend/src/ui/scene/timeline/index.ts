import '../../../styles/scene-timeline.css';
import { el, setAttr, setHidden, setStyleVar } from '../../dom';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { createBar } from './bar';
import { registerTimelineCommands } from './commands';
import { mountDriver } from './driver';
import { createDuration } from './duration';
import { createPanel, type Panel } from './panel';

export { applyTime } from './driver';
export { addClip } from './ops';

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

  const reportInset = (): void => setInset(ctx, 'timeline', null);

  let fitted = -1;
  const fit = (force = false): void => {
    const width = Math.round(slots.bottom.clientWidth);
    if (!force && width === fitted) return;
    fitted = width;
    setStyleVar(root, '--tl-w', `${Math.max(0, width)}px`);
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
  new ResizeObserver(() => fit()).observe(slots.bottom);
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
