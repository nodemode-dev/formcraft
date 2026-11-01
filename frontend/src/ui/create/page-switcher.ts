import { studios } from '../../engine/studios';
import { el, escapeHtml, setAttr, setClass } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';

const ORDER = ['image', 'video', 'audio', 'object', 'world'] as const;
const LATER: ReadonlySet<string> = new Set(['object', 'world']);

function buttons(): string {
  let out = '';
  for (const id of ORDER) {
    const s = studios.get(id);
    if (!s) continue;
    const label = escapeHtml(s.label);
    const later = LATER.has(id);
    out +=
      `<button class="fc-cr-pg${later ? ' is-later' : ''}" type="button" data-pg="${id}"${later ? ' aria-disabled="true" data-en-title="Arrives in Phase 8"' : ''}${later ? ` title="${escapeHtml(t('Arrives in Phase 8'))}"` : ''}>` +
      `${icon(s.icon, 14)}<span class="fc-cr-pg-l" data-en="${label}">${escapeHtml(t(s.label))}</span>` +
      (later ? `<span class="fc-cr-pg-tag" data-en="Phase 8">${escapeHtml(t('Phase 8'))}</span>` : '') +
      `</button>`;
  }
  return out;
}

export class PageSwitcher {
  readonly el: HTMLElement;

  constructor(floating = false) {
    this.el = el(`<nav class="fc-cr-pages${floating ? ' is-floating' : ''}" aria-label="${escapeHtml(t('Create pages'))}">${buttons()}</nav>`);
    this.el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-pg]') : null;
      const id = b?.dataset.pg;
      if (!id || LATER.has(id)) return;
      studios.activate(id);
    });
    studios.on('active', () => this.sync());
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Create pages'));
    });
    this.sync();
  }

  sync(): void {
    const at = studios.active;
    for (const b of Array.from(this.el.querySelectorAll<HTMLElement>('[data-pg]'))) {
      const on = b.dataset.pg === at;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-current', on ? 'page' : null);
    }
  }
}
