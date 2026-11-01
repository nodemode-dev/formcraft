import { Emitter } from '../../../engine/emitter';
import { ApiError, deleteMedia, getMedia, importMediaFiles } from '../../../io/api';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import type { Shot } from './model';
import type { Pictures } from './pictures';
import type { Store } from './store';

export const SKETCH_W = 1280;
export const SKETCH_H = 720;
export const UNDO_LIMIT = 20;
export const SIZE_MIN = 1;
export const SIZE_MAX = 32;
export const SIZE_DEFAULT = 4;
export const COLOUR_DEFAULT = '#1a1a1a';
export const ERASER_TIMES = 3;

const PERSIST_IDLE_MS = 1200;
const RETRY_MS = 5000;
const PREFS_KEY = 'formcraft.storyboard.sketch';

export type Tool = 'pencil' | 'eraser';

interface Pt { x: number; y: number }
interface Stroke { id: number; from: Pt; prev: Pt; moved: boolean; width: number; colour: string }
interface Pending { blob: Blob; shotId: string }

export interface SketchSettings { tool: Tool; colour: string; size: number }

export function readSettings(): SketchSettings {
  const base: SketchSettings = { tool: 'pencil', colour: COLOUR_DEFAULT, size: SIZE_DEFAULT };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<SketchSettings> | null;
    if (raw && (raw.tool === 'pencil' || raw.tool === 'eraser')) base.tool = raw.tool;
    if (raw && typeof raw.colour === 'string' && /^#[0-9a-f]{6}$/i.test(raw.colour)) base.colour = raw.colour;
    if (raw && typeof raw.size === 'number' && Number.isFinite(raw.size)) base.size = Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(raw.size)));
  } catch {
    return base;
  }
  return base;
}

function writeSettings(s: SketchSettings): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(s));
  } catch {
    return;
  }
}

async function contentId(blob: Blob): Promise<string | null> {
  try {
    if (!crypto.subtle) return null;
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  } catch {
    return null;
  }
}

async function exists(id: string): Promise<boolean> {
  try {
    await getMedia(id);
    return true;
  } catch (err) {
    return !(err instanceof ApiError && err.status === 404);
  }
}

