import { Dock } from './dock/dock';
import { bindDockTour, readDockTour, setDockTourSeen } from './dock-tour';
import { AGENTS_ID, formcraftDock, reserveDock, showAssistant, type OwnKind } from './dock-adapter';
import { onAndroid, startAndroid } from './ui/android';
import { startTyping } from './ui/typing';
import { startDesktopEntry } from './ui/desktop-entry';
import { zoomIn, zoomOut, zoomReset } from './ui/ui-scale';
import { commands, type Command } from './engine/commands';
import { Emitter } from './engine/emitter';
import { jobs } from './engine/jobs';
import { SURFACES, shortcuts, type Surface } from './engine/shortcuts';
import { studios, type Studio } from './engine/studios';
import { connectEvents, onWarning } from './io/events';
import { showAbout } from './ui/about';
import { anyDialogOpen } from './ui/dialogs';
import { enhanceAllSelects } from './ui/dropdown';
import { escapeHtml, mountOnce, q, revealApp, setClass, setHidden } from './ui/dom';
import { icon } from './ui/icons';
import { onLanguage, relabel, t } from './ui/i18n';
import { mountCheatsheet } from './ui/cheatsheet';
import { mountHome } from './ui/home';
import { importMediaFiles } from './ui/importer';
import { wireJobToasts } from './ui/job-toasts';
import { loadPrefs } from './ui/prefs';
import { mountPreferences } from './ui/prefs-dialog';
import { wireSounds } from './ui/sounds';
import { mountStatusBar } from './ui/status';
import { installTooltips } from './ui/tooltip';
import { applyTheme, isLightTheme, readChoice, setTheme } from './ui/themes';
import { mountTitleBar } from './ui/titlebar';
import { mountCreatePages } from './ui/create';
import { newProject, openDroppedProjects, openProject, openProjectPaths } from './ui/projects';
import { mountAngles } from './ui/tools/angles';
import { mountRemoveBackground } from './ui/tools/remove-background';
import { mountRemoveRegion } from './ui/tools/remove-region';
import { mountBackgroundChange } from './ui/tools/background-change';
import { mountFrameExtractor } from './ui/tools/frame-extractor';
import { mountStoryboard } from './ui/tools/storyboard';
import { mountMeshTools } from './ui/tools/mesh-tools';
import { mountLibraryStudio } from './ui/library/library-studio';
import { mountScene } from './ui/scene';
import { mountCanvas } from './ui/canvas';
import { boardReadyToClose, dropFilesInBoard, mountBoard } from './ui/board';
import { dropFilesInEdit, editReadyToClose } from './ui/edit/bridge';
import { mountEdit } from './ui/edit';
import { canvasReadyToClose } from './ui/canvas/base/bridge';
import { dropFilesInScene, sceneReadyToClose } from './ui/scene/bridge';
import { openUploadDialog } from './ui/upload/upload-dialog';
import { toast } from './ui/toasts';
import './ui/library/starter/starter-picker';
import { APP_NAME } from './version';

const STUDIO_KEY = 'formcraft.studio';

const STUDIO_LIST: Studio[] = [
  { id: 'create', label: 'Create', icon: 'create', kind: 'studio' },
  { id: 'image', label: 'Image', icon: 'image', kind: 'studio', parent: 'create' },
  { id: 'video', label: 'Video', icon: 'video', kind: 'studio', parent: 'create' },
  { id: 'audio', label: 'Audio', icon: 'audio', kind: 'studio', parent: 'create' },
  { id: 'object', label: '3D model', icon: 'cube', kind: 'studio', parent: 'create' },
  { id: 'world', label: 'World', icon: 'globe', kind: 'studio', parent: 'create' },
  { id: 'canvas', label: 'Canvas', icon: 'canvas', kind: 'studio' },
  { id: 'scene', label: 'Scene', icon: 'scene', kind: 'studio' },
  { id: 'board', label: 'Board', icon: 'board', kind: 'studio' },
  { id: 'edit', label: 'Edit', icon: 'edit', kind: 'studio' },
  { id: 'angles', label: 'Angles', icon: 'angles', kind: 'tool' },
  { id: 'remove-background', label: 'Remove background', icon: 'removeBackground', kind: 'tool' },
  { id: 'remove-region', label: 'Remove region', icon: 'removeRegion', kind: 'tool' },
  { id: 'frame-extractor', label: 'Frame extractor', icon: 'frames', kind: 'tool' },
  { id: 'background-change', label: 'Background change', icon: 'backgroundChange', kind: 'tool' },
  { id: 'storyboard', label: 'Storyboard', icon: 'storyboard', kind: 'tool' },
  { id: 'mesh-tools', label: 'Mesh tools', icon: 'meshTools', kind: 'tool' },
  { id: 'library', label: 'Library', icon: 'library', kind: 'library' },
];

