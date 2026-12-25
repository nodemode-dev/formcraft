import { mediaFileUrl, mediaThumbUrl, type Media, type MediaKind } from '../../io/api';
import { el, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle, swapMedia } from '../dom';
import { icon } from '../icons';
import { t } from '../i18n';
import { trackPlayback } from '../media/audio-player';
import { coverKey, onCover } from '../viewers/cover';
import { clockText, type CardState } from './model';
import { RESULT_ACTIONS, type ResultAction } from './result-actions';

export const THUMB_W = 512;
const REF_W = 256;
const RETRY_MS = 3000;

const KIND_ICON: Record<MediaKind, string> = { image: 'image', video: 'video', audio: 'audio', model: 'cube', splat: 'globe', other: 'newFile' };

export interface CardView {
  state: CardState;
  kind: MediaKind;
  ratio: number;
  chip: string;
  prompt: string;
  model: string;
  when: string;
  whenTitle: string;
  stage: string;
  clock: string;
  percent: string;
  bar: 'none' | 'indeterminate' | 'determinate';
  progress: number;
  details: boolean;
  canCancel: boolean;
  cancelling: boolean;
  reason: string;
  message: string;
  canRetry: boolean;
  retrying: boolean;
  canFetch: boolean;
  canRecreate: boolean;
  media: Media | null;
  primary: ResultAction[];
  cost: string;
  canAddKey: boolean;
  viewed: boolean;
  selected: boolean;
  selecting: boolean;
  ref: string | null;
  busy: boolean;
}

const act = (name: string, label: string, glyph: string): string =>
  `<button class="fc-act" type="button" data-act="${name}" data-en-title="${label}" title="${t(label)}" aria-label="${t(label)}">${icon(glyph, 15)}</button>`;

const word = (name: string, label: string, glyph: string): string =>
  `<button class="fc-btn" type="button" data-act="${name}">${icon(glyph, 13)}<span data-en="${label}">${t(label)}</span></button>`;

const SHELL =
  `<div class="fc-card" role="listitem" data-state="pending" data-kind="image">` +
  `<div class="fc-media">` +
  `<img class="fc-ref" alt="" decoding="async" draggable="false">` +
  `<span class="fc-shimmer" aria-hidden="true"></span>` +
  `<span class="fc-glyph" aria-hidden="true"></span>` +
  `<img class="fc-img" alt="" decoding="async" draggable="false">` +
  `<video class="fc-vid" muted loop playsinline preload="none" tabindex="-1"></video>` +
  `<span class="fc-playmark" aria-hidden="true">${icon('play', 18)}</span>` +
  `</div>` +
  `<button class="fc-open" type="button"></button>` +
  `<div class="fc-info">` +
  `<div class="fc-state">` +
  `<span class="fc-mark"><span class="fc-spin" aria-hidden="true">${icon('loading', 22)}</span><span class="fc-bad" aria-hidden="true">${icon('error', 22)}</span></span>` +
  `<span class="fc-stage"></span><span class="fc-clock"></span><span class="fc-pct"></span><span class="fc-cost"></span>` +
  `<span class="fc-reason"></span><span class="fc-errmsg"></span>` +
  `<div class="fc-fail">` +
  word('fetch', 'Fetch again', 'download') +
  word('retry', 'Retry', 'refresh') +
  word('recreate', 'Edit prompt', 'pencil') +
  word('add-key', 'Add key', 'key') +
  word('dismiss', 'Dismiss', 'close') +
  `</div>` +
  `</div>` +
  `<div class="fc-foot">` +
  `<p class="fc-prompt"></p>` +
  `<div class="fc-player" hidden>` +
  `<button class="fc-pp" type="button" data-en-title="Play" title="${t('Play')}" aria-label="${t('Play')}"><span class="fc-i-play">${icon('play', 14)}</span><span class="fc-i-pause">${icon('pause', 14)}</span></button>` +
  `<span class="fc-track"><i></i></span><span class="fc-ptime"></span>` +
  `</div>` +
  `<div class="fc-meta"><span class="fc-model"></span><span class="fc-when"></span></div>` +
  `<span class="fc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i><b></b></span>` +
  `</div>` +
  `<div class="fc-actions">` +
  `<button class="fc-act fc-slot" type="button" hidden></button>`.repeat(3) +
  act('more', 'More', 'more') +
  word('cancel', 'Cancel', 'close') +
  `</div>` +
  `</div>` +
  `<span class="fc-chip"></span>` +
  `<span class="fc-check" aria-hidden="true">${icon('check', 12)}</span>` +
  `<span class="fc-viewed"><span>${icon('eye', 12)}</span><span data-en="Last viewed">${t('Last viewed')}</span></span>` +
  `</div>`;

let playing: Card | null = null;