export class SketchPad {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly emitter = new Emitter<{ change: [] }>();
  private readonly undoStack: ImageData[] = [];
  private readonly owned = new Set<string>();
  private settings: SketchSettings = readSettings();
  private stroke: Stroke | null = null;
  private shot: string | null = null;
  private ready = false;
  private encoding: Promise<void> = Promise.resolve();
  private pending: Pending | null = null;
  private timer = 0;
  private running: Promise<boolean> | null = null;
  private failedOnce = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly store: Store,
    private readonly pictures: Pictures,
    private readonly settle: () => Promise<void>,
  ) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas is not available');
    this.ctx = ctx;
    canvas.width = SKETCH_W;
    canvas.height = SKETCH_H;
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    this.blank();
  }

  get active(): boolean {
    return this.shot !== null;
  }

  get shotId(): string | null {
    return this.shot;
  }

  get drawing(): boolean {
    return this.shot !== null && this.ready;
  }

  get tool(): Tool {
    return this.settings.tool;
  }

  get colour(): string {
    return this.settings.colour;
  }

  get size(): number {
    return this.settings.size;
  }

  get undoable(): number {
    return this.undoStack.length;
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  configure(patch: Partial<SketchSettings>): void {
    this.settings = { ...this.settings, ...patch };
    writeSettings(this.settings);
    this.cursor();
    this.emitter.emit('change');
  }

  async begin(shot: Shot): Promise<boolean> {
    this.shot = shot.id;
    this.ready = false;
    this.owned.clear();
    this.undoStack.length = 0;
    this.failedOnce = false;
    this.blank();
    this.cursor();
    const src = this.pictures.full(shot);
    if (src) {
      try {
        const img = new Image();
        img.src = src;
        await img.decode();
        if (this.shot !== shot.id) return false;
        const k = Math.min(SKETCH_W / img.naturalWidth, SKETCH_H / img.naturalHeight);
        const w = img.naturalWidth * k;
        const h = img.naturalHeight * k;
        this.ctx.drawImage(img, (SKETCH_W - w) / 2, (SKETCH_H - h) / 2, w, h);
      } catch {
        if (this.shot === shot.id) this.shot = null;
        toast(t('The picture could not be loaded to draw on.'), 'error', { key: 'sb-sketch-load' });
        this.emitter.emit('change');
        return false;
      }
    }
    this.ready = true;
    this.emitter.emit('change');
    return true;
  }

  async end(): Promise<void> {
    if (!this.shot) return;
    this.stroke = null;
    await this.encoding;
    if (!this.shot) return;
    this.shot = null;
    this.ready = false;
    this.undoStack.length = 0;
    this.emitter.emit('change');
    await this.flush();
  }

  undo(): void {
    const snap = this.undoStack.pop();
    if (!snap || !this.shot) return;
    this.ctx.putImageData(snap, 0, 0);
    this.emitter.emit('change');
    this.commit();
  }

  clear(): void {
    if (!this.shot || !this.ready) return;
    this.remember();
    this.blank();
    this.emitter.emit('change');
    this.commit();
  }

  async flush(): Promise<void> {
    window.clearTimeout(this.timer);
    await this.encoding;
    for (let round = 0; round < 10; round++) {
      if (this.running) {
        await this.running;
        continue;
      }
      if (!this.pending) return;
      this.running = this.persist();
      const ok = await this.running;
      this.running = null;
      if (!ok) return;
    }
  }

  private queued(): Pending | null {
    return this.pending;
  }

  private blank(): void {
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, SKETCH_W, SKETCH_H);
  }

  private cursor(): void {
    const next = this.settings.tool === 'eraser' ? 'cell' : 'crosshair';
    if (this.canvas.style.cursor !== next) this.canvas.style.cursor = next;
  }

  private remember(): void {
    this.undoStack.push(this.ctx.getImageData(0, 0, SKETCH_W, SKETCH_H));
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
  }

  private point(e: PointerEvent): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * SKETCH_W) / r.width, y: ((e.clientY - r.top) * SKETCH_H) / r.height };
  }

  private style(width: number, colour: string): void {
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.lineWidth = width;
    this.ctx.strokeStyle = colour;
    this.ctx.fillStyle = colour;
  }

  private readonly down = (e: PointerEvent): void => {
    if (!this.shot || !this.ready || this.stroke || e.button !== 0) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.remember();
    const eraser = this.settings.tool === 'eraser';
    const width = this.settings.size * (eraser ? ERASER_TIMES : 1);
    const colour = eraser ? '#ffffff' : this.settings.colour;
    const p = this.point(e);
    this.stroke = { id: e.pointerId, from: p, prev: p, moved: false, width, colour };
    this.style(width, colour);
    this.ctx.beginPath();
    this.ctx.arc(p.x, p.y, width / 2, 0, Math.PI * 2);
    this.ctx.fill();
    this.emitter.emit('change');
  };

  private readonly move = (e: PointerEvent): void => {
    const s = this.stroke;
    if (!s || e.pointerId !== s.id) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    this.style(s.width, s.colour);
    for (const ev of events.length ? events : [e]) {
      const p = this.point(ev);
      const mid = { x: (s.prev.x + p.x) / 2, y: (s.prev.y + p.y) / 2 };
      this.ctx.beginPath();
      this.ctx.moveTo(s.from.x, s.from.y);
      this.ctx.quadraticCurveTo(s.prev.x, s.prev.y, mid.x, mid.y);
      this.ctx.stroke();
      s.from = mid;
      s.prev = p;
      s.moved = true;
    }
  };

  private readonly up = (e: PointerEvent): void => {
    const s = this.stroke;
    if (!s || e.pointerId !== s.id) return;
    this.stroke = null;
    if (s.moved) {
      this.style(s.width, s.colour);
      this.ctx.beginPath();
      this.ctx.moveTo(s.from.x, s.from.y);
      this.ctx.lineTo(s.prev.x, s.prev.y);
      this.ctx.stroke();
    }
    if (this.canvas.hasPointerCapture(s.id)) this.canvas.releasePointerCapture(s.id);
    this.emitter.emit('change');
    this.commit();
  };

  private commit(): void {
    const shotId = this.shot;
    if (!shotId) return;
    const encoded = new Promise<Blob | null>((resolve) => this.canvas.toBlob(resolve, 'image/png'));
    this.encoding = Promise.all([this.encoding, encoded]).then(([, blob]) => {
      if (!blob) return;
      this.pictures.hold(shotId, blob);
      this.pending = { blob, shotId };
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => void this.flush(), PERSIST_IDLE_MS);
    });
  }

  private async persist(): Promise<boolean> {
    const job = this.pending;
    if (!job) return true;
    this.pending = null;
    try {
      const predicted = await contentId(job.blob);
      const known = predicted ? await exists(predicted) : true;
      const number = this.store.shots.findIndex((s) => s.id === job.shotId) + 1;
      const file = new File([job.blob], `sketch-shot-${number || 1}.png`, { type: 'image/png' });
      const res = await importMediaFiles([file]);
      const item = res.items[0];
      if (!item) throw new Error('empty import');
      const shot = this.store.shots.find((s) => s.id === job.shotId);
      if (!shot) {
        this.pictures.release(job.shotId);
        return true;
      }
      const before = shot.image;
      const mine = !!predicted && !known && item.id === predicted;
      if (mine) this.owned.add(item.id);
      this.store.setImage(job.shotId, item.id);
      const newer = this.queued();
      if (!newer || newer.shotId !== job.shotId) this.pictures.release(job.shotId);
      this.failedOnce = false;
      if (before && before !== item.id && this.owned.has(before)) {
        await this.settle();
        if (!this.store.shots.some((s) => s.image === before)) {
          this.owned.delete(before);
          await deleteMedia(before).catch(() => undefined);
        }
      }
      return true;
    } catch (err) {
      if (!this.pending) this.pending = job;
      if (!this.failedOnce) {
        this.failedOnce = true;
        toast(err instanceof ApiError ? err.message : t('The sketch could not be saved to the library.'), 'error', { key: 'sb-sketch-save' });
      }
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => void this.flush(), RETRY_MS);
      return false;
    }
  }
}