export interface ShellHooks {
  newProject?: () => void | Promise<void>;
  openProject?: () => void | Promise<void>;
  openPreferences?: (section?: string) => void;
  showHome?: () => void;
  quit?: () => void | Promise<void>;
}

export const hooks: ShellHooks = {};

export interface ShellMounts {
  root: HTMLElement;
  titlebar: HTMLElement;
  menubar: HTMLElement;
  docTitle: HTMLElement;
  titleTools: HTMLElement;
  brand: HTMLElement;
  tabs: HTMLElement;
  studioSwitcher: HTMLElement;
  stage: HTMLElement;
  home: HTMLElement;
  status: HTMLElement;
  drop: HTMLElement;
  hosts: ReadonlyMap<string, HTMLElement>;
  pages: ReadonlyMap<string, HTMLElement>;
  slots: ReadonlyMap<string, HTMLElement>;
}

let shell: ShellMounts | null = null;
const dropped = new Emitter<{ files: [files: File[], x: number, y: number] }>();
const MODEL_FILE = /\.(glb|gltf|fbx|obj|stl|usdz|dae)$/i;

export function mounts(): ShellMounts {
  if (!shell) throw new Error('the shell is not built yet; call startApp first');
  return shell;
}

export const onFilesDropped = (fn: (files: File[], x: number, y: number) => void): (() => void) => dropped.on('files', fn);

function importDropped(files: File[]): void {
  const models = files.filter((f) => MODEL_FILE.test(f.name));
  const rest = files.filter((f) => !MODEL_FILE.test(f.name));
  if (models.length) void openUploadDialog({ files: models });
  if (rest.length) void importMediaFiles(rest);
}

function placeholderHtml(s: Studio): string {
  const label = escapeHtml(s.label);
  return (
    `<div class="fc-placeholder" data-slot="${escapeHtml(s.id)}"><span class="fc-ph-icon">${icon(s.icon, 28)}</span>` +
    `<h2 class="fc-ph-title" data-en="${label}">${escapeHtml(t(s.label))}</h2>` +
    `<p class="fc-ph-note" data-en="Arrives in a later phase.">${escapeHtml(t('Arrives in a later phase.'))}</p></div>`
  );
}

function hostHtml(s: Studio): string {
  const pages = studios.pages(s.id);
  const inner = pages.length
    ? pages.map((p) => `<div class="fc-page" data-page="${escapeHtml(p.id)}" hidden>${placeholderHtml(p)}</div>`).join('')
    : placeholderHtml(s);
  return `<section class="fc-host" data-host="${escapeHtml(s.id)}" aria-label="${escapeHtml(s.label)}" hidden>${inner}</section>`;
}

function switcherHtml(): string {
  return studios
    .roots()
    .filter((s) => s.kind === 'studio')
    .map((s) => {
      const label = escapeHtml(s.label);
      return (
        `<button class="fc-sw" type="button" data-studio="${escapeHtml(s.id)}" data-en-title="${label}" title="${escapeHtml(t(s.label))}">` +
        `${icon(s.icon, 16)}<span class="fc-sw-label" data-en="${label}">${escapeHtml(t(s.label))}</span></button>`
      );
    })
    .join('');
}

