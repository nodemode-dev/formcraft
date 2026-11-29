import type { BoardNode, Viewport } from '../../../engine/board/types';
import { GRID_STEP } from '../../../engine/board/types';
import { arrowEnds } from './arrange';
import { Tree, localMat, type Pt, type Rect, rectsIntersect } from './geom';
import { HANDLE_PX, RESIZE_HANDLES, boxCorners, handleAt, type TransformBox } from './handles';
import type { MediaCache } from './media';
import type { Guide } from './snap';
import { TEXT_FAMILY, TEXT_LEADING, TEXT_BASE_W, TEXT_PAD, fontSizeFor, wrapLines } from './text';

export const DOT_RADIUS = 1.2;
export const MIN_DOT_PX = 16;

export interface DrawState {
  tree: Tree;
  vp: Viewport;
  selection: ReadonlySet<string>;
  hover: string | null;
  box: TransformBox | null;
  guides: readonly Guide[];
  marquee: Rect | null;
  lasso: readonly Pt[] | null;
  editing: string | null;
  videos: ReadonlyMap<string, HTMLVideoElement>;
  plain?: boolean;
}

interface Palette {
  bg: string;
  dot: string;
  accent: string;
  accentWash: string;
  text: string;
  muted: string;
  card: string;
  line: string;
  guide: string;
  onAccent: string;
}

const wrapCache = new Map<string, string[]>();

function wrapped(text: string, fs: number, width: number): string[] {
  const key = `${fs.toFixed(2)}|${width.toFixed(1)}|${text}`;
  const hit = wrapCache.get(key);
  if (hit) return hit;
  const out = wrapLines(text, fs, width);
  if (wrapCache.size > 600) wrapCache.clear();
  wrapCache.set(key, out);
  return out;
}

