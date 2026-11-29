import { Emitter } from '../../../engine/emitter';
import type { CanvasStore } from '../../../engine/canvas/store';
import { fitView, type Point } from '../../../engine/canvas/geometry';
import { MAX_ZOOM, MIN_ZOOM, type CanvasNode, type MaskStroke } from '../../../engine/canvas/types';
import { ImageCache } from './images';
import { MASK_ALPHA, MASK_RGB, composeNodes, drawMaskStrokes, drawOutpaint, fontsOf, fontsReady, mediaIds, type Overrides } from './render';

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Palette {
  accent: string;
  edge: string;
  handle: string;
  handleLine: string;
  guide: string;
  scrim: string;
}

export type ClippedPainter = (g: CanvasRenderingContext2D, zoom: number) => void;
export type TopPainter = (g: CanvasRenderingContext2D) => void;

type StageEvents = {
  view: [];
  fitted: [];
  gesture: [active: boolean];
};

const FIT_PADDING = 40;
const NO_INSETS: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

export class CanvasStage {
  readonly images = new ImageCache();
  readonly view: HTMLCanvasElement;
  zoom = 1;
  panX = 0;
  panY = 0;

  private readonly emitter = new Emitter<StageEvents>();
  private readonly g: CanvasRenderingContext2D;
  private readonly layer: HTMLCanvasElement;
  private readonly lg: CanvasRenderingContext2D;
  private readonly clipped = new Set<ClippedPainter>();
  private readonly top = new Set<TopPainter>();
  private overrides: Overrides | null = null;
  private preview: { node: CanvasNode | null; mask: MaskStroke | null } | null = null;
  private maskVisible: () => boolean = () => false;
  private insetsOf: () => Insets = () => NO_INSETS;
  private dpr = 1;
  private cssW = 0;
  private cssH = 0;
  private raf = 0;
  private drawn = 0;
  private fitPending = false;
  private gestureOn = false;
  private colours: Palette | null = null;
  private lastBase = '';
  private lastSize = '';

  constructor(readonly el: HTMLElement, private readonly store: CanvasStore) {
    const view = document.createElement('canvas');
    view.className = 'fc-cv-view';
    view.tabIndex = 0;
    view.setAttribute('aria-label', 'Canvas');
    el.prepend(view);
    this.view = view;
    this.g = this.ctx2d(view);
    this.layer = document.createElement('canvas');
    this.lg = this.ctx2d(this.layer);
    this.lastBase = store.baseKey;
    this.lastSize = this.sizeKey();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(el);
    store.on('scene', () => this.onScene());
    store.on('base', () => this.onScene());
    store.on('reset', () => this.onScene());
    store.on('selection', () => this.invalidate());
    this.images.on(() => this.invalidate());
    new MutationObserver(() => {
      this.colours = null;
      this.invalidate();
    }).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    view.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.resize();
  }

