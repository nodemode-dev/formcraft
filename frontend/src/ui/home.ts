import '../styles/home.css';
import { hooks, type ShellMounts } from '../app';
import { commands } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { studios } from '../engine/studios';
import { APP_NAME, VERSION } from '../version';
import { ApiError } from '../io/api';
import { createProject, deleteProject, getProject, type ProjectSummary } from '../io/api-projects';
import { bridge } from './android';
import { anyDialogOpen, confirmAction } from './dialogs';
import { mountWelcome } from './first-run';
import { ContextMenu } from './library/context-menu';
import { listDemos, openDemo as openDemo0, type Demo } from './projects/demos';
import { revealFile, revealLabel } from './projects/disk';
import { showProject } from './projects/session';
import { projectStore } from './projects/store';
import { mountToolMenu } from './tool-menu';
import { listStarter } from './library/starter/api-starter';
import { el, escapeHtml, mountOnce, patchList, q, setAttr, setClass, setHidden, setStyleVar, setText } from './dom';
import { HomeFiles } from './home-files';
import { onLanguage, t } from './i18n';
import { icon } from './icons';
import { registerImportCommand } from './importer';
import { RecentProjects } from './projects/recent';
import { onProjectShown } from './projects/session';
import { toast } from './toasts';

export type HomePage = 'start' | 'recent' | 'library' | 'outputs' | 'demos';

export interface HomeApi {
  show(page?: HomePage): void;
  hide(): void;
  sync(): void;
}

const AUTO_KEY = 'formcraft.home.autoShow';
const NAV_W_KEY = 'formcraft.home.nav';
const NAV_HIDDEN_KEY = 'formcraft.home.navHidden';
const NAV_MIN = 180, NAV_MAX = 420, NAV_DEFAULT = 232, NAV_COLLAPSE = 120;
const AGENTS = 'Claude Code, Codex, Cursor, Antigravity, Grok';
const PAGES = ['recent', 'library', 'outputs'] as const;
const DEMO_CATS: readonly string[] = ['scene', 'canvas', 'board', 'edit'];
const BRAND = `<img class="cv-home-brand-mark" src="${import.meta.env.BASE_URL}brand-32.png" srcset="${import.meta.env.BASE_URL}brand-32.png 1x, ${import.meta.env.BASE_URL}brand-64.png 2x" width="26" height="26" alt="" decoding="async" draggable="false">`;
const POPUPS = '#overlay-root .cv-menu:not([hidden]), #overlay-root .cv-dd-pop:not([hidden]), #overlay-root .cv-flyout:not([hidden]), #overlay-root .cv-search-pop:not([hidden])';

const NAV: ReadonlyArray<{ page: HomePage; icon: string; label: string }> = [
  { page: 'start', icon: 'home', label: 'Start' },
  { page: 'recent', icon: 'history', label: 'Recent' },
  { page: 'library', icon: 'library', label: 'Library' },
  { page: 'outputs', icon: 'download', label: 'Outputs' },
  { page: 'demos', icon: 'play', label: 'Demos' },
];

const HEADS: Record<Exclude<HomePage, 'start'>, { title: string; sub: string }> = {
  demos: { title: 'Demos', sub: 'Ready-made projects that open as unsaved copies and need no key.' },
  recent: { title: 'Recent', sub: 'Your projects, then files you added or generated in the last 30 days, newest first.' },
  library: { title: 'Library', sub: 'Everything kept in your local library.' },
  outputs: { title: 'Outputs', sub: 'Pictures, video, audio and models you generated.' },
};


interface Make { id: string; cmd: string; icon: string; label: string; line: string; studio: string }

