import type { CreatePageId } from '../../engine/prompt-store';
import { listMedia } from '../../io/api';
import { el, escapeHtml } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';
import { openInScene } from '../scene/bridge';
import { toast } from '../toasts';
import { DEFS } from './defs';

const NOTE = 'Open the newest result in the Scene studio';
const LABEL = 'Open in Scene';
const EMPTY = 'Nothing has been generated on this page yet.';

export class SceneNote {
  readonly el: HTMLElement;
  private busy = false;

  constructor() {
    this.el = el(
      `<button class="fc-cr-scene" type="button" data-en-title="${escapeHtml(NOTE)}" title="${escapeHtml(t(NOTE))}">` +
        `${icon('scene', 14)}<span data-en="${escapeHtml(LABEL)}">${escapeHtml(t(LABEL))}</span></button>`,
    );
    this.el.addEventListener('click', () => void this.open());
    onLanguage(() => relabel(this.el));
  }

  private async open(): Promise<void> {
    const id = this.el.closest<HTMLElement>('[data-page]')?.dataset.page as CreatePageId | undefined;
    const def = id ? DEFS[id] : undefined;
    if (!def || this.busy) return;
    this.busy = true;
    try {
      const page = await listMedia({ kind: def.mediaKind, source: 'generated', sort: 'new', limit: 1 });
      if (page.items.length) await openInScene(page.items[0]);
      else toast(t(EMPTY), 'info', { key: 'create-scene-empty' });
    } catch {
      toast(t('The Scene studio could not be opened.'), 'error', { key: 'scene-open' });
    } finally {
      this.busy = false;
    }
  }
}
