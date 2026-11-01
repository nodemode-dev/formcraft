import { el } from '../../dom';
import { t } from '../../i18n';

interface Active {
  row: HTMLElement;
  original: string;
  done: (text: string | null) => void;
}

export class InlineRename {
  private readonly input = el<HTMLInputElement>(
    `<input class="fc-sp-rename" type="text" maxlength="80" spellcheck="false" autocomplete="off" aria-label="${t('Name')}">`,
  );
  private active: Active | null = null;

  constructor() {
    this.input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        this.end(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.end(false);
      }
    });
    this.input.addEventListener('blur', () => this.end(true));
    this.input.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.input.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  get running(): boolean {
    return this.active !== null;
  }

  get target(): HTMLElement | null {
    return this.active?.row ?? null;
  }

  begin(row: HTMLElement, host: HTMLElement, value: string, done: (text: string | null) => void): void {
    this.end(false);
    this.active = { row, original: value, done };
    row.classList.add('is-renaming');
    this.input.value = value;
    host.append(this.input);
    this.input.focus();
    this.input.select();
  }

  end(commit: boolean): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    const text = this.input.value.trim();
    a.row.classList.remove('is-renaming');
    this.input.remove();
    a.done(commit && text !== '' && text !== a.original ? text : null);
  }
}