  private ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
    const g = c.getContext('2d');
    if (!g) throw new Error('2D canvas is not available');
    return g;
  }

  on<K extends keyof StageEvents>(event: K, fn: (...args: StageEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  setMaskVisible(fn: () => boolean): void {
    this.maskVisible = fn;
  }

  setInsets(fn: () => Insets): void {
    this.insetsOf = fn;
  }

  setPreview(p: { node: CanvasNode | null; mask: MaskStroke | null } | null): void {
    this.preview = p;
    this.invalidate();
  }

  private skipId: string | null = null;

  setSkip(id: string | null): void {
    if (id === this.skipId) return;
    this.skipId = id;
    this.invalidate();
  }

  setOverrides(over: Overrides | null): void {
    this.overrides = over;
    this.invalidate();
  }

  addPainter(kind: 'clipped', fn: ClippedPainter): () => void;
  addPainter(kind: 'top', fn: TopPainter): () => void;
  addPainter(kind: 'clipped' | 'top', fn: ClippedPainter | TopPainter): () => void {
    const set = (kind === 'clipped' ? this.clipped : this.top) as Set<unknown>;
    set.add(fn);
    this.invalidate();
    return () => {
      set.delete(fn);
      this.invalidate();
    };
  }

  setCursor(cursor: string): void {
    if (this.view.style.cursor !== cursor) this.view.style.cursor = cursor;
  }

  setGesture(active: boolean): void {
    if (active === this.gestureOn) return;
    this.gestureOn = active;
    this.emitter.emit('gesture', active);
  }

  get gesturing(): boolean {
    return this.gestureOn;
  }

  get size(): { width: number; height: number } {
    return this.store.size;
  }

  get viewport(): { width: number; height: number } {
    return { width: this.cssW, height: this.cssH };
  }

  get frames(): number {
    return this.drawn;
  }

  palette(): Palette {
    if (this.colours) return this.colours;
    const cs = getComputedStyle(document.body);
    const pick = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback;
    this.colours = {
      accent: pick('--accent-color', '#7a64f2'),
      edge: pick('--border-light', '#34333a'),
      handle: pick('--text-primary', '#f7f7f7'),
      handleLine: pick('--accent-color', '#7a64f2'),
      guide: pick('--text-secondary', '#a4a4a4'),
      scrim: pick('--bg-scrim', 'rgba(0, 0, 0, 0.6)'),
    };
    return this.colours;
  }

  // ---- coordinates

  private origin(): { left: number; top: number } {
    const r = this.el.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }

  clientToView(clientX: number, clientY: number): Point {
    const o = this.origin();
    return { x: clientX - o.left, y: clientY - o.top };
  }

  viewToCanvas(x: number, y: number): Point {
    return { x: (x - this.panX) / this.zoom, y: (y - this.panY) / this.zoom };
  }

  canvasToView(x: number, y: number): Point {
    return { x: x * this.zoom + this.panX, y: y * this.zoom + this.panY };
  }

  clientToCanvas(clientX: number, clientY: number): Point {
    const v = this.clientToView(clientX, clientY);
    return this.viewToCanvas(v.x, v.y);
  }

  canvasToClient(x: number, y: number): Point {
    const v = this.canvasToView(x, y);
    const o = this.origin();
    return { x: v.x + o.left, y: v.y + o.top };
  }

  // ---- view

  private sizeKey(): string {
    const s = this.store.size;
    return `${s.width}x${s.height}`;
  }

  private insets(): Insets {
    return this.insetsOf();
  }

  fit(): void {
    if (this.cssW <= 0 || this.cssH <= 0) {
      this.fitPending = true;
      return;
    }
    this.fitPending = false;
    const i = this.insets();
    const availW = Math.max(1, this.cssW - i.left - i.right);
    const availH = Math.max(1, this.cssH - i.top - i.bottom);
    const s = this.store.size;
    const f = fitView(s.width, s.height, availW, availH, FIT_PADDING, MIN_ZOOM, MAX_ZOOM);
    this.zoom = f.zoom;
    this.panX = f.x + i.left;
    this.panY = f.y + i.top;
    this.changed();
    this.emitter.emit('fitted');
  }

  zoomAt(next: number, vx: number, vy: number): void {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    if (z === this.zoom) return;
    const k = z / this.zoom;
    this.panX = vx - (vx - this.panX) * k;
    this.panY = vy - (vy - this.panY) * k;
    this.zoom = z;
    this.changed();
  }

  zoomCentre(factor: number): void {
    this.zoomAt(this.zoom * factor, this.cssW / 2, this.cssH / 2);
  }

  setZoom(z: number): void {
    this.zoomAt(z, this.cssW / 2, this.cssH / 2);
  }

  panBy(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.panX += dx;
    this.panY += dy;
    this.changed();
  }

  private changed(): void {
    this.emitter.emit('view');
    this.invalidate();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 100;
    const v = this.clientToView(e.clientX, e.clientY);
    if (e.ctrlKey || e.metaKey) {
      this.zoomAt(this.zoom * Math.max(0.1, 1 - dy * 0.2 * 0.01), v.x, v.y);
      return;
    }
    let dx = e.deltaX;
    if (e.deltaMode === 1) dx *= 16;
    else if (e.deltaMode === 2) dx *= 100;
    if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
    this.panBy(-dx, -dy);
  }

  private onScene(): void {
    const base = this.store.baseKey;
    const size = this.sizeKey();
    if (base !== this.lastBase || size !== this.lastSize) {
      this.lastBase = base;
      this.lastSize = size;
      this.requestFit();
    }
    this.prune();
    this.invalidate();
    const fonts = fontsOf(this.store.nodes);
    if (fonts.some((f) => !this.fontsSeen.has(f))) {
      for (const f of fonts) this.fontsSeen.add(f);
      void fontsReady(this.store.nodes).then(() => this.invalidate());
    }
  }

  private readonly fontsSeen = new Set<string>();
  private checkerOf: { colour: string; pattern: CanvasPattern | null } | null = null;

  private checker(g: CanvasRenderingContext2D, colour: string): CanvasPattern | string {
    if (this.checkerOf?.colour === colour && this.checkerOf.pattern) return this.checkerOf.pattern;
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const t = c.getContext('2d');
    if (!t) return colour;
    t.fillStyle = colour;
    t.fillRect(0, 0, 8, 8);
    t.fillRect(8, 8, 8, 8);
    const pattern = g.createPattern(c, 'repeat');
    this.checkerOf = { colour, pattern };
    return pattern ?? colour;
  }

  private requestFit(): void {
    this.fitPending = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.fitPending && this.store.base) this.fit();
    }));
  }

  private prune(): void {
    const keep = new Set(mediaIds(this.store.nodes));
    const b = this.store.base;
    if (b && b.kind === 'media') keep.add(b.$media);
    for (const key of Object.keys(this.store.doc.scenes)) {
      const sc = this.store.sceneOf(key);
      if (sc) for (const id of mediaIds(sc.nodes)) keep.add(id);
    }
    this.images.retain(keep);
  }

  // ---- drawing

  private resize(): void {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (w === this.cssW && h === this.cssH && dpr === this.dpr) return;
    const pw = this.cssW;
    const ph = this.cssH;
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    if (pw > 0 && ph > 0 && w > 0 && h > 0 && !this.fitPending) {
      this.panX += (w - pw) / 2;
      this.panY += (h - ph) / 2;
    }
    this.view.width = Math.max(1, Math.round(w * dpr));
    this.view.height = Math.max(1, Math.round(h * dpr));
    this.layer.width = this.view.width;
    this.layer.height = this.view.height;
    if (this.fitPending && w > 0 && h > 0 && this.store.base) this.fit();
    this.draw();
    this.emitter.emit('view');
  }

  invalidate(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  draw(): void {
    if (this.cssW <= 0 || this.cssH <= 0) return;
    this.drawn++;
    const g = this.g;
    const dpr = this.dpr;
    const k = dpr * this.zoom;
    const pal = this.palette();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.view.width, this.view.height);
    if (!this.store.base) return;
    const { width, height } = this.store.size;
    const base = this.store.base;
    const live = this.skipId ? this.store.nodes.filter((n) => n.id !== this.skipId) : this.store.nodes;
    const nodes = this.preview?.node ? [...live, this.preview.node] : live;
    const strokes = this.preview?.mask ? [...this.store.mask, this.preview.mask] : this.store.mask;
    g.save();
    g.setTransform(k, 0, 0, k, this.panX * dpr, this.panY * dpr);
    g.beginPath();
    g.rect(0, 0, width, height);
    g.clip();
    const content = this.store.content;
    const area = { width, height };
    if (this.store.extended) {
      g.fillStyle = this.checker(g, pal.edge);
      g.fillRect(0, 0, width, height);
    }
    g.fillStyle = this.store.background;
    g.fillRect(content.x, content.y, content.width, content.height);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    if (base.kind === 'media') {
      const img = this.images.image(base.$media);
      if (img) g.drawImage(img, content.x, content.y, content.width, content.height);
    }
    const lg = this.lg;
    const clearLayer = (): void => {
      lg.setTransform(1, 0, 0, 1, 0, 0);
      lg.clearRect(0, 0, this.layer.width, this.layer.height);
      lg.setTransform(k, 0, 0, k, this.panX * dpr, this.panY * dpr);
    };
    clearLayer();
    composeNodes(g, {
      g: lg,
      clear: clearLayer,
      flush: () => {
        const keep = g.getTransform();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(this.layer, 0, 0);
        g.setTransform(keep);
      },
    }, nodes, this.images, this.overrides, area);
    if ((this.maskVisible() || this.preview?.mask) && (strokes.length || this.store.extended)) {
      clearLayer();
      if (this.store.extended) drawOutpaint(lg, area, content, `rgb(${MASK_RGB})`);
      drawMaskStrokes(lg, strokes, `rgb(${MASK_RGB})`, area);
      lg.setTransform(1, 0, 0, 1, 0, 0);
      const keep = g.getTransform();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = MASK_ALPHA;
      g.drawImage(this.layer, 0, 0);
      g.globalAlpha = 1;
      g.setTransform(keep);
    }
    for (const paint of this.clipped) {
      g.save();
      paint(g, this.zoom);
      g.restore();
    }
    g.restore();
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.strokeStyle = pal.edge;
    g.lineWidth = 1;
    g.strokeRect(Math.round(this.panX) - 0.5, Math.round(this.panY) - 0.5, Math.round(width * this.zoom) + 1, Math.round(height * this.zoom) + 1);
    for (const paint of this.top) {
      g.save();
      paint(g);
      g.restore();
    }
    g.restore();
  }
}
