import { renderFrame, sourceTickOf } from '../../../engine/edit/render/frame';
import { shownAt } from '../../../engine/edit/transitions';
import type { EditStore } from '../../../engine/edit/store';
import type { RenderSurface } from '../../../engine/edit/types';
import { el, q, setClass, setHidden, setText } from '../../dom';
import { pvIcon } from './icons';
import type { PreviewMedia } from './media';
import type { PlayTransport } from './transport';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surf = HTMLCanvasElement | OffscreenCanvas;

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 16;
const PAD = 16;
const KEEP_VISIBLE = 48;

export const evenSize = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

export type PreviewQuality = 1 | 0.5 | 0.25;

const QUALITY_KEY = 'formcraft.edit.previewQuality';

function readQuality(): PreviewQuality {
  try {
    const v = Number(localStorage.getItem(QUALITY_KEY));
    return v === 0.5 || v === 0.25 ? v : 1;
  } catch {
    return 1;
  }
}

class Surface implements RenderSurface {
  constructor(
    readonly canvas: Surf,
    readonly ctx: Ctx2D,
    private readonly root: Pool,
  ) {}

  get width(): number {
    return this.canvas.width;
  }

  get height(): number {
    return this.canvas.height;
  }

  scratch(width: number, height: number): RenderSurface {
    return this.root.take(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }
}

class Pool {
  private items: Surface[] = [];
  private cursor = 0;

  begin(): void {
    this.cursor = 0;
  }

  take(w: number, h: number): Surface {
    let s = this.items[this.cursor];
    if (!s) {
      const canvas: Surf = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
      const ctx = canvas.getContext('2d') as Ctx2D | null;
      if (!ctx) throw new Error('Could not create a drawing surface');
      s = new Surface(canvas, ctx, this);
      this.items.push(s);
    }
    this.cursor += 1;
    if (s.canvas.width !== w || s.canvas.height !== h) {
      s.canvas.width = w;
      s.canvas.height = h;
    } else {
      s.ctx.setTransform(1, 0, 0, 1, 0, 0);
      s.ctx.clearRect(0, 0, w, h);
    }
    return s;
  }

  clear(): void {
    this.items = [];
    this.cursor = 0;
  }
}

export class Stage {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private readonly board: HTMLElement;
  private readonly errBox: HTMLElement;
  private readonly errText: HTMLElement;
  private readonly pool = new Pool();
  private surface: Surface | null = null;
  private vw = 1;
  private vh = 1;
  private cw = 0;
  private ch = 0;
  private rel = 1;
  private px = 0;
  private py = 0;
  private inFit = true;
  private raf = 0;
  private dirty = false;
  private rendering = false;
  private broken = false;
  private panning = false;
  private lastTransform = '';
  private q = readQuality();
  private viewFns = new Set<() => void>();
  private renderFns = new Set<() => void>();
  private offs: Array<() => void> = [];
  private ro: ResizeObserver;