function shellHtml(): string {
  const hosts = studios.roots().map(hostHtml).join('');
  return (
    `<div class="cv-app" data-mount="app">` +
    `<header class="cv-titlebar" data-tauri-drag-region>` +
    `<nav class="cv-menubar" aria-label="Main menu" data-mount="menubar"></nav>` +
    `<div class="cv-tb-doc" data-tauri-drag-region data-mount="doc-title"></div>` +
    `<div class="cv-tb-app" data-tauri-drag-region>${APP_NAME} 2026</div>` +
    `<div class="cv-title-tools" data-tauri-drag-region data-mount="title-tools"></div>` +
    `</header>` +
    `<div class="cv-main">` +
    `<div class="cv-doc-tabs">` +
    `<div class="cv-brand" role="button" tabindex="0" data-en-title="Home" title="${escapeHtml(t('Home'))}" aria-label="${escapeHtml(t('Home'))}"><img class="cv-brand-mark" src="${import.meta.env.BASE_URL}brand-32.png" srcset="${import.meta.env.BASE_URL}brand-32.png 1x, ${import.meta.env.BASE_URL}brand-64.png 2x" width="20" height="20" alt="" decoding="async" draggable="false"></div>` +
    `<div class="cv-tabs"><div class="cv-tab-strip" role="tablist" data-mount="tabs"></div></div>` +
    `<nav class="fc-switcher" aria-label="Studios" data-mount="studio-switcher">${switcherHtml()}</nav>` +
    `</div>` +
    `<main class="cv-stage" data-mount="stage">${hosts}` +
    `<div class="cv-drop" hidden><span data-en="Drop files to add them to the library">${escapeHtml(t('Drop files to add them to the library'))}</span></div>` +
    `</main>` +
    `</div>` +
    `<footer class="cv-status" data-mount="status"></footer>` +
    `<div class="cv-home-mount" data-mount="home"></div>` +
    `</div>`
  );
}

function collect(root: HTMLElement): ShellMounts {
  const map = (sel: string, attr: string): Map<string, HTMLElement> => {
    const out = new Map<string, HTMLElement>();
    for (const n of Array.from(root.querySelectorAll<HTMLElement>(sel))) out.set(n.getAttribute(attr) ?? '', n);
    return out;
  };
  return {
    root,
    titlebar: q(root, '.cv-titlebar'),
    menubar: q(root, '[data-mount="menubar"]'),
    docTitle: q(root, '[data-mount="doc-title"]'),
    titleTools: q(root, '[data-mount="title-tools"]'),
    brand: q(root, '.cv-brand'),
    tabs: q(root, '[data-mount="tabs"]'),
    studioSwitcher: q(root, '[data-mount="studio-switcher"]'),
    stage: q(root, '[data-mount="stage"]'),
    home: q(root, '[data-mount="home"]'),
    status: q(root, '[data-mount="status"]'),
    drop: q(root, '.cv-drop'),
    hosts: map('.fc-host', 'data-host'),
    pages: map('.fc-page', 'data-page'),
    slots: map('.fc-placeholder', 'data-slot'),
  };
}

