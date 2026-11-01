import { mediaThumbUrl } from '../../../io/api';
import { listProjects, type ProjectSummary } from '../../../io/api-projects';
import { Dialog } from '../../dialogs';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';

const COVER_PX = 360;

export function whenLong(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

class ScenePicker extends Dialog {
  private readonly grid = el('<div class="fc-scp-grid" role="listbox" tabindex="-1"></div>');
  private readonly note = el('<p class="cv-note fc-scp-note"></p>');
  private readonly choose: HTMLButtonElement;
  private selected: string | null = null;
  private runs = 0;
  private resolve: ((id: string | null) => void) | null = null;

  constructor() {
    super('Open a scene', 880);
    this.grid.setAttribute('aria-label', t('Saved scenes'));
    const stage = el('<div class="fc-scp-stage"></div>');
    stage.append(this.grid, this.note);
    this.body.append(stage);
    this.button('Cancel', 'ghost', () => this.finish(null));
    this.choose = this.button('Open', 'primary', () => this.finish(this.selected));
    setDisabled(this.choose, true);
    this.onClose = () => this.finish(null);
    this.grid.addEventListener('click', (e) => {
      const id = this.cardId(e.target);
      if (id) this.select(id);
    });
    this.grid.addEventListener('dblclick', (e) => {
      const id = this.cardId(e.target);
      if (id) this.finish(id);
    });
    this.grid.addEventListener('keydown', (e) => this.onGridKey(e));
  }

  ask(): Promise<string | null> {
    if (this.isOpen) this.finish(null);
    const run = ++this.runs;
    this.selected = null;
    setDisabled(this.choose, true);
    this.paint([]);
    setText(this.note, t('Loading...'));
    setHidden(this.note, false);
    this.open(this.foot.querySelector<HTMLElement>('.cv-btn-ghost'));
    void this.fill(run);
    return new Promise<string | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  private async fill(run: number): Promise<void> {
    try {
      const { projects } = await listProjects('scene');
      if (run !== this.runs || !this.isOpen) return;
      this.paint(projects);
      setText(this.note, projects.length ? '' : t('No saved scenes yet. Use Save in the File menu to keep one.'));
      setHidden(this.note, projects.length > 0);
      if (projects.length) {
        this.select(projects[0].id);
        this.grid.querySelector<HTMLElement>(`[data-key="${CSS.escape(projects[0].id)}"]`)?.focus();
      }
    } catch {
      if (run !== this.runs) return;
      setText(this.note, t('The list of scenes could not be loaded.'));
      setHidden(this.note, false);
    }
  }

  private cardId(target: EventTarget | null): string | null {
    const card = target instanceof Element ? target.closest<HTMLElement>('.fc-scp-card') : null;
    return card?.dataset.key ?? null;
  }

  private select(id: string): void {
    this.selected = id;
    setDisabled(this.choose, false);
    for (const card of Array.from(this.grid.children) as HTMLElement[]) {
      const on = card.dataset.key === id;
      setClass(card, 'is-selected', on);
      setAttr(card, 'aria-selected', String(on));
      setAttr(card, 'tabindex', on ? '0' : '-1');
    }
  }

  private onGridKey(e: KeyboardEvent): void {
    const cards = Array.from(this.grid.children) as HTMLElement[];
    const at = cards.findIndex((c) => c === document.activeElement);
    if (at < 0) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const id = cards[at].dataset.key;
      if (id) this.finish(id);
      return;
    }
    const columns = Math.max(1, new Set(cards.map((c) => c.offsetLeft)).size);
    let next = at;
    if (e.key === 'ArrowRight') next = at + 1;
    else if (e.key === 'ArrowLeft') next = at - 1;
    else if (e.key === 'ArrowDown') next = at + columns;
    else if (e.key === 'ArrowUp') next = at - columns;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = cards.length - 1;
    else return;
    e.preventDefault();
    const card = cards[Math.min(cards.length - 1, Math.max(0, next))];
    if (card.dataset.key) this.select(card.dataset.key);
    card.focus();
  }

  private paint(items: readonly ProjectSummary[]): void {
    const fill = (card: HTMLElement, p: ProjectSummary): void => {
      setText(q(card, '.fc-scp-name'), p.name);
      setText(q(card, '.fc-scp-when'), whenLong(p.updatedAt));
      card.title = p.name;
      const cover = p.coverId ?? '';
      const pic = q(card, '.fc-scp-pic');
      if (pic.dataset.cover === cover) return;
      pic.dataset.cover = cover;
      pic.replaceChildren();
      if (cover) {
        const img = el<HTMLImageElement>('<img alt="" draggable="false" decoding="async">');
        img.src = mediaThumbUrl(cover, COVER_PX);
        pic.append(img);
      } else {
        pic.innerHTML = icon('scene', 28);
      }
    };
    patchList(this.grid, items, {
      key: (p) => p.id,
      create: (p) => {
        const card = el<HTMLButtonElement>(
          `<button class="fc-scp-card" type="button" role="option" aria-selected="false" tabindex="-1">` +
            `<span class="fc-scp-pic"></span><span class="fc-scp-meta"><span class="fc-scp-name"></span><span class="fc-scp-when"></span></span>` +
            `<span class="fc-scp-tick" aria-hidden="true">${icon('check', 14)}</span></button>`,
        );
        fill(card, p);
        return card;
      },
      update: fill,
    });
    if (this.selected && !items.some((p) => p.id === this.selected)) {
      this.selected = null;
      setDisabled(this.choose, true);
    }
    setHidden(this.grid, items.length === 0);
  }

  private finish(id: string | null): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(id);
  }
}

let picker: ScenePicker | null = null;

export function pickScene(): Promise<string | null> {
  picker ??= new ScenePicker();
  return picker.ask();
}
