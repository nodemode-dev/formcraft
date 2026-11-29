import { placeFloating } from '../../position';
import type { SceneContext } from '../context';

export interface Pop {
  readonly node: HTMLElement;
  close(): void;
}

const EDGE = 8;

let current: Pop | null = null;

export function closePop(): void {
  current?.close();
}

export function popOpen(): boolean {
  return current !== null;
}

export function openPop(ctx: SceneContext, node: HTMLElement, anchor: HTMLElement, onClose: () => void): Pop {
  closePop();
  const host = ctx.slots.modal;
  node.style.visibility = 'hidden';
  host.append(node);
  const place = (): void => {
    const hostRect = host.getBoundingClientRect();
    const scale = host.offsetWidth > 0 ? hostRect.width / host.offsetWidth : 1;
    const placed = placeFloating(node, anchor.getBoundingClientRect(), { side: 'top', align: 'center', gap: EDGE, scale });
    node.style.left = `${Math.round((placed.left - hostRect.left) / scale)}px`;
    node.style.top = `${Math.round((placed.top - hostRect.top) / scale)}px`;
    node.style.visibility = '';
  };
  place();

  let closed = false;
  const down = (e: PointerEvent): void => {
    const target = e.target instanceof Node ? e.target : null;
    if (target && (node.contains(target) || anchor.contains(target))) return;
    pop.close();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pop.close();
  };
  document.addEventListener('pointerdown', down, true);
  window.addEventListener('keydown', key, true);
  const pop: Pop = {
    node,
    close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      node.remove();
      if (current === pop) current = null;
      onClose();
    },
  };
  current = pop;
  return pop;
}
