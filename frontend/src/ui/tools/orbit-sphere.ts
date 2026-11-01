import { el, q, setAttr, setClass } from '../dom';
import { icon } from '../icons';
import { t } from '../i18n';

export const ROTATIONS: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315];
export const TILTS: readonly number[] = [-30, 0, 30, 60];
export const DEG_PER_PX = 0.8;

const SIZE = 160;
const RADIUS = SIZE * 0.4;
const EYE = 6;
const FULL = 360;
const STEP_DEG = 6;
const GRID_REST = 0.06;
const GRID_DRAG = 0.12;
const LIGHT: V = norm([-0.4, 0.7, 0.6]);

type V = [number, number, number];
type Quad = { pts: V[]; normal: V; tone: 'body' | 'glass' | 'lcd' | 'dot' | 'ring' };

function norm(v: V): V {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

const dot3 = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function nearest(value: number, list: readonly number[]): number {
  let best = list[0];
  let gap = Math.abs(value - best);
  for (const c of list) {
    const g = Math.abs(value - c);
    if (g < gap) {
      best = c;
      gap = g;
    }
  }
  return best;
}

export const wrapRotation = (raw: number): number => ((raw % FULL) + FULL) % FULL;
export const snapRotation = (raw: number): number => nearest(wrapRotation(raw), ROTATIONS);
export const snapTilt = (raw: number, allowed: readonly number[] = TILTS): number => nearest(raw, allowed);
export const displayRotation = (stored: number): number => (stored > 180 ? stored - FULL : stored);
export const storedRotation = (display: number): number => snapRotation(display < 0 ? display + FULL : display);

export function stepRotation(current: number, dir: 1 | -1): number {
  const at = ROTATIONS.indexOf(snapRotation(current));
  return ROTATIONS[(at + dir + ROTATIONS.length) % ROTATIONS.length];
}

export function stepTilt(current: number, dir: 1 | -1, allowed: readonly number[] = TILTS): number {
  const at = allowed.indexOf(snapTilt(current, allowed));
  return allowed[Math.min(allowed.length - 1, Math.max(0, at + dir))];
}

export function cameraPoint(rotation: number, tilt: number): V {
  const r = (rotation * Math.PI) / 180;
  const a = (tilt * Math.PI) / 180;
  return [Math.sin(r) * Math.cos(a), Math.sin(a), Math.cos(r) * Math.cos(a)];
}

function box(a0: number, a1: number, b0: number, b1: number, c0: number, c1: number, tone: Quad['tone'] = 'body'): Quad[] {
  const p = (a: number, b: number, c: number): V => [a, b, c];
  return [
    { pts: [p(a0, b0, c1), p(a1, b0, c1), p(a1, b1, c1), p(a0, b1, c1)], normal: [0, 0, 1], tone },
    { pts: [p(a1, b0, c0), p(a0, b0, c0), p(a0, b1, c0), p(a1, b1, c0)], normal: [0, 0, -1], tone },
    { pts: [p(a1, b0, c1), p(a1, b0, c0), p(a1, b1, c0), p(a1, b1, c1)], normal: [1, 0, 0], tone },
    { pts: [p(a0, b0, c0), p(a0, b0, c1), p(a0, b1, c1), p(a0, b1, c0)], normal: [-1, 0, 0], tone },
    { pts: [p(a0, b1, c1), p(a1, b1, c1), p(a1, b1, c0), p(a0, b1, c0)], normal: [0, 1, 0], tone },
    { pts: [p(a0, b0, c0), p(a1, b0, c0), p(a1, b0, c1), p(a0, b0, c1)], normal: [0, -1, 0], tone },
  ];
}

function lens(radius: number, c0: number, c1: number, sides: number): Quad[] {
  const out: Quad[] = [];
  const ring = (c: number): V[] => Array.from({ length: sides }, (_, i) => [radius * Math.cos((i / sides) * Math.PI * 2), radius * Math.sin((i / sides) * Math.PI * 2), c]);
  const back = ring(c0);
  const front = ring(c1);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const mid = ((i + 0.5) / sides) * Math.PI * 2;
    out.push({ pts: [back[i], back[j], front[j], front[i]], normal: [Math.cos(mid), Math.sin(mid), 0], tone: 'body' });
  }
  out.push({ pts: front.slice(), normal: [0, 0, 1], tone: 'glass' });
  return out;
}

function recordDot(a: number, b: number, c: number, r: number): Quad {
  return { pts: Array.from({ length: 8 }, (_, i): V => [a + r * Math.cos((i / 8) * Math.PI * 2), b + r * Math.sin((i / 8) * Math.PI * 2), c]), normal: [0, 0, 1], tone: 'dot' };
}

