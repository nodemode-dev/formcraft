import { hooks } from '../app';
import { commands } from '../engine/commands';
import { getKeys } from '../io/api';
import { anyDialogOpen, Dialog } from './dialogs';
import { el, escapeHtml, q, setHidden, setText } from './dom';
import { t } from './i18n';
import { icon } from './icons';
import { readChoice, setTheme, THEMES } from './themes';

const DONE_KEY = 'formcraft.welcome.done';
const PICKS = ['studio', 'nodemode-dark', 'midnight', 'light', 'sand', 'contrast'];

export interface WelcomeHooks {
  explore(): void;
}

const tx = (s: string, cls: string, tag = 'p'): string => `<${tag} class="${cls}" data-en="${escapeHtml(s)}">${escapeHtml(t(s))}</${tag}>`;

function seen(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    return;
  }
}

function stepsHtml(): string {
  const swatches = PICKS.filter((id) => THEMES[id])
    .map((id) => `<button class="fc-wl-theme" type="button" data-theme-id="${id}" aria-pressed="false"><span class="fc-wl-swatch" data-swatch="${id}"></span><span>${escapeHtml(THEMES[id].label)}</span></button>`)
    .join('');
  return (
    `<div class="fc-wl"><ol class="fc-wl-dots" aria-hidden="true"><li></li><li></li><li></li></ol>` +
    `<section class="fc-wl-step" data-step="0"><img class="fc-wl-mark" src="${import.meta.env.BASE_URL}brand-64.png" srcset="${import.meta.env.BASE_URL}brand-64.png 1x, ${import.meta.env.BASE_URL}brand-128.png 2x" width="36" height="36" alt="" decoding="async" draggable="false">` +
    tx('Make pictures, video, sound, 3D models and worlds, then stage and cut them in one app.', 'fc-wl-lead') +
    tx('Generation runs on your own fal and World Labs keys, so you pay the services directly. Your projects and library stay on this computer.', 'fc-wl-body') +
    tx('You can look around, open demos, build 3D scenes and edit video without any key.', 'fc-wl-body') +
    `</section>` +
    `<section class="fc-wl-step" data-step="1" hidden>` +
    tx('Add a key now, or explore first', 'fc-wl-lead') +
    tx('A fal key runs images, video, audio and 3D models. A World Labs key runs worlds. Each key is only sent to its own service.', 'fc-wl-body') +
    `<p class="fc-wl-state" aria-live="polite"></p>` +
    `<div class="fc-wl-choices"><button class="fc-wl-choice is-primary" type="button" data-wl="key">${icon('plug', 18)}<span><b data-en="Add a key">${escapeHtml(t('Add a key'))}</b><small data-en="Opens Preferences at Connections">${escapeHtml(t('Opens Preferences at Connections'))}</small></span></button>` +
    `<button class="fc-wl-choice" type="button" data-wl="explore">${icon('play', 18)}<span><b data-en="Explore without a key">${escapeHtml(t('Explore without a key'))}</b><small data-en="Opens a demo you can play with">${escapeHtml(t('Opens a demo you can play with'))}</small></span></button></div>` +
    `</section>` +
    `<section class="fc-wl-step" data-step="2" hidden>` +
    tx('Pick a look', 'fc-wl-lead') +
    tx('You can change it any time in Preferences, Interface.', 'fc-wl-body') +
    `<div class="fc-wl-themes">${swatches}</div></section></div>`
  );
}

class Welcome {
  private readonly d = new Dialog('Welcome to formcraft', 560);
  private step = 0;
  private readonly back: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly root: HTMLElement;

  constructor(private readonly h: WelcomeHooks) {
    this.root = el(stepsHtml());
    this.d.body.appendChild(this.root);
    for (const s of Array.from(this.root.querySelectorAll<HTMLElement>('[data-swatch]'))) {
      const v = THEMES[s.dataset.swatch ?? '']?.vars;
      if (v) s.style.background = `linear-gradient(135deg, ${v['--bg-secondary']} 50%, ${v['--border-color'] ?? v['--bg-tertiary']} 50%)`;
    }
    this.d.button('Skip', 'ghost', () => this.finish());
    this.back = this.d.button('Back', '', () => this.go(this.step - 1));
    this.next = this.d.button('Next', 'primary', () => (this.step >= 2 ? this.finish() : this.go(this.step + 1)));
    this.d.onClose = () => markSeen();
    this.root.addEventListener('click', (e) => {
      const target = e.target as Element;
      const theme = target.closest<HTMLElement>('[data-theme-id]')?.dataset.themeId;
      if (theme) {
        setTheme(theme);
        this.paintThemes();
        return;
      }
      const act = target.closest<HTMLElement>('[data-wl]')?.dataset.wl;
      if (act === 'key') {
        this.finish();
        hooks.openPreferences?.('connections');
      } else if (act === 'explore') {
        this.finish();
        this.h.explore();
      }
    });
  }

  open(): void {
    this.go(0);
    this.d.open(this.next);
    void this.paintKeys();
  }

  private go(n: number): void {
    this.step = Math.max(0, Math.min(2, n));
    for (const s of Array.from(this.root.querySelectorAll<HTMLElement>('.fc-wl-step'))) setHidden(s, s.dataset.step !== String(this.step));
    Array.from(this.root.querySelectorAll<HTMLElement>('.fc-wl-dots li')).forEach((li, i) => li.classList.toggle('is-on', i <= this.step));
    this.back.disabled = this.step === 0;
    this.next.dataset.en = this.step >= 2 ? 'Done' : 'Next';
    setText(this.next, t(this.next.dataset.en));
    if (this.step === 2) this.paintThemes();
  }

  private paintThemes(): void {
    const cur = readChoice().theme;
    for (const b of Array.from(this.root.querySelectorAll<HTMLElement>('[data-theme-id]'))) b.setAttribute('aria-pressed', String(b.dataset.themeId === cur));
  }

  private async paintKeys(): Promise<void> {
    const line = q(this.root, '.fc-wl-state');
    try {
      const k = await getKeys();
      const have = [k.fal?.set ? 'fal' : '', k.worldlabs?.set ? 'World Labs' : ''].filter(Boolean);
      setText(line, have.length ? t('Already set: {keys}.').replace('{keys}', have.join(', ')) : t('No key is set yet.'));
    } catch {
      setText(line, '');
    }
  }

  private finish(): void {
    markSeen();
    this.d.close();
  }
}

let welcome: Welcome | null = null;

export function mountWelcome(h: WelcomeHooks): void {
  if (welcome) return;
  welcome = new Welcome(h);
  commands.register({ id: 'welcome', label: 'Getting Started...', group: 'Help', description: 'Show the three-step welcome again', run: () => welcome?.open() });
  if (seen()) return;
  window.setTimeout(() => {
    if (!anyDialogOpen()) welcome?.open();
  }, 400);
}
