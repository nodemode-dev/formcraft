import '../../styles/deck.css';
import { ApiError, getMedia, mediaFileUrl, mediaThumbUrl, type InputLimit, type InputName, type Media, type ModelInputs } from '../../io/api';
import { onLibrary } from '../../io/events';
import { onAndroid } from '../android';
import { el, patchList, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle, swapMedia } from '../dom';
import { onLanguage, relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { importMediaFiles } from '../importer';
import { openLibraryPicker } from '../library/library-modal';
import { openLightbox } from '../lightbox/lightbox';
import { toast } from '../toasts';
import type { Mention } from './prompt-box';

export type DeckMode = 'images' | 'keyframes' | 'omni' | 'audio';
export interface DeckOptions { mode: DeckMode; onChange(): void }

type Kind = 'image' | 'video' | 'audio';
type GroupId = 'first' | 'last' | 'images' | 'videos' | 'audios';

interface Cap {
  min: number;
  max: number;
  each: number;
  total: number;
  maxMB: number;
  types: string[] | null;
  key: string;
  single: boolean;
}

interface Item {
  uid: number;
  g: GroupId;
  kind: Kind;
  state: 'uploading' | 'ready';
  alive: boolean;
  mediaId: string;
  media: Media | null;
  file: File | null;
  fileKey: string;
  name: string;
  mime: string;
  bytes: number;
  sec: number | null;
  preview: string;
  ownPreview: boolean;
}

interface Entry {
  kind: Kind | null;
  name: string;
  mime: string;
  bytes: number;
  file: File | null;
  media: Media | null;
  key: string;
}

interface Slot { x: number; y: number; w: number; h: number }

interface Drag {
  node: HTMLElement;
  box: HTMLElement;
  lane: HTMLElement;
  pointerId: number;
  k: number;
  sx: number;
  sy: number;
  gx: number;
  gy: number;
  tx: number;
  ty: number;
  active: boolean;
  slots: Slot[];
}

const GROUPS: readonly GroupId[] = ['first', 'last', 'images', 'videos', 'audios'];
const KIND_OF: Record<GroupId, Kind> = { first: 'image', last: 'image', images: 'image', videos: 'video', audios: 'audio' };
const KEYS: Record<GroupId, readonly string[]> = {
  first: ['startFrame'],
  last: ['endFrame'],
  images: ['referenceImages', 'sourceImage'],
  videos: ['referenceVideos'],
  audios: ['referenceAudios', 'sourceAudio'],
};
const ACTIVE: Record<DeckMode, readonly GroupId[]> = {
  images: ['images'],
  keyframes: ['first', 'last'],
  omni: ['images', 'videos', 'audios'],
  audio: ['audios', 'images'],
};
const GROUP_OF_KEY: Record<string, GroupId> = {
  startFrame: 'first',
  endFrame: 'last',
  referenceImages: 'images',
  sourceImage: 'images',
  referenceVideos: 'videos',
  referenceAudios: 'audios',
  sourceAudio: 'audios',
};
const COUNT_FALLBACK: Record<GroupId, number> = { first: 1, last: 1, images: 3, videos: 3, audios: 2 };
const DEFAULT_TYPES: Record<Kind, string[]> = { image: ['image/*'], video: ['video/mp4'], audio: ['audio/*'] };
const TIME_FALLBACK_SEC = 15;
const AUDIO_TOTAL_SEC = 600;
const PREVIEW_PX = 512;
const THUMB_W = 128;
const DRAG_PX = 6;
const EPS = 0.05;
const GLIDE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';

const EXT_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', heic: 'image/heic', bmp: 'image/bmp',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
};
const ALIAS: Record<string, string> = {
  'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/mp3': 'audio/mpeg', 'audio/x-mpeg': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4', 'audio/x-flac': 'audio/flac', 'image/jpg': 'image/jpeg', 'video/x-m4v': 'video/mp4',
};
const TYPE_NAME: Record<string, string> = {
  'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/avif': 'AVIF', 'image/heic': 'HEIC',
  'video/mp4': 'MP4', 'video/quicktime': 'MOV', 'video/webm': 'WebM',
  'audio/wav': 'WAV', 'audio/mpeg': 'MP3', 'audio/ogg': 'OGG', 'audio/mp4': 'M4A', 'audio/flac': 'FLAC', 'audio/aac': 'AAC',
};

const canon = (mime: string): string => ALIAS[mime] ?? mime;

function mimeOf(name: string, mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base.includes('/') && base !== 'application/octet-stream') return canon(base);
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? (EXT_MIME[name.slice(dot + 1).toLowerCase()] ?? base) : base;
}

function kindOfMime(mime: string): Kind | null {
  const top = mime.split('/')[0];
  return top === 'image' || top === 'video' || top === 'audio' ? top : null;
}

function mimeMatches(mime: string, types: readonly string[]): boolean {
  const base = canon(mime);
  return types.some((raw) => {
    const item = canon(raw.trim().toLowerCase());
    return item === base || (item.endsWith('/*') && base.startsWith(item.slice(0, -1)));
  });
}

function typeName(mime: string): string {
  if (mime.endsWith('/*')) return mime.slice(0, -2);
  return TYPE_NAME[canon(mime)] ?? (mime.split('/')[1] ?? mime).toUpperCase();
}

function joinOr(list: readonly string[]): string {
  if (list.length < 2) return list.join('');
  return `${list.slice(0, -1).join(', ')} ${t('or')} ${list[list.length - 1]}`;
}

const num = (n: number): string => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toFixed(1));

function clock(sec: number): string {
  const s = sec > 0 ? Math.max(1, Math.round(sec)) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.active++;
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}

const uploadGate = new Gate(3);
const previewGate = new Gate(2);

const blobOf = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));

