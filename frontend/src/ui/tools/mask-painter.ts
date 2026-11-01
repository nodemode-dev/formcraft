import { el, q, setAttr, setClass, setHidden, setStyleVar } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import '../../styles/tools-region.css';

export type PaintTool = 'brush' | 'eraser';
export type EditColour = 'white' | 'black';

interface Stroke {
  kind: 'stroke';
  tool: PaintTool;
  size: number;
  pts: number[];
}

interface Whole {
  kind: 'clear' | 'invert';
}

type Op = Stroke | Whole;

export interface PainterState {
  loaded: boolean;
  tool: PaintTool;
  size: number;
  overlay: boolean;
  canUndo: boolean;
  canRedo: boolean;
  filled: boolean;
  busy: boolean;
}

export interface MaskExport {
  blob: Blob;
  edited: number;
  width: number;
  height: number;
}

export const BRUSH_MIN = 4;
export const BRUSH_MAX = 240;
export const BRUSH_DEFAULT = 40;

const WORK_MAX = 2048;
const MINI_MAX = 128;
const FIT_MAX_SCALE = 3;
const PIXEL_LIMIT = 100_000_000;
const MIN_STEP = 0.4;
const FILLED_ALPHA = 24;

function sized(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function drawStroke(ctx: CanvasRenderingContext2D, op: Stroke, k: number, drawn: number, minWidth: number): void {
  const pts = op.pts;
  const n = pts.length / 2;
  if (n === 0) return;
  const width = Math.max(minWidth, op.size * k);
  ctx.globalCompositeOperation = op.tool === 'eraser' ? 'destination-out' : 'source-over';
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (n === 1) {
    if (drawn >= 0) return;
    ctx.beginPath();
    ctx.arc(pts[0] * k, pts[1] * k, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const s = Math.max(0, drawn);
  if (s >= n - 1) return;
  ctx.beginPath();
  ctx.moveTo(pts[s * 2] * k, pts[s * 2 + 1] * k);
  for (let i = s + 1; i < n; i++) ctx.lineTo(pts[i * 2] * k, pts[i * 2 + 1] * k);
  ctx.stroke();
}

export class MaskPainter {
  readonly el: HTMLElement;

  private readonly fitBox: HTMLElement;
  private readonly image: HTMLImageElement;
  private readonly compare: HTMLImageElement;
  private readonly work: HTMLCanvasElement;
  private readonly ring: HTMLElement;
  private readonly busyBox: HTMLElement;
  private readonly busyLabel: HTMLElement;
  private readonly ro: ResizeObserver;
  private readonly wctx: CanvasRenderingContext2D;
  private readonly onChange: (state: PainterState) => void;
  private readonly mini: HTMLCanvasElement;
  private readonly mctx: CanvasRenderingContext2D;
  private scratch: HTMLCanvasElement | null = null;
  private ops: Op[] = [];
  private undone: Op[] = [];
  private live: Stroke | null = null;
  private liveFrom = -1;
  private pointer = -1;
  private natW = 0;
  private natH = 0;
  private k = 1;
  private km = 1;
  private tint = '#ef4444';
  private tool: PaintTool = 'brush';
  private size = BRUSH_DEFAULT;
  private overlay = true;
  private busy = false;
  private filledNow = false;
  private ringFrame = 0;
  private ringAt: { x: number; y: number } | null = null;
  private fitFrame = 0;
  private serial = 0;

  constructor(stage: HTMLElement, onChange: (state: PainterState) => void) {
    this.onChange = onChange;
    const root = el(
      `<div class="fc-mr-fit"><div class="fc-mr-box" hidden>` +
        `<img class="fc-mr-img" alt="" draggable="false">` +
        `<img class="fc-mr-cmp" alt="" draggable="false" hidden>` +
        `<canvas class="fc-mr-mask"></canvas>` +
        `<span class="fc-mr-ring" hidden></span>` +
        `<span class="fc-mr-busy" hidden>${icon('loading', 22)}<span class="fc-mr-busy-text"></span></span>` +
        `</div></div>`,
    );
    stage.appendChild(root);
    this.fitBox = root;
    this.el = q(root, '.fc-mr-box');
    this.image = q(root, '.fc-mr-img');
    this.compare = q(root, '.fc-mr-cmp');
    this.work = q(root, '.fc-mr-mask');
    this.ring = q(root, '.fc-mr-ring');
    this.busyBox = q(root, '.fc-mr-busy');
    this.busyLabel = q(root, '.fc-mr-busy-text');
    const ctx = this.work.getContext('2d');
    this.mini = sized(MINI_MAX, MINI_MAX);
    const mctx = this.mini.getContext('2d', { willReadFrequently: true });
    if (!ctx || !mctx) throw new Error('canvas is not available');
    this.wctx = ctx;
    this.mctx = mctx;
    setAttr(this.work, 'aria-label', t('Mask'));
    setAttr(this.el, 'role', 'img');
    setAttr(this.el, 'aria-label', t('Image to paint on'));

    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMove(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', (e) => this.onUp(e));
    this.el.addEventListener('pointerenter', (e) => this.moveRing(e));
    this.el.addEventListener('pointerleave', () => this.hideRing());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());

    this.ro = new ResizeObserver(() => this.scheduleFit());
    this.ro.observe(this.fitBox);
  }

  get loaded(): boolean {
    return this.natW > 0;
  }

  get width(): number {
    return this.natW;
  }

  get height(): number {
    return this.natH;
  }

  state(): PainterState {
    return {
      loaded: this.loaded,
      tool: this.tool,
      size: this.size,
      overlay: this.overlay,
      canUndo: this.ops.length > 0 && !this.busy,
      canRedo: this.undone.length > 0 && !this.busy,
      filled: this.filledNow,
      busy: this.busy,
    };
  }

  async load(src: string, compareSrc: string | null = null): Promise<{ width: number; height: number }> {
    const mine = ++this.serial;
    const probe = await this.decode(src);
    if (mine !== this.serial) return { width: this.natW, height: this.natH };
    if (probe.naturalWidth * probe.naturalHeight > PIXEL_LIMIT) throw new Error(t('This image is too large to paint on.'));
    const other = compareSrc ? await this.decode(compareSrc).catch(() => null) : null;
    if (mine !== this.serial) return { width: this.natW, height: this.natH };
    this.natW = probe.naturalWidth;
    this.natH = probe.naturalHeight;
    const scale = Math.min(1, WORK_MAX / Math.max(this.natW, this.natH));
    this.work.width = Math.max(1, Math.round(this.natW * scale));
    this.work.height = Math.max(1, Math.round(this.natH * scale));
    this.k = this.work.width / this.natW;
    const miniScale = Math.min(1, MINI_MAX / Math.max(this.natW, this.natH));
    this.mini.width = Math.max(1, Math.round(this.natW * miniScale));
    this.mini.height = Math.max(1, Math.round(this.natH * miniScale));
    this.km = this.mini.width / this.natW;
    this.scratch = null;
    this.readTint();
    this.ops = [];
    this.undone = [];
    this.live = null;
    this.filledNow = false;
    this.image.src = src;
    if (other) {
      this.compare.src = compareSrc ?? '';
      setHidden(this.compare, true);
    } else {
      this.compare.removeAttribute('src');
      setHidden(this.compare, true);
    }
    setStyleVar(this.el, '--fc-mr-ar', `${this.natW} / ${this.natH}`);
    setHidden(this.el, false);
    this.fit();
    this.emit();
    return { width: this.natW, height: this.natH };
  }

  unload(): void {
    this.serial++;
    this.natW = 0;
    this.natH = 0;
    this.ops = [];
    this.undone = [];
    this.live = null;
    this.filledNow = false;
    this.image.removeAttribute('src');
    this.compare.removeAttribute('src');
    setHidden(this.el, true);
    this.emit();
  }

  setTool(tool: PaintTool): void {
    if (this.tool === tool) return;
    this.tool = tool;
    this.paintRing();
    this.emit();
  }

  setSize(px: number): void {
    const next = Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(px)));
    if (next === this.size) return;
    this.size = next;
    this.paintRing();
    this.emit();
  }

  setOverlay(on: boolean): void {
    if (this.overlay === on) return;
    this.overlay = on;
    setClass(this.el, 'is-bare', !on);
    this.emit();
  }

  setBusy(on: boolean, label = ''): void {
    if (this.busy === on) {
      this.busyLabel.textContent = label;
      return;
    }
    this.busy = on;
    this.busyLabel.textContent = label;
    setClass(this.el, 'is-busy', on);
    setHidden(this.busyBox, !on);
    if (on) this.hideRing();
    this.emit();
  }

  showCompare(on: boolean): void {
    if (!this.compare.getAttribute('src')) return;
    setHidden(this.compare, !on);
    setClass(this.el, 'is-comparing', on);
    if (on) this.hideRing();
  }

  get comparable(): boolean {
    return !!this.compare.getAttribute('src');
  }

  undo(): void {
    if (this.busy) return;
    const op = this.ops.pop();
    if (!op) return;
    this.undone.push(op);
    this.rebuild();
  }

  redo(): void {
    if (this.busy) return;
    const op = this.undone.pop();
    if (!op) return;
    this.ops.push(op);
    this.rebuild();
  }

  clear(): void {
    if (this.busy || !this.loaded || (!this.ops.length && !this.filledNow)) return;
    this.commit({ kind: 'clear' });
  }

  invert(): void {
    if (this.busy || !this.loaded) return;
    this.commit({ kind: 'invert' });
  }

  async exportMask(edit: EditColour): Promise<MaskExport> {
    if (!this.loaded) throw new Error(t('There is no image to mask.'));
    const out = sized(this.natW, this.natH);
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error(t('The mask could not be made.'));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.work, 0, 0, out.width, out.height);
    const data = ctx.getImageData(0, 0, out.width, out.height);
    const d = data.data;
    const editValue = edit === 'white' ? 255 : 0;
    const keepValue = 255 - editValue;
    let edited = 0;
    for (let i = 0; i < d.length; i += 4) {
      const painted = d[i + 3] >= 128;
      const v = painted ? editValue : keepValue;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
      if (painted) edited++;
    }
    ctx.putImageData(data, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(t('The mask could not be made.'));
    return { blob, edited, width: out.width, height: out.height };
  }

  destroy(): void {
    this.ro.disconnect();
    window.cancelAnimationFrame(this.ringFrame);
    window.cancelAnimationFrame(this.fitFrame);
    this.fitBox.remove();
  }

  private readTint(): void {
    const value = getComputedStyle(this.el).getPropertyValue('--fc-mr-tint').trim();
    if (value) this.tint = value;
    this.wctx.fillStyle = this.tint;
    this.wctx.strokeStyle = this.tint;
    this.mctx.fillStyle = this.tint;
    this.mctx.strokeStyle = this.tint;
  }

  private decode(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = () => {
        const done = (): void => resolve(probe);
        if (typeof probe.decode === 'function') probe.decode().catch(() => undefined).then(done);
        else done();
      };
      probe.onerror = () => reject(new Error(t('The image could not be opened.')));
      probe.src = src;
    });
  }

  private emit(): void {
    this.onChange(this.state());
  }

  private scheduleFit(): void {
    if (this.fitFrame) return;
    this.fitFrame = window.requestAnimationFrame(() => {
      this.fitFrame = 0;
      this.fit();
    });
  }

  private fit(): void {
    if (!this.loaded) return;
    const w = this.fitBox.clientWidth;
    const h = this.fitBox.clientHeight;
    if (w <= 0 || h <= 0) return;
    const scale = Math.min(w / this.natW, h / this.natH, FIT_MAX_SCALE);
    const bw = Math.max(1, Math.floor(this.natW * scale));
    const bh = Math.max(1, Math.floor(this.natH * scale));
    setStyleVar(this.el, 'width', `${bw}px`);
    setStyleVar(this.el, 'height', `${bh}px`);
    this.paintRing();
  }

  private point(e: PointerEvent): { x: number; y: number; fx: number; fy: number } {
    const r = this.el.getBoundingClientRect();
    const fx = r.width > 0 ? (e.clientX - r.left) / r.width : 0;
    const fy = r.height > 0 ? (e.clientY - r.top) / r.height : 0;
    return { x: fx * this.natW, y: fy * this.natH, fx, fy };
  }

  private onDown(e: PointerEvent): void {
    if (!this.loaded || this.busy || e.button !== 0 || this.pointer !== -1 || !this.compare.hidden) return;
    e.preventDefault();
    if (!this.overlay) this.setOverlay(true);
    this.el.setPointerCapture(e.pointerId);
    this.pointer = e.pointerId;
    const p = this.point(e);
    const boxW = this.el.clientWidth || 1;
    const size = (this.size * this.natW) / boxW;
    this.live = { kind: 'stroke', tool: this.tool, size, pts: [p.x, p.y] };
    this.liveFrom = -1;
    this.flushLive();
    if (this.tool === 'brush' && !this.filledNow) {
      this.filledNow = true;
      this.emit();
    }
    this.moveRing(e);
  }

  private onMove(e: PointerEvent): void {
    this.moveRing(e);
    if (!this.live || e.pointerId !== this.pointer) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const list = events.length ? events : [e];
    const pts = this.live.pts;
    for (const ev of list) {
      const p = this.point(ev);
      const lx = pts[pts.length - 2];
      const ly = pts[pts.length - 1];
      if (Math.hypot(p.x - lx, p.y - ly) * this.k < MIN_STEP) continue;
      pts.push(p.x, p.y);
    }
    this.flushLive();
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerId !== this.pointer) return;
    this.pointer = -1;
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    const stroke = this.live;
    this.live = null;
    if (!stroke) return;
    this.flushLive(stroke);
    this.ops.push(stroke);
    this.undone = [];
    this.filledNow = this.scanFilled();
    this.emit();
  }

  private flushLive(stroke: Stroke | null = this.live): void {
    if (!stroke) return;
    const last = stroke.pts.length / 2 - 1;
    drawStroke(this.wctx, stroke, this.k, this.liveFrom, 0.5);
    drawStroke(this.mctx, stroke, this.km, this.liveFrom, stroke.tool === 'eraser' ? 1 : 1.5);
    this.liveFrom = last;
  }

  private commit(op: Whole): void {
    this.ops.push(op);
    this.undone = [];
    this.applyWhole(this.wctx, this.work, op);
    this.applyWhole(this.mctx, this.mini, op);
    this.filledNow = this.scanFilled();
    this.emit();
  }

  private applyWhole(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, op: Whole): void {
    ctx.globalCompositeOperation = 'source-over';
    if (op.kind === 'clear') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const tmp = this.copyOf(canvas);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(tmp, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  private copyOf(canvas: HTMLCanvasElement): HTMLCanvasElement {
    if (canvas === this.work) {
      if (!this.scratch || this.scratch.width !== canvas.width || this.scratch.height !== canvas.height) this.scratch = sized(canvas.width, canvas.height);
      const c = this.scratch;
      const cx = c.getContext('2d');
      cx?.clearRect(0, 0, c.width, c.height);
      cx?.drawImage(canvas, 0, 0);
      return c;
    }
    const c = sized(canvas.width, canvas.height);
    c.getContext('2d')?.drawImage(canvas, 0, 0);
    return c;
  }

  private rebuild(): void {
    this.wctx.globalCompositeOperation = 'source-over';
    this.mctx.globalCompositeOperation = 'source-over';
    this.wctx.clearRect(0, 0, this.work.width, this.work.height);
    this.mctx.clearRect(0, 0, this.mini.width, this.mini.height);
    for (const op of this.ops) {
      if (op.kind === 'stroke') {
        drawStroke(this.wctx, op, this.k, -1, 0.5);
        drawStroke(this.mctx, op, this.km, -1, op.tool === 'eraser' ? 1 : 1.5);
      } else {
        this.applyWhole(this.wctx, this.work, op);
        this.applyWhole(this.mctx, this.mini, op);
      }
    }
    this.wctx.globalCompositeOperation = 'source-over';
    this.mctx.globalCompositeOperation = 'source-over';
    this.filledNow = this.scanFilled();
    this.emit();
  }

  private scanFilled(): boolean {
    const w = this.mini.width;
    const h = this.mini.height;
    const data = this.mctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] >= FILLED_ALPHA) return true;
    return false;
  }

  private moveRing(e: PointerEvent): void {
    if (!this.loaded || this.busy || !this.compare.hidden) return;
    const p = this.point(e);
    this.ringAt = { x: p.fx, y: p.fy };
    if (this.ringFrame) return;
    this.ringFrame = window.requestAnimationFrame(() => {
      this.ringFrame = 0;
      this.paintRing();
    });
  }

  private paintRing(): void {
    const at = this.ringAt;
    if (!at) return;
    setStyleVar(this.ring, 'width', `${this.size}px`);
    setStyleVar(this.ring, 'height', `${this.size}px`);
    setStyleVar(this.ring, 'left', `${(at.x * 100).toFixed(3)}%`);
    setStyleVar(this.ring, 'top', `${(at.y * 100).toFixed(3)}%`);
    setClass(this.ring, 'is-eraser', this.tool === 'eraser');
    setHidden(this.ring, false);
  }

  private hideRing(forget = true): void {
    if (forget) this.ringAt = null;
    setHidden(this.ring, true);
  }
}