export function dotStep(zoom: number): number {
  let step = GRID_STEP;
  while (step * zoom < MIN_DOT_PX) step *= 2;
  return step;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private pal: Palette;
  private w = 0;
  private h = 0;
  private dpr = 1;
  lastDots = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly media: MediaCache) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2d canvas unavailable');
    this.ctx = ctx;
    this.pal = this.readPalette();
  }

  get width(): number {
    return this.w;
  }

  get height(): number {
    return this.h;
  }

  readPalette(): Palette {
    const cs = getComputedStyle(document.body);
    const v = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback;
    this.pal = {
      bg: v('--canvas-bg', '#1c1b1d'),
      dot: v('--grid-color', '#5e5e60'),
      accent: v('--accent-color', '#7a64f2'),
      accentWash: v('--accent-color-dim', '#7a64f233'),
      text: v('--text-primary', '#f7f7f7'),
      muted: v('--text-muted', '#717072'),
      card: v('--bg-node', '#191919'),
      line: v('--border-light', '#34333a'),
      guide: v('--fc-board-guide', '#f43f5e'),
      onAccent: v('--text-on-accent', '#ffffff'),
    };
    return this.pal;
  }

  resize(w: number, h: number, scale?: number): void {
    const dpr = scale ?? Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
  }

  draw(s: DrawState): void {
    const { ctx, dpr, pal } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    if (!s.plain) this.dots(s.vp);
    const z = s.vp.zoom;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * s.vp.x, dpr * s.vp.y);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = z < 1 ? 'high' : 'medium';
    const view: Rect = { x: -s.vp.x / z, y: -s.vp.y / z, w: this.w / z, h: this.h / z };
    for (const n of s.tree.top) {
      if (!rectsIntersect(s.tree.bounds(n), view)) continue;
      this.node(n, s, z);
    }
    this.arrows(s, z);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!s.plain) this.locks(s);
    this.overlay(s);
  }

  private arrows(s: DrawState, z: number): void {
    const { ctx, pal } = this;
    for (const n of s.tree.nodes) {
      if (n.kind !== 'arrow') continue;
      const e = arrowEnds(s.tree, n);
      if (!e) continue;
      const on = s.selection.has(n.id);
      const colour = on ? pal.accent : pal.muted;
      const head = Math.min(12 / z, Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) / 2);
      const ang = Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineWidth = (on ? 2.5 : 2) / z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.a.x, e.a.y);
      ctx.lineTo(e.b.x - Math.cos(ang) * head * 0.8, e.b.y - Math.sin(ang) * head * 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(e.b.x, e.b.y);
      ctx.lineTo(e.b.x - Math.cos(ang - 0.45) * head, e.b.y - Math.sin(ang - 0.45) * head);
      ctx.lineTo(e.b.x - Math.cos(ang + 0.45) * head, e.b.y - Math.sin(ang + 0.45) * head);
      ctx.closePath();
      ctx.fill();
    }
  }

  private locks(s: DrawState): void {
    const { ctx, pal } = this;
    for (const n of s.tree.top) {
      if (!n.locked) continue;
      const b = s.tree.bounds(n);
      if (Math.min(b.w, b.h) * s.vp.zoom < 32) continue;
      const p = this.toScreen({ x: b.x + b.w, y: b.y }, s.vp);
      const x = p.x - 20;
      const y = p.y + 6;
      ctx.fillStyle = pal.card;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x + 7, y + 7, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = pal.text;
      ctx.fillStyle = pal.text;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x + 7, y + 5, 2.6, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(x + 3.5, y + 5.5, 7, 5.5);
    }
  }

  private dots(vp: Viewport): void {
    const { ctx, pal } = this;
    const step = dotStep(vp.zoom);
    const gap = step * vp.zoom;
    const x0 = Math.ceil(-vp.x / gap) * gap + vp.x;
    const y0 = Math.ceil(-vp.y / gap) * gap + vp.y;
    const cols = Math.ceil((this.w - x0) / gap) + 1;
    const rows = Math.ceil((this.h - y0) / gap) + 1;
    this.lastDots = Math.max(0, cols) * Math.max(0, rows);
    ctx.fillStyle = pal.dot;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    const round = this.lastDots <= 6000;
    for (let i = 0; i < cols; i++) {
      const x = x0 + i * gap;
      for (let j = 0; j < rows; j++) {
        const y = y0 + j * gap;
        if (round) {
          ctx.moveTo(x + DOT_RADIUS, y);
          ctx.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
        } else {
          ctx.rect(x - DOT_RADIUS, y - DOT_RADIUS, DOT_RADIUS * 2, DOT_RADIUS * 2);
        }
      }
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private node(n: BoardNode, s: DrawState, z: number): void {
    const { ctx } = this;
    ctx.save();
    const m = localMat(n);
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    if (n.kind === 'group') {
      for (const c of s.tree.children(n.id)) this.node(c, s, z);
    } else if (n.kind === 'text') {
      this.text(n, s, z);
    } else {
      this.media_(n, s, z);
    }
    ctx.restore();
  }

  private media_(n: BoardNode, s: DrawState, z: number): void {
    const { ctx, pal } = this;
    const id = n.asset?.$media;
    const video = n.kind === 'video';
    const playing = s.videos.get(n.id);
    const sprite = id ? this.media.get(id, video, Math.max(n.width, n.height) * z * this.dpr) : 'failed';
    if (playing && playing.readyState >= 2) {
      ctx.drawImage(playing, 0, 0, n.width, n.height);
    } else if (sprite && sprite !== 'failed') {
      ctx.drawImage(sprite.img, 0, 0, n.width, n.height);
    } else {
      ctx.fillStyle = pal.card;
      ctx.fillRect(0, 0, n.width, n.height);
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1 / z;
      ctx.strokeRect(0, 0, n.width, n.height);
      if (sprite === 'failed') {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(n.width, n.height);
        ctx.moveTo(n.width, 0);
        ctx.lineTo(0, n.height);
        ctx.strokeStyle = pal.muted;
        ctx.stroke();
      }
    }
    if (video && !playing && Math.min(n.width, n.height) * z >= 48) {
      const r = 16 / z;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.arc(n.width / 2, n.height / 2, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(n.width / 2 - r * 0.28, n.height / 2 - r * 0.45);
      ctx.lineTo(n.width / 2 + r * 0.5, n.height / 2);
      ctx.lineTo(n.width / 2 - r * 0.28, n.height / 2 + r * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  }

  private text(n: BoardNode, s: DrawState, z: number): void {
    const { ctx, pal } = this;
    ctx.fillStyle = pal.card;
    ctx.fillRect(0, 0, n.width, n.height);
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1 / z;
    ctx.strokeRect(0, 0, n.width, n.height);
    if (s.editing === n.id) return;
    const fs = fontSizeFor(n.width);
    const pad = TEXT_PAD * (n.width / TEXT_BASE_W);
    ctx.font = `${fs}px ${TEXT_FAMILY}`;
    ctx.fillStyle = pal.text;
    ctx.textBaseline = 'top';
    const lines = wrapped(n.text, fs, Math.max(1, n.width - pad * 2));
    for (let i = 0; i < lines.length; i++) {
      const y = pad + i * fs * TEXT_LEADING + (fs * TEXT_LEADING - fs) / 2;
      if (y > n.height) break;
      ctx.fillText(lines[i], pad, y);
    }
  }

  private toScreen(p: Pt, vp: Viewport): Pt {
    return { x: p.x * vp.zoom + vp.x, y: p.y * vp.zoom + vp.y };
  }

  private overlay(s: DrawState): void {
    const { ctx, pal } = this;
    const vp = s.vp;
    ctx.lineJoin = 'round';
    const outline = (pts: readonly Pt[], colour: string, width: number, dash: number[] = []): void => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const q = this.toScreen(p, vp);
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (s.hover && !s.selection.has(s.hover)) {
      const n = s.tree.byId.get(s.hover);
      if (n) outline(s.tree.corners(n), pal.accent, 1);
    }
    for (const id of s.selection) {
      const n = s.tree.byId.get(id);
      if (!n) continue;
      outline(s.tree.corners(n), pal.accent, 1.5, n.kind === 'group' ? [5, 3] : []);
    }
    if (s.box && s.editing === null) {
      outline(boxCorners(s.box), pal.accent, 1);
      const rot = this.toScreen(handleAt(s.box, 'rot', vp.zoom), vp);
      const top = this.toScreen(handleAt(s.box, 'n', vp.zoom), vp);
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(rot.x, rot.y);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = pal.onAccent;
      ctx.beginPath();
      ctx.arc(rot.x, rot.y, HANDLE_PX / 2 + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (const h of RESIZE_HANDLES) {
        const p = this.toScreen(handleAt(s.box, h, vp.zoom), vp);
        ctx.fillStyle = pal.onAccent;
        ctx.fillRect(p.x - HANDLE_PX / 2, p.y - HANDLE_PX / 2, HANDLE_PX, HANDLE_PX);
        ctx.strokeRect(p.x - HANDLE_PX / 2, p.y - HANDLE_PX / 2, HANDLE_PX, HANDLE_PX);
      }
    }
    if (s.guides.length) {
      ctx.strokeStyle = pal.guide;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const g of s.guides) {
        if (g.axis === 'x') {
          const a = this.toScreen({ x: g.at, y: g.from }, vp);
          const b = this.toScreen({ x: g.at, y: g.to }, vp);
          const x = Math.round(a.x) + 0.5;
          ctx.moveTo(x, a.y);
          ctx.lineTo(x, b.y);
        } else {
          const a = this.toScreen({ x: g.from, y: g.at }, vp);
          const b = this.toScreen({ x: g.to, y: g.at }, vp);
          const y = Math.round(a.y) + 0.5;
          ctx.moveTo(a.x, y);
          ctx.lineTo(b.x, y);
        }
      }
      ctx.stroke();
    }
    if (s.marquee) {
      const a = this.toScreen({ x: s.marquee.x, y: s.marquee.y }, vp);
      ctx.fillStyle = pal.accentWash;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1;
      ctx.fillRect(a.x, a.y, s.marquee.w * vp.zoom, s.marquee.h * vp.zoom);
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, s.marquee.w * vp.zoom, s.marquee.h * vp.zoom);
    }
    if (s.lasso && s.lasso.length > 1) {
      ctx.beginPath();
      s.lasso.forEach((p, i) => {
        const q = this.toScreen(p, vp);
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.fillStyle = pal.accentWash;
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}