async function paintScaled(source: CanvasImageSource, width: number, height: number, lossless: boolean): Promise<string | null> {
  if (!width || !height) return null;
  const scale = Math.min(1, PREVIEW_PX / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await blobOf(canvas, lossless ? 'image/png' : 'image/jpeg');
  return blob ? URL.createObjectURL(blob) : null;
}

async function downscale(file: File, mime: string): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      return await paintScaled(bitmap, bitmap.width, bitmap.height, mime !== 'image/jpeg');
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

interface Probe { sec: number | null; poster: string | null }

function probeTime(src: string, kind: 'video' | 'audio', wantPoster: boolean): Promise<Probe> {
  return new Promise((resolve) => {
    const node = document.createElement(kind);
    node.preload = 'metadata';
    node.muted = true;
    let done = false;
    const finish = (sec: number | null, poster: string | null): void => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      node.removeAttribute('src');
      node.load();
      resolve({ sec, poster });
    };
    const timer = window.setTimeout(() => finish(null, null), 10000);
    node.onerror = () => finish(null, null);
    node.onloadedmetadata = () => {
      const sec = Number.isFinite(node.duration) && node.duration > 0 ? node.duration : null;
      if (!(node instanceof HTMLVideoElement) || !wantPoster || !node.videoWidth) {
        finish(sec, null);
        return;
      }
      node.onseeked = () => {
        paintScaled(node, node.videoWidth, node.videoHeight, false).then(
          (poster) => finish(sec, poster),
          () => finish(sec, null),
        );
      };
      node.currentTime = Math.min(0.1, (sec ?? 0.2) / 2);
    };
    node.src = src;
  });
}

function buildCap(g: GroupId, mode: DeckMode, key: string, l: InputLimit): Cap {
  const kind = KIND_OF[g];
  const single = key === 'sourceImage' || key === 'sourceAudio' || key === 'startFrame' || key === 'endFrame';
  let max = typeof l.max === 'number' && l.max > 0 ? Math.floor(l.max) : COUNT_FALLBACK[g];
  if (single || (mode === 'audio' && g === 'images')) max = 1;
  let each = Infinity;
  let total = Infinity;
  if (kind !== 'image') {
    each = l.maxSec && l.maxSec > 0 ? l.maxSec : Infinity;
    if (l.totalSec && l.totalSec > 0) total = l.totalSec;
    else if (l.maxSec && l.maxSec > 0) total = l.maxSec * max;
    else total = g === 'audios' && mode === 'audio' ? AUDIO_TOTAL_SEC : TIME_FALLBACK_SEC;
    if (g === 'audios') total = Math.min(AUDIO_TOTAL_SEC, total);
  }
  return {
    min: typeof l.min === 'number' && l.min > 0 ? Math.floor(l.min) : 0,
    max,
    each,
    total,
    maxMB: l.maxMB && l.maxMB > 0 ? l.maxMB : 0,
    types: l.types && l.types.length ? l.types : null,
    key,
    single,
  };
}

const groupLabel = (g: GroupId): string =>
  g === 'first' ? t('First frame') : g === 'last' ? t('Last frame') : g === 'images' ? t('Reference images') : g === 'videos' ? t('Reference videos') : t('Reference audio');

const slotWord = (g: GroupId): string =>
  g === 'first' ? t('First') : g === 'last' ? t('Last') : g === 'images' ? t('Image') : g === 'videos' ? t('Video') : t('Audio');

const pickTitle = (g: GroupId): string =>
  g === 'first' ? 'Choose the first frame' : g === 'last' ? 'Choose the last frame' : g === 'images' ? 'Choose reference images' : g === 'videos' ? 'Choose reference videos' : 'Choose reference audio';

interface MenuHooks { upload(): void; library(): void; starter(): void }

class AddMenu {
  private readonly root: HTMLElement;
  private anchor: HTMLElement | null = null;
  private hooks: MenuHooks | null = null;
  private readonly onOutside = (e: Event): void => {
    const at = e.target instanceof Node ? e.target : null;
    if (at && (this.root.contains(at) || this.anchor?.contains(at))) return;
    this.close(false);
  };
  private readonly onAway = (e: Event): void => {
    if (e.target instanceof Node && this.root.contains(e.target)) return;
    if (this.anchor && onAndroid() && window.innerWidth === this.wide) this.place(this.anchor);
    else this.close(false);
  };
  private wide = 0;

  constructor() {
    this.root = el(
      `<div class="fc-deck-menu" role="menu" hidden>` +
        `<button class="fc-deck-mi" type="button" role="menuitem" data-act="upload">${icon('upload', 16)}<span data-en="Upload"></span></button>` +
        `<button class="fc-deck-mi" type="button" role="menuitem" data-act="library">${icon('library', 16)}<span data-en="From library"></span></button>` +
        `<button class="fc-deck-mi" type="button" role="menuitem" data-act="starter">${icon('spShapes', 16)}<span data-en="From starter library..."></span></button></div>`,
    );
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      const hit = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
      if (!hit) return;
      const hooks = this.hooks;
      this.close(false);
      if (hit.dataset.act === 'upload') hooks?.upload();
      else if (hit.dataset.act === 'starter') hooks?.starter();
      else hooks?.library();
    });
    this.root.addEventListener('keydown', (e) => this.onKey(e));
  }

  get openFor(): HTMLElement | null {
    return this.root.hidden ? null : this.anchor;
  }

  open(anchor: HTMLElement, hooks: MenuHooks): void {
    if (this.openFor === anchor) {
      this.close(true);
      return;
    }
    this.close(false);
    this.anchor = anchor;
    this.hooks = hooks;
    this.wide = window.innerWidth;
    relabel(this.root);
    this.root.hidden = false;
    setAttr(anchor, 'aria-expanded', 'true');
    this.place(anchor);
    this.items()[0]?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', this.onOutside, true);
    document.addEventListener('scroll', this.onAway, true);
    window.addEventListener('resize', this.onAway);
  }

  close(restore: boolean): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('scroll', this.onAway, true);
    window.removeEventListener('resize', this.onAway);
    const anchor = this.anchor;
    this.anchor = null;
    this.hooks = null;
    if (anchor) {
      setAttr(anchor, 'aria-expanded', 'false');
      if (restore) anchor.focus({ preventScroll: true });
    }
  }

  private items(): HTMLElement[] {
    return Array.from(this.root.querySelectorAll<HTMLElement>('.fc-deck-mi'));
  }

  private place(anchor: HTMLElement): void {
    const a = anchor.getBoundingClientRect();
    const k = a.width / (anchor.offsetWidth || 1) || 1;
    const own = this.root.getBoundingClientRect();
    const pad = 8 * k;
    const gap = 6 * k;
    const below = a.bottom + gap + own.height <= window.innerHeight - pad;
    const above = a.top - gap - own.height >= pad;
    const top = below || !above ? a.bottom + gap : a.top - gap - own.height;
    const left = Math.max(pad, Math.min(a.left, window.innerWidth - own.width - pad));
    this.root.style.left = `${left / k}px`;
    this.root.style.top = `${Math.max(pad, top) / k}px`;
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close(true);
      return;
    }
    if (e.key === 'Tab') {
      this.close(false);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = this.items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at - 1 + list.length) % list.length;
    list[next]?.focus({ preventScroll: true });
  }
}

