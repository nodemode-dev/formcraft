import '../../styles/lightbox.css';
import { el, q, setAttr, setClass, setHidden, setHtml, setStyleVar, setText, setTitle } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';

const PEAKS = 1024;
const CACHE_MAX = 1024;
const MAX_DECODE_BYTES = 48 * 1024 * 1024;
const DECODE_RATE = 8000;
const BAR_W = 2;
const BAR_GAP = 1;
const BLEND_MS = 240;
const SEEK_STEP = 5;
const SEEK_BIG = 15;
const STORE_KEY = 'formcraft.audio';

export interface AudioPlayerOptions { compact?: boolean }

export function clockText(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const whole = Math.floor(sec);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

const tracked = new Set<HTMLMediaElement>();

export function trackPlayback(media: HTMLMediaElement): () => void {
  const onPlay = (): void => {
    for (const other of Array.from(tracked)) {
      if (other === media) continue;
      if (!other.isConnected) tracked.delete(other);
      if (!other.paused) other.pause();
    }
  };
  media.addEventListener('play', onPlay);
  tracked.add(media);
  return () => {
    media.removeEventListener('play', onPlay);
    tracked.delete(media);
  };
}

interface Level { volume: number; muted: boolean }

function readLevel(): Level {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as { volume?: unknown; muted?: unknown };
    const volume = typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 0.8;
    return { volume, muted: raw.muted === true };
  } catch {
    return { volume: 0.8, muted: false };
  }
}

const level: Level = readLevel();
const players = new Set<AudioPlayer>();

function saveLevel(): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(level));
  } catch {
    return;
  }
}

const peakCache = new Map<string, Float32Array | null>();
const loading = new Map<string, Promise<Float32Array | null>>();
let decoder: OfflineAudioContext | null | undefined;

function decodeContext(): OfflineAudioContext | null {
  if (decoder !== undefined) return decoder;
  try {
    const Ctor = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    decoder = Ctor ? new Ctor(1, 1, DECODE_RATE) : null;
  } catch {
    decoder = null;
  }
  return decoder;
}

function remember(url: string, peaks: Float32Array | null): Float32Array | null {
  peakCache.delete(url);
  peakCache.set(url, peaks);
  if (peakCache.size > CACHE_MAX) {
    const oldest = peakCache.keys().next().value;
    if (oldest !== undefined) peakCache.delete(oldest);
  }
  return peaks;
}

function toPeaks(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(PEAKS);
  const length = buffer.length;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < PEAKS; i++) {
      const from = Math.floor((i * length) / PEAKS);
      const to = Math.max(from + 1, Math.floor(((i + 1) * length) / PEAKS));
      let top = out[i];
      for (let k = from; k < to && k < length; k++) {
        const v = Math.abs(data[k]);
        if (v > top) top = v;
      }
      out[i] = top;
    }
  }
  let loudest = 0;
  for (let i = 0; i < PEAKS; i++) if (out[i] > loudest) loudest = out[i];
  if (loudest < 1e-4) return out;
  for (let i = 0; i < PEAKS; i++) out[i] = Math.pow(out[i] / loudest, 0.75);
  return out;
}

function loadPeaks(url: string): Promise<Float32Array | null> {
  if (peakCache.has(url)) return Promise.resolve(remember(url, peakCache.get(url) ?? null));
  const running = loading.get(url);
  if (running) return running;
  const job = (async (): Promise<Float32Array | null> => {
    const context = decodeContext();
    if (!context) return remember(url, null);
    let bytes: ArrayBuffer;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      if (Number(res.headers.get('content-length')) > MAX_DECODE_BYTES) return remember(url, null);
      bytes = await res.arrayBuffer();
      if (bytes.byteLength > MAX_DECODE_BYTES) return remember(url, null);
    } catch {
      return null;
    }
    try {
      return remember(url, toPeaks(await context.decodeAudioData(bytes)));
    } catch {
      return remember(url, null);
    }
  })().finally(() => {
    loading.delete(url);
  });
  loading.set(url, job);
  return job;
}

interface Palette { played: string; rest: string; head: string }

let palette: Palette | null = null;

function colors(): Palette {
  if (palette) return palette;
  const style = getComputedStyle(document.body);
  const pick = (name: string): string => style.getPropertyValue(name).trim() || 'currentColor';
  palette = { played: pick('--accent-color'), rest: pick('--text-muted'), head: pick('--text-primary') };
  return palette;
}