function syncHosts(m: ShellMounts): void {
  const root = studios.activeRoot;
  const active = studios.active;
  for (const [id, host] of m.hosts) setHidden(host, id !== root);
  for (const [id, page] of m.pages) setHidden(page, id !== active);
  for (const b of Array.from(m.studioSwitcher.querySelectorAll<HTMLElement>('.fc-sw'))) {
    const on = b.dataset.studio === root;
    setClass(b, 'is-active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}

function readSaved(): { active: string; pages: Record<string, string> } {
  try {
    const raw = JSON.parse(localStorage.getItem(STUDIO_KEY) ?? 'null') as { active?: unknown; pages?: unknown } | null;
    const pages: Record<string, string> = {};
    if (raw && typeof raw.pages === 'object' && raw.pages) {
      for (const [k, v] of Object.entries(raw.pages as Record<string, unknown>)) if (typeof v === 'string') pages[k] = v;
    }
    return { active: typeof raw?.active === 'string' ? raw.active : 'create', pages };
  } catch {
    return { active: 'create', pages: {} };
  }
}

function saveActive(): void {
  try {
    const pages: Record<string, string> = {};
    for (const s of studios.roots()) if (studios.pages(s.id).length) pages[s.id] = studios.pageOf(s.id);
    localStorage.setItem(STUDIO_KEY, JSON.stringify({ active: studios.active, pages }));
  } catch {
    return;
  }
}

function soon(name: string): void {
  toast(t('{name} arrives in a later phase.').replace('{name}', t(name)), 'info', { key: `soon:${name}` });
}

async function quitApp(): Promise<void> {
  if (hooks.quit) {
    await hooks.quit();
    return;
  }
  if ('__TAURI_INTERNALS__' in window) {
    const win = await import('@tauri-apps/api/window');
    await win.getCurrentWindow().close();
    return;
  }
  toast(t('Quit works in the desktop app.'), 'info', { key: 'quit-web' });
}

function registerCommands(): void {
  const list: Command[] = [
    { id: 'new', label: 'New Project...', group: 'File', keys: ['Mod+KeyN'], run: () => (hooks.newProject ? hooks.newProject() : soon('Projects')) },
    { id: 'open', label: 'Open Project...', group: 'File', keys: ['Mod+KeyO'], run: () => (hooks.openProject ? hooks.openProject() : soon('Projects')) },
    { id: 'quit', label: 'Quit formcraft', group: 'File', keys: ['Mod+KeyQ'], run: quitApp },
    { id: 'home', label: 'Home', group: 'Go', run: () => (hooks.showHome ? hooks.showHome() : soon('Home')) },
    { id: 'settings', label: 'Preferences...', group: 'App', keys: ['Mod+Comma'], run: () => (hooks.openPreferences ? hooks.openPreferences() : soon('Preferences')) },
    { id: 'about', label: 'About formcraft', group: 'Help', run: showAbout },
    { id: 'zoom-in', label: 'Zoom In', group: 'View', run: () => void zoomIn() },
    { id: 'zoom-out', label: 'Zoom Out', group: 'View', run: () => void zoomOut() },
    { id: 'zoom-reset', label: 'Actual Size', group: 'View', run: () => void zoomReset() },
    { id: 'theme-toggle', label: 'Toggle Light and Dark', group: 'View', run: () => setTheme(isLightTheme(readChoice().theme) ? loadPrefs().themeDark : 'light') },
    { id: 'shortcuts', label: 'Keyboard Shortcuts...', group: 'Help', run: () => (hooks.openPreferences ? hooks.openPreferences('keyboard') : soon('Preferences')) },
  ];
  const digit = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];
  studios.roots().filter((s) => s.kind === 'studio').forEach((s, i) => {
    list.push({ id: `studio-${s.id}`, label: s.label, group: 'Studios', keys: digit[i] ? [`Mod+${digit[i]}`] : undefined, checked: () => studios.activeRoot === s.id, run: () => void studios.activate(s.id) });
    for (const p of studios.pages(s.id)) {
      list.push({ id: `page-${p.id}`, label: p.label, group: 'Create', checked: () => studios.active === p.id, run: () => void studios.activate(p.id) });
    }
  });
  for (const s of studios.all().filter((x) => x.kind === 'tool')) {
    list.push({ id: `tool-${s.id}`, label: s.label, group: 'Tools', checked: () => studios.active === s.id, run: () => void studios.activate(s.id) });
  }
  list.push({ id: 'library', label: 'Library', group: 'Studios', keys: ['Mod+Digit6'], checked: () => studios.active === 'library', run: () => void studios.activate('library') });
  commands.register(list);
  shortcuts.adopt(commands.all());
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(target.type);
  return false;
}

function wireKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || anyDialogOpen()) return;
    if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && !e.ctrlKey && !e.metaKey && !e.altKey && e.target instanceof Element && e.target.closest('button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]')) return;
    const root = studios.activeRoot as Surface;
    const surface: Surface = SURFACES.includes(root) ? root : 'global';
    const action = shortcuts.resolve(e, surface, {
      typing: isTyping(e.target),
      enabled: (id) => {
        const c = commands.get(id);
        return !!c && commands.enabled(c);
      },
    });
    if (!action) return;
    e.preventDefault();
    void commands.run(action);
  });
}

function wireDrop(drop: HTMLElement): void {
  let depth = 0;
  const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    setHidden(drop, false);
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setHidden(drop, true);
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    setHidden(drop, true);
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.size > 0 || f.type !== '');
    if (files.length) dropped.emit('files', files, e.clientX, e.clientY);
  });
}

function mountTool(m: ShellMounts, id: string, mount: (host: HTMLElement) => void): void {
  const host = m.hosts.get(id);
  if (host) mount(host);
}

function openPaths(paths: readonly string[]): void {
  if (!paths.length) return;
  void openProjectPaths(paths);
}

