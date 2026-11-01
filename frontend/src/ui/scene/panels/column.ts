import { setStyleVar } from '../../dom';
import { rootZoom } from '../../viewers/stage';
import type { SceneContext } from '../context';
import { onTimelineBox, timelineBox } from '../timeline';

const GAP = 8;
const FLOOR = 120;

export function mountColumn(ctx: SceneContext): void {
  const { slots, host, editor } = ctx;
  const column = slots['bottom-right'];
  const top = slots['top-right'].parentElement;
  let lift = -1;
  let room = -1;
  let frame = 0;

  const measure = (): void => {
    frame = 0;
    const z = rootZoom();
    const area = host.getBoundingClientRect();
    if (area.width < 1 || area.height < 1) return;
    const mine = column.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(column).bottom) || 0;
    const bar = timelineBox();
    let up = 0;
    if (editor.timelineOpen && bar && bar.height > 0 && mine.width > 0 && mine.height > 0 && bar.left < mine.right - 1 && bar.right > mine.left + 1) {
      up = Math.max(0, Math.ceil((area.bottom - bar.top) / z + GAP - pad));
    }
    const edge = top ? top.getBoundingClientRect().bottom : area.top;
    const free = Math.max(FLOOR, Math.floor((area.bottom - edge) / z - GAP - pad - up));
    if (up === lift && free === room) return;
    lift = up;
    room = free;
    setStyleVar(column, '--sc-br-lift', `${up}px`);
    setStyleVar(column, '--sc-br-room', `${free}px`);
    column.dispatchEvent(new CustomEvent('fc-sc-column'));
  };

  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(measure);
  };

  if (typeof ResizeObserver === 'function') {
    const watcher = new ResizeObserver(schedule);
    for (const node of [host, top, column]) if (node) watcher.observe(node);
  }
  onTimelineBox(schedule);
  editor.on('mode', schedule);
  schedule();
}