window.addEventListener('nm:ui-settings-changed', () => {
  palette = null;
  for (const player of players) player.repaint();
});

function seedOf(text: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const a = ((h >>> 0) % 6283) / 1000;
  const b = (((h >>> 8) >>> 0) % 6283) / 1000;
  return [a, b];
}

const stillMotion = (): boolean => document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

export class AudioPlayer {
  readonly el: HTMLElement;

  private readonly src: string;
  private readonly audio: HTMLAudioElement;
  private readonly wave: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly track: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly timeEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly range: HTMLInputElement;
  private readonly seeds: [number, number];
  private readonly untrack: () => void;
  private readonly resizer: ResizeObserver | null;
  private readonly watcher: IntersectionObserver | null;
  private peaks: Float32Array | null = null;
  private plain = false;
  private sourced = false;
  private waveStarted = false;
  private failed = false;
  private blendFrom = 0;
  private blend = 0;
  private raf = 0;
  private width = 0;
  private height = 0;
  private dragging = false;
  private dragRatio = 0;
  private wantRatio: number | null = null;
  private lastRatio = -1;
  private destroyed = false;

  constructor(src: string, opts: AudioPlayerOptions = {}) {
    this.src = src;
    this.seeds = seedOf(src);
    this.el = el(
      `<div class="fc-ap${opts.compact ? ' is-compact' : ''}" data-state="idle">` +
        `<button class="fc-ap-play" type="button"></button>` +
        `<div class="fc-ap-wave" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="0:00">` +
        `<canvas class="fc-ap-canvas"></canvas><div class="fc-ap-track" hidden><div class="fc-ap-fill"></div></div></div>` +
        `<span class="fc-ap-time">0:00</span>` +
        `<div class="fc-ap-vol"><button class="fc-ap-mute" type="button"></button>` +
        `<input class="fc-ap-range" type="range" min="0" max="100" step="1" value="80" data-en-title="Volume" title="${t('Volume')}" aria-label="${t('Volume')}"></div>` +
        `<audio preload="none" hidden></audio></div>`,
    );
    this.audio = q<HTMLAudioElement>(this.el, 'audio');
    this.wave = q(this.el, '.fc-ap-wave');
    this.canvas = q<HTMLCanvasElement>(this.el, '.fc-ap-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.track = q(this.el, '.fc-ap-track');
    this.fill = q(this.el, '.fc-ap-fill');
    this.playBtn = q<HTMLButtonElement>(this.el, '.fc-ap-play');
    this.timeEl = q(this.el, '.fc-ap-time');
    this.muteBtn = q<HTMLButtonElement>(this.el, '.fc-ap-mute');
    this.range = q<HTMLInputElement>(this.el, '.fc-ap-range');
    this.wave.setAttribute('aria-label', t('Seek'));
    this.paintPlay();
    this.paintVolume();
    this.applyLevel();
    this.wireAudio();
    this.wireControls();
    this.wireWave();
    players.add(this);
    this.untrack = trackPlayback(this.audio);
    if (!this.ctx) this.usePlain();
    this.resizer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.measure()) : null;
    this.resizer?.observe(this.wave);
    this.watcher =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (hits) => {
              if (hits.some((h) => h.isIntersecting)) this.start();
            },
            { threshold: 0.15 },
          )
        : null;
    if (this.watcher) this.watcher.observe(this.el);
    else queueMicrotask(() => this.start());
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    window.cancelAnimationFrame(this.raf);
    this.watcher?.disconnect();
    this.resizer?.disconnect();
    this.untrack();
    players.delete(this);
    this.audio.pause();
    if (this.audio.hasAttribute('src')) {
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.el.remove();
  }

  repaint(): void {
    this.lastRatio = -1;
    this.update();
  }

  private start(): void {
    if (this.destroyed) return;
    this.watcher?.disconnect();
    this.ensureSource();
    this.loadWave();
  }

  private ensureSource(): void {
    if (this.sourced) return;
    this.sourced = true;
    this.audio.preload = 'metadata';
    this.audio.src = this.src;
  }

  private loadWave(): void {
    if (this.waveStarted || this.plain) return;
    this.waveStarted = true;
    void loadPeaks(this.src).then((peaks) => {
      if (this.destroyed) return;
      if (!peaks) {
        this.usePlain();
        return;
      }
      this.peaks = peaks;
      this.blendFrom = performance.now();
      if (stillMotion()) this.blend = 1;
      this.lastRatio = -1;
      this.schedule();
    });
  }