const MAKE: readonly Make[] = [
  { id: 'image', cmd: 'page-image', icon: 'image', label: 'Image', line: 'Describe a picture and generate it.', studio: 'create' },
  { id: 'video', cmd: 'page-video', icon: 'video', label: 'Video', line: 'Turn a prompt or a picture into a clip.', studio: 'create' },
  { id: 'audio', cmd: 'page-audio', icon: 'audio', label: 'Audio', line: 'Make a song, a sound effect or a voice.', studio: 'create' },
  { id: 'object', cmd: 'page-object', icon: 'cube', label: '3D model', line: 'Turn a picture into a textured model.', studio: 'create' },
  { id: 'scene', cmd: 'studio-scene', icon: 'scene', label: '3D scene', line: 'Stage models, lights and a camera, then render.', studio: 'scene' },
  { id: 'world', cmd: 'page-world', icon: 'globe', label: 'World', line: 'Turn a picture into a world you can walk.', studio: 'create' },
  { id: 'edit', cmd: 'studio-edit', icon: 'edit', label: 'Edit a video', line: 'Cut clips and sound on a timeline.', studio: 'edit' },
  { id: 'board', cmd: 'studio-board', icon: 'board', label: 'Board', line: 'Pin references and ideas in one place.', studio: 'board' },
];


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

function studioName(id: string): string {
  return studios.get(id)?.label ?? id;
}

function makeCard(c: Make): string {
  const page = studios.get(c.id);
  const where = studioName(c.studio);
  const sub = page?.parent ? `, <b ${en(page.label)}>${tx(page.label)}</b>` : '';
  return (
    `<button class="fc-make" type="button" data-cmd="${c.cmd}" data-make="${c.id}"><span class="fc-make-icon">${icon(c.icon, 24)}</span>` +
    `<span class="fc-make-text">${text(c.label, 'fc-make-title')}${text(c.line, 'fc-make-line')}</span>` +
    `<span class="fc-make-where"><span ${en('Opens in')}>${tx('Opens in')}</span> <b ${en(where)}>${tx(where)}</b>${sub}</span></button>`
  );
}

function demoCard(d: Demo): HTMLElement {
  const studio = d.studio ? studioName(d.studio) : '';
  const n = el(
    `<button class="cv-home-card fc-demo" type="button" role="listitem"><span class="cv-home-card-preview" aria-hidden="true"><img alt="" decoding="async" draggable="false" hidden></span>` +
      `<span class="cv-home-card-body"><span class="cv-home-card-name"></span><span class="cv-home-card-meta"></span></span></button>`,
  );
  n.dataset.demo = d.id;
  setText(q(n, '.cv-home-card-name'), d.title);
  setText(q(n, '.cv-home-card-meta'), studio ? `${t(studio)} · ${d.blurb ?? ''}` : d.blurb ?? '');
  n.title = d.blurb ?? '';
  if (d.cover) {
    const img = q<HTMLImageElement>(n, 'img');
    img.addEventListener('load', () => setHidden(img, false), { once: true });
    img.src = d.cover;
  }
  return n;
}

function pageHead(p: Exclude<HomePage, 'start'>): string {
  const h = HEADS[p];
  const acts = p === 'demos' ? `<div class="cv-home-head-actions"><button class="cv-btn" type="button" data-cmd="import">${icon('upload', 14)}${text('Import...')}</button></div>` : '';
  return `<div class="cv-home-head"><div>${text(h.title, 'cv-home-title', 'h1')}${text(h.sub, 'cv-home-sub', 'p')}</div>${acts}</div>`;
}

function demosPage(): string {
  const chip = (id: string, label: string): string => `<button class="fc-home-chip" type="button" data-cat="${id}">${text(label)}<span class="fc-home-chip-count">0</span></button>`;
  return (
    `<div class="cv-home-section-head fc-home-tools">${chip('all', 'All')}${DEMO_CATS.map((c) => chip(c, studioName(c))).join('')}` +
    `<label class="fc-home-search">${icon('search', 14)}<input type="search" class="fc-home-search-input" data-en-ph="Search demos" placeholder="${tx('Search demos')}"></label></div>` +
    `<div class="cv-home-cards fc-demo-full" role="list"></div><p class="cv-hf-empty fc-demo-none" hidden ${en('No demo matches.')}>${tx('No demo matches.')}</p>`
  );
}

