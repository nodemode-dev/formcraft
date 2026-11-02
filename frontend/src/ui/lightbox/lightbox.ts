import '../../styles/lightbox.css';
import { queueForEdit } from '../../engine/edit-handoff';
import { makeObject, makeWorld, toRemoveBackground } from '../../engine/handoff';
import { studios } from '../../engine/studios';
import { jobs } from '../../engine/jobs';
import { getJob, mediaFileUrl, mediaThumbUrl, type Job, type Media } from '../../io/api';
import { onLibrary } from '../../io/events';
import { delayedIndicator, el, escapeHtml, patchList, q, setAttr, setClass, setHidden, setHtml, setText } from '../dom';
import { onLanguage, relabel, t } from '../i18n';
import { icon } from '../icons';
import { AudioPlayer, clockText, trackPlayback } from '../media/audio-player';
import { editInCanvas } from '../canvas/base/bridge';
import { openInScene } from '../scene/bridge';
import { toast } from '../toasts';
import { FavouriteToggle, TagsEditor } from './tags-editor';
import { previewable } from '../viewers/kinds';
import { ThreeView } from '../viewers/lightbox-views';

export type LightboxAction = 'recreate' | 'make-video' | 'remove-background' | 'edit-image' | 'make-object' | 'make-world' | 'open-scene' | 'add-to-edit' | 'download' | 'delete' | 'copy-prompt' | 'reveal';
export interface LightboxOptions { actions: LightboxAction[]; onAction(action: string, media: Media): void }

interface Rect { x: number; y: number; w: number; h: number }
interface Saved { rect: Rect | null; max: boolean; info: boolean | null }

const STORE_KEY = 'formcraft.lightbox';
const MIN_W = 520;
const MIN_H = 360;
const DEFAULT_W = 1200;
const DEFAULT_H = 760;
const GRAB = 96;
const BAR_H = 44;
const MARGIN = 12;
const NARROW_W = 760;
const FADE_MS = 180;
const PAD = 16;
const ZOOM_STEP = 1.5;
const WARM_MAX = 6;
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;

const KIND_ICON: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', model: 'cube', splat: 'globe', other: 'newFile' };
const KIND_NAME: Record<string, string> = { image: 'Image', video: 'Video', audio: 'Audio', model: '3D model', splat: '3D world', other: 'File' };
const NO_PREVIEW: Record<string, string> = { model: 'This 3D format cannot be previewed here' };

const OPTION_NAMES: Record<string, string> = {
  aspectRatio: 'Aspect ratio',
  resolution: 'Resolution',
  quality: 'Quality',
  count: 'Count',
  duration: 'Duration',
  sound: 'Sound',
  generateAudio: 'Sound',
  seed: 'Seed',
  outputFormat: 'Format',
  format: 'Format',
  negativePrompt: 'Negative prompt',
  bpm: 'BPM',
  key: 'Key',
  instrumental: 'Instrumental',
  lyrics: 'Lyrics',
  style: 'Style',
  sampleRate: 'Sample rate',
};

const word = (english: string): string => escapeHtml(t(english));
const label = (english: string, attr: string): string => `data-en-${attr}="${escapeHtml(english)}" ${attr}="${word(english)}"`;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function readSaved(): Saved {
  const none: Saved = { rect: null, max: false, info: null };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as { rect?: Partial<Rect> | null; max?: unknown; info?: unknown } | null;
    if (!raw || typeof raw !== 'object') return none;
    const r = raw.rect;
    const ok = !!r && [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n));
    return {
      rect: ok ? { x: r!.x as number, y: r!.y as number, w: r!.w as number, h: r!.h as number } : null,
      max: raw.max === true,
      info: typeof raw.info === 'boolean' ? raw.info : null,
    };
  } catch {
    return none;
  }
}

function writeSaved(saved: Saved): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(saved));
  } catch {
    return;
  }
}

