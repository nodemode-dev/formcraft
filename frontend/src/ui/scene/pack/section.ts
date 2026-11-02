import '../../../styles/scene-pack.css';
import { el, q, setAttr, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { packStore } from './state';

const MB = 1 << 20;

function size(bytes: number): string {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export class PackSection {
  readonly root: HTMLElement;
  private readonly text: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;

  constructor() {
    this.root = el(
      `<div class="fc-pk" data-state="loading"><div class="fc-pk-copy"><p class="fc-pk-text"></p><p class="fc-pk-sub"></p></div>` +
        `<button type="button" class="fc-pk-go" hidden>${icon('download', 14)}<span></span></button>` +
        `<div class="fc-pk-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>`,
    );
    this.text = q(this.root, '.fc-pk-text');
    this.sub = q(this.root, '.fc-pk-sub');
    this.button = q<HTMLButtonElement>(this.root, '.fc-pk-go');
    this.bar = q(this.root, '.fc-pk-bar');
    this.fill = q(this.bar, 'i');
    this.button.addEventListener('click', () => void packStore.install());
    packStore.on(() => this.paint());
    this.paint();
  }

  paint(): void {
    const s = packStore.snapshot;
    const info = s.info;
    let state = 'loading';
    let line = t('Looking for the starter pack...');
    let sub = '';
    let action = '';
    if (s.loaded && (!info || info.items.length === 0)) {
      state = 'none';
      line = t('No starter pack is listed in this build of formcraft.');
    } else if (s.loaded && info) {
      const count = info.items.length;
      const total = size(info.bytes);
      if (s.installing && s.progress) {
        state = 'busy';
        const p = s.progress;
        line = p.stage === 'verifying' ? t('Checking the files...') : t('Downloading the starter pack...');
        const part = p.fileCount > 0 ? t('File {n} of {total}').replace('{n}', String(p.fileIndex)).replace('{total}', String(p.fileCount)) : '';
        const bytes = p.bytesTotal > 0 ? `${size(p.bytesDone)} / ${size(p.bytesTotal)}` : '';
        sub = [part, bytes].filter(Boolean).join(' · ');
      } else if (info.state === 'installed') {
        state = 'done';
        line = t('Installed. {n} items are ready to use.').replace('{n}', String(count));
        sub = t('Free (CC0) characters, sets and skies, stored once on this computer.');
      } else {
        state = 'ready';
        line = t('Free characters, sets and skies you can place in any scene.');
        sub = (info.state === 'partial' ? t('Partly installed. About {size} in all.') : t('One download of about {size}, stored on this computer.')).replace('{size}', total);
        action = info.state === 'partial' ? t('Finish install') : t('Install ({size})').replace('{size}', total);
      }
      if (s.error && !s.installing) sub = s.error;
    }
    setAttr(this.root, 'data-state', state);
    setText(this.text, line);
    setText(this.sub, sub);
    setHidden(this.button, action === '');
    if (action) setText(q(this.button, 'span'), action);
    const busy = state === 'busy';
    setAttr(this.bar, 'data-on', busy ? '1' : null);
    if (busy && s.progress) {
      const ratio = s.progress.ratio ?? (s.progress.bytesTotal > 0 ? s.progress.bytesDone / s.progress.bytesTotal : 0);
      const pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
      setAttr(this.bar, 'aria-valuenow', String(pct));
      setStyleVar(this.fill, '--fc-pk-ratio', String(Math.min(1, Math.max(0, ratio))));
    }
  }
}
