import { commands } from '../engine/commands';
import { el, isMac, q, setAttr, setClass, setHidden, setTitle } from './dom';
import { t } from './i18n';
import { icon } from './icons';
import { registerMissing } from './menus';
import { inTauri } from './native-menu';
import '../styles/titlebar.css';

export const CUSTOM_TITLE_KEY = 'formcraft.customTitleBar';

export const wantsCustomTitleBar = (): boolean => inTauri() && !isMac;

type Win = ReturnType<typeof import('@tauri-apps/api/window').getCurrentWindow>;

function storedWant(): boolean {
  try {
    return localStorage.getItem(CUSTOM_TITLE_KEY) === '1';
  } catch {
    return false;
  }
}

function storeWant(on: boolean): void {
  try {
    localStorage.setItem(CUSTOM_TITLE_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

export class CaptionButtons {
  readonly box: HTMLElement;
  private win: Promise<Win> | null = null;
  private on = false;
  private want = storedWant();
  private maximized = false;
  private looked = false;
  private frame = 0;

  constructor(private readonly header: HTMLElement) {
    this.box = el(
      `<div class="cv-caption" hidden>` +
        `<button class="cv-caption-btn" type="button" data-cap="min" data-en-title="Minimize" title="${t('Minimize')}" aria-label="${t('Minimize')}">${icon('capMin', 16)}</button>` +
        `<button class="cv-caption-btn" type="button" data-cap="max" data-en-title="Maximize" title="${t('Maximize')}" aria-label="${t('Maximize')}"><span class="cv-cap-max">${icon('capMax', 16)}</span><span class="cv-cap-restore" hidden>${icon('capRestore', 16)}</span></button>` +
        `<button class="cv-caption-btn is-close" type="button" data-cap="close" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 16)}</button>` +
        `</div>`,
    );
    header.append(this.box);
    if (wantsCustomTitleBar()) {
      for (const n of [header, ...Array.from(header.querySelectorAll('[data-tauri-drag-region]'))]) n.removeAttribute('data-tauri-drag-region');
    }
    this.box.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-cap]') : null;
      if (b) void this.act(b.dataset.cap ?? '');
    });
    header.addEventListener('mousedown', (e) => {
      if (!this.on || e.button !== 0 || !this.empty(e)) return;
      if (e.detail === 2) void this.act('max');
      else if (e.detail === 1) void this.use((w) => w.startDragging());
    });
    window.addEventListener('resize', () => {
      if (!this.on || this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        void this.look();
      });
    });
    registerMissing([
      {
        id: 'custom-title-bar',
        label: 'Custom Title Bar',
        group: 'View',
        enabled: wantsCustomTitleBar,
        checked: () => this.on,
        run: () => {
          this.want = !this.want;
          storeWant(this.want);
          this.sync();
          commands.refresh();
        },
      },
      { id: 'window-minimize', label: 'Minimize', group: 'Window', enabled: inTauri, run: () => this.act('min') },
      { id: 'window-maximize', label: isMac ? 'Zoom' : 'Maximize', group: 'Window', enabled: inTauri, run: () => this.act('max') },
    ]);
    this.sync();
  }

  get active(): boolean {
    return this.on;
  }

  sync(): void {
    const want = wantsCustomTitleBar() && this.want;
    if (want === this.on) return;
    this.on = want;
    setHidden(this.box, !want);
    setClass(document.documentElement, 'has-caption-buttons', want);
    void this.use((w) => w.setDecorations(!want)).then(() => this.look());
  }

  private empty(e: Event): boolean {
    const target = e.target;
    if (target === this.header) return true;
    return target instanceof HTMLElement && ['cv-menubar', 'cv-title-tools', 'cv-tb-doc', 'cv-tb-app'].some((c) => target.classList.contains(c));
  }

  private async use<T>(run: (w: Win) => Promise<T>): Promise<T | undefined> {
    try {
      this.win ??= import('@tauri-apps/api/window').then((m) => m.getCurrentWindow());
      return await run(await this.win);
    } catch {
      return undefined;
    }
  }

  private async act(what: string): Promise<void> {
    if (what === 'min') await this.use((w) => w.minimize());
    else if (what === 'max') {
      await this.use((w) => w.toggleMaximize());
      await this.look();
    } else if (what === 'close') await this.use((w) => w.close());
  }

  private async look(): Promise<void> {
    const now = !!(await this.use((w) => w.isMaximized()));
    if (now === this.maximized && this.looked) return;
    this.maximized = now;
    this.looked = true;
    const b = q<HTMLElement>(this.box, '[data-cap="max"]');
    setHidden(q(b, '.cv-cap-max'), now);
    setHidden(q(b, '.cv-cap-restore'), !now);
    const english = now ? 'Restore' : 'Maximize';
    b.dataset.enTitle = english;
    setTitle(b, t(english));
    setAttr(b, 'aria-label', t(english));
  }
}