async function listenOpenPaths(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) return;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<string[]>('open-paths', (e) => openPaths(Array.isArray(e.payload) ? e.payload : []));
  } catch {
    return;
  }
}

async function guardClose(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) return;
  try {
    const win = await import('@tauri-apps/api/window');
    await win.getCurrentWindow().onCloseRequested(async (e) => {
      let ready = true;
      try {
        ready = (await sceneReadyToClose()) && (await canvasReadyToClose()) && (await boardReadyToClose()) && (await editReadyToClose());
        if (ready) await (await import('./ui/projects/autosave')).clearAutosaves();
      } catch {
        ready = true;
      }
      if (!ready) e.preventDefault();
    });
  } catch {
    return;
  }
}

function fontsReady(): Promise<unknown> {
  if (!document.fonts) return Promise.resolve();
  const faces = Promise.all(['400 13px Inter', '500 13px Inter', '600 13px Inter', '400 12px "JetBrains Mono"'].map((f) => document.fonts.load(f))).catch(() => undefined);
  return Promise.race([faces, new Promise((resolve) => window.setTimeout(resolve, 2500))]);
}

export function startApp(): void {
  if (shell) return;
  applyTheme();
  const host = document.getElementById('app');
  if (!host) throw new Error('missing #app');
  studios.register(STUDIO_LIST);
  reserveDock(false);
  mountOnce(host, shellHtml());
  const m = collect(q(host, '.cv-app'));
  shell = m;

  registerCommands();
  commands.on('error', (_id, err) => toast(err instanceof Error ? err.message : String(err), 'error'));

  studios.on('active', () => {
    syncHosts(m);
    commands.refresh();
    saveActive();
  });
  const saved = readSaved();
  const kept = loadPrefs();
  if (kept.rememberStudio) {
    for (const [parent, page] of Object.entries(saved.pages)) if (studios.get(page)?.parent === parent) studios.activate(page);
  }
  const last = studios.get(saved.active);
  const start = !kept.reopenLastStudio || !last ? 'create' : kept.rememberStudio ? last.id : last.parent ?? last.id;
  if (!studios.activate(start)) studios.activate('create');

  mountTitleBar(m);
  mountStatusBar(m);
  installTooltips();
  enhanceAllSelects();
  const home = mountHome(m);
  const prefs = mountPreferences();
  hooks.showHome = () => home.show();
  hooks.openPreferences = (section) => prefs.show(section);
  const homeOpen = (): boolean => { const h = m.home.querySelector<HTMLElement>('.cv-home'); return !!h && !h.hidden; };
  const dock: Dock<OwnKind> = new Dock(formcraftDock({
    context: () => `formcraft window: studio ${studios.active}`,
    openSettings: () => prefs.show('agents'),
    openProviders: () => prefs.show('providers'),
    layerOpen: () => anyDialogOpen(),
    firstRun: () => !homeOpen() && !anyDialogOpen(),
  }));
  dock.onChange = () => commands.refresh();
  dock.onTab = () => commands.refresh();
  dock.mount(m.root, m.status);
  void readDockTour();
  bindDockTour((before) => {
    if (!dock.isOpen()) {
      setDockTourSeen(false);
      return false;
    }
    before();
    setDockTourSeen(true);
    void dock.guide();
    return true;
  });
  const desktopOnly = (): boolean => !onAndroid();
  const PANELS_KEY = 'formcraft.panels';
  const panelsShown = (): boolean => document.documentElement.getAttribute('data-fc-panels') !== 'hidden';
  const showPanels = (on: boolean): void => {
    if (on) document.documentElement.removeAttribute('data-fc-panels');
    else document.documentElement.setAttribute('data-fc-panels', 'hidden');
    commands.refresh();
    try { localStorage.setItem(PANELS_KEY, on ? 'shown' : 'hidden'); } catch { return; }
  };
  const savedPanels = ((): string | null => { try { return localStorage.getItem(PANELS_KEY); } catch { return null; } })();
  if (savedPanels === 'hidden') document.documentElement.setAttribute('data-fc-panels', 'hidden');
  commands.register([
    { id: AGENTS_ID, label: 'Show Agents', group: 'View', keys: ['Mod+Backquote'], checked: () => dock.isOpen(), run: () => dock.toggle() },
    { id: 'view-terminal', label: 'Show Terminal', group: 'View', enabled: desktopOnly, checked: () => dock.isShowing('shell'), run: () => void dock.toggleKind('shell') },
    { id: 'view-panels', label: 'Show Panels', group: 'View', keys: ['Mod+Backslash'], enabled: () => studios.activeRoot === 'scene', checked: () => panelsShown(), run: () => showPanels(!panelsShown()) },
    { id: 'new-terminal', label: 'New Terminal', group: 'View', enabled: desktopOnly, run: () => void dock.newTerminal() },
    { id: 'claude-code', label: 'Claude Code', group: 'View', keys: ['Shift+Mod+Backquote'], enabled: desktopOnly, run: () => void dock.show('claude') },
    { id: 'view-assistant', label: 'Assistant', group: 'View', run: () => showAssistant(dock) },
    { id: 'install-claude', label: 'Install Claude Code', group: 'View', enabled: desktopOnly, run: () => void dock.install('claude') },
    { id: 'install-codex', label: 'Install Codex', group: 'View', enabled: desktopOnly, run: () => void dock.install('codex') },
    { id: 'install-cursor', label: 'Install Cursor', group: 'View', enabled: desktopOnly, run: () => void dock.install('cursor') },
    { id: 'install-antigravity', label: 'Install Antigravity', group: 'View', enabled: desktopOnly, run: () => void dock.install('antigravity') },
    { id: 'install-grok', label: 'Install Grok Build', group: 'View', enabled: desktopOnly, run: () => void dock.install('grok') },
    { id: 'install-opencode', label: 'Install OpenCode', group: 'View', enabled: desktopOnly, run: () => void dock.install('opencode') },
    { id: 'install-ollama', label: 'Install Ollama', group: 'View', enabled: desktopOnly, run: () => void dock.install('ollama') },
  ]);
  mountCreatePages(m);
  mountTool(m, 'angles', mountAngles);
  mountTool(m, 'remove-background', mountRemoveBackground);
  mountTool(m, 'remove-region', mountRemoveRegion);
  mountTool(m, 'background-change', mountBackgroundChange);
  mountTool(m, 'frame-extractor', mountFrameExtractor);
  mountTool(m, 'storyboard', mountStoryboard);
  mountTool(m, 'mesh-tools', mountMeshTools);
  mountTool(m, 'library', mountLibraryStudio);
  mountTool(m, 'scene', mountScene);
  mountTool(m, 'canvas', mountCanvas);
  mountTool(m, 'board', mountBoard);
  mountTool(m, 'edit', mountEdit);
  hooks.newProject = newProject;
  hooks.openProject = openProject;
  onFilesDropped((files, x, y) => {
    const rest = openDroppedProjects(files);
    if (!rest.length) return;
    if (studios.activeRoot === 'scene') void dropFilesInScene(rest, x, y);
    else if (studios.activeRoot === 'board') void dropFilesInBoard(rest, x, y);
    else if (studios.activeRoot === 'edit') void dropFilesInEdit(rest, x, y);
    else importDropped(rest);
  });
  mountCheatsheet();
  wireSounds();
  wireJobToasts();
  shortcuts.adopt(commands.all());
  for (const c of commands.all()) {
    if (!c.keys?.length && !shortcuts.has(c.id)) shortcuts.define({ action: c.id, keys: [], group: c.group });
  }

  m.brand.addEventListener('click', () => void commands.run('tool-menu'));
  m.brand.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    void commands.run('tool-menu');
  });
  m.studioSwitcher.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.fc-sw');
    if (b?.dataset.studio) studios.activate(b.dataset.studio);
  });
  shortcuts.on('change', () => commands.refresh());
  onLanguage(() => {
    relabel(m.root);
    commands.refresh();
  });

  wireKeyboard();
  wireDrop(m.drop);

  connectEvents();
  jobs.start();
  onWarning((w) => toast(w.message, 'warning', { key: `engine-warning:${w.message}` }));

  startAndroid(openPaths);
  startTyping();
  void guardClose();
  void Promise.all([fontsReady(), listenOpenPaths()])
    .then(revealApp)
    .then(() => { startDesktopEntry(); return import('./automation'); })
    .then((m) => m.startAutomation())
    .catch((err: unknown) => console.error('[agents] start', err));
}