function bytesText(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function dateText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

function providerName(id: string | null): string {
  if (!id) return '';
  return id === 'worldlabs' ? 'World Labs' : id;
}

function humanize(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function optionValue(key: string, v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v ? t('On') : t('Off');
  if (typeof v === 'number') return key === 'duration' ? `${v} s` : String(v);
  if (typeof v === 'string') return v.length > 120 ? `${v.slice(0, 117)}...` : v;
  if (Array.isArray(v)) {
    const parts = v.filter((x) => typeof x === 'string' || typeof x === 'number').map(String);
    return parts.length ? parts.join(', ') : null;
  }
  return null;
}

interface OptionRow { key: string; name: string; value: string }

function optionRows(options: unknown): OptionRow[] {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return [];
  const rows: OptionRow[] = [];
  for (const [key, raw] of Object.entries(options as Record<string, unknown>)) {
    const value = optionValue(key, raw);
    if (value === null) continue;
    rows.push({ key, name: t(OPTION_NAMES[key] ?? humanize(key)), value });
    if (rows.length >= 16) break;
  }
  return rows;
}

function referenceIds(request: unknown, own: string): string[] {
  const media = (request as { media?: unknown } | null)?.media;
  if (!media || typeof media !== 'object') return [];
  const ids: string[] = [];
  for (const v of Object.values(media as Record<string, unknown>)) {
    if (typeof v === 'string') ids.push(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') ids.push(x);
  }
  return Array.from(new Set(ids)).filter((id) => id && id !== own).slice(0, 8);
}

interface Viewer {
  readonly el: HTMLElement;
  show(m: Media): void;
  stop(): void;
}

class ImageView implements Viewer {
  readonly el: HTMLElement;

  private readonly box: HTMLElement;
  private readonly thumb: HTMLImageElement;
  private readonly full: HTMLImageElement;
  private readonly wait: HTMLElement;
  private readonly pct: HTMLElement;
  private readonly warm = new Map<string, HTMLImageElement>();
  private w = 4;
  private h = 3;
  private sw = 0;
  private sh = 0;
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private free = false;
  private ticket = 0;
  private stopWait: (() => void) | null = null;
  private lastBox = '';
  private lastTransform = '';
  private animTimer = 0;
  private suppress = false;
  private pointer: { id: number; x: number; y: number; tx: number; ty: number; moved: boolean } | null = null;

  constructor() {
    this.el = el(
      `<div class="fc-lb-img" hidden>` +
        `<div class="fc-lb-img-box"><img alt="" draggable="false"><img alt="" draggable="false"></div>` +
        `<div class="fc-lb-wait" hidden></div>` +
        `<div class="fc-lb-zoombar">` +
        `<button class="cv-icon-btn" type="button" data-z="out" ${label('Zoom out', 'title')} aria-label="${word('Zoom out')}">${icon('minus', 16)}</button>` +
        `<button class="fc-lb-pct" type="button" data-z="actual" ${label('Actual size', 'title')}>100%</button>` +
        `<button class="cv-icon-btn" type="button" data-z="in" ${label('Zoom in', 'title')} aria-label="${word('Zoom in')}">${icon('plus', 16)}</button>` +
        `<button class="cv-icon-btn" type="button" data-z="fit" ${label('Fit to window', 'title')} aria-label="${word('Fit to window')}">${icon('fit', 16)}</button>` +
        `</div></div>`,
    );
    this.box = q(this.el, '.fc-lb-img-box');
    const imgs = this.box.querySelectorAll('img');
    this.thumb = imgs[0];
    this.full = imgs[1];
    this.wait = q(this.el, '.fc-lb-wait');
    this.pct = q(this.el, '.fc-lb-pct');
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.measure()).observe(this.el);
    this.wire();
  }

  show(m: Media): void {
    const ticket = ++this.ticket;
    this.stopWait?.();
    this.stopWait = null;
    setHidden(this.wait, true);
    this.wait.classList.remove('is-error');
    const known = !!m.width && !!m.height && m.width > 0 && m.height > 0;
    this.w = known ? (m.width as number) : 4;
    this.h = known ? (m.height as number) : 3;
    this.free = false;
    this.tx = 0;
    this.ty = 0;
    this.box.classList.remove('is-anim');
    this.measure(true);
    for (const img of [this.thumb, this.full]) {
      img.classList.remove('is-fade', 'is-ready');
      img.removeAttribute('src');
    }
    const reveal = (img: HTMLImageElement, fade: boolean): void => {
      if (ticket !== this.ticket) return;
      if (fade) img.classList.add('is-fade');
      img.classList.add('is-ready');
    };
    const adopt = (img: HTMLImageElement, exact: boolean): void => {
      if (known || ticket !== this.ticket || !img.naturalWidth) return;
      if (!exact && this.full.classList.contains('is-ready')) return;
      this.w = img.naturalWidth;
      this.h = img.naturalHeight;
      this.layout();
    };
    const settle = (img: HTMLImageElement, exact: boolean): Promise<void> => {
      if (img.complete && img.naturalWidth > 0) {
        adopt(img, exact);
        reveal(img, false);
        return Promise.resolve();
      }
      return img.decode().then(() => {
        adopt(img, exact);
        reveal(img, true);
      });
    };
    this.thumb.src = mediaThumbUrl(m.id, 512);
    this.full.src = mediaFileUrl(m.id);
    const loaded = this.full.complete && this.full.naturalWidth > 0;
    if (!loaded) this.stopWait = delayedIndicator(() => {
      setText(this.wait, t('Loading...'));
      setHidden(this.wait, false);
    }, () => setHidden(this.wait, true));
    void settle(this.thumb, false).catch(() => undefined);
    settle(this.full, true)
      .then(() => {
        if (ticket !== this.ticket) return;
        this.stopWait?.();
        this.stopWait = null;
      })
      .catch(() => {
        if (ticket !== this.ticket) return;
        this.stopWait?.();
        this.stopWait = null;
        if (this.thumb.classList.contains('is-ready')) return;
        setText(this.wait, t('The image could not be loaded.'));
        this.wait.classList.add('is-error');
        setHidden(this.wait, false);
      });
  }

  stop(): void {
    this.ticket++;
    this.stopWait?.();
    this.stopWait = null;
    for (const img of [this.thumb, this.full]) img.removeAttribute('src');
  }

  preload(m: Media): void {
    if (m.kind !== 'image' || this.warm.has(m.id)) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = mediaFileUrl(m.id);
    this.warm.set(m.id, img);
    if (this.warm.size > WARM_MAX) {
      const oldest = this.warm.keys().next().value;
      if (oldest !== undefined) this.warm.delete(oldest);
    }
  }

  zoomStep(dir: 1 | -1): void {
    this.zoomAt(dir > 0 ? this.scale * ZOOM_STEP : this.scale / ZOOM_STEP, 0, 0, true);
  }

  fitNow(): void {
    this.zoomAt(this.fit(), 0, 0, true);
  }

  private measure(force = false): void {
    const sw = this.el.clientWidth;
    const sh = this.el.clientHeight;
    if (!force && sw === this.sw && sh === this.sh) return;
    this.sw = sw;
    this.sh = sh;
    this.layout();
  }

  private fit(): number {
    const aw = Math.max(1, this.sw - PAD * 2);
    const ah = Math.max(1, this.sh - PAD * 2);
    return Math.min(aw / this.w, ah / this.h, 1);
  }

  private maxScale(fit: number): number {
    return Math.max(fit * 8, 4);
  }

  private layout(): void {
    const key = `${this.w}x${this.h}`;
    if (key !== this.lastBox) {
      this.lastBox = key;
      this.box.style.width = `${this.w}px`;
      this.box.style.height = `${this.h}px`;
    }
    const fit = this.fit();
    if (!this.free) {
      this.scale = fit;
      this.tx = 0;
      this.ty = 0;
    } else {
      this.scale = clamp(this.scale, fit, this.maxScale(fit));
    }
    this.paint();
  }

  private paint(): void {
    const mx = Math.max(0, (this.w * this.scale - this.sw) / 2);
    const my = Math.max(0, (this.h * this.scale - this.sh) / 2);
    this.tx = clamp(this.tx, -mx, mx);
    this.ty = clamp(this.ty, -my, my);
    const tf = `translate(calc(-50% + ${this.tx}px), calc(-50% + ${this.ty}px)) scale(${this.scale})`;
    if (tf !== this.lastTransform) {
      this.lastTransform = tf;
      this.box.style.transform = tf;
    }
    setClass(this.el, 'is-zoomed', this.free);
    setText(this.pct, `${Math.round(this.scale * 100)}%`);
  }

  private animate(): void {
    this.box.classList.add('is-anim');
    window.clearTimeout(this.animTimer);
    this.animTimer = window.setTimeout(() => this.box.classList.remove('is-anim'), 220);
  }

  private zoomAt(next: number, cx: number, cy: number, animate: boolean): void {
    const fit = this.fit();
    const s1 = clamp(next, fit, this.maxScale(fit));
    if (animate) this.animate();
    if (s1 <= fit + 0.0001) {
      this.free = false;
      this.layout();
      return;
    }
    const s0 = this.scale;
    this.tx = cx - (cx - this.tx) * (s1 / s0);
    this.ty = cy - (cy - this.ty) * (s1 / s0);
    this.scale = s1;
    this.free = true;
    this.paint();
  }

  private toggle(cx: number, cy: number): void {
    const fit = this.fit();
    if (this.free) this.zoomAt(fit, 0, 0, true);
    else this.zoomAt(fit < 0.95 ? 1 : 2, cx, cy, true);
  }

  private centre(e: { clientX: number; clientY: number }): [number, number] {
    const box = this.el.getBoundingClientRect();
    return [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
  }

  private wire(): void {
    const inBar = (e: Event): boolean => e.target instanceof Element && !!e.target.closest('.fc-lb-zoombar');
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || inBar(e)) return;
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) < 4) return;
      p.moved = true;
      if (!this.free) return;
      this.el.classList.add('is-dragging');
      this.tx = p.tx + dx;
      this.ty = p.ty + dy;
      this.paint();
    });
    const end = (e: PointerEvent): void => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      this.pointer = null;
      this.el.classList.remove('is-dragging');
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
      if (p.moved) {
        this.suppress = true;
        window.setTimeout(() => {
          this.suppress = false;
        }, 0);
      }
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('click', (e) => {
      if (inBar(e)) {
        const act = (e.target as Element).closest<HTMLElement>('[data-z]')?.dataset.z;
        if (act === 'in') this.zoomStep(1);
        else if (act === 'out') this.zoomStep(-1);
        else if (act === 'fit') this.fitNow();
        else if (act === 'actual') this.zoomAt(Math.abs(this.scale - 1) < 0.01 ? this.fit() : 1, 0, 0, true);
        return;
      }
      if (this.suppress || e.detail > 1) return;
      const [cx, cy] = this.centre(e);
      this.toggle(cx, cy);
    });
    this.el.addEventListener(
      'wheel',
      (e) => {
        if (inBar(e)) return;
        e.preventDefault();
        const [cx, cy] = this.centre(e);
        const unit = e.deltaMode === 1 ? 16 : 1;
        this.zoomAt(this.scale * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015)), cx, cy, false);
      },
      { passive: false },
    );
  }
}