function ringFace(radius: number, c: number): Quad {
  return { pts: Array.from({ length: 20 }, (_, i): V => [radius * Math.cos((i / 20) * Math.PI * 2), radius * Math.sin((i / 20) * Math.PI * 2), c]), normal: [0, 0, 1], tone: 'ring' };
}

const MODEL: Quad[] = [
  ...box(-0.2, 0.2, -0.13, 0.13, -0.34, -0.12),
  ...box(0.12, 0.23, -0.17, 0.1, -0.34, -0.12),
  ...box(-0.14, -0.02, 0.13, 0.19, -0.3, -0.18),
  ...lens(0.09, -0.12, 0, 20),
  ringFace(0.062, 0.001),
  recordDot(-0.12, 0.07, -0.119, 0.022),
  ...box(-0.14, 0.08, -0.08, 0.07, -0.341, -0.34, 'lcd'),
];

interface Palette { ink: string; accent: string; danger: string; ground: string }

function palette(host: HTMLElement): Palette {
  const cs = getComputedStyle(host);
  const read = (name: string): string => cs.getPropertyValue(name).trim() || 'currentColor';
  return { ink: read('--text-primary'), accent: read('--accent-color'), danger: read('--danger'), ground: read('--bg-node') };
}

export interface OrbitOptions { onChange(rotation: number, tilt: number): void }

export class OrbitSphere {
  readonly el: HTMLElement;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly onChange: (rotation: number, tilt: number) => void;
  private readonly arrows: Record<'up' | 'down' | 'left' | 'right', HTMLButtonElement>;
  private rotation = 0;
  private tilt = 0;
  private liveRot = 0;
  private liveTilt = 0;
  private allowed: readonly number[] = TILTS;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private pointer = -1;
  private frame = 0;
  private dpr = 0;
  private off = false;

  constructor(opts: OrbitOptions) {
    this.onChange = opts.onChange;
    this.el = el(
      `<div class="fc-orb" role="group" data-en-title="Camera orbit" title="${t('Camera orbit')}">` +
        `<canvas class="fc-orb-canvas" width="${SIZE}" height="${SIZE}" tabindex="0" role="img"></canvas>` +
        `<button class="fc-orb-arrow is-up" type="button" data-dir="up" data-en-title="Tilt up" title="${t('Tilt up')}" aria-label="${t('Tilt up')}">${icon('chevronUp', 14)}</button>` +
        `<button class="fc-orb-arrow is-down" type="button" data-dir="down" data-en-title="Tilt down" title="${t('Tilt down')}" aria-label="${t('Tilt down')}">${icon('chevronDown', 14)}</button>` +
        `<button class="fc-orb-arrow is-left" type="button" data-dir="left" data-en-title="Rotate left" title="${t('Rotate left')}" aria-label="${t('Rotate left')}">${icon('chevronLeft', 14)}</button>` +
        `<button class="fc-orb-arrow is-right" type="button" data-dir="right" data-en-title="Rotate right" title="${t('Rotate right')}" aria-label="${t('Rotate right')}">${icon('chevronRight', 14)}</button></div>`,
    );
    this.canvas = q(this.el, 'canvas');
    this.ctx = this.canvas.getContext('2d');
    this.arrows = {
      up: q(this.el, '[data-dir="up"]'),
      down: q(this.el, '[data-dir="down"]'),
      left: q(this.el, '[data-dir="left"]'),
      right: q(this.el, '[data-dir="right"]'),
    };

    this.canvas.addEventListener('pointerdown', (e) => this.begin(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerup', (e) => this.end(e, true));
    this.canvas.addEventListener('pointercancel', (e) => this.end(e, true));
    this.canvas.addEventListener('lostpointercapture', (e) => this.end(e, true));
    this.canvas.addEventListener('keydown', (e) => this.onKey(e));
    this.el.addEventListener('click', (e) => {
      const dir = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-dir]')?.dataset.dir : undefined;
      if (dir) this.step(dir);
    });

    const watcher = new MutationObserver(() => this.queue());
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    watcher.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    this.paintState();
    this.draw();
  }

  get value(): { rotation: number; tilt: number } {
    return { rotation: this.rotation, tilt: this.tilt };
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  set(rotation: number, tilt: number): void {
    this.rotation = snapRotation(rotation);
    this.tilt = snapTilt(tilt, this.allowed);
    if (!this.dragging) {
      this.liveRot = this.rotation;
      this.liveTilt = this.tilt;
      this.paintState();
      this.queue();
    }
  }

  setTilts(allowed: readonly number[]): void {
    this.allowed = allowed.length ? allowed : TILTS;
    this.tilt = snapTilt(this.tilt, this.allowed);
    if (!this.dragging) this.liveTilt = this.tilt;
    this.paintState();
    this.queue();
  }

  setDisabled(on: boolean): void {
    this.off = on;
    setClass(this.el, 'is-off', on);
    for (const b of Object.values(this.arrows)) b.disabled = on;
    this.canvas.tabIndex = on ? -1 : 0;
  }

  private step(dir: string): void {
    if (this.off) return;
    let rotation = this.rotation;
    let tilt = this.tilt;
    if (dir === 'left') rotation = stepRotation(rotation, -1);
    else if (dir === 'right') rotation = stepRotation(rotation, 1);
    else if (dir === 'up') tilt = stepTilt(tilt, 1, this.allowed);
    else if (dir === 'down') tilt = stepTilt(tilt, -1, this.allowed);
    this.commit(rotation, tilt);
  }

  private commit(rotation: number, tilt: number): void {
    const changed = rotation !== this.rotation || tilt !== this.tilt;
    this.rotation = rotation;
    this.tilt = tilt;
    this.liveRot = rotation;
    this.liveTilt = tilt;
    this.paintState();
    this.queue();
    if (changed) this.onChange(rotation, tilt);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.off || e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, string>)[e.key];
    if (!dir) return;
    e.preventDefault();
    this.step(dir);
  }

  private begin(e: PointerEvent): void {
    if (this.off || this.dragging || e.button !== 0) return;
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      return;
    }
    this.dragging = true;
    this.pointer = e.pointerId;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.liveRot = this.rotation;
    this.liveTilt = this.tilt;
    this.canvas.focus({ preventScroll: true });
    setClass(this.el, 'is-dragging', true);
    this.queue();
  }

