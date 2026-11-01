import { setStyleVar } from '../../dom';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { onTimelineBox, timelineBox } from '../timeline';

const GAP = 12;
const MIN_HEIGHT = 288;
const FIT_MANUAL = 400;
const FIT_PROMPTED = 300;

export const zoomOf = (): number => {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
};

export class Dock {
  private readonly watcher: ResizeObserver | null;
  private frame = 0;
  private inset = -1;
  private on = false;
  private off: (() => void) | null = null;

  constructor(private readonly ctx: SceneContext, private readonly panel: HTMLElement) {
    this.watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.later()) : null;
  }

  enable(): void {
    if (this.on) return;
    this.on = true;
    const { slots } = this.ctx;
    const top = slots['top-right'].parentElement;
    for (const node of [slots.modal, top, slots['bottom-right'], slots.bottom, this.panel]) if (node) this.watcher?.observe(node);
    window.addEventListener('resize', this.later);
    slots['bottom-right'].addEventListener('fc-sc-column', this.later);
    this.off = onTimelineBox(this.later);
    this.measure();
  }

  disable(): void {
    if (!this.on) return;
    this.on = false;
    this.watcher?.disconnect();
    window.removeEventListener('resize', this.later);
    this.ctx.slots['bottom-right'].removeEventListener('fc-sc-column', this.later);
    this.ctx.slots['bottom-right'].removeAttribute('data-covered');
    this.off?.();
    this.off = null;
    window.cancelAnimationFrame(this.frame);
    this.inset = -1;
    setInset(this.ctx, 'generate', {});
  }

  private readonly later = (): void => {
    window.cancelAnimationFrame(this.frame);
    this.frame = window.requestAnimationFrame(() => this.measure());
  };

  private measure(): void {
    if (!this.on) return;
    const { slots } = this.ctx;
    const z = zoomOf();
    const ref = slots.modal.getBoundingClientRect();
    if (ref.width < 1 || ref.height < 1) return;
    const right = slots['top-right'].getBoundingClientRect();
    const centre = slots['top-centre'].getBoundingClientRect();
    const grid = slots['top-right'].parentElement?.getBoundingClientRect() ?? right;
    let topEdge = right.height > 0 ? right.bottom : grid.top;
    if (centre.height > 0 && right.height > 0 && centre.top >= right.bottom - 1) topEdge = Math.max(topEdge, centre.bottom);
    const panel = this.panel.getBoundingClientRect();
    const width = panel.width || 360 * z;
    const left = ref.right - GAP * z - width;
    const rightEdge = ref.right - GAP * z;
    const bar = timelineBox();
    const reach = (aside: number, skipColumn = false): number => {
      let edge = ref.bottom - GAP * z;
      for (const name of ['bottom-right', 'bottom'] as const) {
        if (skipColumn && name === 'bottom-right') continue;
        const r = name === 'bottom' && bar ? bar : slots[name].getBoundingClientRect();
        if (r.height < 1 || r.width < 1 || r.right <= left - aside || r.left >= rightEdge - aside) continue;
        edge = Math.min(edge, r.top - GAP * z);
      }
      return edge;
    };
    let bottomEdge = reach(0);
    let shift = 0;
    const column = slots['bottom-right'].getBoundingClientRect();
    const need = this.panel.dataset.mode === 'prompted' ? FIT_PROMPTED : FIT_MANUAL;
    if ((bottomEdge - topEdge) / z - GAP < need && column.height > 0 && column.width > 0) {
      const aside = rightEdge - (column.left - GAP * z);
      const outliner = slots.left.getBoundingClientRect();
      const wall = outliner.width > 0 && outliner.height > 0 ? outliner.right + GAP * z : ref.left + GAP * z;
      const beside = reach(aside);
      if (aside > 0 && left - aside >= wall && beside > bottomEdge) {
        shift = aside;
        bottomEdge = beside;
      }
    }
    let cover = false;
    if (shift === 0 && (bottomEdge - topEdge) / z - GAP < need && column.height > 0 && column.width > 0) {
      const over = reach(0, true);
      if (over > bottomEdge) {
        cover = true;
        bottomEdge = over;
      }
    }
    slots['bottom-right'].toggleAttribute('data-covered', cover);
    const topPx = Math.max(GAP, (topEdge - ref.top) / z + GAP);
    const maxPx = Math.max(MIN_HEIGHT, (bottomEdge - topEdge) / z - GAP);
    setStyleVar(this.panel, '--fc-gen-top', `${Math.round(topPx)}px`);
    setStyleVar(this.panel, '--fc-gen-max', `${Math.round(maxPx)}px`);
    setStyleVar(this.panel, '--fc-gen-shift', `${Math.round(shift / z)}px`);
    const inset = Math.ceil(width / z + GAP * 2);
    if (inset === this.inset) return;
    this.inset = inset;
    setInset(this.ctx, 'generate', { right: inset });
  }
}
