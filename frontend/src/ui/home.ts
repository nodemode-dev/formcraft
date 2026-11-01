import '../styles/home.css';
import type { ShellMounts } from '../app';
import { commands } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { studios, type Studio } from '../engine/studios';
import { APP_NAME } from '../version';
import { anyDialogOpen } from './dialogs';
import { escapeHtml, mountOnce, q, setAttr, setClass, setHidden, setText } from './dom';
import { HomeFiles } from './home-files';
import { onLanguage, t } from './i18n';
import { icon } from './icons';
import { registerImportCommand } from './importer';
import { RecentProjects } from './projects/recent';
import { onProjectShown } from './projects/session';
import { LATER, tileBadge } from './projects/tiles';

export type HomePage = 'start' | 'recent' | 'library' | 'outputs';

export interface HomeApi {
  show(page?: HomePage): void;
  hide(): void;
  sync(): void;
}

const AUTO_KEY = 'formcraft.home.autoShow';
const PAGES: readonly HomePage[] = ['start', 'recent', 'library', 'outputs'];
const POPUPS = '#overlay-root .cv-menu:not([hidden]), #overlay-root .cv-dd-pop:not([hidden]), #overlay-root .cv-flyout:not([hidden]), #overlay-root .cv-search-pop:not([hidden])';

const NAV: ReadonlyArray<{ page: HomePage; icon: string; label: string }> = [
  { page: 'start', icon: 'home', label: 'Start' },
  { page: 'recent', icon: 'history', label: 'Recent' },
  { page: 'library', icon: 'library', label: 'Library' },
  { page: 'outputs', icon: 'download', label: 'Outputs' },
];

const CREATE: ReadonlyArray<{ cmd: string; icon: string; label: string }> = [
  { cmd: 'new', icon: 'newFile', label: 'New project' },
  { cmd: 'open', icon: 'folderOpen', label: 'Open project...' },
  { cmd: 'import', icon: 'upload', label: 'Import...' },
];

const HEADS: Record<Exclude<HomePage, 'start'>, { title: string; sub: string }> = {
  recent: { title: 'Recent', sub: 'Your projects, then files you added or generated in the last 30 days, newest first.' },
  library: { title: 'Library', sub: 'Everything kept in your local library.' },
  outputs: { title: 'Outputs', sub: 'Pictures, video, audio and models you generated.' },
};

const BLURB: Record<string, string> = {
  create: 'Generate images, video, audio, 3D and worlds.',
  canvas: 'Compose and retouch pictures on a 2D canvas.',
  scene: 'Stage models, lights and cameras in 3D.',
  board: 'Gather references and ideas on a free-form board.',
  edit: 'Cut clips and sound together on a timeline.',
  angles: 'See one picture from a new camera angle.',
  'remove-background': 'Cut a subject out of its background.',
  'remove-region': 'Erase part of a picture and fill the gap.',
  'frame-extractor': 'Pull still frames out of a video.',
  'background-change': 'Put a subject in a new setting.',
  storyboard: 'Plan shots and lay them out in order.',
  'mesh-tools': 'Split a 3D model into parts or rebuild its mesh.',
};

const FORMATS = ['PNG', 'JPEG', 'WEBP', 'GIF', 'MP4', 'MOV', 'WEBM', 'MP3', 'WAV', 'GLB', 'FBX', 'OBJ', 'SPLAT'];