  private move(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.pointer) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    const lo = this.allowed[0];
    const hi = this.allowed[this.allowed.length - 1];
    this.liveRot += dx * DEG_PER_PX;
    this.liveTilt = Math.min(hi, Math.max(lo, this.liveTilt - dy * DEG_PER_PX));
    this.queue();
  }

  private end(e: PointerEvent, release: boolean): void {
    if (!this.dragging || e.pointerId !== this.pointer) return;
    this.dragging = false;
    this.pointer = -1;
    if (release && this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    setClass(this.el, 'is-dragging', false);
    this.commit(snapRotation(this.liveRot), snapTilt(this.liveTilt, this.allowed));
  }

  private paintState(): void {
    const lo = this.allowed[0];
    const hi = this.allowed[this.allowed.length - 1];
    setAttr(this.arrows.up, 'aria-disabled', this.tilt >= hi ? 'true' : null);
    setAttr(this.arrows.down, 'aria-disabled', this.tilt <= lo ? 'true' : null);
    setClass(this.arrows.up, 'is-limit', this.tilt >= hi);
    setClass(this.arrows.down, 'is-limit', this.tilt <= lo);
    setAttr(this.canvas, 'aria-label', t('Camera orbit: rotation {r} degrees, tilt {t} degrees').replace('{r}', String(displayRotation(this.rotation))).replace('{t}', String(this.tilt)));
  }

  private queue(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private fit(): void {
    const dpr = window.devicePixelRatio || 1;
    if (dpr === this.dpr) return;
    this.dpr = dpr;
    this.canvas.width = Math.round(SIZE * dpr);
    this.canvas.height = Math.round(SIZE * dpr);
  }

  private project(p: V): [number, number, number] {
    const s = EYE / (EYE - p[2]);
    return [SIZE / 2 + p[0] * RADIUS * s, SIZE / 2 - p[1] * RADIUS * s, p[2]];
  }

  private grid(ctx: CanvasRenderingContext2D, rot: number, front: boolean, ink: string, alpha: number): void {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.globalAlpha = front ? alpha : alpha * 0.55;
    ctx.beginPath();
    const line = (pts: V[]): void => {
      let open = false;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const n = pts[i + 1] ?? pts[i];
        const visible = (p[2] + n[2]) / 2 >= 0 === front;
        if (!visible) {
          open = false;
          continue;
        }
        const [x, y] = this.project(p);
        if (!open) {
          ctx.moveTo(x, y);
          open = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
    };
    for (let k = 0; k < 12; k++) {
      const lon = ((rot + k * 30) * Math.PI) / 180;
      const pts: V[] = [];
      for (let d = -90; d <= 90; d += STEP_DEG) {
        const phi = (d * Math.PI) / 180;
        pts.push([Math.sin(lon) * Math.cos(phi), Math.sin(phi), Math.cos(lon) * Math.cos(phi)]);
      }
      line(pts);
    }
    for (const d of [-60, -30, 0, 30, 60]) {
      const phi = (d * Math.PI) / 180;
      const pts: V[] = [];
      for (let g = 0; g <= FULL; g += STEP_DEG) {
        const lon = (g * Math.PI) / 180;
        pts.push([Math.sin(lon) * Math.cos(phi), Math.sin(phi), Math.cos(lon) * Math.cos(phi)]);
      }
      line(pts);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private camera(ctx: CanvasRenderingContext2D, pos: V, pal: Palette): void {
    const fwd = norm([-pos[0], -pos[1], -pos[2]]);
    let right = cross(fwd, [0, 1, 0]);
    if (Math.hypot(right[0], right[1], right[2]) < 1e-4) right = cross(fwd, [0, 0, 1]);
    right = norm(right);
    const up = cross(right, fwd);
    const world = (v: V): V => [pos[0] + v[0] * right[0] + v[1] * up[0] + v[2] * fwd[0], pos[1] + v[0] * right[1] + v[1] * up[1] + v[2] * fwd[1], pos[2] + v[0] * right[2] + v[1] * up[2] + v[2] * fwd[2]];
    const turn = (n: V): V => [n[0] * right[0] + n[1] * up[0] + n[2] * fwd[0], n[0] * right[1] + n[1] * up[1] + n[2] * fwd[1], n[0] * right[2] + n[1] * up[2] + n[2] * fwd[2]];
    const faces: Array<{ q: Quad; pts: V[]; normal: V; depth: number }> = [];
    for (const f of MODEL) {
      const pts = f.pts.map(world);
      const normal = turn(f.normal);
      const mid: V = [0, 0, 0];
      for (const p of pts) {
        mid[0] += p[0] / pts.length;
        mid[1] += p[1] / pts.length;
        mid[2] += p[2] / pts.length;
      }
      if (dot3(normal, [-mid[0], -mid[1], EYE - mid[2]]) <= 0) continue;
      faces.push({ q: f, pts, normal, depth: mid[2] });
    }
    faces.sort((a, b) => a.depth - b.depth);
    ctx.lineJoin = 'round';
    for (const f of faces) {
      ctx.beginPath();
      f.pts.forEach((p, i) => {
        const [x, y] = this.project(p);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      const lit = Math.max(0, dot3(f.normal, LIGHT));
      switch (f.q.tone) {
        case 'lcd':
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = pal.ground;
          break;
        case 'glass':
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = pal.accent;
          break;
        case 'dot':
          ctx.globalAlpha = 1;
          ctx.fillStyle = pal.danger;
          break;
        case 'ring':
          break;
        default:
          ctx.globalAlpha = 0.22 + 0.5 * lit;
          ctx.fillStyle = pal.ink;
          break;
      }
      if (f.q.tone !== 'ring') ctx.fill();
      ctx.globalAlpha = f.q.tone === 'dot' ? 0.3 : 0.85;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = f.q.tone === 'ring' ? 0.9 : 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private beam(ctx: CanvasRenderingContext2D, pos: V, pal: Palette): void {
    const [x, y] = this.project(pos);
    const [cx, cy] = this.project([0, 0, 0]);
    ctx.save();
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.9;
    ctx.shadowColor = pal.accent;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.restore();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.fit();
    const pal = palette(this.el);
    const rot = this.dragging ? this.liveRot : this.rotation;
    const tilt = this.dragging ? this.liveTilt : this.tilt;
    const pos = cameraPoint(rot, tilt);
    const alpha = this.dragging ? GRID_DRAG : GRID_REST;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    const limb = (RADIUS * EYE) / Math.sqrt(EYE * EYE - 1);
    this.grid(ctx, rot, false, pal.ink, alpha);
    if (pos[2] < 0) {
      this.beam(ctx, pos, pal);
      this.camera(ctx, pos, pal);
    }
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = pal.ground;
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, limb, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = this.dragging ? 0.4 : 0.22;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    this.grid(ctx, rot, true, pal.ink, alpha);
    if (pos[2] >= 0) {
      this.beam(ctx, pos, pal);
      this.camera(ctx, pos, pal);
    }
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SIZE / 2 - 4, SIZE / 2);
    ctx.lineTo(SIZE / 2 + 4, SIZE / 2);
    ctx.moveTo(SIZE / 2, SIZE / 2 - 4);
    ctx.lineTo(SIZE / 2, SIZE / 2 + 4);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
