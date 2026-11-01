import { el, patchList, q, setAttr, setClass, setText, setTitle } from './dom';
import { onLanguage, t } from './i18n';
import { APP_NAME } from '../version';
import '../styles/titlebar.css';

export const DEFAULT_DOCUMENT = 'Untitled project';

export interface DocTab {
  id: string;
  name: string | null;
  modified: boolean;
}

export class DocTabs {
  private tabs: DocTab[] = [{ id: 'main', name: null, modified: false }];
  private activeId = 'main';
  private windowTitle: string | null = null;

  constructor(private readonly strip: HTMLElement, private readonly docTitle: HTMLElement) {
    strip.addEventListener('click', (e) => {
      const tab = (e.target as Element).closest<HTMLElement>('.cv-tab');
      if (tab?.dataset.key && tab.dataset.key !== this.activeId) this.activate(tab.dataset.key);
    });
    strip.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tab = (e.target as Element).closest<HTMLElement>('.cv-tab');
      if (!tab?.dataset.key) return;
      e.preventDefault();
      this.activate(tab.dataset.key);
    });
    onLanguage(() => this.render());
    this.render();
  }

  get active(): DocTab {
    return this.tabs.find((x) => x.id === this.activeId) ?? this.tabs[0];
  }

  setDocument(name: string | null, modified: boolean): void {
    const cur = this.active;
    const next = name && name.trim() ? name.trim() : null;
    if (cur.name === next && cur.modified === modified) return;
    cur.name = next;
    cur.modified = modified;
    this.render();
  }

  private activate(id: string): void {
    if (!this.tabs.some((x) => x.id === id)) return;
    this.activeId = id;
    this.render();
  }

  private shown(tab: DocTab): string {
    return tab.name ?? t(DEFAULT_DOCUMENT);
  }

  private render(): void {
    setAttr(this.strip, 'aria-label', t('Documents'));
    patchList(this.strip, this.tabs, {
      key: (tab) => tab.id,
      create: (tab) => {
        const node = el(
          `<div class="cv-tab" role="tab" tabindex="0"><span class="cv-tab-dot" aria-hidden="true"></span><span class="cv-tab-name"></span></div>`,
        );
        this.update(node, tab);
        return node;
      },
      update: (node, tab) => this.update(node, tab),
    });
    const cur = this.active;
    const shown = `${cur.modified ? '• ' : ''}${this.shown(cur)}`;
    setText(this.docTitle, shown);
    const title = `${shown} - ${APP_NAME}`;
    if (this.windowTitle === title) return;
    this.windowTitle = title;
    document.title = title;
    if ('__TAURI_INTERNALS__' in window) {
      void import('@tauri-apps/api/core').then((m) => m.invoke('set_window_title', { title })).catch(() => undefined);
    }
  }

  private update(node: HTMLElement, tab: DocTab): void {
    const name = this.shown(tab);
    setText(q(node, '.cv-tab-name'), name);
    const active = tab.id === this.activeId;
    setClass(node, 'is-active', active);
    setClass(node, 'is-dirty', tab.modified);
    setAttr(node, 'aria-selected', String(active));
    setTitle(node, tab.modified ? `${name} · ${t('unsaved changes')}` : name);
  }
}