  constructor(
    host: HTMLElement,
    private readonly store: EditStore,
    private readonly transport: PlayTransport,
    private readonly media: PreviewMedia,
  ) {
    this.root = el(
      '<div class="fc-pv-stage">' +
        '<div class="fc-pv-board"><canvas class="fc-pv-canvas"></canvas></div>' +
        '<div class="fc-pv-err" role="alert" hidden>' +
        `<p class="fc-pv-err-text"></p><button type="button" class="fc-pv-btn fc-pv-retry">${pvIcon('retry')}<span>Retry</span></button>` +
        '</div></div>',
    );
    host.append(this.root);
    this.board = q(this.root, '.fc-pv-board');
    this.canvas = q<HTMLCanvasElement>(this.root, '.fc-pv-canvas');
    this.errBox = q(this.root, '.fc-pv-err');
    this.errText = q(this.root, '.fc-pv-err-text');
    q(this.root, '.fc-pv-retry').addEventListener('click', () => this.retry());

    this.ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r || r.width < 1 || r.height < 1) return;
      this.vw = r.width;
      this.vh = r.height;
      this.layout();
    });
    this.ro.observe(this.root);

    this.root.addEventListener('wheel', this.onWheel, { passive: false });
    this.root.addEventListener('pointerdown', this.onDown, true);
    this.root.addEventListener('pointermove', this.onMove);
    this.root.addEventListener('pointerup', this.onUp);
    this.root.addEventListener('pointercancel', this.onUp);
    this.root.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });

    this.offs.push(
      this.store.on('change', () => this.request()),
      this.transport.onTick(() => this.request()),
    );
    this.sizeCanvas();
    this.request();
  }

  get width(): number {
    return this.cw;
  }

  get height(): number {
    return this.ch;
  }

  get viewW(): number {
    return this.vw;
  }

  get viewH(): number {
    return this.vh;
  }

  fitScale(): number {
    return Math.max(0.01, Math.min((this.vw - PAD * 2) / this.cw, (this.vh - PAD * 2) / this.ch));
  }

  scale(): number {
    return this.fitScale() * this.rel;
  }

  isFit(): boolean {
    return this.inFit && this.rel === 1 && this.px === 0 && this.py === 0;
  }

  label(): string {
    return this.isFit() ? 'Fit' : `${Math.round(this.scale() * 100)}%`;
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    const s = this.scale();
    return { x: this.vw / 2 + this.px + (x - this.cw / 2) * s, y: this.vh / 2 + this.py + (y - this.ch / 2) * s };
  }

  toCanvas(sx: number, sy: number): { x: number; y: number } {
    const s = this.scale();
    return { x: (sx - this.vw / 2 - this.px) / s + this.cw / 2, y: (sy - this.vh / 2 - this.py) / s + this.ch / 2 };
  }

  localPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  onView(fn: () => void): () => void {
    this.viewFns.add(fn);
    return () => this.viewFns.delete(fn);
  }

  onRender(fn: () => void): () => void {
    this.renderFns.add(fn);
    return () => this.renderFns.delete(fn);
  }

  private emitView(): void {
    for (const fn of this.viewFns) fn();
  }

  private clampPan(): void {
    const s = this.scale();
    const mx = Math.max(0, (this.cw * s) / 2 + this.vw / 2 - KEEP_VISIBLE);
    const my = Math.max(0, (this.ch * s) / 2 + this.vh / 2 - KEEP_VISIBLE);
    this.px = Math.max(-mx, Math.min(mx, this.px));
    this.py = Math.max(-my, Math.min(my, this.py));
  }

  private layout(): void {
    this.clampPan();
    const s = this.scale();
    const tx = this.vw / 2 + this.px - (this.cw * s) / 2;
    const ty = this.vh / 2 + this.py - (this.ch * s) / 2;
    const value = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${s.toFixed(5)})`;
    if (value !== this.lastTransform) {
      this.lastTransform = value;
      this.board.style.transform = value;
    }
    setClass(this.root, 'is-crisp', s >= 2);
    this.emitView();
  }

  fit(): void {
    this.inFit = true;
    this.rel = 1;
    this.px = 0;
    this.py = 0;
    this.layout();
  }

  setPercent(percent: number): void {
    this.zoomTo(percent / 100 / this.fitScale(), this.vw / 2, this.vh / 2);
  }

  zoomBy(mult: number, cx = this.vw / 2, cy = this.vh / 2): void {
    this.zoomTo(this.rel * mult, cx, cy);
  }

  private zoomTo(rel: number, cx: number, cy: number): void {
    const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, rel));
    const p = this.toCanvas(cx, cy);
    this.rel = next;
    this.inFit = false;
    const s = this.scale();
    this.px = cx - this.vw / 2 - (p.x - this.cw / 2) * s;
    this.py = cy - this.vh / 2 - (p.y - this.ch / 2) * s;
    this.layout();
  }

  panBy(dx: number, dy: number): void {
    this.px += dx;
    this.py += dy;
    this.inFit = false;
    this.layout();
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vh : 1;
    if (e.ctrlKey || e.metaKey) {
      const p = this.localPoint(e);
      this.zoomBy(Math.exp((-e.deltaY * unit) / 240), p.x, p.y);
    } else {
      this.panBy(-e.deltaX * unit, -e.deltaY * unit);
    }
  };

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    this.panning = true;
    setClass(this.root, 'is-panning', true);
    this.root.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.panning) return;
    this.panBy(e.movementX, e.movementY);
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.panning) return;
    this.panning = false;
    setClass(this.root, 'is-panning', false);
    if (this.root.hasPointerCapture(e.pointerId)) this.root.releasePointerCapture(e.pointerId);
  };

  private sizeCanvas(): boolean {
    const doc = this.store.doc;
    const w = evenSize(doc.canvas.width);
    const h = evenSize(doc.canvas.height);
    const pw = evenSize(w * this.q);
    const ph = evenSize(h * this.q);
    if (w === this.cw && h === this.ch && this.canvas.width === pw && this.canvas.height === ph) return false;
    this.cw = w;
    this.ch = h;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.board.style.width = `${w}px`;
    this.board.style.height = `${h}px`;
    this.surface = null;
    this.pool.clear();
    this.lastTransform = '';
    this.layout();
    return true;
  }

  request(): void {
    this.dirty = true;
    if (this.raf || this.broken) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.rendering || this.broken) return;
    this.rendering = true;
    try {
      while (this.dirty && !this.broken) {
        this.dirty = false;
        await this.draw();
      }
    } finally {
      this.rendering = false;
    }
  }

  private ensureSurface(): Surface | null {
    if (this.surface) return this.surface;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return null;
    this.surface = new Surface(this.canvas, ctx, this.pool);
    return this.surface;
  }

  measure(): RenderSurface | null {
    return this.ensureSurface();
  }

  private async draw(): Promise<void> {
    this.sizeCanvas();
    const surface = this.ensureSurface();
    if (!surface) {
      this.fail('The preview could not start a drawing surface on this machine.');
      return;
    }
    try {
      this.pool.begin();
      renderFrame(this.store.doc, this.store.scene, this.transport.renderTime(), surface, this.media);
    } catch (err) {
      this.fail(err instanceof Error && err.message ? `The preview could not draw this frame: ${err.message}` : 'The preview could not draw this frame.');
      return;
    }
    for (const fn of this.renderFns) fn();
  }

  private fail(message: string): void {
    this.broken = true;
    setText(this.errText, message);
    setHidden(this.errBox, false);
  }

  private retry(): void {
    this.broken = false;
    this.surface = null;
    this.pool.clear();
    setHidden(this.errBox, true);
    this.request();
  }

  async renderNow(): Promise<void> {
    while (this.rendering) await new Promise<void>((r) => requestAnimationFrame(() => r()));
    this.rendering = true;
    try {
      this.dirty = false;
      await this.draw();
    } finally {
      this.rendering = false;
    }
  }

  async snapshot(): Promise<Blob | null> {
    const t = this.transport.renderTime();
    const scene = this.store.scene;
    const waits: Array<Promise<unknown>> = [];
    for (const track of scene.tracks) {
      if (track.hidden) continue;
      for (const e of track.elements) {
        if (e.hidden || !shownAt(track, e, t)) continue;
        if (e.kind === 'video') waits.push(this.media.frameAsync(e.media.$media, sourceTickOf(e, t)));
        else if (e.kind === 'image') waits.push(this.media.imageAsync(e.media.$media));
      }
    }
    await Promise.all(waits);
    const keep = this.q;
    this.q = 1;
    try {
      await this.renderNow();
      if (this.broken) return null;
      return await new Promise<Blob | null>((resolve) => this.canvas.toBlob((b) => resolve(b), 'image/png'));
    } finally {
      this.q = keep;
      if (keep !== 1) this.request();
    }
  }

  get quality(): PreviewQuality {
    return this.q;
  }

  setQuality(q: PreviewQuality): void {
    if (q === this.q) return;
    this.q = q;
    try {
      localStorage.setItem(QUALITY_KEY, String(q));
    } catch {
      void 0;
    }
    this.request();
    this.emitView();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const off of this.offs) off();
    this.offs = [];
    this.viewFns.clear();
    this.renderFns.clear();
    this.root.remove();
  }
}
