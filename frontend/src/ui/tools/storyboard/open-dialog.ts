import { mediaThumbUrl } from '../../../io/api';
import type { ProjectSummary } from '../../../io/api-projects';
import { Dialog } from '../../dialogs';
import { el, patchList, q, setText } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';

export interface OpenSources {
  list(): Promise<ProjectSummary[]>;
  open(id: string): void;
  importFile(): void;
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export class OpenDialog extends Dialog {
  private readonly list: HTMLElement;
  private readonly note: HTMLElement;
  private runs = 0;

  constructor(private readonly src: OpenSources) {
    super('Open a storyboard', 460);
    this.body.appendChild(
      el(`<div class="fc-sb-open"><p class="cv-note fc-sb-open-note"></p><div class="fc-sb-open-list"></div></div>`),
    );
    this.list = q(this.body, '.fc-sb-open-list');
    this.note = q(this.body, '.fc-sb-open-note');
    this.list.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-id]') : null;
      if (!row?.dataset.id) return;
      this.close();
      this.src.open(row.dataset.id);
    });
    this.button('Open a file...', 'ghost', () => {
      this.close();
      this.src.importFile();
    }).classList.add('cv-btn-apart');
    this.button('Close', 'ghost', () => this.close());
  }

  async show(): Promise<void> {
    const run = ++this.runs;
    setText(this.note, t('Loading...'));
    this.open();
    try {
      const items = await this.src.list();
      if (run !== this.runs) return;
      this.paint(items);
    } catch {
      if (run !== this.runs) return;
      setText(this.note, t('The list could not be loaded.'));
    }
  }

  private paint(items: ProjectSummary[]): void {
    setText(this.note, items.length ? '' : t('No storyboards yet. Use New to start one.'));
    const fill = (row: HTMLElement, p: ProjectSummary): void => {
      row.dataset.id = p.id;
      setText(q(row, '.fc-sb-open-name'), p.name);
      setText(q(row, '.fc-sb-open-time'), when(p.updatedAt));
      const pic = q(row, '.fc-sb-open-pic');
      const want = p.coverId ? mediaThumbUrl(p.coverId, 128) : '';
      if (pic.dataset.src === want) return;
      pic.dataset.src = want;
      pic.replaceChildren();
      if (want) {
        const img = el<HTMLImageElement>('<img alt="" draggable="false" decoding="async">');
        img.src = want;
        pic.append(img);
      } else {
        pic.innerHTML = icon('storyboard', 18);
      }
    };
    patchList(this.list, items, {
      key: (p) => p.id,
      create: (p) => {
        const row = el<HTMLButtonElement>(
          `<button class="fc-sb-open-row" type="button"><span class="fc-sb-open-pic"></span>` +
            `<span class="fc-sb-open-meta"><span class="fc-sb-open-name"></span><span class="fc-sb-open-time"></span></span></button>`,
        );
        fill(row, p);
        return row;
      },
      update: fill,
    });
  }
}
