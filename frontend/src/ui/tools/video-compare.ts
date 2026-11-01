import { mediaFileUrl, mediaThumbUrl } from '../../io/api';
import { el, q, setAttr, setClass, setHidden, setText } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';

const DRIFT_SEC = 0.12;

function clock(sec: number): string {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export class VideoCompare {
  readonly el: HTMLElement;
  onError: (message: string) => void = () => undefined;

  private readonly before: HTMLVideoElement;
  private readonly after: HTMLVideoElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly seek: HTMLInputElement;
  private readonly time: HTMLElement;
  private readonly tag: HTMLElement;
  private comparing = false;
  private seeking = false;

  constructor() {
    this.el = el(
      `<div class="fc-mr-vid" hidden><div class="fc-mr-vid-box">` +
        `<video class="fc-mr-vid-after" muted loop playsinline preload="auto"></video>` +
        `<video class="fc-mr-vid-before" muted loop playsinline preload="auto"></video>` +
        `<span class="fc-mr-vid-tag"></span></div>` +
        `<div class="fc-mr-vid-bar"><button class="fc-mr-ib" type="button" data-act="play" data-en-title="Play or pause both videos">${icon('play', 16)}</button>` +
        `<input class="fc-mr-vid-seek" type="range" min="0" max="1000" step="1" value="0" data-en-title="Position">` +
        `<output class="fc-mr-vid-time"></output></div></div>`,
    );
    this.before = q(this.el, '.fc-mr-vid-before');
    this.after = q(this.el, '.fc-mr-vid-after');
    this.playBtn = q(this.el, '[data-act="play"]');
    this.seek = q(this.el, '.fc-mr-vid-seek');
    this.time = q(this.el, '.fc-mr-vid-time');
    this.tag = q(this.el, '.fc-mr-vid-tag');
    this.playBtn.addEventListener('click', () => this.toggle());
    this.seek.addEventListener('input', () => {
      this.seeking = true;
      const d = this.duration();
      if (d > 0) this.at((Number(this.seek.value) / 1000) * d);
    });
    this.seek.addEventListener('change', () => {
      this.seeking = false;
    });
    this.after.addEventListener('timeupdate', () => this.tick());
    this.after.addEventListener('durationchange', () => this.paintTime());
    this.after.addEventListener('loadedmetadata', () => this.paintTime());
    this.after.addEventListener('error', () => this.onError(t('The result could not be played.')));
    this.before.addEventListener('error', () => this.onError(t('The original could not be played.')));
    relabel(this.el);
    setAttr(this.seek, 'aria-label', t('Position'));
    onLanguage(() => {
      relabel(this.el);
      this.paintTag();
    });
    this.paintTag();
  }

  get shown(): boolean {
    return !this.el.hidden;
  }

  show(beforeId: string, afterId: string): void {
    setHidden(this.el, false);
    this.pause();
    this.before.poster = mediaThumbUrl(beforeId, 960);
    this.after.poster = mediaThumbUrl(afterId, 960);
    const b = mediaFileUrl(beforeId);
    const a = mediaFileUrl(afterId);
    if (this.before.getAttribute('src') !== b) this.before.src = b;
    if (this.after.getAttribute('src') !== a) this.after.src = a;
    this.seek.value = '0';
    this.paintTime();
    this.compare(false);
  }

  hide(): void {
    this.pause();
    setHidden(this.el, true);
    this.before.removeAttribute('src');
    this.after.removeAttribute('src');
    this.before.load();
    this.after.load();
  }

  compare(on: boolean): void {
    this.comparing = on;
    setClass(this.el, 'is-comparing', on);
    this.paintTag();
  }

  private paintTag(): void {
    setText(this.tag, t(this.comparing ? 'Before' : 'After'));
  }

  private duration(): number {
    const d = this.after.duration;
    return Number.isFinite(d) ? d : 0;
  }

  private at(sec: number): void {
    this.after.currentTime = sec;
    this.before.currentTime = sec;
    this.paintTime();
  }

  private toggle(): void {
    if (this.after.paused) {
      void this.after.play().catch(() => undefined);
      void this.before.play().catch(() => undefined);
    } else this.pause();
    this.paintPlay();
  }

  private pause(): void {
    this.after.pause();
    this.before.pause();
    this.paintPlay();
  }

  private paintPlay(): void {
    this.playBtn.innerHTML = icon(this.after.paused ? 'play' : 'pause', 16);
  }

  private tick(): void {
    if (Math.abs(this.before.currentTime - this.after.currentTime) > DRIFT_SEC) this.before.currentTime = this.after.currentTime;
    const d = this.duration();
    if (d > 0 && !this.seeking) this.seek.value = String(Math.round((this.after.currentTime / d) * 1000));
    this.paintTime();
  }

  private paintTime(): void {
    setText(this.time, `${clock(this.after.currentTime)} / ${clock(this.duration())}`);
  }
}
