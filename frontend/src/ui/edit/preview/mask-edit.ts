import { applyMat, maskMatrix, pointInMask, shapePoints, type Mat, type Pt } from '../../../engine/edit/masks';
import type { Mask } from '../../../engine/edit/types';
import { byFinger, pickNear, reach } from '../../finger';
import { HANDLES, CURSORS, distToSegment, inverse, unitScale, withMask, type Geo } from './geometry';
import type { Colors, OverlayApi, Screen, Seg } from './overlay-api';

const HIT = 8;
const SNAP = 8;
const SEG_HIT = 7;
const ROT_OUT = 26;
const SIZE = 4;

export type MaskHandle = { id: string; cursor: string; sp: Screen; dir: [number, number] | null };

const BOX_KINDS = new Set(['rectangle', 'ellipse', 'diamond', 'heart', 'star']);

const deg = (r: number): number => (r * 180) / Math.PI;

function snapAngle(r: number): number {
  const near = Math.round(r / 90) * 90;
  return Math.abs(r - near) <= 5 ? near : r;
}

export class MaskEditor {
  constructor(private readonly api: OverlayApi) {}

  private has(i: number): boolean {
    return this.api.store.selection.maskPoints.includes(i);
  }

  private pick(points: number[], mode: 'replace' | 'toggle' = 'replace'): void {
    this.api.store.selectMaskPoints(points, mode);
  }

  reset(): void {
    this.pick([]);
  }

  target(): { geo: Geo; mask: Mask } | null {
    const sel = this.api.store.selection.clips;
    if (sel.length !== 1) return null;
    const geo = this.api.geo(sel[0]);
    const mask = geo?.el.mask;
    if (!geo || !mask || (geo.el.kind !== 'video' && geo.el.kind !== 'image' && geo.el.kind !== 'graphic')) return null;
    return { geo, mask };
  }

  private mm(geo: Geo, mask: Mask): Mat {
    return maskMatrix(mask, geo.place.bw, geo.place.bh, geo.place.m);
  }

  private S(m: Mat, x: number, y: number): Screen {
    const c = applyMat(m, { x, y });
    return this.api.stage.toScreen(c.x, c.y);
  }

  handles(): MaskHandle[] {
    const tg = this.target();
    if (!tg || tg.mask.kind === 'pen') return [];
    const { geo, mask } = tg;
    const mm = this.mm(geo, mask);
    const bw = geo.place.bw;
    const bh = geo.place.bh;
    const mw = (bw * mask.width) / 100;
    const mh = (bh * mask.height) / 100;
    const out: MaskHandle[] = [];
    let top = -bh / 4;
    if (BOX_KINDS.has(mask.kind)) {
      top = -mh / 2;
      for (const h of HANDLES) out.push({ id: h.id, cursor: CURSORS[h.id], sp: this.S(mm, (h.dir[0] * mw) / 2, (h.dir[1] * mh) / 2), dir: h.dir });
    } else if (mask.kind === 'bars') {
      top = -mh / 2;
      out.push({ id: 'n', cursor: CURSORS.n, sp: this.S(mm, 0, -mh / 2), dir: [0, -1] }, { id: 's', cursor: CURSORS.s, sp: this.S(mm, 0, mh / 2), dir: [0, 1] });
    } else if (mask.kind === 'split') top = -bh / 2;
    const a = this.S(mm, 0, top);
    const b = this.S(mm, 0, top + 1);
    const len = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    out.push({ id: 'rot', cursor: 'grab', sp: { x: a.x + ((a.x - b.x) / len) * ROT_OUT, y: a.y + ((a.y - b.y) / len) * ROT_OUT }, dir: null });
    return out;
  }

  hover(sp: Screen): string | null {
    const tg = this.target();
    if (!tg) return null;
    if (tg.mask.kind === 'pen') {
      const pts = this.penScreen(tg);
      if (pts.some((q) => Math.hypot(q.x - sp.x, q.y - sp.y) <= HIT)) return 'pointer';
      return 'crosshair';
    }
    for (const h of this.handles()) if (Math.hypot(h.sp.x - sp.x, h.sp.y - sp.y) <= HIT) return h.cursor;
    return null;
  }

  private penCanvas(tg: { geo: Geo; mask: Mask }): Pt[] {
    const mm = this.mm(tg.geo, tg.mask);
    const { bw, bh } = tg.geo.place;
    return (tg.mask.points ?? []).map((p) => applyMat(mm, { x: (p.x - 0.5) * bw, y: (p.y - 0.5) * bh }));
  }

  private penScreen(tg: { geo: Geo; mask: Mask }): Screen[] {
    return this.penCanvas(tg).map((p) => this.api.stage.toScreen(p.x, p.y));
  }

