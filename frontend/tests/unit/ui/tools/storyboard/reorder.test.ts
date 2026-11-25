import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reorder, type ReorderSlot } from '@src/ui/tools/storyboard/reorder';

interface Rig {
  scroller: HTMLElement;
  caret: HTMLElement;
  items: Record<string, HTMLElement>;
  onClick: ReturnType<typeof vi.fn>;
  onDrop: ReturnType<typeof vi.fn>;
  onPress: ReturnType<typeof vi.fn>;
  reorder: Reorder;
  capture: Set<number>;
}

const SLOTS: ReorderSlot[] = [
  { id: 'a', x: 0, w: 100 },
  { id: 'b', x: 100, w: 100 },
  { id: 'c', x: 200, w: 100 },
];

function ptr(type: string, init: { x?: number; y?: number; id?: number; button?: number } = {}): PointerEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 0, clientY: init.y ?? 0, button: init.button ?? 0 });
  Object.defineProperty(ev, 'pointerId', { value: init.id ?? 1 });
  return ev as unknown as PointerEvent;
}

function build(accepts?: (ev: PointerEvent) => boolean): Rig {
  const scroller = document.createElement('div');
  const caret = document.createElement('div');
  caret.hidden = true;
  const items: Record<string, HTMLElement> = {};
  for (const s of SLOTS) {
    const it = document.createElement('div');
    it.dataset.key = s.id;
    scroller.append(it);
    items[s.id] = it;
  }
  scroller.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 50, width: 300, height: 50, x: 0, y: 0, toJSON: () => ({}) });
  const capture = new Set<number>();
  scroller.setPointerCapture = (id: number) => void capture.add(id);
  scroller.releasePointerCapture = (id: number) => void capture.delete(id);
  scroller.hasPointerCapture = (id: number) => capture.has(id);
  document.body.append(scroller);
  const onClick = vi.fn();
  const onDrop = vi.fn();
  const onPress = vi.fn();
  const reorder = new Reorder({
    scroller,
    caret,
    gap: 0,
    itemOf: (t) => (t instanceof Element ? t.closest<HTMLElement>('[data-key]') : null),
    slots: () => SLOTS,
    accepts,
    onPress,
    onClick,
    onDrop,
  });
  return { scroller, caret, items, onClick, onDrop, onPress, reorder, capture };
}

const fire = (target: EventTarget, ev: PointerEvent): void => void target.dispatchEvent(ev);

describe('Reorder', () => {
  let rig: Rig;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });

  afterEach(() => {
    rig?.reorder.destroy();
    rig?.scroller.remove();
    vi.unstubAllGlobals();
  });

  it('treats a press and release without movement as a click', () => {
    rig = build();
    fire(rig.items.b, ptr('pointerdown', { x: 150 }));
    expect(rig.onPress).toHaveBeenCalledWith('b');
    fire(rig.scroller, ptr('pointerup', { x: 150 }));
    expect(rig.onClick).toHaveBeenCalledWith('b');
    expect(rig.onDrop).not.toHaveBeenCalled();
  });

  it('still counts as a click when movement stays under the threshold', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 53, y: 2 }));
    expect(rig.reorder.dragging).toBe(false);
    fire(rig.scroller, ptr('pointerup', { x: 53 }));
    expect(rig.onClick).toHaveBeenCalledWith('a');
  });

  it('ignores presses with other buttons or outside an item', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50, button: 2 }));
    fire(rig.scroller, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointerup', { x: 50 }));
    expect(rig.onPress).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('respects the accepts filter', () => {
    rig = build(() => false);
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointerup', { x: 50 }));
    expect(rig.onPress).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('starts a drag past the threshold, captures the pointer and marks the elements', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 80 }));
    expect(rig.reorder.dragging).toBe(true);
    expect(rig.capture.has(1)).toBe(true);
    expect(rig.items.a.classList.contains('is-dragging')).toBe(true);
    expect(rig.scroller.classList.contains('is-reordering')).toBe(true);
    expect(rig.caret.hidden).toBe(false);
  });

  it('drops a shot forward to the slot under the pointer', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 160 }));
    fire(rig.scroller, ptr('pointermove', { x: 270 }));
    fire(rig.scroller, ptr('pointerup', { x: 270 }));
    expect(rig.onDrop).toHaveBeenCalledWith(0, 2);
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('drops a shot backward to the front', () => {
    rig = build();
    fire(rig.items.c, ptr('pointerdown', { x: 250 }));
    fire(rig.scroller, ptr('pointermove', { x: 20 }));
    fire(rig.scroller, ptr('pointerup', { x: 20 }));
    expect(rig.onDrop).toHaveBeenCalledWith(2, 0);
  });

  it('does not report a drop that lands where it started', () => {
    rig = build();
    fire(rig.items.b, ptr('pointerdown', { x: 150 }));
    fire(rig.scroller, ptr('pointermove', { x: 170 }));
    fire(rig.scroller, ptr('pointerup', { x: 170 }));
    expect(rig.onDrop).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('positions the caret between the slots at the drop target', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 160 }));
    expect(rig.caret.style.transform).toBe('translateX(200px)');
    fire(rig.scroller, ptr('pointermove', { x: 290 }));
    expect(rig.caret.style.transform).toBe('translateX(300px)');
  });

  it('offsets the dragged item to follow the pointer', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 120 }));
    expect(rig.items.a.style.translate).toBe('70px 0px');
  });

  it('cancels the drag with Escape without dropping', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 250 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(rig.reorder.dragging).toBe(false);
    expect(rig.items.a.classList.contains('is-dragging')).toBe(false);
    expect(rig.scroller.classList.contains('is-reordering')).toBe(false);
    expect(rig.caret.hidden).toBe(true);
    expect(rig.capture.size).toBe(0);
    fire(rig.scroller, ptr('pointerup', { x: 250 }));
    expect(rig.onDrop).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('ignores keys other than Escape during a drag', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 150 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(rig.reorder.dragging).toBe(true);
  });

  it('ends the drag on pointercancel', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 250 }));
    fire(rig.scroller, ptr('pointercancel'));
    expect(rig.reorder.dragging).toBe(false);
    expect(rig.onDrop).not.toHaveBeenCalled();
  });

  it('ignores moves and releases from a different pointer', () => {
    rig = build();
    fire(rig.items.a, ptr('pointerdown', { x: 50, id: 1 }));
    fire(rig.scroller, ptr('pointermove', { x: 250, id: 2 }));
    expect(rig.reorder.dragging).toBe(false);
    fire(rig.scroller, ptr('pointerup', { x: 250, id: 2 }));
    expect(rig.onClick).not.toHaveBeenCalled();
    fire(rig.scroller, ptr('pointerup', { x: 50, id: 1 }));
    expect(rig.onClick).toHaveBeenCalledWith('a');
  });

  it('abandons the drag when pointer capture fails', () => {
    rig = build();
    rig.scroller.setPointerCapture = () => {
      throw new Error('no capture');
    };
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointermove', { x: 200 }));
    expect(rig.reorder.dragging).toBe(false);
    fire(rig.scroller, ptr('pointerup', { x: 200 }));
    expect(rig.onDrop).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });

  it('stops listening after destroy', () => {
    rig = build();
    rig.reorder.destroy();
    fire(rig.items.a, ptr('pointerdown', { x: 50 }));
    fire(rig.scroller, ptr('pointerup', { x: 50 }));
    expect(rig.onPress).not.toHaveBeenCalled();
    expect(rig.onClick).not.toHaveBeenCalled();
  });
});
