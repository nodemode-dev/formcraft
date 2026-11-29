import { hitTest, insideCanvas, type Point } from '../../../engine/canvas/geometry';
import type { CanvasStore } from '../../../engine/canvas/store';
import type { CanvasStage } from '../stage/stage';
import { DrawController } from './draw';
import type { Drag } from './drag';
import { SelectController } from './select';
import type { ToolState } from './state';
import { TextController } from './text';
import { RegionController } from './region';
import { CropController } from './crop';
import { sampleCanvas } from './eyedropper';

const PAN_MOVED_PX = 4;

export interface InputParts {
  readonly select: SelectController;
  readonly draw: DrawController;
  readonly text: TextController;
  readonly region: RegionController;
  readonly crop: CropController;
  dispose(): void;
}

export function wireInput(
  host: HTMLElement,
  stage: CanvasStage,
  store: CanvasStore,
  tools: ToolState,
  openMenu: (x: number, y: number) => void,
  enabled: () => boolean,
): InputParts {
  const select = new SelectController(store, stage);
  const draw = new DrawController(store, stage, tools);
  const text = new TextController(host, store, stage, tools);
  const region = new RegionController(store, stage);
  const crop = new CropController(store, stage);
  const view = stage.view;
  const ring = document.createElement('div');
  ring.className = 'fc-cv-ring';
  ring.hidden = true;
  host.appendChild(ring);

  let drag: Drag | null = null;
  let activeId = -1;
  let panning: { id: number; x: number; y: number; moved: boolean; button: number } | null = null;
  let suppressMenu = false;
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { dist: number; cx: number; cy: number } | null = null;
  let spaceHeld = false;
  const typing = (t: EventTarget | null): boolean =>
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || typing(e.target) || !enabled() || !host.isConnected || host.offsetParent === null) return;
    const down = e.type === 'keydown';
    if (down) e.preventDefault();
    if (spaceHeld === down) return;
    spaceHeld = down;
    host.dataset.space = String(down);
    if (!panning) stage.setCursor(down ? 'grab' : 'default');
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', () => {
    spaceHeld = false;
    host.dataset.space = 'false';
  });

  const off1 = stage.addPainter('top', (g) => select.paintTop(g));
  const off2 = stage.addPainter('clipped', (g, zoom) => draw.paintClipped(g, zoom));
  const off3 = stage.addPainter('top', (g) => region.paintTop(g));
  const off4 = stage.addPainter('top', (g) => {
    if (tools.tool === 'crop') crop.paintTop(g);
  });

  const ringSize = (): number => (tools.tool === 'brush' ? tools.brushSize : tools.tool === 'eraser' ? tools.eraserSize : tools.maskSize);
  const ringOn = (): boolean => tools.tool === 'brush' || tools.tool === 'eraser' || tools.tool === 'mask';

  const placeRing = (clientX: number, clientY: number): void => {
    if (!ringOn() || !enabled()) {
      if (!ring.hidden) ring.hidden = true;
      return;
    }
    const p = stage.clientToCanvas(clientX, clientY);
    const s = store.size;
    const inside = insideCanvas(p, s.width, s.height);
    const v = stage.clientToView(clientX, clientY);
    if (ring.hidden === inside) ring.hidden = !inside;
    if (!inside && !drag) return;
    const d = Math.max(2, ringSize() * stage.zoom);
    ring.dataset.tool = tools.tool;
    ring.style.width = `${d}px`;
    ring.style.height = `${d}px`;
    ring.style.transform = `translate(${v.x - d / 2}px, ${v.y - d / 2}px)`;
    if (tools.tool === 'brush') ring.style.setProperty('--ring-ink', tools.brushColour);
  };

  const hover = (clientX: number, clientY: number): void => {
    if (drag || panning) return;
    const p = stage.clientToCanvas(clientX, clientY);
    const s = store.size;
    const inside = insideCanvas(p, s.width, s.height);
    let cursor = 'default';
    if (spaceHeld) cursor = 'grab';
    else if (tools.tool === 'select') cursor = select.hoverCursor(p);
    else if (tools.tool === 'crop') cursor = crop.cursor(p);
    else if (tools.tool === 'marquee' || tools.tool === 'lasso') cursor = 'crosshair';
    else if (!inside) cursor = 'grab';
    else if (tools.tool === 'text') cursor = text.textAt(p) ? 'text' : 'crosshair';
    else cursor = tools.tool === 'shape' || tools.tool === 'eyedropper' ? 'crosshair' : 'none';
    stage.setCursor(cursor);
    placeRing(clientX, clientY);
  };

  const startPan = (e: PointerEvent): void => {
    panning = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, button: e.button };
    stage.setCursor('grabbing');
    stage.setGesture(true);
  };

  const stopAll = (): void => {
    drag?.cancel();
    drag = null;
    if (panning) stage.setGesture(false);
    panning = null;
  };

  const onDown = (e: PointerEvent): void => {
    if (!enabled() || !store.base) return;
    view.focus({ preventScroll: true });
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        stopAll();
        const [a, b] = Array.from(touches.values());
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        view.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (drag || panning) return;
    const p = stage.clientToCanvas(e.clientX, e.clientY);
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      view.setPointerCapture(e.pointerId);
      startPan(e);
      return;
    }
    if (e.button === 2) {
      suppressMenu = false;
      if (!select.handleAt(p)) {
        selectUnderPointer(p);
        view.setPointerCapture(e.pointerId);
        startPan(e);
      }
      return;
    }
    if (e.button !== 0) return;
    view.setPointerCapture(e.pointerId);
    activeId = e.pointerId;
    const s = store.size;
    const inside = insideCanvas(p, s.width, s.height);
    let started: Drag | 'pan' | null = null;
    const tool = tools.tool;
    if (tool === 'select') started = select.down(e, p);
    else if (tool === 'crop') started = crop.down(p);
    else if (tool === 'marquee' || tool === 'lasso') started = region.down(tool, p);
    else if (!inside) started = 'pan';
    else if (tool === 'shape') started = draw.shapeDrag(p);
    else if (tool === 'text') {
      text.down(p);
      started = null;
    } else if (tool === 'eyedropper') {
      void sampleCanvas(store, stage.images, p).then((c) => {
        if (c) tools.setColour(c);
      });
      started = null;
    } else started = draw.stroke(tool, p);
    if (started === null) {
      if (view.hasPointerCapture(e.pointerId)) view.releasePointerCapture(e.pointerId);
      return;
    }
    if (started === 'pan') startPan(e);
    else drag = started;
  };

  const selectUnderPointer = (p: Point): void => {
    const s = store.size;
    if (!insideCanvas(p, s.width, s.height)) return;
    const hit = hitTest(store.nodes, p.x, p.y, 4 / stage.zoom);
    if (hit && !store.isSelected(hit.id)) store.select([hit.id]);
  };

  const onMove = (e: PointerEvent): void => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) {
      const [a, b] = Array.from(touches.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const v = stage.clientToView(cx, cy);
      stage.panBy(cx - pinch.cx, cy - pinch.cy);
      if (pinch.dist > 0) stage.zoomAt(stage.zoom * (dist / pinch.dist), v.x, v.y);
      pinch = { dist, cx, cy };
      return;
    }
    if (panning && e.pointerId === panning.id) {
      const dx = e.clientX - panning.x;
      const dy = e.clientY - panning.y;
      if (!panning.moved && Math.hypot(dx, dy) >= PAN_MOVED_PX) panning.moved = true;
      if (panning.moved) {
        stage.panBy(dx, dy);
        panning.x = e.clientX;
        panning.y = e.clientY;
      }
      return;
    }
    if (drag && e.pointerId === activeId) {
      drag.move(e);
      if (ringOn()) placeRing(e.clientX, e.clientY);
      return;
    }
    hover(e.clientX, e.clientY);
  };

  const release = (e: PointerEvent): void => {
    if (touches.delete(e.pointerId) && pinch) {
      if (touches.size < 2) pinch = null;
      return;
    }
    if (panning && e.pointerId === panning.id) {
      suppressMenu = panning.button === 2 && panning.moved;
      stage.setGesture(false);
      panning = null;
      hover(e.clientX, e.clientY);
      return;
    }
    if (drag && e.pointerId === activeId) {
      const d = drag;
      drag = null;
      d.up(e);
      hover(e.clientX, e.clientY);
    }
  };

  const onCancel = (e: PointerEvent): void => {
    touches.delete(e.pointerId);
    pinch = null;
    if ((drag && e.pointerId === activeId) || (panning && e.pointerId === panning.id)) stopAll();
  };

  const onContext = (e: MouseEvent): void => {
    e.preventDefault();
    if (!enabled() || suppressMenu) {
      suppressMenu = false;
      return;
    }
    if (store.hasSelection) openMenu(e.clientX, e.clientY);
  };

  view.addEventListener('pointerdown', onDown);
  view.addEventListener('pointermove', onMove);
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', onCancel);
  view.addEventListener('contextmenu', onContext);
  view.addEventListener('pointerleave', () => {
    if (!drag && !ring.hidden) ring.hidden = true;
  });
  view.addEventListener('lostpointercapture', (e) => {
    if ((drag && e.pointerId === activeId) || (panning && e.pointerId === panning.id)) stopAll();
  });
  view.addEventListener('dblclick', (e) => {
    if (!enabled() || tools.tool !== 'select') return;
    const hit = text.textAt(stage.clientToCanvas(e.clientX, e.clientY));
    if (hit) text.edit(hit.id);
  });
  const offTool = tools.on('tool', () => {
    text.commit();
    if (tools.tool === 'crop') crop.reset();
    stopAll();
    if (tools.tool !== 'select') select.marquee = null;
    ring.hidden = true;
    stage.setCursor(tools.tool === 'shape' ? 'crosshair' : 'default');
    stage.invalidate();
  });
  const offChange = tools.on('change', () => {
    if (!ring.hidden) ring.style.removeProperty('transform');
  });

  return {
    select,
    draw,
    text,
    region,
    crop,
    dispose: () => {
      off1();
      off2();
      off3();
      off4();
      offTool();
      offChange();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      ring.remove();
    },
  };
}
