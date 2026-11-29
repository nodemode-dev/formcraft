import { newId, validId } from '../scene/ids';
import {
  BOARD_FORMAT,
  NOTE_COLOUR,
  type BoardDoc,
  type BoardItem,
  type BoardNode,
  type BoardView,
  type Density,
  type ItemKind,
  type NodeKind,
  type Section,
  type Viewport,
} from './types';

export type Item = BoardItem & { aspect?: number };

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
export const RATING_MAX = 5;
export const NAME_MAX = 80;

const ITEM_KINDS: readonly ItemKind[] = ['image', 'video', 'note', 'link', 'colour'];
const NODE_KINDS: readonly NodeKind[] = ['image', 'video', 'text', 'group', 'arrow'];
const VIEWS: readonly BoardView[] = ['grid', 'canvas'];
const DENSITIES: readonly Density[] = ['compact', 'cozy', 'comfortable'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX = /^#[0-9a-fA-F]{3}$/;

export const DEFAULT_SECTION = 'New section';

export function blankBoard(view: BoardView = 'grid', density: Density = 'comfortable'): BoardDoc {
  return { format: BOARD_FORMAT, view, density, sections: [], items: [], nodes: [], viewport: { x: 0, y: 0, zoom: 1 }, snapping: true };
}

export function normaliseHex(value: unknown, fallback: string = NOTE_COLOUR): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (HEX.test(v)) return v.toUpperCase().replace(/^#/, '#');
  if (SHORT_HEX.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toUpperCase();
  const bare = /^[0-9a-fA-F]{6}$/.test(v) ? `#${v}` : '';
  return bare ? bare.toUpperCase() : fallback;
}

export function cleanTag(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40) : '';
}

export function clampRating(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? Math.min(RATING_MAX, Math.max(0, n)) : 0;
}

const text = (v: unknown, max = 20000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function media(v: unknown): { $media: string } | null {
  if (!v || typeof v !== 'object') return null;
  const id = (v as { $media?: unknown }).$media;
  return validId(id) ? { $media: id } : null;
}

export function newItem(kind: ItemKind, init: Partial<Item> = {}): Item {
  const item: Item = {
    id: validId(init.id) ? init.id : newId(),
    kind,
    asset: init.asset ?? null,
    text: init.text ?? '',
    url: init.url ?? '',
    title: init.title ?? '',
    colour: kind === 'colour' ? normaliseHex(init.colour) : init.colour ?? '',
    caption: init.caption ?? '',
    tags: Array.from(new Set((init.tags ?? []).map(cleanTag).filter(Boolean))),
    rating: clampRating(init.rating ?? 0),
    section: init.section ?? null,
    createdAt: init.createdAt ?? new Date().toISOString(),
  };
  if (typeof init.aspect === 'number' && init.aspect > 0 && Number.isFinite(init.aspect)) item.aspect = init.aspect;
  return item;
}

function parseItem(raw: unknown, seen: Set<string>, sections: ReadonlySet<string>, issues: string[]): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = ITEM_KINDS.includes(o.kind as ItemKind) ? (o.kind as ItemKind) : null;
  if (!kind) {
    issues.push('an item of an unknown kind was dropped');
    return null;
  }
  const asset = media(o.asset);
  if ((kind === 'image' || kind === 'video') && !asset) {
    issues.push('a picture or clip without its file was dropped');
    return null;
  }
  let id = validId(o.id) ? o.id : newId();
  if (seen.has(id)) id = newId();
  seen.add(id);
  const tags = Array.isArray(o.tags) ? o.tags.map(cleanTag).filter(Boolean) : [];
  const section = typeof o.section === 'string' && sections.has(o.section) ? o.section : null;
  const aspect = typeof o.aspect === 'number' && o.aspect > 0 && Number.isFinite(o.aspect) ? Math.min(o.aspect, 20) : undefined;
  const item: Item = {
    id,
    kind,
    asset,
    text: text(o.text),
    url: text(o.url, 2048),
    title: text(o.title, 300),
    colour: kind === 'colour' ? normaliseHex(o.colour) : text(o.colour, 16),
    caption: text(o.caption, 2000),
    tags: Array.from(new Set(tags)),
    rating: clampRating(o.rating),
    section,
    createdAt: typeof o.createdAt === 'string' && o.createdAt ? o.createdAt : new Date().toISOString(),
  };
  if (aspect !== undefined) item.aspect = aspect;
  return item;
}

function parseNodes(raw: unknown, issues: string[]): BoardNode[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BoardNode[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const kind = NODE_KINDS.includes(o.kind as NodeKind) ? (o.kind as NodeKind) : null;
    if (!kind) continue;
    const asset = media(o.asset);
    if ((kind === 'image' || kind === 'video') && !asset) {
      issues.push('a canvas picture without its file was dropped');
      continue;
    }
    let id = validId(o.id) ? o.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    const node: BoardNode = {
      id,
      kind,
      asset,
      text: text(o.text),
      x: num(o.x, 0),
      y: num(o.y, 0),
      width: Math.max(1, num(o.width, 200)),
      height: Math.max(1, num(o.height, 200)),
      rotation: num(o.rotation, 0),
      parent: kind === 'arrow' ? null : typeof o.parent === 'string' ? o.parent : null,
    };
    if (o.locked === true) node.locked = true;
    if (kind === 'arrow') {
      if (!validId(o.from) || !validId(o.to) || o.from === o.to) continue;
      node.from = o.from;
      node.to = o.to;
    }
    out.push(node);
  }
  const ends = new Set(out.filter((n) => n.kind !== 'arrow').map((n) => n.id));
  for (let i = out.length - 1; i >= 0; i--) {
    const n = out[i];
    if (n.kind === 'arrow' && !(ends.has(n.from ?? '') && ends.has(n.to ?? ''))) out.splice(i, 1);
  }
  const groups = new Set(out.filter((n) => n.kind === 'group').map((n) => n.id));
  const byId = new Map(out.map((n) => [n.id, n]));
  for (const n of out) {
    if (n.parent === null) continue;
    let ok = groups.has(n.parent) && n.parent !== n.id;
    let hops = 0;
    for (let p: string | null = ok ? n.parent : null; p !== null && ok; p = byId.get(p)?.parent ?? null) {
      if (p === n.id || ++hops > out.length) ok = false;
    }
    if (!ok) n.parent = null;
  }
  return out;
}

export function parseBoard(input: unknown): { doc: BoardDoc; issues: string[] } {
  const issues: string[] = [];
  const doc = blankBoard();
  if (!input || typeof input !== 'object') return { doc, issues };
  const o = input as Record<string, unknown>;
  if (VIEWS.includes(o.view as BoardView)) doc.view = o.view as BoardView;
  if (DENSITIES.includes(o.density as Density)) doc.density = o.density as Density;
  const sectionIds = new Set<string>();
  if (Array.isArray(o.sections)) {
    for (const r of o.sections) {
      if (!r || typeof r !== 'object') continue;
      const s = r as Record<string, unknown>;
      let id = validId(s.id) ? s.id : newId();
      if (sectionIds.has(id)) id = newId();
      sectionIds.add(id);
      const section: Section = { id, name: text(s.name, NAME_MAX).trim() || DEFAULT_SECTION, collapsed: s.collapsed === true };
      doc.sections.push(section);
    }
  }
  const seen = new Set<string>();
  if (Array.isArray(o.items)) {
    for (const r of o.items) {
      const item = parseItem(r, seen, sectionIds, issues);
      if (item) doc.items.push(item);
    }
  }
  doc.nodes = parseNodes(o.nodes, issues);
  const vp = (o.viewport && typeof o.viewport === 'object' ? o.viewport : {}) as Record<string, unknown>;
  const viewport: Viewport = {
    x: num(vp.x, 0),
    y: num(vp.y, 0),
    zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, num(vp.zoom, 1))),
  };
  doc.viewport = viewport;
  doc.snapping = o.snapping !== false;
  return { doc, issues: Array.from(new Set(issues)) };
}

export function serializeBoard(doc: Readonly<BoardDoc>): BoardDoc {
  return JSON.parse(JSON.stringify(doc)) as BoardDoc;
}

export function cloneNodes(nodes: readonly BoardNode[]): BoardNode[] {
  return nodes.map((n) => ({ ...n, asset: n.asset ? { ...n.asset } : null }));
}

export function sameNodes(a: readonly BoardNode[], b: readonly BoardNode[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id || x.kind !== y.kind || x.text !== y.text || x.x !== y.x || x.y !== y.y || x.width !== y.width ||
      x.height !== y.height || x.rotation !== y.rotation || x.parent !== y.parent || (x.asset?.$media ?? null) !== (y.asset?.$media ?? null) ||
      !!x.locked !== !!y.locked || x.from !== y.from || x.to !== y.to
    ) {
      return false;
    }
  }
  return true;
}