  down(sp: Screen, p: Pt, e: PointerEvent): boolean {
    const tg = this.target();
    if (!tg) return false;
    if (tg.mask.kind === 'pen') return this.penDown(tg, sp, p, e);
    const far = (a: Screen): number => Math.hypot(a.x - sp.x, a.y - sp.y);
    const h = pickNear(this.handles(), (x) => far(x.sp), HIT, far(this.S(this.mm(tg.geo, tg.mask), 0, 0)));
    if (h) {
      if (h.id === 'rot') this.rotate(tg, p, sp);
      else if (h.dir) this.resize(tg, h.dir, sp);
      return true;
    }
    const { geo, mask } = tg;
    const inBox = (() => {
      const l = applyMat(inverse(geo.place.m), p);
      return Math.abs(l.x) <= geo.place.bw / 2 && Math.abs(l.y) <= geo.place.bh / 2;
    })();
    const inside = mask.kind === 'text' ? inBox : pointInMask({ ...mask, invert: false }, geo.place.bw, geo.place.bh, geo.place.m, p);
    if (!inside) return false;
    this.move(tg, p, sp);
    return true;
  }

  private move(tg: { geo: Geo; mask: Mask }, p0: Pt, sp0: Screen): void {
    const { geo, mask } = tg;
    const id = geo.el.id;
    const inv = inverse(geo.place.m);
    const l0 = applyMat(inv, p0);
    const { bw, bh } = geo.place;
    const sm = (mask.scale / 100) || 0.01;
    const hw = BOX_KINDS.has(mask.kind) ? (bw * mask.width * sm) / 200 : 0;
    const hh = BOX_KINDS.has(mask.kind) || mask.kind === 'bars' ? (bh * mask.height * sm) / 200 : 0;
    const k = this.api.stage.scale() * unitScale(geo.place.m);
    const thr = SNAP / k;
    this.api.start('Move mask', sp0, (p, _sp, e, g) => {
      const l = applyMat(inv, p);
      let cx = (mask.x * bw) / 100 + (l.x - l0.x);
      let cy = (mask.y * bh) / 100 + (l.y - l0.y);
      const segs: Seg[] = [];
      if (!e.shiftKey) {
        const fit = (c: number, half: number, targets: number[]): number | null => {
          let best: number | null = null;
          for (const off of [0, -half, half]) for (const t of targets) if (Math.abs(c + off - t) <= thr && (best === null || Math.abs(c + off - t) < Math.abs(best))) best = t - (c + off);
          return best;
        };
        const ax = fit(cx, hw, [0, -bw / 2, bw / 2]);
        const ay = fit(cy, hh, [0, -bh / 2, bh / 2]);
        if (ax !== null) {
          cx += ax;
          segs.push({ a: applyMat(geo.place.m, { x: cx, y: -bh / 2 }), b: applyMat(geo.place.m, { x: cx, y: bh / 2 }) });
        }
        if (ay !== null) {
          cy += ay;
          segs.push({ a: applyMat(geo.place.m, { x: -bw / 2, y: cy }), b: applyMat(geo.place.m, { x: bw / 2, y: cy }) });
        }
      }
      this.api.segments(segs);
      const next: Mask = { ...mask, x: (cx * 100) / bw, y: (cy * 100) / bh };
      g.preview((d) => withMask(d, id, next));
    });
  }

  private resize(tg: { geo: Geo; mask: Mask }, dir: [number, number], sp0: Screen): void {
    const { geo, mask } = tg;
    const id = geo.el.id;
    const inv = inverse(this.mm(geo, mask));
    this.api.start('Resize mask', sp0, (p, _sp, _e, g) => {
      const l = applyMat(inv, p);
      const next: Mask = { ...mask };
      if (dir[0] !== 0) next.width = Math.min(1000, Math.max(1, (Math.abs(l.x) * 200) / geo.place.bw));
      if (dir[1] !== 0) next.height = Math.min(1000, Math.max(1, (Math.abs(l.y) * 200) / geo.place.bh));
      g.preview((d) => withMask(d, id, next));
    });
  }

  private rotate(tg: { geo: Geo; mask: Mask }, p0: Pt, sp0: Screen): void {
    const { geo, mask } = tg;
    const id = geo.el.id;
    const c = applyMat(this.mm(geo, mask), { x: 0, y: 0 });
    const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
    this.api.start('Rotate mask', sp0, (p, _sp, e, g) => {
      const raw = mask.rotation + deg(Math.atan2(p.y - c.y, p.x - c.x) - a0);
      const next: Mask = { ...mask, rotation: e.shiftKey ? raw : snapAngle(raw) };
      g.preview((d) => withMask(d, id, next));
    });
  }

  private commit(tg: { geo: Geo; mask: Mask }, label: string, mask: Mask): void {
    const id = tg.geo.el.id;
    this.api.store.transact(label, (d) => withMask(d, id, mask));
  }