  private usePlain(): void {
    if (this.plain) return;
    this.plain = true;
    setHidden(this.canvas, true);
    setHidden(this.track, false);
    setClass(this.el, 'is-plain', true);
    this.lastRatio = -1;
    this.update();
  }

  private wireAudio(): void {
    const a = this.audio;
    a.addEventListener('loadedmetadata', () => {
      this.applyWanted();
      this.update();
    });
    a.addEventListener('durationchange', () => this.update());
    a.addEventListener('timeupdate', () => this.update());
    a.addEventListener('seeked', () => this.update());
    a.addEventListener('play', () => {
      setAttr(this.el, 'data-state', 'playing');
      this.paintPlay();
      this.schedule();
    });
    const stopped = (): void => {
      if (!this.failed) setAttr(this.el, 'data-state', 'idle');
      this.paintPlay();
      this.update();
    };
    a.addEventListener('pause', stopped);
    a.addEventListener('ended', stopped);
    a.addEventListener('error', () => {
      if (!this.sourced || !a.hasAttribute('src')) return;
      this.failed = true;
      setAttr(this.el, 'data-state', 'error');
      this.playBtn.disabled = true;
      setText(this.timeEl, t('Unavailable'));
      this.paintPlay();
    });
    a.addEventListener('volumechange', () => this.paintVolume());
  }

  private wireControls(): void {
    this.playBtn.addEventListener('click', () => this.toggle());
    this.muteBtn.addEventListener('click', () => {
      level.muted = !level.muted;
      if (!level.muted && level.volume === 0) level.volume = 0.5;
      this.syncLevel();
    });
    this.range.addEventListener('input', () => {
      level.volume = Math.min(1, Math.max(0, Number(this.range.value) / 100));
      level.muted = level.volume === 0;
      this.syncLevel();
    });
  }

  private syncLevel(): void {
    saveLevel();
    for (const player of players) {
      player.applyLevel();
      player.paintVolume();
    }
  }

  private applyLevel(): void {
    if (this.audio.volume !== level.volume) this.audio.volume = level.volume;
    if (this.audio.muted !== level.muted) this.audio.muted = level.muted;
  }

  private paintVolume(): void {
    const off = level.muted || level.volume === 0;
    setHtml(this.muteBtn, icon(off ? 'volumeOff' : 'volume', 16), off ? 'off' : 'on');
    const label = off ? t('Unmute') : t('Mute');
    setTitle(this.muteBtn, label);
    setAttr(this.muteBtn, 'aria-label', label);
    const shown = String(Math.round((off ? 0 : level.volume) * 100));
    if (this.range.value !== shown) this.range.value = shown;
  }

  private paintPlay(): void {
    const playing = !this.audio.paused;
    setHtml(this.playBtn, icon(playing ? 'pause' : 'play', 16), playing ? 'pause' : 'play');
    const label = playing ? t('Pause') : t('Play');
    setTitle(this.playBtn, label);
    setAttr(this.playBtn, 'aria-label', label);
  }

  private toggle(): void {
    if (this.failed) return;
    this.ensureSource();
    if (this.audio.paused) {
      this.audio.play().catch(() => undefined);
    } else {
      this.audio.pause();
    }
  }

  private duration(): number {
    const d = this.audio.duration;
    return Number.isFinite(d) && d > 0 ? d : 0;
  }

  private ratio(): number {
    if (this.dragging) return this.dragRatio;
    if (this.wantRatio !== null) return this.wantRatio;
    const d = this.duration();
    return d ? Math.min(1, Math.max(0, this.audio.currentTime / d)) : 0;
  }

  private seekRatio(ratio: number): void {
    const r = Math.min(1, Math.max(0, ratio));
    this.ensureSource();
    this.loadWave();
    const d = this.duration();
    if (d) {
      this.wantRatio = null;
      this.audio.currentTime = r * d;
    } else {
      this.wantRatio = r;
    }
    this.lastRatio = -1;
    this.update();
  }

  private seekBy(seconds: number): void {
    const d = this.duration();
    if (!d) return;
    this.seekRatio((this.audio.currentTime + seconds) / d);
  }

  private applyWanted(): void {
    const d = this.duration();
    if (this.wantRatio === null || !d) return;
    const r = this.wantRatio;
    this.wantRatio = null;
    this.audio.currentTime = r * d;
  }

