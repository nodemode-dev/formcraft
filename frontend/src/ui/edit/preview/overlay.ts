import type { Gesture } from '../../../engine/edit/store';
import { applyMat, type Pt } from '../../../engine/edit/masks';
import { resolveTransform } from '../../../engine/edit/keyframes';
import type { EditStore } from '../../../engine/edit/store';
import { cssFont, textPixelSize } from '../../../engine/edit/render/text';
import type { TextElement, Tick } from '../../../engine/edit/types';
import { el, q, setHidden } from '../../dom';
import { pickNear } from '../../finger';
import {
  CURSORS,
  HANDLES,
  boundsOf,
  corners,
  geoList,
  inverse,
  patchEl,
  pick,
  setProps,
  type Geo,
  type HandleId,
} from './geometry';
import { MaskEditor } from './mask-edit';
import type { Colors, OverlayApi, Screen, Seg } from './overlay-api';
import type { Stage } from './stage';
import type { PlayTransport } from './transport';

const HIT = 8;
const SNAP = 8;
const ARM = 3;
const ROT_OUT = 26;
const HSIZE = 4;
const MIN_SCALE = 0.01;

interface Drag {
  g: Gesture | null;
  label: string;
  sp0: Screen;
  armed: boolean;
  pointer: number;
  update: (p: Pt, sp: Screen, e: PointerEvent, g: Gesture) => void;
}

interface Edit {
  g: Gesture;
  id: string;
}

const fallbackColors: Colors = {
  accent: '#7a64f2',
  handle: '#ffffff',
  line: 'rgba(255,255,255,0.85)',
  guide: 'rgba(255,255,255,0.15)',
  snap: '#f43f5e',
};

export class Overlay implements OverlayApi {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ta: HTMLTextAreaElement;
  private readonly mask: MaskEditor;
  private drag: Drag | null = null;
  private edit: Edit | null = null;
  private lines: Seg[] = [];
  private hover: Geo | null = null;
  private raf = 0;
  private cache: { doc: unknown; t: Tick; list: Geo[] } | null = null;
  private modeOn = false;
  private modeFns = new Set<() => void>();
  private autoKey = '';
  private offs: Array<() => void> = [];