class VideoView implements Viewer {
  readonly el: HTMLElement;

  private readonly video: HTMLVideoElement;
  private readonly loopBtn: HTMLButtonElement;
  private loop = false;

  constructor() {
    this.el = el(
      `<div class="fc-lb-video" hidden><video preload="metadata" controls playsinline></video>` +
        `<button class="fc-lb-loop" type="button" aria-pressed="false">${icon('loop', 14)}<span data-en="Loop">${word('Loop')}</span></button></div>`,
    );
    this.video = q<HTMLVideoElement>(this.el, 'video');
    this.loopBtn = q<HTMLButtonElement>(this.el, '.fc-lb-loop');
    trackPlayback(this.video);
    this.loopBtn.addEventListener('click', () => {
      this.loop = !this.loop;
      this.video.loop = this.loop;
      setAttr(this.loopBtn, 'aria-pressed', this.loop ? 'true' : 'false');
    });
  }

  show(m: Media): void {
    this.video.pause();
    this.video.loop = this.loop;
    this.video.poster = mediaThumbUrl(m.id, 1024);
    this.video.src = mediaFileUrl(m.id);
  }

  stop(): void {
    this.video.pause();
    if (!this.video.hasAttribute('src')) return;
    this.video.removeAttribute('src');
    this.video.removeAttribute('poster');
    this.video.load();
  }
}

class AudioView implements Viewer {
  readonly el: HTMLElement;

  private readonly name: HTMLElement;
  private readonly slot: HTMLElement;
  private player: AudioPlayer | null = null;

  constructor() {
    this.el = el(`<div class="fc-lb-audio" hidden><span class="fc-lb-glyph">${icon('audio', 40)}</span><div class="fc-lb-name"></div><div class="fc-lb-audio-slot"></div></div>`);
    this.name = q(this.el, '.fc-lb-name');
    this.slot = q(this.el, '.fc-lb-audio-slot');
  }

  show(m: Media): void {
    this.stop();
    setText(this.name, m.name);
    this.player = new AudioPlayer(mediaFileUrl(m.id));
    this.slot.replaceChildren(this.player.el);
  }