  private wireWave(): void {
    const at = (clientX: number): number => {
      const box = this.wave.getBoundingClientRect();
      return box.width ? (clientX - box.left) / box.width : 0;
    };
    this.wave.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.failed) return;
      e.preventDefault();
      this.wave.focus({ preventScroll: true });
      this.wave.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.dragRatio = Math.min(1, Math.max(0, at(e.clientX)));
      this.seekRatio(this.dragRatio);
    });
    this.wave.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.dragRatio = Math.min(1, Math.max(0, at(e.clientX)));
      this.seekRatio(this.dragRatio);
    });
    const end = (): void => {
      if (!this.dragging) return;
      this.dragging = false;
      this.lastRatio = -1;
      this.update();
    };
    this.wave.addEventListener('pointerup', end);
    this.wave.addEventListener('pointercancel', end);
    this.wave.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = e.shiftKey ? SEEK_BIG : SEEK_STEP;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') this.seekBy(-step);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') this.seekBy(step);
      else if (e.key === 'Home') this.seekRatio(0);
      else if (e.key === 'End') this.seekRatio(1);
      else if (e.key === ' ' || e.key === 'Enter') this.toggle();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }

  private measure(): void {
    if (this.destroyed) return;
    const w = this.wave.clientWidth;
    const h = this.wave.clientHeight;
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.lastRatio = -1;
    this.update();
  }

  private schedule(): void {
    if (this.raf || this.destroyed) return;
    this.raf = window.requestAnimationFrame(() => {
      this.raf = 0;
      if (this.destroyed) return;
      if (this.peaks && this.blend < 1) {
        this.blend = Math.min(1, (performance.now() - this.blendFrom) / BLEND_MS);
        this.lastRatio = -1;
      }
      this.update();
      if (!this.audio.paused || (this.peaks && this.blend < 1)) this.schedule();
    });
  }

  private update(): void {
    if (this.destroyed) return;
    const ratio = this.ratio();
    const d = this.duration();
    const cur = this.dragging || this.wantRatio !== null ? ratio * d : this.audio.currentTime;
    if (!this.failed) setText(this.timeEl, d ? `${clockText(cur)} / ${clockText(d)}` : clockText(cur));
    setAttr(this.wave, 'aria-valuemax', String(Math.round(d)));
    setAttr(this.wave, 'aria-valuenow', String(Math.round(cur)));
    setAttr(this.wave, 'aria-valuetext', d ? `${clockText(cur)} / ${clockText(d)}` : clockText(cur));
    if (ratio === this.lastRatio) return;
    this.lastRatio = ratio;
    if (this.plain) setStyleVar(this.fill, 'width', `${(ratio * 100).toFixed(2)}%`);
    else this.draw(ratio);
  }

  private draw(ratio: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!ctx || !w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const pal = colors();
    const step = BAR_W + BAR_GAP;
    const n = Math.max(1, Math.floor((w + BAR_GAP) / step));
    const mid = h / 2;
    const reach = Math.max(1, mid - 1);
    const [sa, sb] = this.seeds;
    for (let i = 0; i < n; i++) {
      const x = i * step;
      const u = i / n;
      const ghost = 0.16 + 0.5 * (0.55 * (0.5 + 0.5 * Math.sin(u * 38 + sa)) + 0.45 * (0.5 + 0.5 * Math.sin(u * 11 + sb)));
      let amp = ghost;
      if (this.peaks) {
        const from = Math.floor((i * PEAKS) / n);
        const to = Math.max(from + 1, Math.floor(((i + 1) * PEAKS) / n));
        let real = 0;
        for (let k = from; k < to && k < PEAKS; k++) if (this.peaks[k] > real) real = this.peaks[k];
        amp = ghost * (1 - this.blend) + real * this.blend;
      }
      const half = Math.max(1, amp * reach);
      const played = (x + BAR_W / 2) / w <= ratio;
      ctx.globalAlpha = this.peaks ? (played ? 1 : 0.7) : played ? 0.8 : 0.35;
      ctx.fillStyle = played ? pal.played : pal.rest;
      ctx.fillRect(x, mid - half, BAR_W, half * 2);
    }
    if (ratio > 0 && ratio < 1) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = pal.head;
      ctx.fillRect(Math.min(w - 1.5, Math.max(0, ratio * w - 0.75)), 0, 1.5, h);
    }
    ctx.globalAlpha = 1;
  }
}