function recentProjectsBlock(): string {
  return (
    `<section class="cv-home-section fc-home-first"><div class="cv-home-section-head">${text('Projects', 'cv-home-section-title', 'h2')}</div><div class="cv-home-slot" data-slot="projects-recent"></div></section>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Files', 'cv-home-section-title', 'h2')}</div></section>`
  );
}

function homeHtml(open: boolean): string {
  const nav = NAV.map(navItem).join('');
  const starter = `<button class="cv-home-nav-item" type="button" data-starter-open="">${icon('spShapes', 16)}${text('Starter library')}<span class="cv-home-count fc-home-starter-count">0</span></button>`;
  return (
    `<section class="cv-home" aria-label="${tx('Home')}"${open ? '' : ' hidden'}>` +
    `<nav class="cv-home-nav" aria-label="${tx('Home')}">` +
    `<div class="cv-home-brand">${BRAND}<span class="cv-home-brand-name" translate="no">${APP_NAME}</span><span class="cv-home-brand-by" translate="no">by nodemode.ai</span></div>` +
    `${nav}${starter}` +
    `<div class="cv-home-open" hidden><div class="cv-home-nav-sep"></div>${text('Open projects', 'cv-home-nav-title', 'div')}<div class="cv-home-open-list"></div></div>` +
    `<div class="cv-home-nav-sep"></div>${text('Agents', 'cv-home-nav-title', 'div')}` +
    `<button class="cv-home-nav-item" type="button" data-a="agents" title="${escapeHtml(AGENTS)}">${icon('agent', 16)}${text('Agents')}</button>` +
    `<div class="cv-home-nav-foot"><button class="cv-home-nav-item cv-home-back" type="button" data-back hidden>${icon('chevronLeft', 16)}${text('Back')}</button>` +
    `<button class="cv-home-nav-item" type="button" data-a="local" data-en-title="Your projects and library stay on this computer" title="${tx('Your projects and library stay on this computer')}">${icon('lock', 16)}${text('Local only')}</button>` +
    `<button class="cv-home-nav-item" type="button" data-cmd="settings" data-prefs-open aria-haspopup="dialog" aria-expanded="false">${icon('settings', 16)}${text('Preferences')}</button><button class="cv-home-nav-item" type="button" data-cmd="about">${icon('info', 16)}${text('About')}<span class="cv-home-ver" translate="no">v${escapeHtml(VERSION)}</span></button></div>` +
    `</nav>` +
    `<div class="cv-home-resizer" role="separator" aria-orientation="vertical" tabindex="0" aria-valuemin="${NAV_MIN}" aria-valuemax="${NAV_MAX}" aria-valuenow="${NAV_DEFAULT}" data-en-title="Drag to resize, double-click to reset" title="${tx('Drag to resize, double-click to reset')}" aria-label="${tx('Resize the side panel')}"></div>` +
    `<button class="cv-home-nav-hide" type="button" data-en-title="Hide the side panel" title="${tx('Hide the side panel')}" aria-label="${tx('Hide the side panel')}">${icon('chevronLeft', 14)}</button>` +
    `<button class="cv-home-nav-show" type="button" data-en-title="Show the side panel" title="${tx('Show the side panel')}" aria-label="${tx('Show the side panel')}">${icon('chevronRight', 14)}</button>` +
    `<div class="cv-home-main">` +
    `<div class="cv-home-narrow"><button class="cv-home-nav-item cv-home-back" type="button" data-back hidden>${icon('chevronLeft', 16)}${text('Back')}</button>${nav}</div>` +
    `<div class="cv-home-page" data-page="start">` +
    `<div class="cv-home-head"><div><h1 class="cv-home-title"></h1>${text('What do you want to make?', 'cv-home-sub fc-home-ask', 'p')}</div>` +
    `<div class="cv-home-head-actions"><button class="cv-btn" type="button" data-cmd="new">${icon('newFile', 14)}${text('New project')}<kbd class="cv-key" data-keys="new" hidden></kbd></button>` +
    `<button class="cv-btn" type="button" data-cmd="open">${icon('folderOpen', 14)}${text('Open project...')}</button>` +
    `<button class="cv-btn" type="button" data-cmd="import">${icon('upload', 14)}${text('Import...')}</button></div></div>` +
    `<div class="fc-make-grid" role="list">${MAKE.map(makeCard).join('')}</div>` +
    `<section class="cv-home-section"><div class="cv-home-section-head">${text('Continue', 'cv-home-section-title', 'h2')}${text('Right-click a project for more', 'cv-home-card-meta')}<button class="cv-btn cv-btn-ghost" type="button" data-v="recent" ${en('See all')}>${tx('See all')}</button></div><div class="cv-home-slot fc-home-continue" data-slot="projects-start"></div></section>` +
    `<section class="cv-home-section fc-home-demos" hidden><div class="cv-home-section-head">${text('Demos', 'cv-home-section-title', 'h2')}${text('Ready-made projects that open without a key', 'cv-home-card-meta')}<button class="cv-btn cv-btn-ghost" type="button" data-v="demos" ${en('See all')}>${tx('See all')}</button></div><div class="cv-home-cards fc-demo-list" role="list"></div></section>` +
    `</div>` +
    (['recent', 'library', 'outputs'] as const)
      .map((p) => `<div class="cv-home-page" data-page="${p}" hidden>${pageHead(p)}${p === 'recent' ? recentProjectsBlock() : ''}<div class="cv-home-slot" data-slot="${p}"></div></div>`)
      .join('') +
    `<div class="cv-home-page" data-page="demos" hidden>${pageHead('demos')}${demosPage()}</div>` +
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
  const files: Record<(typeof PAGES)[number], HomeFiles> = {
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

  const openGroup = q(root, '.cv-home-open');
  const openList = q(root, '.cv-home-open-list');
  const paintOpen = (): void => {
    const list = entered
      ? Array.from(m.tabs.querySelectorAll<HTMLElement>('.cv-tab[data-key]')).map((n) => ({ id: n.dataset.key ?? '', name: n.querySelector('.cv-tab-name')?.textContent?.trim() ?? '' }))
      : [];
    setHidden(openGroup, !list.length);
    const fill = (node: HTMLElement, d: { name: string }): void => setText(q(node, '.cv-home-open-name'), d.name || t('Untitled project'));
    patchList(openList, list, {
      key: (d) => d.id,
      create: (d) => {
        const node = el(`<button class="cv-home-nav-item" type="button">${icon('newFile', 16)}<span class="cv-home-open-name"></span></button>`);
        node.dataset.openDoc = d.id;
        fill(node, d);
        return node;
      },
      update: fill,
    });
  };

  const demoSection = q(root, '.fc-home-demos');
  const demoList = q(root, '.fc-demo-list');
  const demoFull = q(root, '.fc-demo-full');
  const demoNone = q(root, '.fc-demo-none');
  const demoSearch = q<HTMLInputElement>(root, '.fc-home-search-input');
  let demos: Demo[] = [];
  let demoCat = 'all';
  const demoRows = { key: (d: Demo) => d.id, create: demoCard, update: (n: HTMLElement, d: Demo) => setText(q(n, '.cv-home-card-name'), d.title) };
  const paintDemos = (): void => {
    const words = demoSearch.value.trim().toLowerCase();
    const shown = demos.filter((d) => (demoCat === 'all' || d.studio === demoCat) && (!words || `${d.title} ${d.blurb ?? ''}`.toLowerCase().includes(words)));
    patchList(demoFull, shown, demoRows);
    setHidden(demoNone, shown.length > 0 || !demos.length);
    for (const c of Array.from(root.querySelectorAll<HTMLElement>('.fc-home-chip[data-cat]'))) {
      const id = c.dataset.cat ?? '';
      setClass(c, 'is-active', id === demoCat);
      setAttr(c, 'aria-pressed', id === demoCat ? 'true' : 'false');
      setText(q(c, '.fc-home-chip-count'), String(id === 'all' ? demos.length : demos.filter((d) => d.studio === id).length));
    }
  };
  demoSearch.addEventListener('input', paintDemos);
  const loadDemos = async (): Promise<void> => {
    const list = await listDemos();
    demos = list;
    patchList(demoList, list.slice(0, 4), demoRows);
    setHidden(demoSection, !list.length);
    count('demos')(list.length);
    paintDemos();
  };
  const loadStarter = async (): Promise<void> => {
    try {
      const page = await listStarter({ limit: 1 });
      setText(q(root, '.fc-home-starter-count'), String(page.total));
    } catch {
      return;
    }
  };

  const openDemo = async (id: string): Promise<void> => {
    if (await openDemo0(id)) hide();
  };

  const explore = (): void => {
    if (demos[0]) void openDemo(demos[0].id);
    else void commands.run('studio-scene').then(() => hide());
  };

  const projectMenu = new ContextMenu();
  const duplicate = async (p: ProjectSummary): Promise<void> => {
    try {
      const full = await getProject(p.id);
      const copy = await createProject({ kind: full.kind, name: t('{name} copy').replace('{name}', full.name), doc: full.doc });
      projectStore.upsert(copy);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('The project could not be duplicated.'), 'error', { key: 'project-dup-failed' });
    }
  };
  const remove = async (p: ProjectSummary): Promise<void> => {
    const ok = await confirmAction('Delete project', t('Delete "{name}"? The pictures and clips it used stay in your library.').replace('{name}', p.name), 'Delete', true);
    if (!ok) return;
    try {
      await deleteProject(p.id);
      projectStore.remove(p.id);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('The project could not be deleted.'), 'error', { key: 'project-delete-failed' });
    }
  };
  root.addEventListener('contextmenu', (e) => {
    const card = (e.target as Element).closest<HTMLElement>('.fc-rp-card');
    const p = card?.dataset.key ? projectStore.get(card.dataset.key) : undefined;
    if (!card || !p) return;
    e.preventDefault();
    projectMenu.open(e.clientX, e.clientY, [
      { id: 'open', label: t('Open'), icon: 'folderOpen', run: () => void showProject(p) },
      ...(bridge() ? [] : [{ id: 'reveal', label: p.filePath ? t(revealLabel()) : t('Save the project to a file first.'), disabled: !p.filePath, run: () => void revealFile(p.filePath) }]),
      { id: 'duplicate', label: t('Duplicate'), icon: 'copy', run: () => void duplicate(p) },
      '-',
      { id: 'delete', label: t('Delete'), icon: 'trash', danger: true, run: () => void remove(p) },
    ], card.querySelector<HTMLElement>('.fc-rp-open'));
  });

  const navSide = (): void => {
    const bar = q(root, '.cv-home-resizer');
    const hideBtn = q(root, '.cv-home-nav-hide');
    const showBtn = q(root, '.cv-home-nav-show');
    const save = (): void => {
      try {
        localStorage.setItem(NAV_W_KEY, root.style.getPropertyValue('--cv-home-nav-w'));
        localStorage.setItem(NAV_HIDDEN_KEY, root.classList.contains('is-nav-hidden') ? '1' : '0');
      } catch {
        return;
      }
    };
    const collapse = (on: boolean): void => {
      setClass(root, 'is-nav-hidden', on);
      save();
      (on ? showBtn : hideBtn).focus({ preventScroll: true });
    };
    let width = NAV_DEFAULT;
    const paintWidth = (w: number): void => {
      width = Math.round(Math.max(NAV_MIN, Math.min(NAV_MAX, w)));
      setStyleVar(root, '--cv-home-nav-w', `${width}px`);
      setAttr(bar, 'aria-valuenow', String(width));
    };
    try {
      const w = Number.parseFloat(localStorage.getItem(NAV_W_KEY) ?? '');
      if (Number.isFinite(w)) paintWidth(w);
      if (localStorage.getItem(NAV_HIDDEN_KEY) === '1') root.classList.add('is-nav-hidden');
    } catch {
      void 0;
    }
    hideBtn.addEventListener('click', () => collapse(true));
    showBtn.addEventListener('click', () => collapse(false));
    bar.addEventListener('dblclick', () => {
      paintWidth(NAV_DEFAULT);
      save();
    });
    bar.addEventListener('keydown', (e) => {
      const to = e.key === 'ArrowLeft' ? width - 10 : e.key === 'ArrowRight' ? width + 10 : e.key === 'Home' ? NAV_MIN : e.key === 'End' ? NAV_MAX : e.key === 'Enter' ? NAV_DEFAULT : null;
      if (to === null) return;
      e.preventDefault();
      e.stopPropagation();
      paintWidth(to);
      save();
    });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const start = q(root, '.cv-home-nav').getBoundingClientRect().width || NAV_DEFAULT;
      bar.classList.add('is-dragging');
      const mv = (ev: PointerEvent): void => {
        const raw = start + ev.clientX - x0;
        const shut = raw < NAV_COLLAPSE;
        if (root.classList.contains('is-nav-hidden') !== shut) setClass(root, 'is-nav-hidden', shut);
        if (!shut) paintWidth(raw);
      };
      const up = (): void => {
        bar.classList.remove('is-dragging');
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        save();
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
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
    paintOpen();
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
    const cat = target.closest<HTMLElement>('.fc-home-chip[data-cat]')?.dataset.cat;
    if (cat) {
      demoCat = cat;
      paintDemos();
      return;
    }
    const view = target.closest<HTMLElement>('[data-v]');
    if (view?.dataset.v) {
      go(view.dataset.v as HomePage);
      return;
    }
    const doc = target.closest<HTMLElement>('[data-open-doc]')?.dataset.openDoc;
    if (doc) {
      hide();
      m.tabs.querySelector<HTMLElement>(`.cv-tab[data-key="${CSS.escape(doc)}"]`)?.click();
      return;
    }
    const demo = target.closest<HTMLElement>('[data-demo]')?.dataset.demo;
    if (demo) {
      void openDemo(demo);
      return;
    }
    if (target.closest('[data-starter-open]')) return;
    const act = target.closest<HTMLElement>('[data-a]')?.dataset.a;
    if (act === 'agents') {
      hooks.openPreferences?.('agents');
      return;
    }
    if (act === 'local') {
      toast(t('Your projects, library and generated files stay in your formcraft folder on this computer. Only what you send to a generation service leaves it.'), 'info', { key: 'home-local' });
      return;
    }
    const id = target.closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
    if (!id) return;
    if (id.startsWith('studio-') || id.startsWith('tool-') || id.startsWith('page-')) hide();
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
    for (const p of PAGES) files[p].rerender();
    startProjects.rerender();
    recentProjects.rerender();
  });

  new MutationObserver(sync).observe(m.tabs, { childList: true, subtree: true });
  new MutationObserver(() => setHidden(drop, !!m.drop.hidden || !open)).observe(m.drop, { attributes: true, attributeFilter: ['hidden'] });

  mountToolMenu(m.brand);
  commands.register(MAKE.map((c) => ({ id: `make-${c.id}`, label: `${t('Make')}: ${t(c.label)}`, group: 'Make', description: c.line, run: () => { hide(); void commands.run(c.cmd); } })));
  mountWelcome({ explore });
  void loadDemos();
  void loadStarter();
  navSide();
  paintKeys();
  apply();
  activate();

  return { show, hide, sync };
}