  stop(): void {
    this.player?.destroy();
    this.player = null;
  }
}

class CardView implements Viewer {
  readonly el: HTMLElement;

  private readonly glyph: HTMLElement;
  private readonly name: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly note: HTMLElement;

  constructor() {
    this.el = el(`<div class="fc-lb-card" hidden><span class="fc-lb-glyph"></span><div class="fc-lb-name"></div><div class="fc-lb-sub"></div><p class="fc-lb-note"></p></div>`);
    this.glyph = q(this.el, '.fc-lb-glyph');
    this.name = q(this.el, '.fc-lb-name');
    this.sub = q(this.el, '.fc-lb-sub');
    this.note = q(this.el, '.fc-lb-note');
  }

  show(m: Media): void {
    setHtml(this.glyph, icon(KIND_ICON[m.kind] ?? 'newFile', 48), m.kind);
    setText(this.name, m.name);
    setText(this.sub, [t(KIND_NAME[m.kind] ?? 'File'), bytesText(m.bytes)].filter(Boolean).join(' · '));
    setText(this.note, t(NO_PREVIEW[m.kind] ?? 'There is no preview for this kind of file.'));
  }

  stop(): void {
    return;
  }
}

const ACTIONS: ReadonlyArray<{ id: LightboxAction; text: string; icon: string; kind: string; note?: string }> = [
  { id: 'recreate', text: 'Recreate', icon: 'refresh', kind: '' },
  { id: 'make-video', text: 'Make video', icon: 'video', kind: '' },
  { id: 'remove-background', text: 'Remove background', icon: 'removeBackground', kind: '' },
  { id: 'edit-image', text: 'Edit image', icon: 'canvas', kind: '' },
  { id: 'make-object', text: 'Make 3D object', icon: 'cube', kind: '' },
  { id: 'make-world', text: 'Make 3D world', icon: 'globe', kind: '' },
  { id: 'open-scene', text: 'Open in Scene', icon: 'scene', kind: '' },
  { id: 'add-to-edit', text: 'Add to edit', icon: 'edit', kind: '' },
  { id: 'download', text: 'Download', icon: 'download', kind: '' },
  { id: 'reveal', text: 'Show in folder', icon: 'folderOpen', kind: '' },
  { id: 'delete', text: 'Delete', icon: 'trash', kind: ' cv-btn-danger' },
];

const HAND_OFFS: ReadonlyArray<LightboxAction> = ['remove-background', 'edit-image', 'make-object', 'make-world', 'open-scene', 'add-to-edit'];

const TAKE: Partial<Record<LightboxAction, (m: Media) => boolean>> = {
  'remove-background': (m) => toRemoveBackground(m),
  'edit-image': (m) => {
    void editInCanvas(m);
    return true;
  },
  'make-object': (m) => {
    makeObject(m.id);
    return true;
  },
  'make-world': (m) => {
    makeWorld(m.id);
    return true;
  },
  'open-scene': (m) => {
    void openInScene(m);
    return true;
  },
  'add-to-edit': (m) => {
    queueForEdit([m.id]);
    studios.activate('edit');
    return true;
  },
};

function applicable(id: LightboxAction, m: Media): boolean {
  if (id === 'recreate') return m.source === 'generated' && (m.kind === 'image' || m.kind === 'video' || m.kind === 'audio' || m.kind === 'model' || m.kind === 'splat');
  if (id === 'make-video' || id === 'remove-background' || id === 'edit-image' || id === 'make-object' || id === 'make-world') return m.kind === 'image';
  if (id === 'add-to-edit') return m.kind === 'image' || m.kind === 'video' || m.kind === 'audio';
  if (id === 'open-scene') return m.kind === 'model' || m.kind === 'splat' || m.kind === 'image' || m.kind === 'video';
  return true;
}

const ROWS: ReadonlyArray<readonly [string, string]> = [
  ['model', 'Model'],
  ['provider', 'Provider'],
  ['source', 'Source'],
  ['size', 'Size'],
  ['duration', 'Duration'],
  ['bytes', 'File size'],
  ['created', 'Created'],
];

class Lightbox {
  private readonly root: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly kindEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly countEl: HTMLElement;
  private readonly maxBtn: HTMLElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly strip: HTMLElement;
  private readonly promptSec: HTMLElement;
  private readonly promptText: HTMLElement;
  private readonly moreBtn: HTMLElement;
  private readonly rows = new Map<string, { row: HTMLElement; val: HTMLElement }>();
  private readonly refSec: HTMLElement;
  private readonly refs: HTMLElement;
  private readonly optSec: HTMLElement;
  private readonly opts: HTMLElement;
  private readonly tags = new TagsEditor();
  private readonly fav = new FavouriteToggle();
  private readonly actionsBar: HTMLElement;
  private readonly actionBtns = new Map<LightboxAction, HTMLElement>();
  private readonly image = new ImageView();
  private readonly video = new VideoView();
  private readonly audio = new AudioView();
  private readonly card = new CardView();
  private readonly model = new ThreeView('model');
  private readonly splat = new ThreeView('splat');
  private readonly jobCache = new Map<string, Job>();
  private items: Media[] = [];
  private index = 0;
  private config: LightboxOptions = { actions: [], onAction: () => undefined };
  private active: Viewer | null = null;
  private isOpen = false;
  private rect: Rect = { x: 0, y: 0, w: DEFAULT_W, h: DEFAULT_H };
  private restore: Rect | null = null;
  private max = false;
  private info = true;
  private peek = false;
  private anyGroup = false;
  private lastFocus: HTMLElement | null = null;
  private jobTicket = 0;
  private jobTimer = 0;
  private closeTimer = 0;
  private placed = '';

