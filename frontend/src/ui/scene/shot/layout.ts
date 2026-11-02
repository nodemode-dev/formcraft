import { setAttr, setStyleVar } from '../../dom';
import { rootZoom } from '../../viewers/stage';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { onTimelineBox, timelineBox } from '../timeline';
import { SIDE_RESERVE } from '../view/framing';

const MARGIN = 12;
const GAP = 8;
const MIN_WIDTH = 340;
const MAX_WIDTH = 880;
const SETTLE_MS = 320;

export function mountLayout(ctx: SceneContext, root: HTMLElement, bar: HTMLElement): void {
  const { view, editor, host } = ctx;
  let key = '';
  let inset = -1;
  let frame = 0;
  let settling = 0;

  const settle = (): void => {
    if (root.dataset.settled === '1') return;
    window.clearTimeout(settling);
    settling = window.setTimeout(() => setAttr(root, 'data-settled', '1'), SETTLE_MS);
  };

  const measure = (force: boolean): void => {
    const z = rootZoom();
    const area = host.getBoundingClientRect();
    if (area.width < 1 || area.height < 1) return;
    const record = editor.mode === 'record';
    if (record) {
      if (inset !== 0) {
        inset = 0;
        setInset(ctx, 'shot', null);
      }
      return;
    }
    const edges = view.rig.insets();
    const tl = timelineBox();
    const open = editor.timelineOpen;
    const tlTop = tl && tl.height > 0 ? Math.round(tl.top) : -1;
    const panelW = Number.parseFloat(getComputedStyle(root).getPropertyValue('--fc-panel-w')) || 320;
    const right = Math.max(edges.right, panelW + MARGIN);
    const next = `${Math.round(area.width)}|${Math.round(area.bottom)}|${edges.left}|${right}|${tlTop}|${open}`;
    const lift = tl && tl.height > 0 ? Math.max(MARGIN, (area.bottom - tl.top) / z + GAP) : MARGIN;
    if (force || next !== key) {
      key = next;
      settle();
      const from = edges.left > SIDE_RESERVE ? edges.left + GAP : MARGIN;
      const to = Math.max(from, area.width / z - (right + GAP));
      const width = Math.min(Math.max(to - from, MIN_WIDTH), MAX_WIDTH, area.width / z - 2 * MARGIN);
      const left = from + Math.max(0, (to - from - width) / 2);
      setStyleVar(root, '--fc-shot-w', `${Math.round(width)}px`);
      setStyleVar(root, '--fc-shot-x', `${Math.round(left)}px`);
      setStyleVar(root, '--fc-shot-lift', `${Math.round(lift)}px`);
    }
    const box = bar.getBoundingClientRect();
    if (box.height < 1) return;
    const total = Math.round((area.bottom - box.top) / z + GAP);
    const reported = open && tl && tl.height > 0 ? Math.max(0, Math.round((area.bottom - tl.top) / z + GAP)) : 0;
    const mine = Math.max(0, total - reported);
    if (mine === inset) return;
    inset = mine;
    setInset(ctx, 'shot', { bottom: mine });
  };

  const later = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure(false);
    });
  };

  if (typeof ResizeObserver === 'function') {
    const watcher = new ResizeObserver(later);
    watcher.observe(host);
    watcher.observe(bar);
  }
  onTimelineBox(later);
  editor.on('mode', later);
  editor.on('panels', later);
  view.events.on('size', later);
  view.onFrame(later);
  measure(true);
}