export class Card {
  readonly el: HTMLElement;
  readonly frame: HTMLElement;
  state: CardState = 'pending';
  media: Media | null = null;
  onThumb: ((card: Card, first: boolean) => void) | null = null;
  private near = false;
  private readonly img: HTMLImageElement;
  private readonly ref: HTMLImageElement;
  private readonly vid: HTMLVideoElement;
  private readonly glyph: HTMLElement;
  private readonly open: HTMLButtonElement;
  private readonly stage: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly pct: HTMLElement;
  private readonly reason: HTMLElement;
  private readonly errmsg: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly model: HTMLElement;
  private readonly when: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly player: HTMLElement;
  private readonly pp: HTMLButtonElement;
  private readonly track: HTMLElement;
  private readonly ptime: HTMLElement;
  private readonly acts: Record<string, HTMLButtonElement[]> = {};
  private readonly slots: HTMLButtonElement[];
  private readonly cost: HTMLElement;
  private thumbFor = '';
  private coverFor = '';
  private refFor = '';
  private tries = 0;
  private audio: HTMLAudioElement | null = null;
  private untrack: (() => void) | null = null;
  private offCover: (() => void) | null = null;

  constructor() {
    this.el = el(SHELL);
    this.frame = q(this.el, '.fc-media');
    this.img = q<HTMLImageElement>(this.el, '.fc-img');
    this.ref = q<HTMLImageElement>(this.el, '.fc-ref');
    this.vid = q<HTMLVideoElement>(this.el, '.fc-vid');
    this.glyph = q(this.el, '.fc-glyph');
    this.open = q<HTMLButtonElement>(this.el, '.fc-open');
    this.stage = q(this.el, '.fc-stage');
    this.clock = q(this.el, '.fc-clock');
    this.pct = q(this.el, '.fc-pct');
    this.reason = q(this.el, '.fc-reason');
    this.errmsg = q(this.el, '.fc-errmsg');
    this.prompt = q(this.el, '.fc-prompt');
    this.model = q(this.el, '.fc-model');
    this.when = q(this.el, '.fc-when');
    this.chip = q(this.el, '.fc-chip');
    this.bar = q(this.el, '.fc-bar');
    this.player = q(this.el, '.fc-player');
    this.pp = q<HTMLButtonElement>(this.el, '.fc-pp');
    this.track = q(this.el, '.fc-track');
    this.ptime = q(this.el, '.fc-ptime');
    this.slots = Array.from(this.el.querySelectorAll<HTMLButtonElement>('.fc-slot'));
    this.cost = q(this.el, '.fc-cost');
    for (const b of Array.from(this.el.querySelectorAll<HTMLButtonElement>('.fc-info [data-act]'))) {
      const name = b.dataset.act ?? '';
      (this.acts[name] ??= []).push(b);
    }
    this.pp.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleAudio();
    });
    this.track.addEventListener('click', (e) => {
      e.stopPropagation();
      this.seek(e);
    });
    this.offCover = onCover((id) => {
      if (this.near && this.media?.id === id) this.load();
    });
  }

  get id(): string {
    return this.media?.id ?? '';
  }

  paint(v: CardView): void {
    const was = this.state;
    this.state = v.state;
    this.media = v.media;
    setAttr(this.el, 'data-state', v.state);
    setAttr(this.el, 'data-kind', v.kind);
    setStyleVar(this.el, '--fc-ar', v.ratio.toFixed(4));
    if (this.glyph.dataset.kind !== v.kind) {
      this.glyph.dataset.kind = v.kind;
      this.glyph.innerHTML = icon(KIND_ICON[v.kind] ?? 'newFile', 28);
    }
    setClass(this.el, 'is-details', v.details);
    setClass(this.el, 'is-selected', v.selected);
    setClass(this.el, 'is-selecting', v.selecting && v.state === 'media');
    setClass(this.el, 'is-viewed', v.viewed);
    setClass(this.el, 'is-busy', v.busy);
    setClass(this.el, 'is-wide', v.ratio >= 1.45);
    setText(this.chip, v.chip);
    setHidden(this.chip, !v.chip);
    setText(this.stage, v.stage);
    setText(this.clock, v.clock);
    setText(this.pct, v.percent);
    setText(this.reason, v.reason);
    setText(this.errmsg, v.message);
    setTitle(this.errmsg, v.message);
    setText(this.prompt, v.prompt);
    setTitle(this.prompt, v.prompt);
    setText(this.model, v.model);
    setText(this.when, v.when);
    setTitle(this.when, v.whenTitle);
    setClass(this.el, 'has-model', !!v.model);
    this.paintBar(v);
    const media = v.state === 'media';
    setHidden(this.open, !media);
    if (media) {
      const label = v.prompt || v.media?.name || t('Open');
      setAttr(this.open, 'aria-label', v.selecting ? `${t('Select')}: ${label}` : `${t('Open')}: ${label}`);
    }
    setHidden(this.player, !(media && v.kind === 'audio'));
    this.slots.forEach((b, i) => {
      const id = media ? v.primary[i] : undefined;
      const def = id ? RESULT_ACTIONS.find((a) => a.id === id) : undefined;
      setHidden(b, !def);
      if (!def || b.dataset.act === def.id) return;
      b.dataset.act = def.id;
      b.dataset.enTitle = def.text;
      b.title = t(def.text);
      b.setAttribute('aria-label', t(def.text));
      b.innerHTML = icon(def.icon, 15);
    });
    setHidden(this.acts.more[0], !media);
    setHidden(this.acts.recreate[0], !(v.state === 'failed' && v.canRecreate));
    setHidden(this.acts['add-key'][0], !(v.state === 'failed' && v.canAddKey));
    setText(this.cost, v.cost);
    setHidden(this.acts.cancel[0], !(v.state === 'pending' && v.canCancel));
    setAttr(this.acts.cancel[0], 'aria-disabled', v.cancelling ? 'true' : null);
    setText(q(this.acts.cancel[0], 'span:last-child'), t(v.cancelling ? 'Cancelling' : 'Cancel'));
    setHidden(this.acts.retry[0], !(v.state === 'failed' && v.canRetry));
    setAttr(this.acts.retry[0], 'aria-disabled', v.retrying ? 'true' : null);
    setText(q(this.acts.retry[0], 'span:last-child'), t(v.canFetch ? 'Run again' : 'Retry'));
    setHidden(this.acts.fetch[0], !(v.state === 'failed' && v.canFetch));
    setAttr(this.acts.fetch[0], 'aria-disabled', v.retrying ? 'true' : null);
    setHidden(this.acts.dismiss[0], v.state !== 'failed');
    this.paintRef(v.ref, v.state !== 'media');
    if (media) {
      if (was !== 'media') setClass(this.el, 'is-settling', (v.kind === 'image' || v.kind === 'video') && !this.el.classList.contains('is-loaded'));
      const sig = v.media ? v.media.id : '';
      if (this.thumbFor && this.thumbFor !== sig) this.resetThumb();
      if (this.near) this.load();
    } else if (was === 'media') {
      this.resetThumb();
    }
  }

  paintClock(stage: string, clock: string, percent: string): void {
    setText(this.stage, stage);
    setText(this.clock, clock);
    setText(this.pct, percent);
  }

  paintWhen(text: string): void {
    setText(this.when, text);
  }

  paintBar(v: Pick<CardView, 'bar' | 'progress'>): void {
    setHidden(this.bar, v.bar === 'none');
    setClass(this.bar, 'is-indeterminate', v.bar === 'indeterminate');
    if (v.bar === 'determinate') {
      setStyleVar(this.bar, '--p', (Math.round(v.progress * 1000) / 1000).toString());
      setAttr(this.bar, 'aria-valuenow', String(Math.round(v.progress * 100)));
    } else {
      setStyleVar(this.bar, '--p', '0');
      setAttr(this.bar, 'aria-valuenow', null);
    }
  }

  relabel(): void {
    for (const b of Array.from(this.el.querySelectorAll<HTMLElement>('[data-en-title]'))) {
      const text = t(b.dataset.enTitle ?? '');
      if (b.title !== text) b.title = text;
      if (b.getAttribute('aria-label') !== text) b.setAttribute('aria-label', text);
    }
    for (const n of Array.from(this.el.querySelectorAll<HTMLElement>('[data-en]'))) {
      const text = t(n.dataset.en ?? '');
      if (n.textContent !== text) n.textContent = text;
    }
  }

  private paintRef(id: string | null, show: boolean): void {
    const want = show && id ? id : '';
    if (want === this.refFor) return;
    this.refFor = want;
    if (!want) {
      setClass(this.el, 'has-ref', false);
      this.ref.removeAttribute('src');
      return;
    }
    const url = mediaThumbUrl(want, REF_W);
    swapMedia(this.ref, url)
      .then(() => {
        if (this.refFor === want) setClass(this.el, 'has-ref', true);
      })
      .catch(() => undefined);
  }

  setNear(on: boolean): void {
    if (this.near === on) return;
    this.near = on;
    setClass(this.el, 'is-near', on);
    if (on) this.load();
  }

  load(): void {
    const m = this.media;
    if (!m || this.state !== 'media') return;
    const solid = m.kind === 'model' || m.kind === 'splat';
    if (m.kind !== 'image' && m.kind !== 'video' && !solid) return;
    const cover = solid ? coverKey(m) : '';
    if (solid && !cover) return;
    if (this.thumbFor === m.id && this.coverFor === cover) return;
    const first = this.thumbFor !== m.id;
    this.thumbFor = m.id;
    this.coverFor = cover;
    const base = mediaThumbUrl(m.id, THUMB_W);
    this.fetchThumb(cover ? `${base}&c=${encodeURIComponent(cover)}` : base, m.id, first);
  }

  reload(url: string): void {
    const m = this.media;
    if (!m) return;
    this.fetchThumb(url, m.id, false);
  }

  private fetchThumb(url: string, id: string, first: boolean): void {
    swapMedia(this.img, url)
      .then(() => {
        if (this.media?.id !== id) return;
        this.tries = 0;
        setClass(this.el, 'is-loaded', true);
        setClass(this.el, 'is-settling', false);
        this.onThumb?.(this, first);
      })
      .catch(() => {
        if (this.media?.id !== id) return;
        this.tries++;
        if (this.tries < 2) {
          window.setTimeout(() => {
            if (this.media?.id === id && this.el.isConnected) this.fetchThumb(url, id, first);
          }, RETRY_MS);
        } else {
          setClass(this.el, 'is-settling', false);
        }
      });
  }

  private resetThumb(): void {
    this.thumbFor = '';
    this.coverFor = '';
    this.tries = 0;
    this.stopHover();
    this.stopAudio();
    setClass(this.el, 'is-loaded', false);
    this.img.removeAttribute('src');
  }

  startHover(): void {
    const m = this.media;
    if (this.state !== 'media' || !m || m.kind !== 'video' || this.vid.hasAttribute('src')) return;
    this.vid.src = mediaFileUrl(m.id);
    const on = (): void => setClass(this.el, 'is-playing', true);
    this.vid.addEventListener('playing', on, { once: true });
    void this.vid.play().catch(() => this.stopHover());
  }

  stopHover(): void {
    setClass(this.el, 'is-playing', false);
    if (!this.vid.hasAttribute('src')) return;
    this.vid.pause();
    this.vid.removeAttribute('src');
    this.vid.load();
  }

  private toggleAudio(): void {
    const m = this.media;
    if (!m || m.kind !== 'audio') return;
    if (!this.audio) {
      const a = new Audio();
      a.preload = 'none';
      a.src = mediaFileUrl(m.id);
      a.addEventListener('timeupdate', () => this.paintTime());
      a.addEventListener('loadedmetadata', () => this.paintTime());
      a.addEventListener('play', () => setClass(this.el, 'is-audible', true));
      a.addEventListener('pause', () => setClass(this.el, 'is-audible', false));
      a.addEventListener('ended', () => {
        a.currentTime = 0;
        this.paintTime();
      });
      this.untrack = trackPlayback(a);
      this.audio = a;
    }
    const a = this.audio;
    if (a.paused) {
      if (playing && playing !== this) playing.pauseAudio();
      playing = this;
      void a.play().catch(() => setClass(this.el, 'is-audible', false));
    } else {
      a.pause();
    }
    const label = t(a.paused ? 'Pause' : 'Play');
    setAttr(this.pp, 'aria-label', label);
    setTitle(this.pp, label);
  }

  pauseAudio(): void {
    this.audio?.pause();
    setAttr(this.pp, 'aria-label', t('Play'));
    setTitle(this.pp, t('Play'));
  }

  private seek(e: MouseEvent): void {
    const a = this.audio;
    if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
    const box = this.track.getBoundingClientRect();
    if (box.width <= 0) return;
    a.currentTime = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * a.duration;
  }

  private paintTime(): void {
    const a = this.audio;
    const total = a && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : (this.media?.durationSec ?? 0);
    const at = a ? a.currentTime : 0;
    const fill = total > 0 ? Math.min(1, at / total) : 0;
    setStyleVar(this.track, '--p', fill.toFixed(3));
    setText(this.ptime, total > 0 ? `${clockText(at)} / ${clockText(total)}` : clockText(at));
  }

  stopAudio(): void {
    if (playing === this) playing = null;
    if (!this.audio) return;
    this.untrack?.();
    this.untrack = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio = null;
    setClass(this.el, 'is-audible', false);
    setStyleVar(this.track, '--p', '0');
    setText(this.ptime, this.media?.durationSec ? clockText(this.media.durationSec) : '');
  }

  destroy(): void {
    this.offCover?.();
    this.offCover = null;
    this.stopHover();
    this.stopAudio();
    this.img.removeAttribute('src');
    this.ref.removeAttribute('src');
  }

  focusAction(): void {
    const target = this.state === 'media' ? this.open : this.el.querySelector<HTMLElement>('.fc-btn:not([hidden])');
    target?.focus({ preventScroll: true });
  }
}
