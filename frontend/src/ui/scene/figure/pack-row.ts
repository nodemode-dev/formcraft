import '../../../styles/scene-pack.css';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { figureStore } from './state';

const MB = 1 << 20;
const mb = (bytes: number): string => `${Math.max(1, Math.round(bytes / MB))} MB`;

export class BodyPackRow {
  readonly root: HTMLElement;
  private readonly text: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly go: HTMLButtonElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;

  follow(id: string): void {
    if (id === this.id) return;
    this.id = id;
    this.paint();
  }

  constructor(
    private id: string,
    private readonly manage = false,
  ) {
    this.root = el(
      `<div class="fc-pk" data-state="loading"><div class="fc-pk-copy"><p class="fc-pk-text"></p><p class="fc-pk-sub"></p></div>` +
        `<button type="button" class="fc-pk-go" hidden><span class="fc-pk-gi">${icon('download', 14)}</span><span class="fc-pk-gt"></span></button>` +
        `<div class="fc-pk-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>`,
    );
    this.text = q(this.root, '.fc-pk-text');
    this.sub = q(this.root, '.fc-pk-sub');
    this.go = q<HTMLButtonElement>(this.root, '.fc-pk-go');
    this.bar = q(this.root, '.fc-pk-bar');
    this.fill = q(this.bar, 'i');
    this.go.addEventListener('click', () => {
      if (this.pack()?.installed) void figureStore.remove(this.id);
      else void figureStore.install(this.id);
    });
    figureStore.on(() => this.paint());
    this.paint();
  }

  private pack() {
    return figureStore.snapshot.status?.packs.find((p) => p.id === this.id);
  }

  paint(): void {
    const { status, progress, errors } = figureStore.snapshot;
    const pack = this.pack();
    const live = progress[this.id];
    let state = 'loading';
    let line = t('Looking for the character packs...');
    let sub = '';
    let action = '';
    if (status && !status.available) {
      state = 'off';
      line = t(status.reason ?? '');
    } else if (pack) {
      line = `${t(pack.name)}. ${t(pack.description)}`;
      if (live) {
        state = 'busy';
        sub = live.stage === 'downloading' ? `${t('Downloading')} · ${mb(live.bytesDone)} / ${mb(live.bytesTotal || pack.bytes)}` : t('Checking and unpacking...');
      } else if (pack.installed) {
        state = 'done';
        sub = `${t('Installed')} · ${mb(pack.bytes)} · ${pack.version}`;
        action = this.manage ? t('Remove') : '';
      } else {
        state = 'ready';
        sub = errors[this.id] || t('One download of {size}, kept on this computer.').replace('{size}', mb(pack.bytes));
        action = t('Install ({size})').replace('{size}', mb(pack.bytes));
      }
    }
    setAttr(this.root, 'data-state', state);
    setText(this.text, line);
    setText(this.sub, sub);
    setAttr(this.sub, 'title', sub);
    setHidden(this.go, action === '');
    if (action) setText(q(this.go, '.fc-pk-gt'), action);
    setClass(this.go, 'is-plain', state === 'done');
    setHidden(q(this.go, '.fc-pk-gi'), state === 'done');
    setDisabled(this.go, state === 'busy');
    setAttr(this.bar, 'data-on', state === 'busy' ? '1' : null);
    if (live) {
      setAttr(this.bar, 'aria-valuenow', String(Math.round(live.ratio * 100)));
      setStyleVar(this.fill, '--fc-pk-ratio', String(live.ratio));
    }
  }
}

export function buildBodyPacks(): HTMLElement {
  const box = el('<div class="fc-pk-list"></div>');
  const rows = new Map<string, BodyPackRow>();
  const paint = (): void => {
    const { status } = figureStore.snapshot;
    if (!status) return;
    for (const id of status.available ? status.packs.map((p) => p.id) : ['bodies']) {
      if (rows.has(id)) continue;
      const row = new BodyPackRow(id, true);
      rows.set(id, row);
      box.append(row.root);
      const pack = status.packs.find((p) => p.id === id);
      const link = pack?.licenceUrl ? ` <a href="${escapeHtml(pack.licenceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('Licence'))}</a>` : '';
      if (pack) row.root.append(el(`<p class="fc-pk-credit">${escapeHtml(pack.credit)}${link}</p>`));
    }
  };
  figureStore.on(paint);
  figureStore.start();
  paint();
  return box;
}
