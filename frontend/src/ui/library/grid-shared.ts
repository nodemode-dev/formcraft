import { listMedia, type Media, type MediaKind, type MediaQuery } from '../../io/api';
import { tidyMedia } from '../../io/api-library';
import { escapeHtml } from '../dom';
import { t } from '../i18n';

export const KIND_ICON: Record<MediaKind, string> = { image: 'image', video: 'video', audio: 'audio', model: 'cube', splat: 'globe', other: 'newFile' };

export const PAGE = 100;
export const CHUNK_MAX = 500;
export const COL_MIN = 3;
export const COL_MAX = 12;
export const COL_DEFAULT = 5;
export const DAY = 86400000;
export const MORE_MARGIN = 800;
export const SEARCH_MS = 250;
export const FLUSH_MS = 120;
export const FLUSH_MAX = 40;
export const DRAG_PX = 5;
export const EDGE_PX = 48;
export const SCROLL_MAX = 22;
export const GLIDE_MS = 220;
export const FADE_MS = 180;
export const WIDE_PX = 384;
export const NARROW_PX = 256;

export const attr = (english: string): string => `data-en="${escapeHtml(english)}"`;
export const word = (english: string): string => escapeHtml(t(english));
export const label = (english: string, name: string): string => `data-en-${name}="${escapeHtml(english)}" ${name}="${word(english)}"`;

export function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function readColumns(key: string): number {
  const n = Number(readPref(key));
  return Number.isFinite(n) && n >= COL_MIN && n <= COL_MAX ? Math.round(n) : COL_DEFAULT;
}

export function stillMotion(): boolean {
  return document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

let easing = '';

export function ease(): string {
  if (!easing) easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-glass').trim() || 'ease';
  return easing;
}

const SAFE_COLOR = /^(?:#[0-9a-f]{3,8}|[a-z][a-z0-9-]{0,23})$/i;

export const folderColor = (color: string | null | undefined): string => (color && SAFE_COLOR.test(color) ? color : '');

export function zoomOf(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

export function badgeText(m: Media): string {
  if ((m.kind === 'video' || m.kind === 'audio') && m.durationSec && m.durationSec > 0) return clock(m.durationSec);
  if (m.kind === 'model' || m.kind === 'splat' || m.kind === 'other') {
    const dot = m.name.lastIndexOf('.');
    return dot > 0 && m.name.length - dot <= 6 ? m.name.slice(dot + 1).toUpperCase() : '';
  }
  return '';
}

export function groupKey(ts: number, sod: number): string {
  if (ts >= sod) return 'today';
  if (ts >= sod - DAY) return 'yesterday';
  if (ts >= sod - 6 * DAY) return 'week';
  const d = new Date(ts);
  return `m${d.getFullYear()}-${d.getMonth()}`;
}

export function groupFor(ts: number, sod: number): { key: string; label: string } {
  const key = groupKey(ts, sod);
  if (key === 'today') return { key, label: 'Today' };
  if (key === 'yesterday') return { key, label: 'Yesterday' };
  if (key === 'week') return { key, label: 'This week' };
  return { key, label: new Date(ts).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) };
}

export function newer(a: Media, b: Media): boolean {
  const x = Date.parse(a.createdAt) || 0;
  const y = Date.parse(b.createdAt) || 0;
  return x > y || (x === y && a.id > b.id);
}

export const thumbWidth = (columns: number): number => (columns <= 5 ? WIDE_PX : NARROW_PX);

export const thumbKind = (kind: MediaKind): boolean => kind === 'image' || kind === 'video' || kind === 'model' || kind === 'splat';

export type PagerFilter = Pick<MediaQuery, 'folder' | 'tag' | 'favorite' | 'hidden' | 'sort' | 'source'>;

interface Stream { kind: MediaKind | undefined; offset: number; total: number; buf: Media[]; done: boolean }

export class Pager {
  private readonly streams: Stream[];
  private readonly abort = new AbortController();

  constructor(kinds: Array<MediaKind | undefined>, private readonly term: string, private readonly generatedOnly: boolean, private readonly filter: PagerFilter = {}) {
    this.streams = kinds.map((kind) => ({ kind, offset: 0, total: 0, buf: [], done: false }));
  }

  get exhausted(): boolean {
    return this.streams.every((s) => s.done && s.buf.length === 0);
  }

  get total(): number {
    return this.streams.reduce((sum, s) => sum + s.total, 0);
  }

  cancel(): void {
    this.abort.abort();
  }

  drop(m: Media, loaded: boolean): void {
    for (const s of this.streams) {
      if (s.kind !== undefined && s.kind !== m.kind) continue;
      const at = s.buf.findIndex((x) => x.id === m.id);
      if (at >= 0) s.buf.splice(at, 1);
      if (at >= 0 || loaded) s.offset = Math.max(0, s.offset - 1);
      if (at >= 0 || loaded) s.total = Math.max(0, s.total - 1);
    }
  }

  async next(count: number): Promise<Media[]> {
    const out: Media[] = [];
    while (out.length < count) {
      await Promise.all(this.streams.filter((s) => !s.done && s.buf.length === 0).map((s) => this.fill(s, count - out.length)));
      let best: Stream | null = null;
      for (const s of this.streams) {
        if (s.buf.length && (!best || newer(s.buf[0], best.buf[0]))) best = s;
      }
      if (!best) break;
      const m = best.buf.shift() as Media;
      if (!(this.generatedOnly && m.source === 'import')) out.push(m);
    }
    return out;
  }

  private async fill(s: Stream, want: number): Promise<void> {
    const params: MediaQuery = {
      ...this.filter,
      kind: s.kind,
      q: this.term || undefined,
      source: this.filter.source ?? (this.generatedOnly ? 'generated' : undefined),
      offset: s.offset,
      limit: Math.min(CHUNK_MAX, Math.max(PAGE, want)),
    };
    const page = await listMedia(params, { signal: this.abort.signal });
    s.total = page.total;
    s.offset += page.items.length;
    s.buf = page.items.map(tidyMedia);
    if (!page.items.length || s.offset >= page.total) s.done = true;
  }
}