let addMenu: AddMenu | null = null;
const menu = (): AddMenu => (addMenu ??= new AddMenu());

export class ReferenceDeck {
  readonly el: HTMLElement;

  private mode: DeckMode;
  private inputs: ModelInputs = {};
  private provider = 'fal';
  private readonly lists: Record<GroupId, Item[]> = { first: [], last: [], images: [], videos: [], audios: [] };
  private readonly caps: Record<GroupId, Cap | null> = { first: null, last: null, images: null, videos: null, audios: null };
  private readonly boxes = {} as Record<GroupId, HTMLElement>;
  private readonly lanes = {} as Record<GroupId, HTMLElement>;
  private readonly adds = {} as Record<GroupId, HTMLButtonElement>;
  private readonly nodes = new Map<number, HTMLElement>();
  private readonly swapBtn: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly unsub: Array<() => void> = [];
  private seq = 0;
  private lastSig = '';
  private queued = false;
  private picking = false;
  private target: GroupId | null = null;
  private drag: Drag | null = null;
  private blockClick = false;
  private gone = false;
  private readonly dragMove = (e: PointerEvent): void => this.onDragMove(e);
  private readonly dragUp = (e: PointerEvent): void => this.endDrag(e.type === 'pointerup');
  private readonly dragKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    this.endDrag(false);
  };

  constructor(private readonly opts: DeckOptions) {
    this.mode = opts.mode;
    this.el = el(
      `<div class="fc-deck" data-mode="${opts.mode}" hidden>` +
        `<div class="fc-deck-groups">` +
        `<div class="fc-deck-cards" data-group="first" role="group"><div class="fc-deck-list"></div></div>` +
        `<button class="cv-icon-btn fc-deck-swap" type="button" hidden>${icon('deckSwap', 16)}</button>` +
        GROUPS.slice(1).map((g) => `<div class="fc-deck-cards" data-group="${g}" role="group"><div class="fc-deck-list"></div></div>`).join('') +
        `</div><p class="fc-deck-note"></p>` +
        `<input class="fc-deck-file" type="file" multiple hidden tabindex="-1" aria-hidden="true"></div>`,
    );
    this.swapBtn = q<HTMLButtonElement>(this.el, '.fc-deck-swap');
    this.note = q(this.el, '.fc-deck-note');
    this.input = q<HTMLInputElement>(this.el, '.fc-deck-file');
    for (const g of GROUPS) {
      const box = q(this.el, `[data-group="${g}"]`);
      const add = this.makeAdd(g);
      box.prepend(add);
      this.boxes[g] = box;
      this.lanes[g] = q(box, '.fc-deck-list');
      this.adds[g] = add;
      box.addEventListener('click', (e) => this.onClick(g, e));
      box.addEventListener('keydown', (e) => this.onKeys(g, e));
    }
    this.boxes.images.addEventListener('pointerdown', (e) => this.onDown(e));
    this.swapBtn.addEventListener('click', () => this.swapFrames());
    this.input.addEventListener('change', () => {
      const files = Array.from(this.input.files ?? []);
      const g = this.target;
      this.input.value = '';
      this.target = null;
      if (files.length) void this.route(files, g ?? undefined);
    });
    this.unsub.push(
      onLibrary((ev) => {
        if (ev.op !== 'removed') return;
        const hits = GROUPS.flatMap((g) => this.lists[g].filter((it) => it.mediaId === ev.id));
        if (!hits.length) return;
        for (const it of hits) {
          this.lists[it.g].splice(this.lists[it.g].indexOf(it), 1);
          this.detach(it);
        }
        this.paint();
        this.queueChange();
      }),
      onLanguage(() => this.paint()),
    );
    this.recap();
    this.paint();
    this.lastSig = this.signature();
  }

  get uploading(): boolean {
    return GROUPS.some((g) => this.lists[g].some((it) => it.state === 'uploading'));
  }

  setProvider(name: string): void {
    if (name === this.provider) return;
    this.provider = name;
    this.paintNote();
  }

  setMode(mode: DeckMode): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    this.recap();
    let dropped = false;
    if (prev === 'keyframes') {
      const first = this.lists.first.splice(0);
      const last = this.lists.last.splice(0);
      const lead = first[0];
      if (lead && this.caps.images && !this.lists.images.length) {
        lead.g = 'images';
        this.lists.images.push(lead);
      } else if (lead) {
        this.detach(lead);
        dropped = true;
      }
      for (const it of [...first.slice(1), ...last]) {
        this.detach(it);
        dropped = true;
      }
    } else if (mode === 'keyframes') {
      const imgs = this.lists.images.splice(0);
      const lead = imgs[0];
      if (lead && this.caps.first) {
        lead.g = 'first';
        this.lists.first.push(lead);
      } else if (lead) {
        this.detach(lead);
        dropped = true;
      }
      for (const it of imgs.slice(1)) {
        this.detach(it);
        dropped = true;
      }
    }
    if (this.enforce() || dropped) toast(t('Switching modes removed references this mode cannot use.'), 'info', { key: 'deck:mode' });
    this.paint();
    this.queueChange();
  }

  setLimits(inputs: ModelInputs): void {
    this.inputs = inputs;
    this.recap();
    if (this.enforce()) toast(t('Some references were removed to fit this model.'), 'info', { key: 'deck:limits' });
    this.paint();
    this.queueChange();
  }

  value(): Record<string, string | string[]> {
    const out: Record<string, string | string[]> = {};
    for (const g of GROUPS) {
      const cap = this.caps[g];
      if (!cap) continue;
      const ids = this.lists[g].filter((it) => it.state === 'ready').map((it) => it.mediaId);
      if (!ids.length) continue;
      out[cap.key] = cap.single ? ids[0] : ids;
    }
    return out;
  }

  setValue(v: Record<string, string | string[]>): void {
    this.reset();
    const made: Item[] = [];
    for (const [key, raw] of Object.entries(v)) {
      const g = GROUP_OF_KEY[key];
      if (!g || !this.caps[g]) continue;
      const ids = (Array.isArray(raw) ? raw : [raw]).filter((id): id is string => typeof id === 'string' && id.length > 0);
      for (const id of ids) {
        if (this.lists[g].some((o) => o.mediaId === id)) continue;
        const kind = KIND_OF[g];
        const it = this.newItem(g, { kind, name: '', mime: '', bytes: 0, file: null, media: null, key: id }, 'ready');
        it.mediaId = id;
        if (kind !== 'audio') it.preview = mediaThumbUrl(id, THUMB_W);
        this.lists[g].push(it);
        made.push(it);
      }
    }
    this.enforce();
    this.paint();
    this.lastSig = this.signature();
    void this.hydrate(made);
  }

  clear(): void {
    this.reset();
    this.paint();
    this.lastSig = this.signature();
  }

  addFiles(files: File[]): Promise<void> {
    return this.route(files);
  }

  addMedia(items: Media[]): void {
    this.admitMedia(items);
  }

  accepts(kinds: Set<string>): boolean {
    const seen = new Set<Kind>();
    let unknown = kinds.size === 0;
    for (const raw of kinds) {
      const top = raw.split('/')[0];
      if (top === 'image' || top === 'video' || top === 'audio') seen.add(top);
      else if (!raw.includes('/') || raw === 'application/octet-stream') unknown = true;
    }
    if (seen.size) return Array.from(seen).some((k) => this.supports(k));
    return unknown && GROUPS.some((g) => this.caps[g]);
  }

  referenceRoom(): { room: number; total: number } | null {
    const cap = this.caps.images;
    if (!cap || cap.key !== 'referenceImages') return null;
    return { room: Math.max(0, cap.max - this.lists.images.length), total: cap.max };
  }

  mentions(): Mention[] {
    if (this.mode !== 'omni' && this.mode !== 'images') return [];
    const labels = this.labels();
    const out: Mention[] = [];
    for (const g of ['images', 'videos', 'audios'] as const) {
      for (const it of this.lists[g]) out.push({ label: labels.get(it.uid) ?? '', kind: it.kind, thumb: it.preview || undefined });
    }
    return out;
  }

  destroy(): void {
    this.gone = true;
    this.endDrag(false);
    menu().close(false);
    for (const off of this.unsub.splice(0)) off();
    for (const g of GROUPS) for (const it of this.lists[g].splice(0)) this.detach(it);
    this.el.remove();
  }

  private recap(): void {
    const active = new Set(ACTIVE[this.mode]);
    for (const g of GROUPS) {
      this.caps[g] = null;
      if (!active.has(g)) continue;
      for (const key of KEYS[g]) {
        const limit = this.inputs[key as InputName];
        if (!limit) continue;
        this.caps[g] = buildCap(g, this.mode, key, limit);
        break;
      }
    }
  }

  private enforce(): boolean {
    let dropped = false;
    for (const g of GROUPS) {
      const cap = this.caps[g];
      const list = this.lists[g];
      if (!list.length) continue;
      const keep: Item[] = [];
      let used = 0;
      for (const it of list) {
        let bad = !cap || keep.length >= cap.max;
        if (!bad && cap && it.kind !== 'image' && it.sec != null) {
          if (it.sec > cap.each + EPS || used + it.sec > cap.total + EPS) bad = true;
          else used += it.sec;
        }
        if (bad) {
          this.detach(it);
          dropped = true;
        } else {
          keep.push(it);
        }
      }
      list.splice(0, list.length, ...keep);
    }
    if (this.mode === 'audio' && this.lists.audios.length && this.lists.images.length) {
      for (const it of this.lists.images.splice(0)) this.detach(it);
      dropped = true;
    }
    return dropped;
  }

  private reset(): void {
    for (const g of GROUPS) for (const it of this.lists[g].splice(0)) this.detach(it);
  }

  private detach(it: Item): void {
    it.alive = false;
    it.file = null;
    if (it.ownPreview && it.preview.startsWith('blob:')) URL.revokeObjectURL(it.preview);
    this.nodes.delete(it.uid);
  }

  private discard(it: Item): void {
    const list = this.lists[it.g];
    const at = list.indexOf(it);
    if (at >= 0) list.splice(at, 1);
    this.detach(it);
    this.paint();
    this.queueChange();
  }

  private find(uid: number): Item | null {
    for (const g of GROUPS) {
      const hit = this.lists[g].find((it) => it.uid === uid);
      if (hit) return hit;
    }
    return null;
  }

  private supports(kind: Kind): boolean {
    if (kind === 'image') return !!(this.caps.images || this.caps.first);
    return kind === 'video' ? !!this.caps.videos : !!this.caps.audios;
  }

  private say(message: string): void {
    toast(message, 'warning', { key: `deck:${message}` });
  }

  private newItem(g: GroupId, e: Entry, state: Item['state']): Item {
    return {
      uid: ++this.seq,
      g,
      kind: KIND_OF[g],
      state,
      alive: true,
      mediaId: e.media?.id ?? '',
      media: e.media,
      file: e.file,
      fileKey: e.key,
      name: e.name,
      mime: e.mime,
      bytes: e.bytes,
      sec: e.media?.durationSec ?? null,
      preview: '',
      ownPreview: false,
    };
  }

  private async hydrate(items: Item[]): Promise<void> {
    await Promise.all(
      items.map(async (it) => {
        try {
          const m = await getMedia(it.mediaId);
          if (!it.alive) return;
          it.media = m;
          it.name = m.name;
          it.mime = m.mime;
          it.bytes = m.bytes;
          it.sec = m.durationSec;
        } catch (err) {
          if (it.alive && err instanceof ApiError && err.status === 404) this.detach(it);
        }
      }),
    );
    if (this.gone) return;
    for (const g of GROUPS) this.lists[g] = this.lists[g].filter((it) => it.alive);
    this.enforce();
    this.paint();
    this.queueChange();
  }

  private labels(): Map<number, string> {
    const out = new Map<number, string>();
    if (this.mode === 'keyframes') {
      for (const it of this.lists.first) out.set(it.uid, t('First'));
      for (const it of this.lists.last) out.set(it.uid, t('Last'));
      return out;
    }
    if (this.mode === 'audio') return out;
    const word: Record<Kind, string> = { image: 'Image', video: 'Video', audio: 'Audio' };
    for (const g of ['images', 'videos', 'audios'] as const) this.lists[g].forEach((it, i) => out.set(it.uid, `${word[it.kind]}${i + 1}`));
    return out;
  }

  private signature(): string {
    return JSON.stringify([this.value(), this.uploading, this.mentions()]);
  }

  private queueChange(): void {
    if (this.queued || this.gone) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      const sig = this.signature();
      if (sig === this.lastSig) return;
      this.lastSig = sig;
      try {
        this.opts.onChange();
      } catch (err) {
        console.error('[deck]', err);
      }
    });
  }

  private makeAdd(g: GroupId): HTMLButtonElement {
    const glyph = g === 'first' ? 'frameStart' : g === 'last' ? 'frameEnd' : KIND_OF[g];
    const frame = g === 'first' || g === 'last' ? ' data-frame' : KIND_OF[g] !== 'image' ? ' data-time' : '';
    return el<HTMLButtonElement>(
      `<button class="fc-deck-add" type="button" aria-haspopup="menu" aria-expanded="false"${frame}>` +
        `<span class="fc-deck-glyph">${icon(glyph, 18)}</span><span class="fc-deck-plus">${icon('plus', 10)}</span>` +
        `<span class="fc-deck-addtext"></span><span class="fc-deck-addsec"></span></button>`,
    );
  }

  private makeCard(it: Item): HTMLElement {
    const node = el(
      `<div class="fc-deck-card"><button class="fc-deck-prev" type="button"><span class="fc-deck-glyph">${icon(it.kind, 18)}</span>` +
        `<img class="fc-deck-img" alt="" draggable="false"></button><span class="fc-deck-spin" hidden>${icon('loading', 18)}</span>` +
        `<span class="fc-deck-badge" hidden></span><span class="fc-deck-label" hidden></span>` +
        `<button class="fc-deck-x" type="button">${icon('close', 10)}</button></div>`,
    );
    this.nodes.set(it.uid, node);
    return node;
  }

  private paintCard(node: HTMLElement, it: Item, label: string, draggable: boolean): void {
    setAttr(node, 'data-kind', it.kind);
    setAttr(node, 'data-draggable', draggable ? '' : null);
    const prev = q(node, '.fc-deck-prev');
    const shown = label && it.name ? `${label}: ${it.name}` : it.name || label || slotWord(it.g);
    setAttr(prev, 'aria-label', shown);
    setAttr(prev, 'aria-busy', it.state === 'uploading' ? 'true' : null);
    setTitle(prev, shown);
    const x = q(node, '.fc-deck-x');
    const remove = t('Remove');
    setAttr(x, 'aria-label', remove);
    setTitle(x, remove);
    setHidden(q(node, '.fc-deck-spin'), it.state === 'ready');
    const badge = q(node, '.fc-deck-badge');
    const timed = it.kind !== 'image' && it.sec != null;
    setHidden(badge, !timed);
    setText(badge, timed && it.sec != null ? clock(it.sec) : '');
    const tag = q(node, '.fc-deck-label');
    const short = this.mode === 'keyframes' ? label : label.replace(/^\D+/, '');
    setHidden(tag, !short);
    setText(tag, short);
    const img = q<HTMLImageElement>(node, '.fc-deck-img');
    if (it.preview && node.dataset.src !== it.preview) {
      const src = it.preview;
      node.dataset.src = src;
      swapMedia(img, src).then(
        () => {
          if (node.dataset.src === src) setClass(node, 'has-img', true);
        },
        () => undefined,
      );
    }
  }

  private paint(): void {
    if (this.drag?.active) return;
    const live = GROUPS.some((g) => this.caps[g]);
    setHidden(this.el, !live);
    setAttr(this.el, 'data-mode', this.mode);
    const labels = this.labels();
    for (const g of GROUPS) {
      const cap = this.caps[g];
      const box = this.boxes[g];
      setHidden(box, !cap);
      if (cap) setStyleVar(box, '--fc-slots', String(cap.max === 1 ? 1 : cap.max + 1));
      setAttr(box, 'aria-label', groupLabel(g));
      const list = cap ? this.lists[g] : [];
      const draggable = g === 'images' && list.length > 1;
      patchList(this.lanes[g], list, {
        key: (it) => String(it.uid),
        create: (it) => this.nodes.get(it.uid) ?? this.makeCard(it),
        update: (node, it) => this.paintCard(node, it, labels.get(it.uid) ?? '', draggable),
      });
      this.paintAdd(g, cap);
    }
    const both = this.mode === 'keyframes' && !!this.caps.last;
    setHidden(this.swapBtn, !both);
    setClass(this.swapBtn, 'is-off', !(this.lists.first.length && this.lists.last.length));
    const swapTip = t('Swap first and last frames');
    setTitle(this.swapBtn, swapTip);
    setAttr(this.swapBtn, 'aria-label', swapTip);
    this.paintNote();
  }

  private paintAdd(g: GroupId, cap: Cap | null): void {
    const add = this.adds[g];
    const n = this.lists[g].length;
    setHidden(add, !cap || (cap.max === 1 && n >= 1));
    if (!cap) return;
    const kind = KIND_OF[g];
    setText(q(add, '.fc-deck-addtext'), cap.max === 1 ? slotWord(g) : `${n}/${cap.max}`);
    let sec = '';
    if (kind !== 'image' && Number.isFinite(cap.total)) {
      const used = this.lists[g].reduce((a, it) => a + (it.sec ?? 0), 0);
      sec = `${num(used)}/${num(cap.total)}s`;
    }
    setText(q(add, '.fc-deck-addsec'), sec);
    setClass(add, 'is-full', n >= cap.max);
    setClass(add, 'is-required', cap.min > 0 && n === 0);
    const label = n >= cap.max ? this.fullMsg(g) : `${t('Add')}: ${groupLabel(g)}`;
    setAttr(add, 'aria-label', label);
    setTitle(add, label);
  }

  private paintNote(): void {
    const count = GROUPS.reduce((a, g) => a + this.lists[g].length, 0);
    setText(this.note, count ? t('References are sent to {provider} to generate.').replace('{provider}', this.provider) : this.hint());
  }

  private hint(): string {
    if (this.mode === 'keyframes') return this.caps.last ? t('Add a first frame and a last frame, or drop images on the prompt box.') : t('Add a first frame, or drop an image on the prompt box.');
    if (this.mode === 'omni') return t('Add images, videos or audio to guide the result.');
    if (this.mode === 'audio') return t('Add audio clips, or one image, as the reference.');
    const max = this.caps.images?.max ?? 1;
    return tn(max, 'Add a reference image, or drop one on the prompt box.', 'Add up to {n} reference images, or drop them on the prompt box.');
  }

  private fullMsg(g: GroupId): string {
    if (this.mode === 'keyframes') {
      return this.caps.last ? t('The first and last frames are already set. Remove one to add another.') : t('The first frame is already set. Remove it to add another.');
    }
    const max = this.caps[g]?.max ?? 1;
    if (g === 'videos') return tn(max, 'This model takes {n} reference video.', 'This model takes up to {n} reference videos.');
    if (g === 'audios') return tn(max, 'This model takes {n} reference audio clip.', 'This model takes up to {n} reference audio clips.');
    return tn(max, 'This model takes {n} reference image.', 'This model takes up to {n} reference images.');
  }

  private unsupportedMsg(): string {
    const kinds: string[] = [];
    if (this.supports('image')) kinds.push(t('images'));
    if (this.supports('video')) kinds.push(t('MP4 videos'));
    if (this.supports('audio')) kinds.push(t('audio'));
    return kinds.length ? t('This model takes {kinds} only.').replace('{kinds}', joinOr(kinds)) : t('This model takes no reference files.');
  }

  private timeIssue(g: GroupId, sec: number | null, skip: Item | null): { msg: string; fatal: boolean } | null {
    const cap = this.caps[g];
    if (!cap || sec == null || KIND_OF[g] === 'image') return null;
    const noun = g === 'videos' ? t('Reference videos') : t('Reference audio');
    if (sec > cap.each + EPS) return { msg: t('{what} can be at most {s} seconds each.').replace('{what}', noun).replace('{s}', num(cap.each)), fatal: false };
    const used = this.lists[g].reduce((a, it) => (it === skip ? a : a + (it.sec ?? 0)), 0);
    if (used + sec > cap.total + EPS) return { msg: t('{what} can total at most {s} seconds.').replace('{what}', noun).replace('{s}', num(cap.total)), fatal: true };
    return null;
  }

  private typeIssue(cap: Cap, kind: Kind, mime: string, name: string): string | null {
    const allowed = cap.types ?? DEFAULT_TYPES[kind];
    if (mimeMatches(mime, allowed)) return null;
    const names = Array.from(new Set(allowed.map(typeName)));
    return t('{name} is not a supported type. This model takes {types}.').replace('{name}', name).replace('{types}', joinOr(names));
  }

  private routeGroup(kind: Kind, forced: GroupId | undefined): GroupId {
    if (forced && KIND_OF[forced] === kind && this.caps[forced]) return forced;
    if (kind === 'video') return 'videos';
    if (kind === 'audio') return 'audios';
    if (this.mode === 'keyframes') {
      const first = this.caps.first;
      if (first && this.lists.first.length < first.max) return 'first';
      return this.caps.last ? 'last' : 'first';
    }
    return 'images';
  }

  private entriesOf(files: readonly File[]): Entry[] {
    return files.map((file) => {
      const mime = mimeOf(file.name, file.type);
      return { kind: kindOfMime(mime), name: file.name, mime, bytes: file.size, file, media: null, key: `${file.name}|${file.size}|${file.lastModified}` };
    });
  }

  private route(files: File[], forced?: GroupId): Promise<void> {
    const made = this.admit(this.entriesOf(files), forced);
    return this.settle(made);
  }

  private admitMedia(items: readonly Media[], forced?: GroupId): void {
    const entries: Entry[] = items.map((m) => ({
      kind: m.kind === 'image' || m.kind === 'video' || m.kind === 'audio' ? m.kind : null,
      name: m.name,
      mime: mimeOf(m.name, m.mime),
      bytes: m.bytes,
      file: null,
      media: m,
      key: m.id,
    }));
    void this.settle(this.admit(entries, forced));
  }

  private admit(source: Entry[], forced: GroupId | undefined): Item[] {
    const notes = new Set<string>();
    let entries = source;
    if (this.mode === 'audio') {
      const hasAudio = entries.some((e) => e.kind === 'audio') && !!this.caps.audios;
      const imageAt = entries.findIndex((e) => e.kind === 'image');
      if (hasAudio && imageAt >= 0) {
        entries = entries.filter((e) => e.kind !== 'image');
        notes.add(t('Audio and image references cannot be used together. Only the audio was added.'));
      } else if (imageAt >= 0) {
        entries = entries.filter((e, i) => e.kind !== 'image' || i === imageAt);
      }
    }
    const made: Item[] = [];
    const closed = new Set<GroupId>();
    for (const e of entries) {
      if (!e.kind || !this.supports(e.kind)) {
        notes.add(this.unsupportedMsg());
        continue;
      }
      const g = this.routeGroup(e.kind, forced);
      const cap = this.caps[g];
      if (!cap || closed.has(g)) {
        if (!cap) notes.add(this.unsupportedMsg());
        continue;
      }
      const wrong = this.typeIssue(cap, e.kind, e.mime, e.name);
      if (wrong) {
        notes.add(wrong);
        continue;
      }
      if (cap.maxMB && e.bytes > cap.maxMB * 1048576) {
        notes.add(t('{name} is over {mb} MB, the most this model takes.').replace('{name}', e.name).replace('{mb}', num(cap.maxMB)));
        continue;
      }
      const dupe = this.lists[g].some((o) => (e.media ? o.mediaId === e.media.id : o.fileKey === e.key));
      if (dupe) {
        notes.add(t('{name} is already attached.').replace('{name}', e.name));
        continue;
      }
      if (this.lists[g].length >= cap.max) {
        notes.add(this.fullMsg(g));
        closed.add(g);
        continue;
      }
      const sec = e.media?.durationSec ?? null;
      const issue = this.timeIssue(g, sec, null);
      if (issue) {
        notes.add(issue.msg);
        if (issue.fatal) closed.add(g);
        continue;
      }
      const probe = e.kind !== 'image' && sec == null;
      const it = this.newItem(g, e, e.media && !probe ? 'ready' : 'uploading');
      if (e.media && e.kind !== 'audio') it.preview = mediaThumbUrl(e.media.id, THUMB_W);
      this.lists[g].push(it);
      made.push(it);
    }
    if (this.mode === 'audio') {
      if (made.some((it) => it.kind === 'audio') && this.lists.images.length) {
        for (const it of this.lists.images.splice(0)) this.detach(it);
        notes.add(t('Audio and image references cannot be used together. The image was removed.'));
      } else if (made.some((it) => it.kind === 'image') && this.lists.audios.length) {
        for (const it of this.lists.audios.splice(0)) this.detach(it);
        notes.add(t('Audio and image references cannot be used together. The audio was removed.'));
      }
    }
    for (const msg of notes) this.say(msg);
    if (made.length || notes.size) {
      this.paint();
      this.queueChange();
    }
    return made;
  }

  private async settle(items: Item[]): Promise<void> {
    const tasks: Array<Promise<void>> = [];
    let halted = false;
    for (const it of items) {
      if (!it.alive) continue;
      if (halted) {
        this.discard(it);
        continue;
      }
      if (it.kind === 'image' && it.file) tasks.push(this.makePreview(it, it.file));
      if (it.kind !== 'image' && it.sec == null) {
        const own = it.file ? URL.createObjectURL(it.file) : '';
        const src = own || (it.media ? mediaFileUrl(it.media.id) : '');
        const probed = src ? await probeTime(src, it.kind, it.kind === 'video' && !it.preview) : { sec: null, poster: null };
        if (own) URL.revokeObjectURL(own);
        if (!it.alive) {
          if (probed.poster) URL.revokeObjectURL(probed.poster);
          continue;
        }
        it.sec = probed.sec;
        if (probed.poster && !it.preview) {
          it.preview = probed.poster;
          it.ownPreview = true;
        } else if (probed.poster) {
          URL.revokeObjectURL(probed.poster);
        }
        const issue = this.timeIssue(it.g, it.sec, it);
        if (issue) {
          this.say(issue.msg);
          this.discard(it);
          halted = issue.fatal;
          continue;
        }
      }
      if (it.file) tasks.push(this.upload(it));
      else if (it.state === 'uploading') it.state = 'ready';
      this.paint();
      this.queueChange();
    }
    await Promise.all(tasks);
  }

  private makePreview(it: Item, file: File): Promise<void> {
    return previewGate.run(async () => {
      if (!it.alive) return;
      const url = await downscale(file, it.mime);
      if (!url) return;
      if (!it.alive) {
        URL.revokeObjectURL(url);
        return;
      }
      it.preview = url;
      it.ownPreview = true;
      this.paint();
      this.queueChange();
    });
  }

  private async upload(it: Item): Promise<void> {
    const file = it.file;
    if (!file || !it.alive) return;
    const [m] = await uploadGate.run(() => importMediaFiles([file]));
    it.file = null;
    if (!it.alive) return;
    if (!m) {
      this.discard(it);
      return;
    }
    if (m.kind !== it.kind) {
      this.discard(it);
      const what = it.kind === 'image' ? t('an image') : it.kind === 'video' ? t('a video') : t('an audio clip');
      this.say(t('{name} could not be read as {what}.').replace('{name}', m.name || it.name).replace('{what}', what));
      return;
    }
    if (this.lists[it.g].some((o) => o !== it && o.state === 'ready' && o.mediaId === m.id)) {
      this.discard(it);
      this.say(t('{name} is already attached.').replace('{name}', m.name));
      return;
    }
    it.mediaId = m.id;
    it.media = m;
    it.name = m.name || it.name;
    it.mime = m.mime || it.mime;
    it.bytes = m.bytes;
    it.state = 'ready';
    if (m.durationSec != null) it.sec = m.durationSec;
    if (!it.preview && it.kind !== 'audio') it.preview = mediaThumbUrl(m.id, THUMB_W);
    const issue = this.timeIssue(it.g, it.sec, it);
    if (issue) {
      this.say(issue.msg);
      this.discard(it);
      return;
    }
    this.paint();
    this.queueChange();
  }

  private remove(it: Item): void {
    this.discard(it);
  }

  private swapFrames(): void {
    const a = this.lists.first[0];
    const b = this.lists.last[0];
    if (!a || !b) return;
    a.g = 'last';
    b.g = 'first';
    this.lists.first.splice(0, 1, b);
    this.lists.last.splice(0, 1, a);
    this.paint();
    this.queueChange();
  }

  private onClick(g: GroupId, e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || this.blockClick) return;
    const add = target.closest<HTMLButtonElement>('.fc-deck-add');
    if (add) {
      if (add.classList.contains('is-full')) {
        this.say(this.fullMsg(g));
        return;
      }
      menu().open(add, { upload: () => this.pickFiles(g), library: () => void this.fromLibrary(g), starter: () => void this.fromLibrary(g, true) });
      return;
    }
    const node = target.closest<HTMLElement>('.fc-deck-card');
    const it = node ? this.find(Number(node.dataset.key)) : null;
    if (!node || !it) return;
    if (target.closest('.fc-deck-x')) this.remove(it);
    else if (target.closest('.fc-deck-prev')) void this.preview(it);
  }

  private onKeys(g: GroupId, e: KeyboardEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const prev = target?.closest('.fc-deck-prev');
    const node = prev?.closest<HTMLElement>('.fc-deck-card');
    const it = node ? this.find(Number(node.dataset.key)) : null;
    if (!node || !it) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.remove(it);
      const add = this.adds[g];
      if (!add.hidden) add.focus({ preventScroll: true });
      return;
    }
    if (g !== 'images' || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const list = this.lists.images;
    const at = list.indexOf(it);
    const to = at + (e.key === 'ArrowLeft' ? -1 : 1);
    if (to < 0 || to >= list.length) return;
    list.splice(at, 1);
    list.splice(to, 0, it);
    this.paint();
    this.queueChange();
    this.nodes.get(it.uid)?.querySelector<HTMLElement>('.fc-deck-prev')?.focus({ preventScroll: true });
  }

  private async preview(it: Item): Promise<void> {
    if (it.state !== 'ready') return;
    const ready = this.lists[it.g].filter((o) => o.state === 'ready');
    try {
      const media = await Promise.all(ready.map(async (o) => (o.media ??= await getMedia(o.mediaId))));
      openLightbox(media, Math.max(0, ready.indexOf(it)), { actions: [], onAction: () => undefined });
    } catch {
      this.say(t('That file could not be opened.'));
    }
  }

  private pickFiles(g: GroupId): void {
    const cap = this.caps[g];
    if (!cap) return;
    this.target = g;
    this.input.accept = (cap.types ?? DEFAULT_TYPES[KIND_OF[g]]).join(',');
    this.input.multiple = cap.max - this.lists[g].length > 1;
    this.input.click();
  }

  private async fromLibrary(g: GroupId, starter = false): Promise<void> {
    const cap = this.caps[g];
    if (!cap || this.picking) return;
    const room = cap.max - this.lists[g].length;
    if (room <= 0) {
      this.say(this.fullMsg(g));
      return;
    }
    this.picking = true;
    try {
      const exclude = this.lists[g].filter((it) => it.mediaId).map((it) => it.mediaId);
      const picked = starter
        ? await import('../library/starter/starter-picker').then((m) => m.openStarterPicker({ kinds: KIND_OF[g] === 'image' ? ['image', 'texture', 'sprite'] : [KIND_OF[g]], pick: true, max: room, title: pickTitle(g) }))
        : await openLibraryPicker({ kinds: [KIND_OF[g]], max: room, exclude, title: pickTitle(g) });
      if (picked.length && !this.gone) this.admitMedia(picked, g);
    } finally {
      this.picking = false;
    }
  }

  private cardsOf(box: HTMLElement): HTMLElement[] {
    return (Array.from(box.children) as HTMLElement[]).filter((c) => c.dataset.key !== undefined);
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.drag) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.fc-deck-x')) return;
    const node = target.closest<HTMLElement>('.fc-deck-card');
    if (!node || node.dataset.draggable === undefined) return;
    const r = node.getBoundingClientRect();
    this.drag = {
      node,
      box: this.boxes.images,
      lane: this.lanes.images,
      pointerId: e.pointerId,
      k: r.width / (node.offsetWidth || 1) || 1,
      sx: e.clientX,
      sy: e.clientY,
      gx: e.clientX - r.left,
      gy: e.clientY - r.top,
      tx: 0,
      ty: 0,
      active: false,
      slots: [],
    };
    window.addEventListener('pointermove', this.dragMove);
    window.addEventListener('pointerup', this.dragUp);
    window.addEventListener('pointercancel', this.dragUp);
    window.addEventListener('keydown', this.dragKey, true);
  }

  private onDragMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_PX) return;
      d.active = true;
      this.blockClick = true;
      const br = d.box.getBoundingClientRect();
      d.slots = this.cardsOf(d.lane).map((c) => {
        const r = c.getBoundingClientRect();
        return { x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height };
      });
      d.node.classList.add('is-dragging');
      this.el.classList.add('is-sorting');
    }
    const br = d.box.getBoundingClientRect();
    const px = e.clientX - br.left;
    const py = e.clientY - br.top;
    const cards = this.cardsOf(d.lane);
    const from = cards.indexOf(d.node);
    const to = d.slots.findIndex((s) => px >= s.x && px <= s.x + s.w && py >= s.y && py <= s.y + s.h);
    if (to >= 0 && to < cards.length && to !== from) this.reorderTo(d, cards, from, to);
    const cur = d.node.getBoundingClientRect();
    d.tx = e.clientX - d.gx - (cur.left - d.tx);
    d.ty = e.clientY - d.gy - (cur.top - d.ty);
    d.node.style.translate = `${d.tx / d.k}px ${d.ty / d.k}px`;
  }

  private reorderTo(d: Drag, cards: HTMLElement[], from: number, to: number): void {
    const others = cards.filter((c) => c !== d.node);
    const before = new Map(others.map((c) => [c, c.getBoundingClientRect()]));
    for (const c of others) for (const a of c.getAnimations()) a.cancel();
    d.lane.insertBefore(d.node, to > from ? cards[to].nextElementSibling : cards[to]);
    if (reducedMotion()) return;
    for (const c of others) {
      const a = before.get(c);
      if (!a) continue;
      const b = c.getBoundingClientRect();
      const dx = (a.left - b.left) / d.k;
      const dy = (a.top - b.top) / d.k;
      if (dx || dy) c.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 160, easing: GLIDE });
    }
  }

  private endDrag(commit: boolean): void {
    const d = this.drag;
    if (!d) return;
    window.removeEventListener('pointermove', this.dragMove);
    window.removeEventListener('pointerup', this.dragUp);
    window.removeEventListener('pointercancel', this.dragUp);
    window.removeEventListener('keydown', this.dragKey, true);
    this.drag = null;
    if (!d.active) return;
    if (commit) {
      const order = this.cardsOf(d.lane).map((c) => Number(c.dataset.key));
      this.lists.images.sort((a, b) => order.indexOf(a.uid) - order.indexOf(b.uid));
    }
    d.node.style.translate = '';
    const done = (): void => d.node.classList.remove('is-dragging');
    if (reducedMotion() || !(d.tx || d.ty)) {
      done();
    } else {
      const glide = d.node.animate([{ translate: `${d.tx / d.k}px ${d.ty / d.k}px` }, { translate: '0 0' }], { duration: 140, easing: GLIDE });
      glide.onfinish = done;
      glide.oncancel = done;
    }
    this.el.classList.remove('is-sorting');
    window.setTimeout(() => {
      this.blockClick = false;
    }, 0);
    this.paint();
    if (commit) this.queueChange();
  }
}
