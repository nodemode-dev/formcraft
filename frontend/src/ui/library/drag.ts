import { el, q, setClass, setHidden, setText } from '../dom';
import { icon } from '../icons';
import { EDGE_PX, SCROLL_MAX, zoomOf } from './grid-shared';

const SPRING_MS = 650;
const LIFT = 14;

export interface DragSpec {
  thumbs: string[];
  glyph?: string;
  count: number;
  copyable: boolean;
  accept(zone: string): boolean;
  tip(zone: string, copy: boolean): string;
  drop(zone: string, copy: boolean): void;
  spring?(zone: string): void;
  end?(): void;
}

interface Ghost {
  root: HTMLElement;
  layers: HTMLElement[];
  badge: HTMLElement;
  tip: HTMLElement;
}

let ghost: Ghost | null = null;
let active = false;
let endedAt = 0;

export const justDragged = (): boolean => performance.now() - endedAt < 120;

export const dragging = (): boolean => active;

function ghostNode(): Ghost {
  if (ghost) return ghost;
  const root = el(
    `<div class="fc-ls-ghost" aria-hidden="true" hidden><span class="fc-ls-gimg"></span><span class="fc-ls-gimg"></span><span class="fc-ls-gimg"></span>` +
      `<span class="fc-ls-gbadge"></span><span class="fc-ls-gtip" hidden></span></div>`,
  );
  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  ghost = { root, layers: Array.from(root.querySelectorAll<HTMLElement>('.fc-ls-gimg')), badge: q(root, '.fc-ls-gbadge'), tip: q(root, '.fc-ls-gtip') };
  return ghost;
}

function paintGhost(g: Ghost, spec: DragSpec): void {
  g.layers.forEach((layer, i) => {
    const url = spec.thumbs[i];
    const show = !!url || (i === 0 && !!spec.glyph);
    setHidden(layer, !show);
    if (!show) return;
    if (url) {
      layer.replaceChildren(el(`<img alt="" draggable="false" src="${url}">`));
      return;
    }
    layer.innerHTML = icon(spec.glyph ?? 'folder', 22);
  });
  setText(g.badge, String(spec.count));
  setHidden(g.badge, spec.count < 2);
}

function nearestScroller(node: Element | null): HTMLElement | null {
  return node?.closest<HTMLElement>('[data-dragscroll]') ?? null;
}

export function beginDrag(first: PointerEvent, spec: DragSpec): void {
  if (active) return;
  active = true;
  const g = ghostNode();
  paintGhost(g, spec);
  setHidden(g.root, false);
  const host = document.querySelector('.fc-ls');
  host?.classList.add('is-dragging-tiles');
  let x = first.clientX;
  let y = first.clientY;
  let copy = first.altKey && spec.copyable;
  let zone = '';
  let node: HTMLElement | null = null;
  let spring = 0;
  let raf = 0;

  const mark = (next: HTMLElement | null, key: string): void => {
    if (node === next && zone === key) return;
    if (node) setClass(node, 'is-drop', false);
    window.clearTimeout(spring);
    spring = 0;
    node = next;
    zone = key;
    if (node) {
      setClass(node, 'is-drop', true);
      if (spec.spring && node.dataset.spring !== undefined) {
        const at = key;
        spring = window.setTimeout(() => {
          if (zone === at) spec.spring?.(at);
        }, SPRING_MS);
      }
    }
  };

  const hit = (): void => {
    const under = document.elementFromPoint(x, y);
    const target = under?.closest<HTMLElement>('[data-drop]') ?? null;
    const key = target?.dataset.drop ?? '';
    if (target && key && spec.accept(key)) mark(target, key);
    else mark(null, '');
    const label = zone ? spec.tip(zone, copy) : '';
    setText(g.tip, label);
    setHidden(g.tip, !label);
  };

  const place = (): void => {
    const z = zoomOf();
    g.root.style.translate = `${(x + LIFT) / z}px ${(y + LIFT) / z}px`;
  };

  const tick = (): void => {
    raf = requestAnimationFrame(tick);
    const scroller = nearestScroller(document.elementFromPoint(x, y));
    if (!scroller) return;
    const r = scroller.getBoundingClientRect();
    const edge = EDGE_PX * zoomOf();
    let dy = 0;
    if (y < r.top + edge) dy = -Math.min(SCROLL_MAX, 2 + ((r.top + edge - y) / edge) * SCROLL_MAX);
    else if (y > r.bottom - edge) dy = Math.min(SCROLL_MAX, 2 + ((y - (r.bottom - edge)) / edge) * SCROLL_MAX);
    if (!dy) return;
    const was = scroller.scrollTop;
    scroller.scrollTop = was + dy;
    if (scroller.scrollTop !== was) hit();
  };

  const finish = (commit: boolean): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('keyup', keyup, true);
    window.removeEventListener('blur', cancel);
    cancelAnimationFrame(raf);
    window.clearTimeout(spring);
    const target = zone;
    const wasCopy = copy;
    mark(null, '');
    setHidden(g.root, true);
    host?.classList.remove('is-dragging-tiles');
    active = false;
    endedAt = performance.now();
    spec.end?.();
    if (commit && target) spec.drop(target, wasCopy);
  };

  const move = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
    copy = e.altKey && spec.copyable;
    place();
    hit();
  };
  const up = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
    copy = e.altKey && spec.copyable;
    hit();
    finish(true);
  };
  const cancel = (): void => finish(false);
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
      return;
    }
    if (e.key === 'Alt') {
      e.stopPropagation();
      copy = spec.copyable;
      hit();
    }
  };
  const keyup = (e: KeyboardEvent): void => {
    if (e.key !== 'Alt') return;
    e.stopPropagation();
    copy = false;
    hit();
  };

  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', keyup, true);
  window.addEventListener('blur', cancel);
  place();
  hit();
  raf = requestAnimationFrame(tick);
}
