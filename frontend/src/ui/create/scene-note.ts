import { el, escapeHtml } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';

const NOTE = 'Arrives with the Scene studio';
const LABEL = 'Open in Scene';

export class SceneNote {
  readonly el: HTMLElement;

  constructor() {
    this.el = el(
      `<button class="fc-cr-scene" type="button" disabled data-en-title="${escapeHtml(NOTE)}" title="${escapeHtml(t(NOTE))}">` +
        `${icon('scene', 14)}<span data-en="${escapeHtml(LABEL)}">${escapeHtml(t(LABEL))}</span></button>`,
    );
    onLanguage(() => relabel(this.el));
  }
}