  constructor(
    private readonly host: HTMLElement,
    readonly store: EditStore,
    readonly stage: Stage,
    private readonly transport: PlayTransport,
  ) {
    const wrap = el(
      '<div class="fc-pv-over-wrap">' +
        '<canvas class="fc-pv-over" tabindex="0" aria-label="Preview canvas"></canvas>' +
        '<textarea class="fc-pv-text" hidden spellcheck="false" aria-label="Edit text"></textarea></div>',
    );
    host.append(wrap);
    this.canvas = q<HTMLCanvasElement>(wrap, '.fc-pv-over');
    this.ta = q<HTMLTextAreaElement>(wrap, '.fc-pv-text');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('overlay context');
    this.ctx = ctx;
    this.mask = new MaskEditor(this);

    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('dblclick', this.onDbl);
    this.canvas.addEventListener('keydown', this.onKey);
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.drag && this.hover) {
        this.hover = null;
        this.draw();
      }
    });
    document.addEventListener('keydown', this.onEsc, true);
    this.ta.addEventListener('input', this.onTextInput);
    this.ta.addEventListener('blur', () => this.endEdit(true));
    this.ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.endEdit(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.endEdit(true);
      }
    });
    this.ta.addEventListener('keyup', (e) => e.stopPropagation());

    this.offs.push(
      () => document.removeEventListener('keydown', this.onEsc, true),
      this.stage.onView(() => this.draw()),
      this.stage.onRender(() => {
        this.positionText();
        this.draw();
      }),
      this.store.on('selection', () => this.syncMode()),
      this.store.on('change', () => this.syncMode()),
      this.transport.onTick(() => this.draw()),
    );
    this.draw();
  }

  get maskMode(): boolean {
    return this.modeOn;
  }

  onMode(fn: () => void): () => void {
    this.modeFns.add(fn);
    return () => this.modeFns.delete(fn);
  }

  setMaskMode(on: boolean): void {
    const next = on && !!this.mask.target();
    if (next === this.modeOn) return;
    this.modeOn = next;
    this.mask.reset();
    for (const fn of this.modeFns) fn();
    this.draw();
  }

  private syncMode(): void {
    const tg = this.mask.target();
    if (this.modeOn && !tg) this.setMaskMode(false);
    if (tg && tg.mask.kind === 'pen' && !tg.mask.closed) {
      const key = `${tg.geo.el.id}:${tg.mask.kind}`;
      if (key !== this.autoKey) {
        this.autoKey = key;
        this.setMaskMode(true);
      }
    } else if (!tg || tg.mask.kind !== 'pen') this.autoKey = '';
    this.draw();
  }

  at(): Tick {
    return this.transport.renderTime();
  }

  geo(id: string): Geo | null {
    return this.geos().find((g) => g.el.id === id) ?? null;
  }

  private geos(): Geo[] {
    const doc = this.store.doc;
    const t = this.at();
    const c = this.cache;
    if (c && c.doc === doc && c.t === t) return c.list;
    const list = geoList(doc, this.store.scene, t, this.stage.measure());
    this.cache = { doc, t, list };
    return list;
  }

  private selected(): Geo[] {
    const ids = new Set(this.store.selection.clips);
    return this.geos().filter((g) => ids.has(g.el.id));
  }

  segments(list: Seg[]): void {
    this.lines = list;
    this.draw();
  }

  start(label: string, sp0: Screen, update: Drag['update']): void {
    this.drag = { g: null, label, sp0, armed: false, pointer: -1, update };
  }

  draw(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.paint();
    });
  }

  private colors(): Colors {
    const cs = getComputedStyle(this.canvas);
    const v = (name: string, fb: string): string => cs.getPropertyValue(name).trim() || fb;
    return {
      accent: v('--accent-color', fallbackColors.accent),
      handle: v('--cta-bg', fallbackColors.handle),
      line: v('--scene-frame-line', fallbackColors.line),
      guide: v('--scene-frame-guide', fallbackColors.guide),
      snap: v('--fc-board-guide', fallbackColors.snap),
    };
  }

  private size(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.stage.viewW * dpr));
    const h = Math.max(1, Math.round(this.stage.viewH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private S(p: Pt): Screen {
    return this.stage.toScreen(p.x, p.y);
  }

  private paint(): void {
    this.size();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.stage.viewW, this.stage.viewH);
    const c = this.colors();
    this.paintGuides(ctx, c);
    const sel = this.selected();
    if (this.modeOn && this.mask.target()) this.mask.draw(ctx, c);
    else {
      if (this.hover && !sel.some((g) => g.el.id === this.hover?.el.id)) this.outline(ctx, this.hover, c.line, 1);
      for (const g of sel) this.outline(ctx, g, c.accent, 1.5);
      if (sel.length === 1 && !this.edit) this.paintHandles(ctx, sel[0], c);
    }
    if (this.lines.length) {
      ctx.save();
      ctx.strokeStyle = c.snap;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const s of this.lines) {
        const a = this.S(s.a);
        const b = this.S(s.b);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  private paintGuides(ctx: CanvasRenderingContext2D, c: Colors): void {
    const g = this.store.doc.guides;
    if (!g || g.kind === 'none') return;
    const cw = this.stage.width;
    const ch = this.stage.height;
    ctx.save();
    ctx.strokeStyle = c.guide;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const line = (x0: number, y0: number, x1: number, y1: number): void => {
      const a = this.stage.toScreen(x0, y0);
      const b = this.stage.toScreen(x1, y1);
      ctx.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5);
      ctx.lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5);
    };
    if (g.kind === 'grid') {
      const cols = Math.max(1, Math.min(24, Math.round(g.cols)));
      const rows = Math.max(1, Math.min(24, Math.round(g.rows)));
      for (let i = 1; i < cols; i += 1) line((cw * i) / cols, 0, (cw * i) / cols, ch);
      for (let j = 1; j < rows; j += 1) line(0, (ch * j) / rows, cw, (ch * j) / rows);
    } else {
      for (const k of [0.05, 0.1]) {
        line(cw * k, ch * k, cw * (1 - k), ch * k);
        line(cw * (1 - k), ch * k, cw * (1 - k), ch * (1 - k));
        line(cw * (1 - k), ch * (1 - k), cw * k, ch * (1 - k));
        line(cw * k, ch * (1 - k), cw * k, ch * k);
      }
      line(cw / 2 - cw * 0.02, ch / 2, cw / 2 + cw * 0.02, ch / 2);
      line(cw / 2, ch / 2 - cw * 0.02, cw / 2, ch / 2 + cw * 0.02);
    }
    ctx.stroke();
    ctx.restore();
  }

  private outline(ctx: CanvasRenderingContext2D, g: Geo, color: string, width: number): void {
    const pts = corners(g.place.m, g.place.bw / 2, g.place.bh / 2).map((p) => this.S(p));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private handlePos(g: Geo): Array<{ id: HandleId | 'rot'; sp: Screen }> {
    const { m, bw, bh } = g.place;
    const out: Array<{ id: HandleId | 'rot'; sp: Screen }> = HANDLES.map((h) => ({
      id: h.id,
      sp: this.S(applyMat(m, { x: (h.dir[0] * bw) / 2, y: (h.dir[1] * bh) / 2 })),
    }));
    const top = this.S(applyMat(m, { x: 0, y: -bh / 2 }));
    const mid = this.S(applyMat(m, { x: 0, y: 0 }));
    const len = Math.hypot(top.x - mid.x, top.y - mid.y) || 1;
    out.push({ id: 'rot', sp: { x: top.x + ((top.x - mid.x) / len) * ROT_OUT, y: top.y + ((top.y - mid.y) / len) * ROT_OUT } });
    return out;
  }

  private paintHandles(ctx: CanvasRenderingContext2D, g: Geo, c: Colors): void {
    const hs = this.handlePos(g);
    const rot = hs[hs.length - 1];
    const topH = hs.find((h) => h.id === 'n');
    ctx.save();
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.5;
    if (topH) {
      ctx.beginPath();
      ctx.moveTo(topH.sp.x, topH.sp.y);
      ctx.lineTo(rot.sp.x, rot.sp.y);
      ctx.stroke();
    }
    ctx.fillStyle = c.handle;
    for (const h of hs) {
      ctx.beginPath();
      if (h.id === 'rot') ctx.arc(h.sp.x, h.sp.y, HSIZE + 1, 0, Math.PI * 2);
      else ctx.rect(h.sp.x - HSIZE, h.sp.y - HSIZE, HSIZE * 2, HSIZE * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private handleAt(g: Geo, sp: Screen): HandleId | 'rot' | null {
    const far = (a: Screen): number => Math.hypot(a.x - sp.x, a.y - sp.y);
    return pickNear(this.handlePos(g), (h) => far(h.sp), HIT, far(this.S(applyMat(g.place.m, { x: 0, y: 0 }))))?.id ?? null;
  }

  private point(e: PointerEvent): { sp: Screen; p: Pt } {
    const sp = this.stage.localPoint(e);
    return { sp, p: this.stage.toCanvas(sp.x, sp.y) };
  }

  private setCursor(value: string): void {
    if (this.canvas.style.cursor !== value) this.canvas.style.cursor = value;
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    const { sp, p } = this.point(e);
    this.canvas.setPointerCapture(e.pointerId);
    if (this.modeOn && this.mask.down(sp, p, e)) {
      this.bind(e);
      return;
    }
    const sel = this.selected();
    if (sel.length === 1) {
      const h = this.handleAt(sel[0], sp);
      if (h === 'rot') {
        this.rotate(sel[0], p, sp);
        this.bind(e);
        return;
      }
      if (h) {
        this.scale(sel[0], h, sp);
        this.bind(e);
        return;
      }
    }
    const hit = pick(this.geos(), p);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!hit) {
      if (!additive) this.store.select([]);
      return;
    }
    if (additive) {
      this.store.select([hit.el.id], 'toggle');
      return;
    }
    if (!this.store.selection.clips.includes(hit.el.id)) this.store.select([hit.el.id], 'replace');
    this.move(p, sp);
    this.bind(e);
  };

  private bind(e: PointerEvent): void {
    if (this.drag) this.drag.pointer = e.pointerId;
  }

  private onMove = (e: PointerEvent): void => {
    const { sp, p } = this.point(e);
    const d = this.drag;
    if (d) {
      if (!d.armed) {
        if (Math.hypot(sp.x - d.sp0.x, sp.y - d.sp0.y) < ARM) return;
        d.armed = true;
        d.g = this.store.begin(d.label);
      }
      if (d.g) d.update(p, sp, e, d.g);
      return;
    }
    if (this.modeOn) {
      const c = this.mask.hover(sp);
      this.setCursor(c ?? 'default');
      return;
    }
    const sel = this.selected();
    if (sel.length === 1) {
      const h = this.handleAt(sel[0], sp);
      if (h) {
        this.setCursor(h === 'rot' ? 'grab' : CURSORS[h]);
        return;
      }
    }
    const hit = pick(this.geos(), p);
    this.setCursor(hit ? 'move' : 'default');
    if (hit?.el.id !== this.hover?.el.id) {
      this.hover = hit;
      this.draw();
    }
  };

  private onUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (!d) return;
    this.drag = null;
    if (d.g) d.g.commit();
    this.lines = [];
    this.draw();
  };

  private onEsc = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    this.drag.g?.abort();
    this.drag = null;
    this.lines = [];
    this.draw();
  };

  private onKey = (e: KeyboardEvent): void => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.modeOn && this.mask.remove()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  private move(p0: Pt, sp0: Screen): void {
    const sel = this.selected();
    if (!sel.length) return;
    const t = this.at();
    const starts = sel.map((g) => {
      const tr = resolveTransform(g.el, t - g.el.start);
      return { id: g.el.id, x: tr.x, y: tr.y };
    });
    const bb = boundsOf(sel.flatMap((g) => corners(g.place.m, g.place.bw / 2, g.place.bh / 2)));
    const cw = this.stage.width;
    const ch = this.stage.height;
    const thr = SNAP / this.stage.scale();
    this.start('Move', sp0, (p, _sp, e, g) => {
      let dx = p.x - p0.x;
      let dy = p.y - p0.y;
      const segs: Seg[] = [];
      if (!e.shiftKey) {
        const fit = (vals: number[], targets: number[]): number | null => {
          let best: number | null = null;
          for (const v of vals) for (const tg of targets) if (Math.abs(v - tg) <= thr && (best === null || Math.abs(tg - v) < Math.abs(best))) best = tg - v;
          return best;
        };
        const ax = fit([bb.l + dx, (bb.l + bb.r) / 2 + dx, bb.r + dx], [0, cw / 2, cw]);
        const ay = fit([bb.t + dy, (bb.t + bb.b) / 2 + dy, bb.b + dy], [0, ch / 2, ch]);
        if (ax !== null) {
          dx += ax;
          for (const v of [bb.l + dx, (bb.l + bb.r) / 2 + dx, bb.r + dx]) if ([0, cw / 2, cw].some((tg) => Math.abs(tg - v) < 0.01)) segs.push({ a: { x: v, y: 0 }, b: { x: v, y: ch } });
        }
        if (ay !== null) {
          dy += ay;
          for (const v of [bb.t + dy, (bb.t + bb.b) / 2 + dy, bb.b + dy]) if ([0, ch / 2, ch].some((tg) => Math.abs(tg - v) < 0.01)) segs.push({ a: { x: 0, y: v }, b: { x: cw, y: v } });
        }
      }
      this.lines = segs;
      g.preview((d) => {
        let out = d;
        for (const s of starts) out = setProps(out, s.id, { x: s.x + dx, y: s.y + dy }, t);
        return out;
      });
    });
  }

  private scale(geo: Geo, handle: HandleId, sp0: Screen): void {
    const dir = HANDLES.find((h) => h.id === handle)?.dir ?? [1, 1];
    const t = this.at();
    const id = geo.el.id;
    const tr = resolveTransform(geo.el, t - geo.el.start);
    const inv = inverse(geo.place.m);
    const hx = (dir[0] * geo.place.bw) / 2;
    const hy = (dir[1] * geo.place.bh) / 2;
    this.start('Scale', sp0, (p, _sp, _e, g) => {
      const l = applyMat(inv, p);
      const props: Record<string, number> = {};
      if (dir[0] !== 0 && dir[1] !== 0) {
        const k = (l.x * hx + l.y * hy) / (hx * hx + hy * hy);
        props.scale = Math.max(MIN_SCALE, tr.scale * k);
      } else if (dir[0] !== 0) props.scaleX = Math.max(MIN_SCALE, tr.scaleX * (l.x / hx));
      else props.scaleY = Math.max(MIN_SCALE, tr.scaleY * (l.y / hy));
      g.preview((d) => setProps(d, id, props, t));
    });
  }

  private rotate(geo: Geo, p0: Pt, sp0: Screen): void {
    const t = this.at();
    const id = geo.el.id;
    const tr = resolveTransform(geo.el, t - geo.el.start);
    const c = applyMat(geo.place.m, { x: 0, y: 0 });
    const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
    this.start('Rotate', sp0, (p, _sp, e, g) => {
      let r = tr.rotation + ((Math.atan2(p.y - c.y, p.x - c.x) - a0) * 180) / Math.PI;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      g.preview((d) => setProps(d, id, { rotation: r }, t));
    });
  }

  private onDbl = (e: MouseEvent): void => {
    const sp = this.stage.localPoint(e);
    const p = this.stage.toCanvas(sp.x, sp.y);
    const hit = pick(this.geos(), p);
    if (!hit || hit.el.kind !== 'text') return;
    this.drag = null;
    this.store.select([hit.el.id], 'replace');
    const g = this.store.begin('Edit text');
    this.edit = { g, id: hit.el.id };
    this.ta.value = (hit.el as TextElement).text.content;
    setHidden(this.ta, false);
    this.positionText();
    this.ta.focus();
    this.ta.select();
    this.draw();
  };

  private onTextInput = (): void => {
    const ed = this.edit;
    if (!ed) return;
    const value = this.ta.value;
    ed.g.preview((d) => patchEl(d, ed.id, (e) => (e.kind === 'text' ? { ...e, text: { ...e.text, content: value } } : e)));
  };

  private endEdit(commit: boolean): void {
    const ed = this.edit;
    if (!ed) return;
    this.edit = null;
    if (commit) ed.g.commit();
    else ed.g.abort();
    setHidden(this.ta, true);
    this.canvas.focus({ preventScroll: true });
    this.draw();
  }

  private positionText(): void {
    const ed = this.edit;
    if (!ed) return;
    this.cache = null;
    const g = this.geo(ed.id);
    if (!g || g.el.kind !== 'text') {
      this.endEdit(false);
      return;
    }
    const style = g.el.text;
    const { m, bw, bh } = g.place;
    const s = this.stage.scale();
    const o = this.stage.toScreen(m[4], m[5]);
    const fontPx = textPixelSize(style.fontSize, this.stage.height);
    const lineH = fontPx * Math.max(0.1, style.lineHeight);
    const lines = Math.max(1, style.content.split('\n').length);
    const padY = Math.max(0, (bh - lines * lineH) / 2);
    const node = this.ta.style;
    node.width = `${bw}px`;
    node.height = `${bh}px`;
    node.transform = `matrix(${m[0] * s},${m[1] * s},${m[2] * s},${m[3] * s},${o.x},${o.y}) translate(${-bw / 2}px,${-bh / 2}px)`;
    node.font = cssFont(style.fontFamily, fontPx, style.fontWeight, style.italic);
    node.lineHeight = `${lineH}px`;
    node.letterSpacing = `${(style.letterSpacing / 100) * fontPx}px`;
    node.textAlign = style.align;
    node.padding = `${padY}px 4px`;
    node.boxSizing = 'border-box';
    node.color = 'transparent';
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    for (const off of this.offs) off();
    this.offs = [];
    this.host.querySelector('.fc-pv-over-wrap')?.remove();
  }
}