  constructor() {
    const edges = EDGES.map((e) => `<div class="fc-lb-edge" data-e="${e}"></div>`).join('');
    const rowHtml = ROWS.map(([k, name]) => `<div class="fc-lb-row" data-k="${k}" hidden><span data-en="${name}">${word(name)}</span><span class="fc-lb-val"></span></div>`).join('');
    const actionHtml = ACTIONS.map((a) => `<button class="cv-btn${a.kind}" type="button" data-act="${a.id}"${a.note ? ` ${label(a.note, 'title')} disabled` : ''} hidden>${icon(a.icon, 14)}<span data-en="${a.text}">${word(a.text)}</span></button>`).join('');
    this.root = el(
      `<div class="fc-lb" role="dialog" aria-label="${word('Media viewer')}" tabindex="-1" hidden>` +
        `<div class="fc-lb-bar"><span class="fc-lb-kind"></span><span class="fc-lb-title"></span><span class="fc-lb-count"></span>` +
        `<span class="fc-lb-tools">` +
        `<button class="cv-icon-btn" type="button" data-do="info" ${label('Details', 'title')} aria-label="${word('Details')}">${icon('info', 16)}</button>` +
        `<button class="cv-icon-btn" type="button" data-do="max" ${label('Expand', 'title')} aria-label="${word('Expand')}"></button>` +
        `<button class="cv-icon-btn" type="button" data-do="close" ${label('Close', 'title')} aria-label="${word('Close')}">${icon('close', 16)}</button>` +
        `</span></div>` +
        `<div class="fc-lb-body"><div class="fc-lb-stage"><div class="fc-lb-views">` +
        `<button class="fc-lb-nav is-prev" type="button" data-do="prev" ${label('Previous', 'title')} aria-label="${word('Previous')}">${icon('chevronLeft', 20)}</button>` +
        `<button class="fc-lb-nav is-next" type="button" data-do="next" ${label('Next', 'title')} aria-label="${word('Next')}">${icon('chevronRight', 20)}</button>` +
        `</div><div class="fc-lb-strip"></div></div>` +
        `<aside class="fc-lb-info"><div class="fc-lb-scroll">` +
        `<section class="fc-lb-sec fc-lb-prompt" hidden><div class="fc-lb-sec-head"><span data-en="Prompt">${word('Prompt')}</span>` +
        `<button class="cv-icon-btn" type="button" data-do="copy" ${label('Copy prompt', 'title')} aria-label="${word('Copy prompt')}">${icon('copy', 14)}</button></div>` +
        `<div class="fc-lb-prompt-text"></div><button class="fc-lb-link" type="button" data-do="more" hidden></button></section>` +
        `<div class="fc-lb-table">${rowHtml}</div>` +
        `<section class="fc-lb-sec fc-lb-refsec" hidden><div class="fc-lb-sec-head"><span data-en="References">${word('References')}</span></div><div class="fc-lb-refs"></div></section>` +
        `<section class="fc-lb-sec fc-lb-optsec" hidden><div class="fc-lb-sec-head"><span data-en="Options used">${word('Options used')}</span></div><div class="fc-lb-table fc-lb-opts"></div></section>` +
        `</div><div class="fc-lb-actions" hidden>${actionHtml}</div></aside></div>${edges}</div>`,
    );
    this.bar = q(this.root, '.fc-lb-bar');
    this.kindEl = q(this.root, '.fc-lb-kind');
    this.titleEl = q(this.root, '.fc-lb-title');
    this.countEl = q(this.root, '.fc-lb-count');
    this.maxBtn = q(this.root, '[data-do="max"]');
    this.prev = q<HTMLButtonElement>(this.root, '[data-do="prev"]');
    this.next = q<HTMLButtonElement>(this.root, '[data-do="next"]');
    this.strip = q(this.root, '.fc-lb-strip');
    this.promptSec = q(this.root, '.fc-lb-prompt');
    this.promptText = q(this.root, '.fc-lb-prompt-text');
    this.moreBtn = q(this.root, '[data-do="more"]');
    this.refSec = q(this.root, '.fc-lb-refsec');
    this.refs = q(this.root, '.fc-lb-refs');
    this.optSec = q(this.root, '.fc-lb-optsec');
    this.opts = q(this.root, '.fc-lb-opts');
    this.refSec.before(this.tags.el);
    q(this.root, '.fc-lb-tools').prepend(this.fav.el);
    this.actionsBar = q(this.root, '.fc-lb-actions');
    for (const [k] of ROWS) {
      const row = q(this.root, `.fc-lb-row[data-k="${k}"]`);
      this.rows.set(k, { row, val: q(row, '.fc-lb-val') });
    }
    for (const a of ACTIONS) this.actionBtns.set(a.id, q(this.actionsBar, `[data-act="${a.id}"]`));
    const views = q(this.root, '.fc-lb-views');
    views.prepend(this.image.el, this.video.el, this.audio.el, this.card.el, this.model.el, this.splat.el);
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.root);
    this.wire();
    onLanguage(() => relabel(this.root));
    onLibrary((ev) => {
      if (ev.op === 'removed') this.drop(ev.id);
    });
  }

  open(items: Media[], index: number, config: LightboxOptions): void {
    if (!items.length) return;
    this.config = config;
    this.items = items.slice();
    this.index = clamp(Math.floor(index), 0, this.items.length - 1);
    this.groups();
    if (!this.isOpen) {
      this.isOpen = true;
      window.clearTimeout(this.closeTimer);
      this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const saved = readSaved();
      this.info = saved.info ?? window.innerWidth >= 1000;
      this.peek = false;
      this.max = saved.max;
      this.rect = this.fitRect(saved.rect ?? this.defaultRect());
      this.restore = this.max ? { ...this.rect } : null;
      if (this.max) this.rect = this.maxRect();
      this.root.hidden = false;
      this.paintFrame();
      document.addEventListener('keydown', this.onKey, true);
      window.addEventListener('resize', this.onResize);
      this.render();
      void this.root.offsetWidth;
      this.root.classList.add('is-in');
      this.root.focus({ preventScroll: true });
      return;
    }
    this.render();
    if (!this.root.contains(document.activeElement)) this.root.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove('is-in');
    document.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.onResize);
    window.clearTimeout(this.jobTimer);
    this.jobTicket++;
    for (const v of [this.image, this.video, this.audio, this.card, this.model, this.splat]) v.stop();
    this.active = null;
    this.items = [];
    this.closeTimer = window.setTimeout(() => {
      if (!this.isOpen) this.root.hidden = true;
    }, FADE_MS);
    const back = this.lastFocus;
    this.lastFocus = null;
    if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }

  get opened(): boolean {
    return this.isOpen;
  }

  private defaultRect(): Rect {
    const w = Math.min(DEFAULT_W, window.innerWidth - MARGIN * 4);
    const h = Math.min(DEFAULT_H, window.innerHeight - MARGIN * 8);
    return { x: Math.round((window.innerWidth - w) / 2), y: Math.round((window.innerHeight - h) / 2), w, h };
  }

  private maxRect(): Rect {
    return { x: MARGIN, y: MARGIN, w: window.innerWidth - MARGIN * 2, h: window.innerHeight - MARGIN * 2 };
  }

  private clampRect(r: Rect): Rect {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(Math.max(r.w, Math.min(MIN_W, vw)), vw);
    const h = Math.min(Math.max(r.h, Math.min(MIN_H, vh)), vh);
    return { x: clamp(r.x, GRAB - w, vw - GRAB), y: clamp(r.y, 0, vh - BAR_H), w, h };
  }

  private paintFrame(): void {
    const r = this.rect;
    const next = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`;
    if (next !== this.placed) {
      this.placed = next;
      const s = this.root.style;
      s.left = `${Math.round(r.x)}px`;
      s.top = `${Math.round(r.y)}px`;
      s.width = `${Math.round(r.w)}px`;
      s.height = `${Math.round(r.h)}px`;
    }
    const narrow = r.w < NARROW_W;
    setClass(this.root, 'is-max', this.max);
    setClass(this.root, 'is-narrow', narrow);
    setClass(this.root, 'has-info', narrow ? this.peek : this.info);
    setHtml(this.maxBtn, icon(this.max ? 'capRestore' : 'capMax', 16), this.max ? 'restore' : 'max');
    const text = t(this.max ? 'Restore' : 'Expand');
    if (this.maxBtn.title !== text) this.maxBtn.title = text;
    setAttr(this.maxBtn, 'aria-label', text);
  }

  private persist(): void {
    writeSaved({ rect: this.max ? this.restore : this.rect, max: this.max, info: this.info });
  }

  private fitRect(r: Rect): Rect {
    const c = this.clampRect(r);
    return { ...c, x: clamp(c.x, 0, Math.max(0, window.innerWidth - c.w)), y: clamp(c.y, 0, Math.max(0, window.innerHeight - c.h)) };
  }

  private readonly onResize = (): void => {
    this.rect = this.max ? this.maxRect() : this.fitRect(this.rect);
    this.paintFrame();
  };

  private toggleMax(): void {
    if (this.max) {
      this.max = false;
      this.rect = this.fitRect(this.restore ?? this.defaultRect());
      this.restore = null;
    } else {
      this.restore = { ...this.rect };
      this.max = true;
      this.rect = this.maxRect();
    }
    this.paintFrame();
    this.persist();
  }

  private toggleInfo(): void {
    if (this.rect.w < NARROW_W) {
      this.peek = !this.peek;
    } else {
      this.info = !this.info;
      this.persist();
    }
    this.paintFrame();
  }

  private gesture(e: PointerEvent, edge: string | null, target: HTMLElement): void {
    if (e.button !== 0 || this.max) return;
    e.preventDefault();
    const start = { ...this.rect };
    const sx = e.clientX;
    const sy = e.clientY;
    const right = start.x + start.w;
    const bottom = start.y + start.h;
    target.setPointerCapture(e.pointerId);
    this.root.classList.add('is-gesture');
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const move = (m: PointerEvent): void => {
      const dx = m.clientX - sx;
      const dy = m.clientY - sy;
      if (!edge) {
        this.rect = this.clampRect({ ...start, x: start.x + dx, y: start.y + dy });
      } else {
        let { x, y, w, h } = start;
        if (edge.includes('e')) w = clamp(start.w + dx, MIN_W, vw - x);
        if (edge.includes('s')) h = clamp(start.h + dy, MIN_H, vh - y);
        if (edge.includes('w')) {
          w = clamp(start.w - dx, MIN_W, right);
          x = right - w;
        }
        if (edge.includes('n')) {
          h = clamp(start.h - dy, MIN_H, bottom);
          y = bottom - h;
        }
        this.rect = { x, y, w, h };
      }
      this.paintFrame();
    };
    const up = (): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.root.classList.remove('is-gesture');
      this.persist();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  private wire(): void {
    this.bar.addEventListener('pointerdown', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      this.gesture(e, null, this.bar);
    });
    this.bar.addEventListener('dblclick', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      this.toggleMax();
    });
    for (const edge of Array.from(this.root.querySelectorAll<HTMLElement>('.fc-lb-edge'))) {
      edge.addEventListener('pointerdown', (e) => this.gesture(e, edge.dataset.e ?? null, edge));
    }
    this.root.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const thumb = target.closest<HTMLElement>('.fc-lb-thumb');
      if (thumb?.dataset.key) {
        const at = this.items.findIndex((m) => m.id === thumb.dataset.key);
        if (at >= 0 && at !== this.index) this.select(at);
        return;
      }
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act as LightboxAction | undefined;
      if (act) {
        this.fire(act);
        return;
      }
      const run = target.closest<HTMLElement>('[data-do]')?.dataset.do;
      if (run === 'close') this.close();
      else if (run === 'max') this.toggleMax();
      else if (run === 'info') this.toggleInfo();
      else if (run === 'prev') this.go(-1);
      else if (run === 'next') this.go(1);
      else if (run === 'copy') this.copyPrompt();
      else if (run === 'more') this.toggleMore();
    });
    this.strip.addEventListener(
      'wheel',
      (e) => {
        if (!e.deltaY || this.strip.scrollWidth <= this.strip.clientWidth) return;
        e.preventDefault();
        this.strip.scrollLeft += e.deltaY;
      },
      { passive: false },
    );
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => this.measurePrompt()).observe(q(this.root, '.fc-lb-scroll'));
    }
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    const typing = !!target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
    if (typing && e.key !== 'Escape') return;
    const inside = !!target && this.root.contains(target);
    const loose = !target || target === document.body || target === document.documentElement;
    if (!inside && !loose) return;
    const onSlider = !!target?.closest('[role="slider"]');
    let handled = true;
    switch (e.key) {
      case 'Escape':
        this.close();
        break;
      case 'ArrowLeft':
        if (onSlider) return;
        this.go(-1);
        break;
      case 'ArrowRight':
        if (onSlider) return;
        this.go(1);
        break;
      case 'ArrowUp':
        this.goGroup(-1);
        break;
      case 'ArrowDown':
        this.goGroup(1);
        break;
      case '+':
      case '=':
        if (this.active === this.image) this.image.zoomStep(1);
        break;
      case '-':
        if (this.active === this.image) this.image.zoomStep(-1);
        break;
      case '0':
        if (this.active === this.image) this.image.fitNow();
        break;
      case 'i':
      case 'I':
        this.toggleInfo();
        break;
      default:
        handled = false;
    }
    if (!handled) return;
    e.preventDefault();
    e.stopPropagation();
  };

  private groups(): void {
    const counts = new Map<string, number>();
    for (const m of this.items) if (m.jobId) counts.set(m.jobId, (counts.get(m.jobId) ?? 0) + 1);
    this.anyGroup = Array.from(counts.values()).some((n) => n > 1);
  }

  private go(delta: number): void {
    const next = this.index + delta;
    if (next < 0 || next >= this.items.length) return;
    this.select(next);
  }

  private goGroup(dir: 1 | -1): void {
    const key = (m: Media): string => m.jobId ?? m.id;
    const here = key(this.items[this.index]);
    let i = this.index;
    if (dir > 0) {
      while (i < this.items.length && key(this.items[i]) === here) i++;
      if (i < this.items.length) this.select(i);
      return;
    }
    while (i >= 0 && key(this.items[i]) === here) i--;
    if (i < 0) return;
    const k = key(this.items[i]);
    while (i > 0 && key(this.items[i - 1]) === k) i--;
    this.select(i);
  }

  private select(at: number): void {
    this.index = at;
    this.render();
  }

  private drop(id: string): void {
    if (!this.isOpen) return;
    const at = this.items.findIndex((m) => m.id === id);
    if (at < 0) return;
    this.items.splice(at, 1);
    if (!this.items.length) {
      this.close();
      return;
    }
    if (at < this.index) this.index--;
    else this.index = Math.min(this.index, this.items.length - 1);
    this.groups();
    this.render();
  }

  private fire(action: LightboxAction): void {
    const m = this.items[this.index];
    if (!m || this.actionBtns.get(action)?.hasAttribute('disabled')) return;
    const take = TAKE[action];
    if (take) {
      if (take(m)) this.close();
      return;
    }
    try {
      this.config.onAction(action, m);
    } catch (err) {
      console.error('[lightbox]', err);
    }
    if (action === 'recreate' || action === 'make-video') this.close();
  }

  private copyPrompt(): void {
    const m = this.items[this.index];
    const text = this.promptText.textContent ?? '';
    if (!m || !text) return;
    if (this.config.actions.includes('copy-prompt')) {
      this.fire('copy-prompt');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => toast(t('Prompt copied.'), 'success', { key: 'prompt-copied' }),
      () => toast(t('The prompt could not be copied.'), 'error', { key: 'prompt-copied' }),
    );
  }

  private toggleMore(): void {
    this.promptSec.classList.toggle('is-open');
    this.measurePrompt();
  }

  private measurePrompt(): void {
    if (this.promptSec.hidden) return;
    const open = this.promptSec.classList.contains('is-open');
    const clipped = !open && this.promptText.scrollHeight > this.promptText.clientHeight + 1;
    const show = clipped || (open && this.promptText.clientHeight > 0);
    setHidden(this.moreBtn, !show);
    setText(this.moreBtn, t(open ? 'Hide' : 'See all'));
  }

  private viewerFor(m: Media): Viewer {
    if (m.kind === 'image') return this.image;
    if (m.kind === 'video') return this.video;
    if (m.kind === 'audio') return this.audio;
    if (previewable(m)) return m.kind === 'splat' ? this.splat : this.model;
    return this.card;
  }

  private render(): void {
    const m = this.items[this.index];
    if (!m) return;
    setHtml(this.kindEl, icon(KIND_ICON[m.kind] ?? 'newFile', 16), m.kind);
    setText(this.titleEl, m.name);
    this.titleEl.title = m.name;
    setText(this.countEl, this.items.length > 1 ? `${this.index + 1} / ${this.items.length}` : '');
    const many = this.items.length > 1;
    setHidden(this.prev, !many);
    setHidden(this.next, !many);
    this.prev.disabled = this.index === 0;
    this.next.disabled = this.index === this.items.length - 1;
    const view = this.viewerFor(m);
    if (this.active && this.active !== view) {
      this.active.stop();
      setHidden(this.active.el, true);
    }
    this.active = view;
    setHidden(view.el, false);
    view.show(m);
    this.renderStrip(m);
    this.renderInfo(m);
    this.renderActions(m);
    this.tags.show(m);
    this.fav.show(m);
    const after = this.items[this.index + 1];
    const before = this.items[this.index - 1];
    if (after) this.image.preload(after);
    if (before) this.image.preload(before);
  }

  private renderStrip(m: Media): void {
    const group = m.jobId ? this.items.filter((x) => x.jobId === m.jobId) : [m];
    const quiet = group.length < 2;
    setClass(this.root, 'has-strip', this.anyGroup);
    setClass(this.strip, 'is-quiet', quiet);
    const paint = (node: HTMLElement, x: Media): void => {
      setClass(node, 'is-active', x.id === m.id);
      setAttr(node, 'title', x.name);
      setAttr(node, 'aria-label', x.name);
      setAttr(node, 'aria-current', x.id === m.id ? 'true' : null);
    };
    patchList(this.strip, quiet ? [] : group, {
      key: (x) => x.id,
      create: (x) => {
        const node = el<HTMLElement>(`<button class="fc-lb-thumb" type="button"><img alt="" draggable="false"></button>`);
        q(node, 'img').setAttribute('src', mediaThumbUrl(x.id, 128));
        paint(node, x);
        return node;
      },
      update: paint,
    });
    const on = this.strip.querySelector<HTMLElement>('.is-active');
    if (on) this.strip.scrollLeft = on.offsetLeft - (this.strip.clientWidth - on.offsetWidth) / 2;
  }

  private setRow(key: string, value: string | null, waiting = false): void {
    const r = this.rows.get(key);
    if (!r) return;
    setHidden(r.row, value === null);
    setClass(r.row, 'is-wait', waiting);
    if (value !== null) setText(r.val, value);
  }

  private renderInfo(m: Media): void {
    this.setPrompt(m.prompt ?? '');
    this.setRow('source', t(m.source === 'generated' ? 'Generated' : 'Imported'));
    this.setRow('size', m.width && m.height ? `${m.width} × ${m.height} px` : null);
    this.setRow('duration', m.durationSec ? clockText(m.durationSec) : null);
    this.setRow('bytes', bytesText(m.bytes) || null);
    this.setRow('created', dateText(m.createdAt) || null);
    this.loadJob(m);
  }

  private setPrompt(text: string): void {
    setHidden(this.promptSec, !text);
    setText(this.promptText, text);
    this.promptSec.classList.remove('is-open');
    this.measurePrompt();
  }

  private loadJob(m: Media): void {
    const ticket = ++this.jobTicket;
    window.clearTimeout(this.jobTimer);
    const id = m.jobId;
    if (!id) {
      this.applyJob(null, m);
      return;
    }
    const known = jobs.get(id) ?? this.jobCache.get(id);
    if (known) {
      this.applyJob(known, m);
      return;
    }
    this.setRow('model', '...', true);
    this.setRow('provider', '...', true);
    setHidden(this.refSec, true);
    setHidden(this.optSec, true);
    this.jobTimer = window.setTimeout(() => {
      getJob(id).then(
        (job) => {
          this.jobCache.set(id, job);
          if (ticket === this.jobTicket) this.applyJob(job, m);
        },
        () => {
          if (ticket === this.jobTicket) this.applyJob(null, m);
        },
      );
    }, 180);
  }

  private applyJob(job: Job | null, m: Media): void {
    if (!job) {
      this.setRow('model', null);
      this.setRow('provider', null);
      setHidden(this.refSec, true);
      setHidden(this.optSec, true);
      return;
    }
    const payload = job.payload ?? {};
    const request = (payload as { request?: { prompt?: unknown; options?: unknown } }).request;
    const name = typeof payload.label === 'string' && payload.label ? payload.label : job.title || job.model || '';
    this.setRow('model', name || null);
    this.setRow('provider', providerName(job.provider) || null);
    if (!m.prompt && typeof request?.prompt === 'string' && request.prompt) this.setPrompt(request.prompt);
    const rows = optionRows(request?.options);
    setHidden(this.optSec, rows.length === 0);
    const paintRow = (node: HTMLElement, r: OptionRow): void => {
      setText(node.children[0], r.name);
      setText(node.children[1], r.value);
    };
    patchList(this.opts, rows, {
      key: (r) => r.key,
      create: (r) => {
        const node = el('<div class="fc-lb-row"><span></span><span></span></div>');
        paintRow(node, r);
        return node;
      },
      update: paintRow,
    });
    const ids = referenceIds(request, m.id);
    setHidden(this.refSec, ids.length === 0);
    patchList(this.refs, ids, {
      key: (id) => id,
      create: (id) => {
        const img = el<HTMLImageElement>('<img class="fc-lb-ref" alt="" draggable="false">');
        img.src = mediaThumbUrl(id, 128);
        img.addEventListener('error', () => img.remove());
        return img;
      },
      update: () => undefined,
    });
  }

  private renderActions(m: Media): void {
    let any = false;
    for (const [id, btn] of this.actionBtns) {
      const offered = HAND_OFFS.includes(id) ? this.config.actions.length > 0 : this.config.actions.includes(id);
      const show = offered && applicable(id, m);
      setHidden(btn, !show);
      if (show) any = true;
    }
    setHidden(this.actionsBar, !any);
  }
}

let box: Lightbox | null = null;

export function openLightbox(items: Media[], index: number, opts: LightboxOptions): void {
  box ??= new Lightbox();
  box.open(items, index, opts);
}

export function closeLightbox(): void {
  box?.close();
}

export function lightboxOpen(): boolean {
  return box?.opened === true;
}
