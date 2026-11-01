import { commands } from '../../engine/commands';
import type { CreatePageId } from '../../engine/prompt-store';
import { shortcuts } from '../../engine/shortcuts';
import { el, q, setAttr } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';
import { HelpView } from './help-view';

const LIBRARY_ID = 'browse-library';

export class DockTools {
  readonly el: HTMLElement;
  private readonly library: HTMLButtonElement;
  private readonly help: HTMLButtonElement;

  constructor(page: CreatePageId) {
    this.el = el(
      `<div class="fc-cr-tools" role="group" aria-label="${t('Library and help')}">` +
        `<button class="fc-cr-tool" type="button" data-tool="library">${icon('library', 14)}<span class="fc-cr-tool-l" data-en="Library">${t('Library')}</span></button>` +
        `<button class="fc-cr-tool fc-cr-tool-i" type="button" data-tool="help" aria-haspopup="dialog" aria-expanded="false">${icon('help', 14)}</button></div>`,
    );
    this.library = q<HTMLButtonElement>(this.el, '[data-tool="library"]');
    this.help = q<HTMLButtonElement>(this.el, '[data-tool="help"]');
    this.library.addEventListener('click', () => void commands.run(LIBRARY_ID));
    new HelpView(this.help, page);
    this.label();
    shortcuts.on('change', () => this.label());
    onLanguage(() => {
      relabel(this.el);
      this.label();
    });
  }

  private label(): void {
    const keys = shortcuts.label(LIBRARY_ID);
    const browse = keys ? `${t('Browse Library')} (${keys})` : t('Browse Library');
    setAttr(this.library, 'title', browse);
    setAttr(this.library, 'aria-label', browse);
    const help = t('Tips for this page');
    setAttr(this.help, 'title', help);
    setAttr(this.help, 'aria-label', help);
    setAttr(this.el, 'aria-label', t('Library and help'));
  }
}
