import { TICKS_PER_SECOND, type EditElement, type EditTrack, type Tick, type TrackType } from '../../../engine/edit/types';

export const LABEL_W = 112;
export const TOOLBAR_H = 40;
export const RULER_H = 22;
export const BOOK_H = 16;
export const GAP = 6;
export const KEY_ROW_H = 20;
export const LANE_H: Record<TrackType, number> = { video: 65, audio: 50, text: 25, graphic: 25, effect: 25 };
export const LANE_MIN: Record<TrackType, number> = { video: 46, audio: 46, text: 25, graphic: 25, effect: 25 };
export const LANE_MAX = 200;

export function laneHeight(track: EditTrack): number {
  const h = track.height;
  return h === undefined ? LANE_H[track.type] : Math.round(clamp(h, LANE_MIN[track.type], LANE_MAX));
}

export const PX_PER_SEC = 50;
export const ZOOM_MAX = 100;
export const ZOOM_STEP = 1.7;
export const SNAP_PX = 10;
export const DRAG_PX = 5;
export const CLICK_MS = 500;
export const HANDLE_W = 8;
export const DIAMOND = 14;
export const MIN_KEY_CLIP_W = 40;
export const MAX_CONTENT_PX = 16_000_000;
export const SCROLL_DEBOUNCE = 300;

export class Geo {
  zoom = 1;
  version = 0;

  get pps(): number {
    return PX_PER_SEC * this.zoom;
  }

  get ppt(): number {
    return this.pps / TICKS_PER_SECOND;
  }

  x(t: Tick): number {
    return t * this.ppt;
  }

  t(x: number): number {
    return x / this.ppt;
  }

  set(zoom: number): boolean {
    if (zoom === this.zoom) return false;
    this.zoom = zoom;
    this.version++;
    return true;
  }
}

export function zoomBounds(durationTicks: Tick, viewW: number): { min: number; max: number } {
  const sec = Math.max(1, durationTicks / TICKS_PER_SECOND);
  const min = Math.min(1, Math.max(0.005, viewW / (4 * PX_PER_SEC * sec)));
  const max = Math.max(min, Math.min(ZOOM_MAX, MAX_CONTENT_PX / (PX_PER_SEC * (sec + 60))));
  return { min, max };
}

export function zoomToSlider(zoom: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, Math.log(zoom / min) / Math.log(max / min)));
}

export function sliderToZoom(s: number, min: number, max: number): number {
  return min * Math.pow(max / min, Math.min(1, Math.max(0, s)));
}

const animCache = new WeakMap<EditTrack, string[]>();

export function animatedProps(track: EditTrack): string[] {
  const hit = animCache.get(track);
  if (hit) return hit;
  const seen = new Set<string>();
  for (const el of track.elements) for (const [prop, curve] of Object.entries(el.anim)) if (curve.keys.length) seen.add(prop);
  const out = Array.from(seen).sort();
  animCache.set(track, out);
  return out;
}

export interface Row {
  id: string;
  track: EditTrack;
  index: number;
  top: number;
  base: number;
  props: string[];
  open: boolean;
  height: number;
}

export function buildRows(tracks: readonly EditTrack[], open: ReadonlySet<string>): { rows: Row[]; total: number } {
  const rows: Row[] = [];
  let top = 0;
  tracks.forEach((track, index) => {
    const props = animatedProps(track);
    const isOpen = open.has(track.id) && props.length > 0;
    const base = laneHeight(track);
    const height = base + (isOpen ? props.length * KEY_ROW_H : 0);
    rows.push({ id: track.id, track, index, top, base, props, open: isOpen, height });
    top += height + GAP;
  });
  return { rows, total: top };
}

export function rowAtY(rows: readonly Row[], y: number): { row: Row; prop: string | null } | null {
  for (const row of rows) {
    if (y < row.top - GAP / 2) return null;
    if (y < row.top + row.height + GAP / 2) {
      if (row.open && y >= row.top + row.base) {
        const k = Math.min(row.props.length - 1, Math.floor((y - row.top - row.base) / KEY_ROW_H));
        return { row, prop: row.props[k] };
      }
      return { row, prop: null };
    }
  }
  return null;
}

export function nearestRow(rows: readonly Row[], y: number): Row | null {
  if (!rows.length) return null;
  let best = rows[0];
  let bestD = Infinity;
  for (const r of rows) {
    const mid = r.top + r.base / 2;
    const d = Math.abs(y - mid);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

export const isMedia = (el: EditElement): el is Extract<EditElement, { speed: number }> => 'speed' in el && 'trimStart' in el;

export const clipEnd = (el: EditElement): Tick => el.start + el.duration;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}
