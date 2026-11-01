import { makeVideo } from '../../engine/handoff';
import { mediaFileUrl, type Media } from '../../io/api';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setHtml, setStyleVar, setText, setTitle } from '../dom';
import { onLanguage, relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { importBlob } from './hidden-import';
import { ToolShell, toolButton } from './tool-shell';
import '../../styles/tools-region.css';

const COUNT_MIN = 1;
const COUNT_MAX = 50;
const COUNT_DEFAULT = 10;
const SPACING_MIN = 1;
const SPACING_DEFAULT = 100;
const SEEK_TIMEOUT_MS = 5000;
const READY_TIMEOUT_MS = 5000;
const END_GUARD = 0.001;
const EPS = 1e-6;
const STEP_SEC = 0.1;
const STEP_BIG_SEC = 1;

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

export function clock(seconds: number): string {
  const total = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 1000);
  const minutes = Math.floor(total / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  return `${pad(minutes)}:${pad(secs)}.${pad(total % 1000, 3)}`;
}

export function frameTimes(start: number, count: number, spacingMs: number, duration: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = start + (i * spacingMs) / 1000;
    if (at > duration + EPS) break;
    out.push(Math.min(at, duration));
  }
  return out;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(raw));
  if (raw.trim() === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function frameName(time: number): string {
  return `frame-${time.toFixed(3)}s.png`;
}

interface Frame {
  time: number;
  tile: HTMLElement;
  img: HTMLImageElement;
  skel: HTMLElement;
  save: HTMLButtonElement;
  turn: HTMLButtonElement;
  blob: Blob | null;
  url: string | null;
  savedId: string | null;
  hiddenId: string | null;
  working: 'save' | 'turn' | null;
}

class FrameExtractor {
  private readonly shell: ToolShell;
  private readonly root: HTMLElement;
  private readonly view: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly big: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly firstBtn: HTMLButtonElement;
  private readonly lastBtn: HTMLButtonElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly time: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volume: HTMLInputElement;
  private readonly info: HTMLElement;
  private readonly results: HTMLElement;
  private readonly resultsHead: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly startOut: HTMLElement;
  private readonly count: HTMLInputElement;
  private readonly spacing: HTMLInputElement;
  private readonly run: HTMLButtonElement;
  private readonly runLabel: HTMLElement;
  private readonly status: HTMLElement;
  private media: Media | null = null;
  private frames: Frame[] = [];
  private start = 0;
  private dragging = false;
  private running = false;
  private stopping = false;
  private ticking = 0;
  private opened = 0;

  constructor(host: HTMLElement) {
    this.shell = new ToolShell({
      id: 'frame-extractor',
      title: 'Extract video frames',
      description: 'Pick a moment in a video and capture still frames at an even spacing.',
      icon: 'frames',
      kinds: ['video'],
      page: null,
      history: 'none',
      change: false,
      onSource: (media) => this.open(media),
      onReset: () => this.close(),
    });
    const change = toolButton({ label: 'Change video', icon: 'refresh', title: 'Choose a different video', run: () => this.shell.reset() });
    this.shell.actions.append(change);

    this.root = el(
      `<div class="fc-fx">` +
        `<div class="fc-fx-scroll">` +
        `<div class="fc-fx-player">` +
        `<div class="fc-fx-view"><video class="fc-fx-video" playsinline preload="auto"></video>` +
        `<button class="fc-fx-big" type="button" data-en-title="Play">${icon('play', 28)}</button></div>` +
        `<div class="fc-fx-ctl">` +
        `<button class="fc-fx-btn" type="button" data-act="play" data-en-title="Play"></button>` +
        `<button class="fc-fx-btn" type="button" data-act="first" data-en-title="Go to the start">${icon('frameStart', 16)}</button>` +
        `<button class="fc-fx-btn" type="button" data-act="last" data-en-title="Go to the end">${icon('frameEnd', 16)}</button>` +
        `<div class="fc-fx-bar" role="slider" tabindex="0" data-en-title="Start time"><span class="fc-fx-track"><span class="fc-fx-fill"></span></span><span class="fc-fx-mark"></span></div>` +
        `<span class="fc-fx-clock"></span>` +
        `<button class="fc-fx-btn" type="button" data-act="mute" data-en-title="Mute"></button>` +
        `<input class="fc-fx-vol" type="range" min="0" max="1" step="0.05" value="1" data-en-title="Volume">` +
        `</div></div>` +
        `<dl class="fc-fx-info"><div><dt data-en="Duration">Duration</dt><dd data-fact="duration"></dd></div>` +
        `<div><dt data-en="Resolution">Resolution</dt><dd data-fact="size"></dd></div></dl>` +
        `<section class="fc-fx-results" hidden><header class="fc-fx-results-head"><h3 data-en="Extracted frames">Extracted frames</h3><span class="fc-fx-results-n"></span></header>` +
        `<div class="fc-fx-grid"></div></section>` +
        `</div></div>`,
    );
    this.view = q(this.root, '.fc-fx-view');
    this.video = q(this.root, '.fc-fx-video');
    this.big = q(this.root, '.fc-fx-big');
    this.playBtn = q(this.root, '[data-act="play"]');
    this.firstBtn = q(this.root, '[data-act="first"]');
    this.lastBtn = q(this.root, '[data-act="last"]');
    this.bar = q(this.root, '.fc-fx-bar');
    this.fill = q(this.root, '.fc-fx-fill');
    this.mark = q(this.root, '.fc-fx-mark');
    this.time = q(this.root, '.fc-fx-clock');
    this.muteBtn = q(this.root, '[data-act="mute"]');
    this.volume = q(this.root, '.fc-fx-vol');
    this.info = q(this.root, '.fc-fx-info');
    this.results = q(this.root, '.fc-fx-results');
    this.resultsHead = q(this.root, '.fc-fx-results-n');
    this.grid = q(this.root, '.fc-fx-grid');
    this.shell.work.append(this.root);

    const dock = el(
      `<div class="fc-fx-dock">` +
        `<div class="fc-fx-start"><span class="fc-fx-lab" data-en="Start time">Start time</span><output class="fc-fx-start-v"></output></div>` +
        `<label class="fc-fx-field"><span data-en="Frames">Frames</span><input class="cv-input fc-fx-num" type="number" inputmode="numeric" min="${COUNT_MIN}" max="${COUNT_MAX}" step="1" value="${COUNT_DEFAULT}" data-field="count"></label>` +
        `<label class="fc-fx-field"><span data-en="Spacing (ms)">Spacing (ms)</span><input class="cv-input fc-fx-num" type="number" inputmode="numeric" min="${SPACING_MIN}" step="1" value="${SPACING_DEFAULT}" data-field="spacing"></label>` +
        `<button class="cv-btn cv-btn-primary fc-fx-run" type="button"><span class="fc-fx-spin">${icon('loading', 14)}</span><span class="fc-fx-run-lab" data-en="Extract frames">Extract frames</span></button>` +
        `<p class="fc-fx-status" role="status"></p></div>`,
    );
    this.shell.dock.append(dock);
    this.startOut = q(dock, '.fc-fx-start-v');
    this.count = q(dock, '[data-field="count"]');
    this.spacing = q(dock, '[data-field="spacing"]');
    this.run = q(dock, '.fc-fx-run');
    this.runLabel = q(dock, '.fc-fx-run-lab');
    this.status = q(dock, '.fc-fx-status');

    this.wire();
    relabel(this.root);
    relabel(dock);
    onLanguage(() => {
      relabel(this.root);
      relabel(dock);
      this.paintAll();
    });
    host.replaceChildren(this.shell.el);
    this.paintAll();
  }

  private wire(): void {
    const v = this.video;
    this.big.addEventListener('click', () => this.toggle());
    v.addEventListener('click', () => this.toggle());
    this.playBtn.addEventListener('click', () => this.toggle());
    this.firstBtn.addEventListener('click', () => this.jump(0));
    this.lastBtn.addEventListener('click', () => this.jump(this.length()));
    this.muteBtn.addEventListener('click', () => {
      v.muted = !v.muted;
    });
    this.volume.addEventListener('input', () => {
      v.volume = Number(this.volume.value);
      if (v.volume > 0 && v.muted) v.muted = false;
    });
    for (const name of ['play', 'pause', 'ended', 'volumechange']) v.addEventListener(name, () => this.paintControls());
    for (const name of ['loadedmetadata', 'durationchange', 'seeked', 'timeupdate']) v.addEventListener(name, () => this.paintTime());
    v.addEventListener('play', () => this.startTicking());
    v.addEventListener('error', () => {
      if (this.media && v.getAttribute('src')) toast(t('The video could not be opened.'), 'error', { key: 'fx-open' });
    });
    v.addEventListener('loadedmetadata', () => this.paintFacts());

    this.bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.ready()) return;
      e.preventDefault();
      this.bar.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.scrub(e);
    });
    this.bar.addEventListener('pointermove', (e) => {
      if (this.dragging) this.scrub(e);
    });
    const end = (e: PointerEvent): void => {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.bar.hasPointerCapture(e.pointerId)) this.bar.releasePointerCapture(e.pointerId);
    };
    this.bar.addEventListener('pointerup', end);
    this.bar.addEventListener('pointercancel', end);
    this.bar.addEventListener('keydown', (e) => this.onBarKey(e));

    this.count.addEventListener('change', () => this.settle());
    this.spacing.addEventListener('change', () => this.settle());
    this.count.addEventListener('input', () => this.paintRun());
    this.spacing.addEventListener('input', () => this.paintRun());
    this.run.addEventListener('click', () => void this.extract());
    this.grid.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const btn = target?.closest<HTMLButtonElement>('[data-act]');
      const tile = btn?.closest<HTMLElement>('.fc-fx-tile');
      if (!btn || !tile) return;
      const frame = this.frames.find((f) => f.tile === tile);
      if (!frame) return;
      if (btn.dataset.act === 'save') void this.save(frame);
      else if (btn.dataset.act === 'turn') void this.turn(frame);
    });
  }

  private length(): number {
    const d = this.video.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.media?.durationSec ?? 0;
  }

  private ready(): boolean {
    return this.media !== null && this.length() > 0 && !this.running;
  }

  private open(media: Media): void {
    this.opened++;
    this.clearFrames();
    this.media = media;
    this.start = 0;
    this.running = false;
    this.stopping = false;
    const v = this.video;
    v.pause();
    v.removeAttribute('src');
    v.src = mediaFileUrl(media.id);
    v.load();
    setStyleVar(this.view, '--fc-fx-ar', media.width && media.height ? `${media.width} / ${media.height}` : '16 / 9');
    setAttr(this.view, 'data-sized', media.width && media.height ? '1' : '0');
    this.paintAll();
  }

  private close(): void {
    this.opened++;
    this.clearFrames();
    this.media = null;
    this.running = false;
    this.stopping = false;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.paintAll();
  }

  private toggle(): void {
    if (!this.ready()) return;
    if (this.video.paused || this.video.ended) {
      if (this.video.ended) this.video.currentTime = 0;
      void this.video.play().catch(() => undefined);
    } else {
      this.video.pause();
    }
  }

  private jump(seconds: number): void {
    if (!this.ready()) return;
    const at = Math.min(seconds, this.length());
    this.start = at;
    this.video.currentTime = Math.min(at, Math.max(0, this.length() - END_GUARD));
    this.paintAll();
  }

  private scrub(e: PointerEvent): void {
    const r = this.bar.getBoundingClientRect();
    const f = r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
    this.jump(f * this.length());
  }

  private onBarKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? STEP_BIG_SEC : STEP_SEC;
    let handled = true;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') this.jump(Math.max(0, this.start - step));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') this.jump(this.start + step);
    else if (e.key === 'Home') this.jump(0);
    else if (e.key === 'End') this.jump(this.length());
    else if (e.key === ' ') this.toggle();
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    e.stopPropagation();
  }

  private startTicking(): void {
    if (this.ticking) return;
    const step = (): void => {
      if (this.video.paused || this.video.ended || !this.media) {
        this.ticking = 0;
        return;
      }
      if (!this.running && !this.dragging) this.start = this.video.currentTime;
      this.paintTime();
      this.ticking = window.requestAnimationFrame(step);
    };
    this.ticking = window.requestAnimationFrame(step);
  }

  private settle(): void {
    this.count.value = String(clampInt(this.count.value, COUNT_MIN, COUNT_MAX, COUNT_DEFAULT));
    this.spacing.value = String(clampInt(this.spacing.value, SPACING_MIN, Number.MAX_SAFE_INTEGER, SPACING_DEFAULT));
    this.paintRun();
  }

  private settings(): { count: number; spacing: number } {
    return {
      count: clampInt(this.count.value, COUNT_MIN, COUNT_MAX, COUNT_DEFAULT),
      spacing: clampInt(this.spacing.value, SPACING_MIN, Number.MAX_SAFE_INTEGER, SPACING_DEFAULT),
    };
  }

  private paintAll(): void {
    const on = this.media !== null;
    setHidden(this.root, !on);
    this.paintControls();
    this.paintTime();
    this.paintFacts();
    this.paintRun();
  }

  private paintControls(): void {
    const playing = !this.video.paused && !this.video.ended;
    setHtml(this.playBtn, icon(playing ? 'pause' : 'play', 16), playing ? 'pause' : 'play');
    const label = t(playing ? 'Pause' : 'Play');
    setTitle(this.playBtn, label);
    setAttr(this.playBtn, 'aria-label', label);
    setHidden(this.big, playing || this.running);
    setTitle(this.big, t('Play'));
    const muted = this.video.muted || this.video.volume === 0;
    setHtml(this.muteBtn, icon(muted ? 'volumeOff' : 'volume', 16), muted ? 'off' : 'on');
    setTitle(this.muteBtn, t(muted ? 'Unmute' : 'Mute'));
    setAttr(this.muteBtn, 'aria-label', t(muted ? 'Unmute' : 'Mute'));
    const free = !this.running && this.media !== null;
    for (const b of [this.playBtn, this.firstBtn, this.lastBtn, this.big]) setDisabled(b, !free);
    setAttr(this.bar, 'aria-disabled', free ? null : 'true');
    setAttr(this.bar, 'aria-label', t('Start time'));
    setAttr(this.volume, 'aria-label', t('Volume'));
    setTitle(this.volume, t('Volume'));
    setTitle(this.firstBtn, t('Go to the start'));
    setTitle(this.lastBtn, t('Go to the end'));
    setAttr(this.firstBtn, 'aria-label', t('Go to the start'));
    setAttr(this.lastBtn, 'aria-label', t('Go to the end'));
  }

  private paintTime(): void {
    const d = this.length();
    const now = this.video.currentTime || 0;
    const frac = d > 0 ? Math.min(1, Math.max(0, now / d)) : 0;
    const mark = d > 0 ? Math.min(1, Math.max(0, this.start / d)) : 0;
    setStyleVar(this.fill, 'width', `${(frac * 100).toFixed(3)}%`);
    setStyleVar(this.mark, 'left', `${(mark * 100).toFixed(3)}%`);
    setText(this.time, `${clock(now)} / ${clock(d)}`);
    setAttr(this.bar, 'aria-valuemin', '0');
    setAttr(this.bar, 'aria-valuemax', d.toFixed(3));
    setAttr(this.bar, 'aria-valuenow', this.start.toFixed(3));
    setAttr(this.bar, 'aria-valuetext', clock(this.start));
    setText(this.startOut, clock(this.start));
  }

  private paintFacts(): void {
    const m = this.media;
    const d = this.length();
    const w = this.video.videoWidth || m?.width || 0;
    const h = this.video.videoHeight || m?.height || 0;
    setText(q(this.info, '[data-fact="duration"]'), m && d > 0 ? clock(d) : '');
    setText(q(this.info, '[data-fact="size"]'), m && w && h ? `${w} x ${h}` : '');
  }

  private paintRun(): void {
    const { count, spacing } = this.settings();
    const plan = this.media ? frameTimes(this.start, count, spacing, this.length()).length : 0;
    const idle = this.media !== null && this.length() > 0;
    setDisabled(this.run, !idle || (!this.running && plan === 0));
    setAttr(this.run, 'aria-busy', this.running ? 'true' : null);
    setClass(this.run, 'is-running', this.running);
    setText(this.runLabel, t(this.running ? (this.stopping ? 'Stopping...' : 'Stop') : 'Extract frames'));
    for (const i of [this.count, this.spacing]) setDisabled(i, this.running);
    if (this.running) return;
    let text = '';
    if (this.media && idle && plan === 0) text = t('The start time is past the end of the video.');
    else if (this.media && idle && plan < count) text = tn(plan, 'Only {n} frame fits before the end of the video.', 'Only {n} frames fit before the end of the video.');
    setText(this.status, text);
  }

  private clearFrames(): void {
    for (const f of this.frames) if (f.url) URL.revokeObjectURL(f.url);
    this.frames = [];
    this.grid.replaceChildren();
    setHidden(this.results, true);
  }

  private makeTile(time: number): Frame {
    const w = this.video.videoWidth || this.media?.width || 16;
    const h = this.video.videoHeight || this.media?.height || 9;
    const tile = el(
      `<figure class="fc-fx-tile"><div class="fc-fx-shot" style="aspect-ratio:${w} / ${h}"><img class="fc-fx-img" alt="" draggable="false" hidden><span class="fc-fx-skel"></span></div>` +
        `<figcaption><span class="fc-fx-at">${escapeHtml(clock(time))}</span><span class="fc-fx-acts">` +
        `<button class="cv-btn fc-fx-act" type="button" data-act="save" disabled>${icon('library', 14)}<span class="fc-fx-act-lab"></span></button>` +
        `<button class="cv-btn fc-fx-act" type="button" data-act="turn" disabled>${icon('video', 14)}<span class="fc-fx-act-lab"></span></button></span></figcaption></figure>`,
    );
    const frame: Frame = {
      time,
      tile,
      img: q(tile, '.fc-fx-img'),
      skel: q(tile, '.fc-fx-skel'),
      save: q(tile, '[data-act="save"]'),
      turn: q(tile, '[data-act="turn"]'),
      blob: null,
      url: null,
      savedId: null,
      hiddenId: null,
      working: null,
    };
    this.paintTile(frame);
    return frame;
  }

  private paintTile(f: Frame): void {
    const has = f.blob !== null;
    setText(q(f.save, '.fc-fx-act-lab'), t(f.savedId ? 'Saved' : 'Save'));
    setText(q(f.turn, '.fc-fx-act-lab'), t('Turn into video'));
    setDisabled(f.save, !has || f.savedId !== null || f.working !== null);
    setDisabled(f.turn, !has || f.working === 'turn');
    setClass(f.tile, 'is-saved', f.savedId !== null);
    setAttr(f.tile, 'aria-busy', f.working ? 'true' : null);
  }

  private fillTile(f: Frame, blob: Blob): void {
    f.blob = blob;
    f.url = URL.createObjectURL(blob);
    f.img.src = f.url;
    setHidden(f.img, false);
    setHidden(f.skel, true);
    this.paintTile(f);
  }

  private async extract(): Promise<void> {
    if (this.running) {
      this.stopping = true;
      this.paintRun();
      return;
    }
    const media = this.media;
    if (!media) return;
    const v = this.video;
    const { count, spacing } = this.settings();
    const times = frameTimes(this.start, count, spacing, this.length());
    if (!times.length) {
      toast(t('No frames can be taken: the start time is past the end of the video.'), 'error', { key: 'fx-none' });
      return;
    }
    const token = this.opened;
    const origin = { time: v.currentTime, playing: !v.paused && !v.ended };
    this.running = true;
    this.stopping = false;
    v.pause();
    this.clearFrames();
    const fresh = times.map((at) => this.makeTile(at));
    this.frames = fresh;
    this.grid.replaceChildren(...fresh.map((f) => f.tile));
    setHidden(this.results, false);
    setText(this.resultsHead, '');
    this.paintAll();
    let made = 0;
    let failed = false;
    try {
      if (!(await this.waitReady())) throw new Error(t('The video is not ready yet. Try again in a moment.'));
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error(t('Frames cannot be drawn in this window.'));
      for (let i = 0; i < times.length; i++) {
        if (this.stopping || token !== this.opened) break;
        await this.seekTo(Math.min(times[i], Math.max(0, this.length() - END_GUARD)));
        if (token !== this.opened) return;
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error(t('A frame could not be encoded.'));
        this.fillTile(fresh[i], blob);
        made++;
        setText(this.resultsHead, tn(made, '{n} frame', '{n} frames'));
      }
    } catch (err) {
      failed = true;
      if (token === this.opened) this.complain(err);
    } finally {
      if (token === this.opened) {
        const stopped = this.stopping;
        await this.restore(origin).catch(() => undefined);
        this.frames = fresh.filter((f) => f.blob !== null);
        for (const f of fresh) if (f.blob === null) f.tile.remove();
        if (made === 0) setHidden(this.results, true);
        setText(this.resultsHead, made ? tn(made, '{n} frame', '{n} frames') : '');
        this.running = false;
        this.stopping = false;
        this.paintAll();
        if (made === 0 && !failed && !stopped) toast(t('No frames could be taken from this video.'), 'error', { key: 'fx-zero' });
        else if (made > 0) this.results.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }

  private complain(err: unknown): void {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      toast(t('This video cannot be read for frames. Upload the file directly and try again.'), 'error', { key: 'fx-secure' });
      return;
    }
    toast(err instanceof Error && err.message ? err.message : t('The frames could not be taken.'), 'error', { key: 'fx-fail' });
  }

  private waitReady(): Promise<boolean> {
    const v = this.video;
    if (v.readyState >= 2 && v.videoWidth > 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok: boolean): void => {
        window.clearTimeout(timer);
        v.removeEventListener('loadeddata', onLoad);
        resolve(ok);
      };
      const onLoad = (): void => done(v.videoWidth > 0);
      const timer = window.setTimeout(() => done(false), READY_TIMEOUT_MS);
      v.addEventListener('loadeddata', onLoad);
    });
  }

  private seekTo(time: number): Promise<void> {
    const v = this.video;
    return new Promise((resolve, reject) => {
      if (!v.seeking && Math.abs(v.currentTime - time) < EPS) {
        resolve();
        return;
      }
      const finish = (err?: Error): void => {
        window.clearTimeout(timer);
        v.removeEventListener('seeked', onSeeked);
        v.removeEventListener('error', onError);
        if (err) reject(err);
        else resolve();
      };
      const onSeeked = (): void => finish();
      const onError = (): void => finish(new Error(t('The video stopped while taking frames.')));
      const timer = window.setTimeout(() => finish(new Error(t('The video did not respond while moving to a frame. Try a shorter clip or another file.'))), SEEK_TIMEOUT_MS);
      v.addEventListener('seeked', onSeeked);
      v.addEventListener('error', onError);
      v.currentTime = time;
    });
  }

  private async restore(origin: { time: number; playing: boolean }): Promise<void> {
    const v = this.video;
    await this.seekTo(Math.min(origin.time, Math.max(0, this.length() - END_GUARD)));
    if (origin.playing) await v.play().catch(() => undefined);
  }

  private async save(f: Frame): Promise<void> {
    if (!f.blob || f.savedId || f.working) return;
    f.working = 'save';
    this.paintTile(f);
    try {
      const item = await importBlob(f.blob, frameName(f.time), { hidden: false });
      f.savedId = item.id;
      toast(t('Frame saved to the library.'), 'success', { key: `fx-saved:${item.id}` });
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The frame could not be saved.'), 'error', { key: 'fx-save' });
    } finally {
      f.working = null;
      this.paintTile(f);
    }
  }

  private async turn(f: Frame): Promise<void> {
    if (!f.blob || f.working) return;
    f.working = 'turn';
    this.paintTile(f);
    try {
      let id = f.savedId ?? f.hiddenId;
      if (!id) {
        const item = await importBlob(f.blob, frameName(f.time), { hidden: true });
        id = item.id;
        f.hiddenId = id;
      }
      makeVideo(id);
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The frame could not be sent to Create Video.'), 'error', { key: 'fx-turn' });
    } finally {
      f.working = null;
      this.paintTile(f);
    }
  }
}

let mounted = false;

export function mountFrameExtractor(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  new FrameExtractor(host);
}