  private penDown(tg: { geo: Geo; mask: Mask }, sp: Screen, p: Pt, e: PointerEvent): boolean {
    const { geo, mask } = tg;
    const pts = mask.points ?? [];
    const scr = this.penScreen(tg);
    const inv = inverse(this.mm(geo, mask));
    const { bw, bh } = geo.place;
    const norm = (q: Pt): { x: number; y: number } => {
      const l = applyMat(inv, q);
      return { x: l.x / bw + 0.5, y: l.y / bh + 0.5 };
    };
    let near = -1;
    let best = reach(HIT);
    scr.forEach((q, i) => {
      const d = Math.hypot(q.x - sp.x, q.y - sp.y);
      if (d <= best) {
        best = d;
        near = i;
      }
    });
    if (near >= 0) {
      if (!mask.closed && near === 0 && pts.length >= 3) {
        this.commit(tg, 'Close mask', { ...mask, closed: true });
        this.pick([]);
        return true;
      }
      if (e.shiftKey) {
        this.pick([near], 'toggle');
        this.api.draw();
        return true;
      }
      if (!this.has(near)) this.pick([near]);
      const chosen = this.api.store.selection.maskPoints.slice();
      const starts = chosen.map((i) => ({ i, x: pts[i].x, y: pts[i].y }));
      const n0 = norm(p);
      const thr = SNAP / (this.api.stage.scale() * unitScale(geo.place.m) * Math.max(bw, bh));
      this.api.start('Move mask point', sp, (q, _sp, ev, g) => {
        const n = norm(q);
        const next = pts.map((pt) => ({ ...pt }));
        for (const s of starts) {
          let x = s.x + (n.x - n0.x);
          let y = s.y + (n.y - n0.y);
          if (!ev.shiftKey) {
            for (const t of [0, 0.5, 1]) {
              if (Math.abs(x - t) <= thr) x = t;
              if (Math.abs(y - t) <= thr) y = t;
            }
          }
          next[s.i] = { x, y };
        }
        const m: Mask = { ...mask, points: next };
        g.preview((d) => withMask(d, geo.el.id, m));
      });
      this.api.draw();
      return true;
    }
    const count = mask.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = scr[i];
      const b = scr[(i + 1) % pts.length];
      const hit = distToSegment(sp, a, b);
      if (hit.d <= (byFinger() ? SEG_HIT * 2 : SEG_HIT)) {
        const at = i + 1;
        const fresh = { x: pts[i].x + (pts[(i + 1) % pts.length].x - pts[i].x) * hit.k, y: pts[i].y + (pts[(i + 1) % pts.length].y - pts[i].y) * hit.k };
        const list = pts.slice();
        list.splice(at, 0, fresh);
        this.commit(tg, 'Add mask point', { ...mask, points: list });
        this.pick([at]);
        return true;
      }
    }
    if (!mask.closed) {
      const n = norm(p);
      this.commit(tg, 'Add mask point', { ...mask, points: [...pts, n] });
      this.pick([pts.length]);
      return true;
    }
    const l = applyMat(inverse(geo.place.m), p);
    const inBox = Math.abs(l.x) <= bw / 2 && Math.abs(l.y) <= bh / 2;
    if (inBox) {
      this.pick([]);
      this.api.draw();
    }
    return inBox;
  }

  remove(): boolean {
    const tg = this.target();
    const picked = this.api.store.selection.maskPoints.slice();
    if (!tg || tg.mask.kind !== 'pen' || !picked.length) return false;
    const pts = (tg.mask.points ?? []).filter((_, i) => !picked.includes(i));
    this.pick([]);
    this.commit(tg, 'Delete mask point', { ...tg.mask, points: pts, closed: !!tg.mask.closed && pts.length >= 3 });
    return true;
  }

  draw(ctx: CanvasRenderingContext2D, c: Colors): void {
    const tg = this.target();
    if (!tg) return;
    const { geo, mask } = tg;
    const mm = this.mm(geo, mask);
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.accent;
    ctx.fillStyle = c.handle;
    if (mask.kind === 'pen') {
      const pts = this.penScreen(tg);
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      if (mask.closed) ctx.closePath();
      ctx.stroke();
      pts.forEach((q, i) => {
        ctx.beginPath();
        ctx.arc(q.x, q.y, i === 0 && !mask.closed ? SIZE + 2 : SIZE, 0, Math.PI * 2);
        ctx.fillStyle = this.has(i) ? c.accent : c.handle;
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    const poly = shapePoints(mask, geo.place.bw, geo.place.bh);
    if (poly) {
      ctx.beginPath();
      poly.forEach((q, i) => {
        const s = this.S(mm, q.x, q.y);
        if (i) ctx.lineTo(s.x, s.y);
        else ctx.moveTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.stroke();
    }
    const hs = this.handles();
    const rot = hs.find((h) => h.id === 'rot');
    const base = hs.find((h) => h.id !== 'rot') ?? null;
    if (rot && base) {
      ctx.beginPath();
      ctx.moveTo(rot.sp.x, rot.sp.y);
      ctx.lineTo(base.sp.x, base.sp.y);
      ctx.globalAlpha = 0.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (const h of hs) {
      ctx.beginPath();
      if (h.id === 'rot') ctx.arc(h.sp.x, h.sp.y, SIZE + 1, 0, Math.PI * 2);
      else ctx.rect(h.sp.x - SIZE, h.sp.y - SIZE, SIZE * 2, SIZE * 2);
      ctx.fillStyle = c.handle;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
