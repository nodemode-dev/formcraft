import { el, q, setAttr, setHidden, setStyleVar, setText } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import { shortcuts } from '../../../engine/shortcuts';
import type { Phase } from './types';

const REVEAL_MS = 300;
const MIN_SHOWN_MS = 250;

export class Cover {
  readonly root: HTMLElement;
  private readonly message: HTMLElement;
  private readonly track: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly cancel: HTMLButtonElement;
  private readonly keyHint: HTMLElement;
  private phase: Phase | null = null;
  private revealTimer = 0;
  private hideTimer = 0;
  private shownAt = 0;
  private wanted = false;
  private saveStops = false;
  private lastText = '';
  private lastFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, private readonly onCancel: () => void) {
    this.root = el(
      `<div class="fc-so-cover" hidden role="status" aria-live="polite">` +
        `<div class="fc-so-cover-body">` +
        `<span class="fc-so-cover-spin">${icon('loading', 22)}</span>` +
        `<p class="fc-so-cover-msg"></p>` +
        `<div class="fc-so-track" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100"><span class="fc-so-fill"></span></div>` +
        `<button class="fc-so-cancel" type="button"><span data-en="Cancel">${t('Cancel')}</span><kbd class="fc-cap"></kbd></button>` +
        `</div></div>`,
    );
    this.message = q(this.root, '.fc-so-cover-msg');
    this.track = q(this.root, '.fc-so-track');
    this.fill = q(this.root, '.fc-so-fill');
    this.cancel = q(this.root, '.fc-so-cancel');
    this.keyHint = q(this.root, '.fc-so-cancel kbd');
    this.cancel.addEventListener('click', () => this.onCancel());
    shortcuts.on('change', () => this.paintKey());
    this.paintKey();
    parent.appendChild(this.root);
  }

  private paintKey(): void {
    setText(this.keyHint, shortcuts.label('scene.cancelOutput'));
  }

  stopsWhileSaving(on: boolean): void {
    this.saveStops = on;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  begin(immediate: boolean, saveStops = false): void {
    this.saveStops = saveStops;
    window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    this.wanted = true;
    const at = document.activeElement;
    if (at instanceof HTMLElement && !this.root.contains(at)) this.lastFocus = at;
    if (this.visible) return;
    window.clearTimeout(this.revealTimer);
    if (immediate) this.reveal();
    else this.revealTimer = window.setTimeout(() => this.reveal(), REVEAL_MS);
  }

  private reveal(): void {
    this.revealTimer = 0;
    if (!this.wanted) return;
    this.shownAt = performance.now();
    setHidden(this.root, false);
    if (!this.cancel.hidden) this.cancel.focus({ preventScroll: true });
  }

  show(phase: Phase, done = 0, total = 0): void {
    const percent = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : null;
    const text = this.words(phase, percent);
    if (text !== this.lastText) {
      this.lastText = text;
      setText(this.message, text);
    }
    const showTrack = phase === 'recording' && percent !== null;
    setHidden(this.track, !showTrack);
    if (showTrack && percent !== null) {
      setAttr(this.track, 'aria-valuenow', String(percent));
      setStyleVar(this.fill, '--fc-so-progress', String(percent / 100));
    }
    const canStop = phase === 'capturing' || phase === 'recording' || (phase === 'saving' && this.saveStops);
    const wasHidden = this.cancel.hidden;
    setHidden(this.cancel, !canStop);
    if (this.phase !== phase) {
      this.phase = phase;
      setAttr(this.root, 'data-phase', phase);
    }
    if (wasHidden && canStop && this.visible) this.cancel.focus({ preventScroll: true });
  }

  private words(phase: Phase, percent: number | null): string {
    switch (phase) {
      case 'capturing':
        return t('Capturing the frame');
      case 'recording':
        return percent === null ? t('Recording') : t('Recording {percent}%').replace('{percent}', String(percent));
      case 'saving':
        return t('Saving to the library');
      case 'stopping':
        return t('Stopping');
    }
  }

  end(): void {
    this.wanted = false;
    window.clearTimeout(this.revealTimer);
    this.revealTimer = 0;
    const back = this.lastFocus;
    this.lastFocus = null;
    const finish = (): void => {
      this.hideTimer = 0;
      if (this.wanted) return;
      const held = this.root.contains(document.activeElement);
      setHidden(this.root, true);
      this.phase = null;
      this.lastText = '';
      if (held && back && back.isConnected) back.focus({ preventScroll: true });
    };
    if (!this.visible) return;
    const remaining = Math.max(0, MIN_SHOWN_MS - (performance.now() - this.shownAt));
    if (remaining === 0) finish();
    else this.hideTimer = window.setTimeout(finish, remaining);
  }
}
