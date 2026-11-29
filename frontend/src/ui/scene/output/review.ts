import { capabilities, mediaFileUrl, type Media } from '../../../io/api';
import { inDesktop, invokeHost } from '../../prefs';
import { joinPath } from '../../save-media';
import { Dialog, confirmAction } from '../../dialogs';
import { setAttr, setDisabled, setHidden, setHtml, setStyleVar, setText, el, q } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { makeImageFrom, makeVideoFrom, openInLightbox } from './handoffs';
import { saveArtifact, saveFailure } from './save';
import type { Artifact } from './types';

type SaveState = 'idle' | 'saving' | 'failed';

class ReviewDialog extends Dialog {
  gate: (() => boolean) | null = null;

  override close(): void {
    if (this.isOpen && this.gate && !this.gate()) return;
    super.close();
  }

  shut(): void {
    super.close();
  }
}

function sizeText(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export class Review {
  private dlg: ReviewDialog | null = null;
  private artifact: Artifact | null = null;
  private url: string | null = null;
  private passUrls: string[] = [];
  private state: SaveState = 'idle';
  private error = '';
  private suspending = false;
  private releasing = false;
  private asking = false;
  private preview!: HTMLElement;
  private passes!: HTMLElement;
  private meta!: HTMLElement;
  private status!: HTMLElement;
  private statusIcon!: HTMLElement;
  private statusText!: HTMLElement;
  private discard!: HTMLButtonElement;
  private retry!: HTMLButtonElement;
  private save!: HTMLButtonElement;
  private makeImage!: HTMLButtonElement;
  private makeVideo!: HTMLButtonElement;
  private open!: HTMLButtonElement;
  private folder!: HTMLButtonElement;

  constructor(private readonly ctx: SceneContext) {}

  get pending(): boolean {
    return this.artifact !== null;
  }

  get shown(): boolean {
    return this.dlg?.isOpen === true;
  }

  show(artifact: Artifact, failure: string | null, visible: boolean): void {
    if (this.artifact) this.release();
    this.artifact = artifact;
    this.state = failure ? 'failed' : 'idle';
    this.error = failure ?? '';
    const dlg = this.ensure();
    dlg.setTitle(artifact.kind === 'video' ? 'Recording ready' : 'Capture ready');
    this.mountPreview(artifact);
    this.paint();
    if (visible) this.reveal();
  }

  resume(): void {
    if (this.artifact && !this.shown) this.reveal();
  }

  suspend(): void {
    const dlg = this.dlg;
    if (!dlg || !dlg.isOpen) return;
    this.suspending = true;
    this.pause();
    dlg.shut();
    this.suspending = false;
  }

  private ensure(): ReviewDialog {
    if (this.dlg) return this.dlg;
    const dlg = new ReviewDialog('Capture ready', 560);
    this.ctx.slots.modal.appendChild(dlg.scrim);
    const body = el(
      `<div class="fc-so-review">` +
        `<div class="fc-so-preview"></div>` +
        `<p class="fc-so-meta"></p>` +
        `<div class="fc-so-passes" hidden></div>` +
        `<p class="fc-so-status" role="status" aria-live="polite"><span class="fc-so-st-icon"></span><span class="fc-so-st-text"></span></p>` +
        `</div>`,
    );
    dlg.body.appendChild(body);
    this.preview = q(body, '.fc-so-preview');
    this.passes = q(body, '.fc-so-passes');
    this.meta = q(body, '.fc-so-meta');
    this.status = q(body, '.fc-so-status');
    this.statusIcon = q(body, '.fc-so-st-icon');
    this.statusText = q(body, '.fc-so-st-text');
    this.discard = dlg.button('Discard', 'ghost', () => this.drop());
    this.discard.classList.add('cv-btn-apart');
    this.retry = dlg.button('Retry', '', () => void this.send());
    this.save = dlg.button('Save to library', 'primary', () => void this.send());
    this.makeImage = dlg.button('Make image', 'ghost', () => this.hand(makeImageFrom));
    this.makeVideo = dlg.button('Make video', 'ghost', () => this.hand(makeVideoFrom));
    this.open = dlg.button('Open', 'ghost', () => this.openItem());
    this.folder = dlg.button('Show in folder', 'ghost', () => void this.showFolder());
    dlg.gate = () => this.mayClose();
    dlg.onClose = () => {
      if (this.suspending || this.releasing) return;
      this.release();
    };
    this.dlg = dlg;
    return dlg;
  }

  private reveal(): void {
    const dlg = this.dlg;
    if (!dlg || !this.artifact) return;
    dlg.open(this.focusTarget());
    this.play();
  }

  private focusTarget(): HTMLElement | null {
    const a = this.artifact;
    if (!a) return null;
    if (a.media) return this.open;
    if (this.state === 'failed') return this.retry;
    return this.save.hidden ? null : this.save;
  }

  private mountPreview(a: Artifact): void {
    this.revoke();
    const [w, h] = [a.width, a.height];
    setStyleVar(this.preview, '--fc-so-ratio', String(w / h));
    const src = a.blob ? URL.createObjectURL(a.blob) : a.media ? mediaFileUrl(a.media.id) : '';
    if (a.blob) this.url = src;
    if (a.kind === 'still') {
      const img = document.createElement('img');
      img.alt = t('The captured frame');
      img.decoding = 'async';
      img.draggable = false;
      img.src = src;
      this.preview.replaceChildren(img);
    } else {
      const video = document.createElement('video');
      video.controls = true;
      video.loop = true;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.setAttribute('aria-label', t('The recorded video'));
      video.src = src;
      this.preview.replaceChildren(video);
    }
    const size = a.blob ? a.blob.size : a.media?.bytes ?? 0;
    const parts = [`${w} x ${h}`];
    if (a.kind === 'video') {
      parts.push(`${a.fps} fps`);
      parts.push(`${(a.frames / a.fps).toFixed(1)} s`);
    } else {
      parts.push('PNG');
    }
    if (size > 0) parts.push(sizeText(size));
    setText(this.meta, parts.join(' · '));
    this.mountPasses(a);
  }

  private mountPasses(a: Artifact): void {
    const found = [
      { key: 'depth', label: 'Depth', item: a.depth },
      { key: 'mask', label: 'Mask', item: a.mask },
    ].filter((x) => x.item !== null);
    setStyleVar(this.passes, '--fc-so-ratio', String(a.width / a.height));
    const tiles = found.map((x) => {
      const item = x.item!;
      const moving = a.kind === 'video';
      let url = item.media ? mediaFileUrl(item.media.id) : '';
      if (item.blob) {
        url = URL.createObjectURL(item.blob);
        this.passUrls.push(url);
      }
      const shot = moving ? `<video muted loop autoplay playsinline aria-label="${t(x.label)}"></video>` : `<img alt="${t(x.label)}" decoding="async" draggable="false">`;
      const tile = el(
        `<figure class="fc-so-pass" data-pass="${x.key}">${shot}` +
          `<figcaption><span class="fc-so-pass-name">${t(x.label)}</span><span class="fc-so-pass-state"></span></figcaption></figure>`,
      );
      (q(tile, moving ? 'video' : 'img') as HTMLImageElement | HTMLVideoElement).src = url;
      return tile;
    });
    this.passes.replaceChildren(...tiles);
    setHidden(this.passes, tiles.length === 0);
  }

  private videoEl(): HTMLVideoElement | null {
    return this.preview.querySelector('video');
  }

  private play(): void {
    const video = this.videoEl();
    if (video) void video.play().catch(() => undefined);
  }

  private pause(): void {
    this.videoEl()?.pause();
  }

  private revoke(): void {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    for (const url of this.passUrls) URL.revokeObjectURL(url);
    this.passUrls = [];
  }

  private paint(): void {
    const a = this.artifact;
    if (!a || !this.dlg) return;
    const saved = a.media !== null;
    const video = a.kind === 'video';
    setHidden(this.save, !(video && !saved && this.state !== 'failed'));
    setDisabled(this.save, this.state === 'saving');
    setHidden(this.retry, this.state !== 'failed');
    setDisabled(this.discard, this.state === 'saving');
    const label = saved ? 'Close' : 'Discard';
    if (this.discard.dataset.en !== label) {
      this.discard.dataset.en = label;
      setText(this.discard, t(label));
    }
    setHidden(this.makeImage, !(saved && !video));
    setHidden(this.makeVideo, !saved);
    setHidden(this.open, !saved);
    setHidden(this.folder, !(saved && inDesktop()));
    let key = 'idle';
    let text = '';
    if (saved) {
      key = 'saved';
      text = t('Saved to the library');
    } else if (this.state === 'saving') {
      key = 'saving';
      text = t('Saving to the library');
    } else if (this.state === 'failed') {
      key = 'failed';
      text = this.error || t('The file could not be saved to the library.');
    } else {
      text = t('Not in the library yet');
    }
    for (const tile of Array.from(this.passes.children) as HTMLElement[]) {
      const item = tile.dataset.pass === 'depth' ? a.depth : a.mask;
      setText(q(tile, '.fc-so-pass-state'), item?.media ? t('In the library') : t('Not saved'));
    }
    setAttr(this.status, 'data-state', key);
    setHtml(this.statusIcon, key === 'saved' ? icon('check', 16) : key === 'saving' ? icon('loading', 16) : icon(key === 'failed' ? 'warning' : 'info', 16), key);
    setText(this.statusText, text);
  }

  private async send(): Promise<void> {
    const a = this.artifact;
    if (!a || a.media || this.state === 'saving') return;
    this.state = 'saving';
    this.error = '';
    this.paint();
    try {
      await saveArtifact(this.ctx, a);
      this.state = 'idle';
    } catch (err) {
      this.state = 'failed';
      this.error = saveFailure(err);
      console.error('[scene] save', err);
      toast(this.error, 'error', { key: 'scene-output-save' });
    }
    if (this.artifact !== a) return;
    this.paint();
    const target = this.focusTarget();
    if (target && this.dlg?.isOpen && this.dlg.scrim.contains(document.activeElement)) target.focus();
  }

  private hand(go: (media: Media) => boolean): void {
    const media = this.artifact?.media;
    if (!media) return;
    this.release();
    go(media);
  }

  private openItem(): void {
    const media = this.artifact?.media;
    if (!media) return;
    this.release();
    openInLightbox(media);
  }

  private async showFolder(): Promise<void> {
    const media = this.artifact?.media;
    if (!media || !inDesktop()) return;
    try {
      const caps = await capabilities();
      const dir = joinPath(joinPath(caps.dataDir, 'library'), media.id.slice(0, 2));
      const dot = media.name.lastIndexOf('.');
      const ext = dot > 0 ? media.name.slice(dot + 1).toLowerCase() : media.kind === 'video' ? 'mp4' : 'png';
      try {
        await invokeHost<void>('reveal_path', { path: joinPath(dir, `${media.id}.${ext}`) });
      } catch {
        await invokeHost<void>('reveal_path', { path: dir });
      }
    } catch (err) {
      toast(typeof err === 'string' ? err : t('The folder could not be shown.'), 'error', { key: 'scene-output-reveal' });
    }
  }

  private drop(): void {
    if (this.state === 'saving') return;
    this.release();
  }

  private mayClose(): boolean {
    const a = this.artifact;
    if (!a || this.suspending || this.releasing) return true;
    if (this.state === 'saving') return false;
    if (a.media) return true;
    void this.confirmLeave(a);
    return false;
  }

  private async confirmLeave(a: Artifact): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    const title = a.kind === 'video' ? 'Discard this recording?' : 'Discard this capture?';
    const ok = await confirmAction(title, t('It has not been saved to the library.'), 'Discard', true, 'Keep');
    this.asking = false;
    if (ok && this.artifact === a && this.state !== 'saving') this.release();
  }

  private release(): void {
    this.releasing = true;
    this.pause();
    this.preview?.replaceChildren();
    this.passes?.replaceChildren();
    this.revoke();
    this.artifact = null;
    this.state = 'idle';
    this.error = '';
    this.dlg?.shut();
    this.releasing = false;
  }
}