export function homeAutoShow(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHomeAutoShow(on: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

const en = (s: string): string => `data-en="${escapeHtml(s)}"`;
const tx = (s: string): string => escapeHtml(t(s));
const text = (s: string, cls = '', tag = 'span'): string => `<${tag}${cls ? ` class="${cls}"` : ''} ${en(s)}>${tx(s)}</${tag}>`;

function greeting(): string {
  const h = new Date().getHours();
  return t(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
}

function navItem(p: { page: HomePage; icon: string; label: string }): string {
  const count = p.page === 'start' ? '' : '<span class="cv-home-count">0</span>';
  return `<button class="cv-home-nav-item" type="button" data-v="${p.page}">${icon(p.icon, 16)}${text(p.label)}${count}</button>`;
}

function cmdItem(cmd: string, ic: string, label: string): string {
  return `<button class="cv-home-nav-item" type="button" data-cmd="${cmd}">${icon(ic, 16)}${text(label)}</button>`;
}

function tile(s: Studio, cmd: string): string {
  const later = LATER[s.id];
  const chip = later ? `<span class="fc-home-badge" data-tone="muted" ${en(later)}>${tx(later)}</span>` : '<span class="fc-home-badge" hidden></span>';
  return (
    `<button class="fc-home-tile${later ? ' is-later' : ''}" type="button" data-cmd="${escapeHtml(cmd)}" data-tile="${escapeHtml(s.id)}"${later ? ' disabled' : ''}><span class="fc-home-tile-icon">${icon(s.icon, 20)}</span>` +
    `<span class="fc-home-tile-text"><span class="fc-home-tile-head">${text(s.label, 'fc-home-tile-title')}${chip}</span>${text(BLURB[s.id] ?? '', 'fc-home-tile-sub')}</span>` +
    `<span class="fc-home-tile-go">${icon('chevronRight', 14)}</span></button>`
  );
}

function pageHead(p: Exclude<HomePage, 'start'>): string {
  const h = HEADS[p];
  return `<div class="cv-home-head"><div>${text(h.title, 'cv-home-title', 'h1')}${text(h.sub, 'cv-home-sub', 'p')}</div></div>`;
}

function recentProjectsBlock(): string {
  return (
    `<section class="cv-home-section fc-home-first"><div class="cv-home-section-head">${text('Projects', 'cv-home-section-title', 'h2')}</div><div class="cv-home-slot" data-slot="projects-recent"></div></section>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Files', 'cv-home-section-title', 'h2')}</div></section>`
  );
}

function homeHtml(open: boolean): string {
  const studioTiles = studios.roots().filter((s) => s.kind === 'studio').map((s) => tile(s, `studio-${s.id}`)).join('');
  const toolTiles = studios.all().filter((s) => s.kind === 'tool').map((s) => tile(s, `tool-${s.id}`)).join('');
  const chips = FORMATS.map((f) => `<span class="cv-home-format">${f}</span>`).join('');
  const nav = NAV.map(navItem).join('');
  const create = CREATE.map((c) => cmdItem(c.cmd, c.icon, c.label)).join('');
  return (
    `<section class="cv-home" aria-label="${tx('Home')}"${open ? '' : ' hidden'}>` +
    `<nav class="cv-home-nav" aria-label="${tx('Home')}">` +
    `<div class="cv-home-brand">${APP_NAME} <span>by nodemode.ai</span></div>` +
    `${nav}<div class="cv-home-nav-sep"></div>${text('Create', 'cv-home-nav-title', 'div')}${create}` +
    `<div class="cv-home-nav-foot"><button class="cv-home-nav-item cv-home-back" type="button" data-back hidden>${icon('chevronLeft', 16)}${text('Back')}</button>` +
    `${cmdItem('settings', 'settings', 'Preferences')}${cmdItem('about', 'info', 'About')}</div>` +
    `</nav>` +
    `<div class="cv-home-main">` +
    `<div class="cv-home-narrow"><button class="cv-home-nav-item cv-home-back" type="button" data-back hidden>${icon('chevronLeft', 16)}${text('Back')}</button>${nav}</div>` +
    `<div class="cv-home-page" data-page="start">` +
    `<div class="cv-home-head"><div><h1 class="cv-home-title"></h1>${text('Pick a studio, bring in files, or start a project.', 'cv-home-sub', 'p')}</div></div>` +
    `<div class="cv-home-hero"><span class="cv-home-hero-icon">${icon('create', 26)}</span>` +
    `<div class="cv-home-hero-text">${text('Start from a prompt, a picture or a scene', 'cv-home-hero-title', 'div')}` +
    `${text('Describe what you want and generate it, bring in an image or video to work from, or set up a 3D scene. Everything you make stays in your local library.', 'cv-home-hero-sub', 'div')}` +
    `<div class="cv-home-formats">${chips}</div></div>` +
    `<div class="cv-home-hero-actions">` +
    `<button class="cv-home-action is-primary" type="button" data-cmd="new">${icon('newFile', 16)}${text('New project', 'cv-home-label')}<kbd class="cv-key" data-keys="new" hidden></kbd></button>` +
    `<button class="cv-home-action" type="button" data-cmd="import">${icon('upload', 16)}${text('Import...', 'cv-home-label')}<kbd class="cv-key" data-keys="import" hidden></kbd></button>` +
    `</div></div>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Projects', 'cv-home-section-title', 'h2')}<button class="cv-btn cv-btn-ghost" type="button" data-v="recent" ${en('See all')}>${tx('See all')}</button></div><div class="cv-home-slot" data-slot="projects-start"></div></section>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Studios', 'cv-home-section-title', 'h2')}</div><div class="fc-home-tiles is-studios">${studioTiles}</div></section>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Tools', 'cv-home-section-title', 'h2')}</div><div class="fc-home-tiles is-tools">${toolTiles}</div></section>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Recent files', 'cv-home-section-title', 'h2')}<button class="cv-btn cv-btn-ghost" type="button" data-v="recent" ${en('See all')}>${tx('See all')}</button></div><div class="cv-home-slot" data-slot="start"></div></section>` +
    `</div>` +
    (['recent', 'library', 'outputs'] as const)
      .map((p) => `<div class="cv-home-page" data-page="${p}" hidden>${pageHead(p)}${p === 'recent' ? recentProjectsBlock() : ''}<div class="cv-home-slot" data-slot="${p}"></div></div>`)
      .join('') +
    `</div>` +
    `<div class="fc-home-drop" hidden>${text('Drop files to add them to the library')}</div>` +
    `</section>`
  );
}

export function mountHome(m: ShellMounts): HomeApi {
  registerImportCommand();
  let open = homeAutoShow();
  mountOnce(m.home, homeHtml(open));
  const root = q(m.home, '.cv-home');
  const main = q(root, '.cv-home-main');
  const backs = Array.from(root.querySelectorAll<HTMLElement>('[data-back]'));
  const title = q(root, '[data-page="start"] .cv-home-title');
  const drop = q(root, '.fc-home-drop');
  const covered = [m.tabs.closest<HTMLElement>('.cv-main')].filter((n): n is HTMLElement => !!n);
  const docCount = (): number => m.tabs.querySelectorAll('[role="tab"]').length;
  let page: HomePage = 'start';
  let docs = docCount();
  let entered = !open;

  const count = (p: HomePage) => (n: number): void => {
    for (const c of Array.from(root.querySelectorAll<HTMLElement>(`[data-v="${p}"] .cv-home-count`))) setText(c, String(n));
  };
  const files: Record<HomePage, HomeFiles> = {
    start: new HomeFiles('recent', { limit: 8, compact: true }),
    recent: new HomeFiles('recent', { onCount: count('recent') }),
    library: new HomeFiles('library', { onCount: count('library') }),
    outputs: new HomeFiles('outputs', { onCount: count('outputs') }),
  };
  for (const p of PAGES) q(root, `[data-slot="${p}"]`).appendChild(files[p].root);
  const startProjects = new RecentProjects({ limit: 8, compact: true });
  const recentProjects = new RecentProjects({ limit: 60 });
  q(root, '[data-slot="projects-start"]').appendChild(startProjects.root);
  q(root, '[data-slot="projects-recent"]').appendChild(recentProjects.root);

  const paintKeys = (): void => {
    for (const k of Array.from(root.querySelectorAll<HTMLElement>('[data-keys]'))) {
      const label = shortcuts.label(k.dataset.keys ?? '');
      setText(k, label);
      setHidden(k, !label);
    }
  };

  const paint = (): void => {
    for (const n of Array.from(root.querySelectorAll<HTMLElement>('.cv-home-page'))) setHidden(n, n.dataset.page !== page);
    for (const n of Array.from(root.querySelectorAll<HTMLElement>('.cv-home-nav-item[data-v]'))) {
      const on = n.dataset.v === page;
      setClass(n, 'is-active', on);
      setAttr(n, 'aria-current', on ? 'page' : null);
    }
    setText(title, greeting());
  };

  const paintTiles = (): void => {
    for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-tile]'))) {
      const badge = tileBadge(n.dataset.tile ?? '', m.hosts);
      const chip = q(n, '.fc-home-badge');
      setAttr(chip, 'data-en', badge);
      setAttr(chip, 'data-tone', badge && badge !== 'New' ? 'muted' : null);
      setText(chip, badge ? t(badge) : '');
      setHidden(chip, !badge);
    }
  };

  const activate = (): void => {
    paint();
    for (const p of PAGES) files[p].setActive(open && p === page);
    startProjects.setActive(open && page === 'start');
    recentProjects.setActive(open && page === 'recent');
  };

  const apply = (): void => {
    setHidden(root, !open);
    for (const n of covered) setAttr(n, 'inert', open ? '' : null);
    for (const b of backs) setHidden(b, !entered);
  };

  const go = (p: HomePage): void => {
    if (p === page) return;
    page = p;
    activate();
    if (main.scrollTop !== 0) main.scrollTop = 0;
  };

  const hide = (): void => {
    if (!open) return;
    open = false;
    entered = true;
    apply();
    activate();
  };

  const show = (p?: HomePage): void => {
    if (p && p !== page) {
      page = p;
      if (main.scrollTop !== 0) main.scrollTop = 0;
    }
    open = true;
    paintTiles();
    apply();
    activate();
    root.querySelector<HTMLElement>('.cv-home-nav .cv-home-nav-item.is-active')?.focus({ preventScroll: true });
  };

  const sync = (): void => {
    const n = docCount();
    const opened = n > docs;
    docs = n;
    if (opened && open) {
      hide();
      return;
    }
    apply();
  };

  root.addEventListener('click', (ev) => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;
    if (target.closest('[data-back]')) {
      hide();
      return;
    }
    const view = target.closest<HTMLElement>('[data-v]');
    if (view?.dataset.v) {
      go(view.dataset.v as HomePage);
      return;
    }
    const id = target.closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
    if (!id) return;
    if (id.startsWith('studio-') || id.startsWith('tool-')) hide();
    void commands.run(id);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || e.defaultPrevented || e.isComposing || anyDialogOpen() || document.querySelector(POPUPS)) return;
    const field = e.target instanceof HTMLInputElement && e.target.classList.contains('cv-hf-input') ? e.target : null;
    e.preventDefault();
    if (field?.value) {
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    hide();
  });

  studios.on('active', () => hide());
  studios.on('reselect', () => hide());
  onProjectShown(() => hide());
  shortcuts.on('change', paintKeys);
  onLanguage(() => {
    root.setAttribute('aria-label', t('Home'));
    q(root, '.cv-home-nav').setAttribute('aria-label', t('Home'));
    setText(title, greeting());
    paintKeys();
    paintTiles();
    for (const p of PAGES) files[p].rerender();
    startProjects.rerender();
    recentProjects.rerender();
  });

  new MutationObserver(sync).observe(m.tabs, { childList: true, subtree: true });
  new MutationObserver(() => setHidden(drop, !!m.drop.hidden || !open)).observe(m.drop, { attributes: true, attributeFilter: ['hidden'] });

  paintKeys();
  paintTiles();
  queueMicrotask(paintTiles);
  apply();
  activate();

  return { show, hide, sync };
}
