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
    const at = anchor.getBoundingClientRect();
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const left = Math.min(Math.max(at.left + at.width / 2 - w / 2, hostRect.left + EDGE), hostRect.right - w - EDGE);
    const above = at.top - h - EDGE;
    const top = above >= hostRect.top + EDGE ? above : Math.min(at.bottom + EDGE, hostRect.bottom - h - EDGE);
    node.style.left = `${Math.round(left - hostRect.left)}px`;
    node.style.top = `${Math.round(top - hostRect.top)}px`;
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
