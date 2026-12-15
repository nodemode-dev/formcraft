import { commands } from '../engine/commands';
import { request } from '../io/api';
import { el, isMac, q, setAttr, setClass, setHidden, setTitle } from './dom';
import { t } from './i18n';
import { icon } from './icons';
import { registerMissing } from './menus';
import { inTauri } from './native-menu';
import { toast } from './toasts';
import '../styles/titlebar.css';

export type TitleBarMode = 'own' | 'desktop' | 'mac' | 'none';

export function titleBarMode(): TitleBarMode {
  const given = (window as unknown as { __FORMCRAFT_TITLEBAR__?: unknown }).__FORMCRAFT_TITLEBAR__;
  if (!inTauri()) return 'none';
  return given === 'own' || given === 'desktop' || given === 'mac' ? given : isMac ? 'mac' : 'desktop';
}

export const wantsCustomTitleBar = (): boolean => titleBarMode() === 'own';

const isLinux = /Linux/.test(navigator.platform || navigator.userAgent) && !/Android/.test(navigator.userAgent);
const EDGES = ['North', 'South', 'East', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest'] as const;

type Win = ReturnType<typeof import('@tauri-apps/api/window').getCurrentWindow>;

export class CaptionButtons {
  readonly box: HTMLElement;
  private win: Promise<Win> | null = null;
  private on = false;
  private desktopBar = titleBarMode() === 'desktop';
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
        id: 'desktop-title-bar',
        label: "Use the Desktop's Titlebar",
        group: 'View',
        enabled: () => inTauri() && isLinux,
        checked: () => this.desktopBar,
        run: () => this.setDesktopBar(!this.desktopBar),
      },
      { id: 'window-minimize', label: 'Minimize', group: 'Window', enabled: inTauri, run: () => this.act('min') },
      { id: 'window-maximize', label: isMac ? 'Zoom' : 'Maximize', group: 'Window', enabled: inTauri, run: () => this.act('max') },
    ]);
    this.sync();
  }

  get active(): boolean {
    return this.on;
  }

  get desktopTitleBar(): boolean {
    return this.desktopBar;
  }

  async setDesktopBar(on: boolean): Promise<void> {
    try {
      const saved = await request<{ desktopTitleBar: boolean }>('PUT', '/settings/window', { desktopTitleBar: on });
      this.desktopBar = saved.desktopTitleBar;
      toast(t(on ? "formcraft uses the desktop's titlebar from the next start." : 'formcraft draws its own titlebar from the next start.'), 'info', { key: 'desktop-title-bar' });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
    commands.refresh();
  }

  sync(): void {
    const want = wantsCustomTitleBar();
    if (want === this.on) return;
    this.on = want;
    setHidden(this.box, !want);
    setClass(document.documentElement, 'has-caption-buttons', want);
    if (want) this.edges();
    void this.look();
  }

  private edges(): void {
    if (document.querySelector('.cv-edges')) return;
    const box = el(`<div class="cv-edges" aria-hidden="true">${EDGES.map((d) => `<div class="cv-edge" data-edge="${d}"></div>`).join('')}</div>`);
    box.addEventListener('mousedown', (e) => {
      const edge = e.target instanceof HTMLElement ? e.target.dataset.edge : undefined;
      if (e.button !== 0 || !edge || this.maximized) return;
      e.preventDefault();
      void this.use((w) => w.startResizeDragging(edge as (typeof EDGES)[number]));
    });
    document.body.append(box);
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
