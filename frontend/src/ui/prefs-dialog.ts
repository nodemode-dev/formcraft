import '../styles/prefs.css';
import { commands } from '../engine/commands';
import { showDockTourAgain } from '../dock-tour';
import { promptStore } from '../engine/prompt-store';
import { shortcuts } from '../engine/shortcuts';
import { ApiError, getSettings, putSettings, type Strategy } from '../io/api';
import { bridge } from './android';
import { checkRow, colorRow, numberRow, selectRow, sliderRow } from './controls';
import { Dialog, confirmAction } from './dialogs';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText } from './dom';
import { toast } from './toasts';
import { toursButton } from './help/tour';
import { ICONS, icon } from './icons';
import { LANGUAGES, language, onLanguage, setLanguage, t } from './i18n';
import { KeybindsPanel } from './keybinds-panel';
import { buildUpdates } from './prefs-updates';
import { desktopEntryRow } from './desktop-entry';
import { UI_SCALE_EVENT, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS, readScale, setScale, syncScale } from './ui-scale';
import { buildRenderingPrefs } from './rendering';
import { AgentsPanel } from './prefs-agents';
import { ProvidersPanel } from './prefs-providers';
import { correctivesRow } from './scene/figure/correctives';
import { buildBodyPacks } from './scene/figure/pack-row';
import { ConnectionsPanel } from './panels/connections';
import { FilesOutputPanel } from './panels/files-output';
import { LibraryFilesPanel } from './panels/library-files';
import {
  COSTLY_RANGE,
  HOLD_RANGE,
  PREVIEW_QUALITIES,
  RAIL_KEY,
  clearStoredPreferences,
  homeAutoShow,
  loadPrefs,
  onPrefs,
  setHomeAutoShow,
  startPrefs,
  updatePrefs,
  type PreviewQuality,
  type Prefs,
} from './prefs';
import { SOUND_EVENTS, sounds, type SoundEvent } from './sounds';
import { THEMES, menuThemes, onThemeChange, readChoice, setAccent, setIntensity, setTheme, themeSwatchesHtml } from './themes';

const STRATEGY_CHOICES: ReadonlyArray<readonly [string, string]> = [
  ['upgrade', 'Use the next higher value'],
  ['downgrade', 'Use the next lower value'],
  ['strict', 'Stop and tell me'],
];
const PICKER_STYLES: ReadonlyArray<readonly [string, string]> = [
  ['grouped', 'By family'],
  ['flat', 'Flat'],
];
const PICKER_STYLE_KEY = 'formcraft.pickerStyle';

function readPickerStyle(): string {
  try {
    return localStorage.getItem(PICKER_STYLE_KEY) === 'flat' ? 'flat' : 'grouped';
  } catch {
    return 'grouped';
  }
}

function writePickerStyle(style: string): void {
  try {
    localStorage.setItem(PICKER_STYLE_KEY, style === 'flat' ? 'flat' : 'grouped');
  } catch {
    return;
  }
}

const svg = (inner: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

Object.assign(ICONS, {
  pfInterface: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15M3.5 9.5h6"/>'),
  pfPerformance: svg('<path d="M4.2 17.5a8.3 8.3 0 1 1 15.6 0"/><path d="M12 13.2l3.6-3.8"/><path d="M12 13.2h.01" stroke-width="2.4"/>'),
  pfFold: svg('<path d="M13 6l-6 6 6 6M19 6l-6 6 6 6"/>'),
});

export interface PrefSection {
  id: string;
  label: string;
  icon: string;
}

export const PREF_SECTIONS: readonly PrefSection[] = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'interface', label: 'Interface', icon: 'pfInterface' },
  { id: 'workspace', label: 'Workspace', icon: 'viewGrid' },
  { id: 'generation', label: 'Generation', icon: 'create' },
  { id: 'connections', label: 'Connections', icon: 'plug' },
  { id: 'output', label: 'Files and Output', icon: 'download' },
  { id: 'library', label: 'Library and Files', icon: 'folder' },
  { id: 'rendering', label: 'Rendering', icon: 'video' },
  { id: 'performance', label: 'Performance', icon: 'pfPerformance' },
  { id: 'keyboard', label: 'Keyboard', icon: 'keyboard' },
  { id: 'sounds', label: 'Alerts and Sounds', icon: 'bell' },
  { id: 'agents', label: 'Agents', icon: 'agent' },
  { id: 'providers', label: 'Providers', icon: 'plug' },
  { id: 'updates', label: 'Updates', icon: 'refresh' },
];

const ALIASES: Record<string, string> = {
  files: 'Files and Output',
  downloads: 'Files and Output',
  output: 'Files and Output',
  keys: 'Connections',
  shortcuts: 'Keyboard',
  keybinds: 'Keyboard',
  alerts: 'Alerts and Sounds',
  appearance: 'Interface',
  theme: 'Interface',
};

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function resolveSection(input?: string): string | null {
  if (!input) return null;
  const key = norm(input);
  for (const s of PREF_SECTIONS) if (s.id === key || norm(s.label) === key) return s.label;
  return ALIASES[key] ?? null;
}

const iconOf = (name: string): string => PREF_SECTIONS.find((s) => s.label === name)?.icon ?? 'settings';

function grp(label: string, ...content: HTMLElement[]): HTMLElement {
  const g = el('<section class="cv-prefs-group"><h3 class="cv-prefs-label"></h3></section>');
  const h = q(g, '.cv-prefs-label');
  h.dataset.en = label;
  setText(h, t(label));
  g.append(...content);
  return g;
}

function nt(english: string): HTMLElement {
  const p = el('<p class="cv-note"></p>');
  p.dataset.en = english;
  setText(p, t(english));
  return p;
}

function cols(...content: HTMLElement[]): HTMLElement {
  const c = el('<div class="cv-prefs-cols"></div>');
  c.append(...content);
  return c;
}

function themeOptions(light: boolean): Array<readonly [string, string]> {
  return menuThemes()
    .filter(([, th]) => !!th.light === light)
    .map(([id, th]) => [id, th.label] as const);
}

function soundRow(label: string, onToggle: (on: boolean) => void, onPreview: () => void): { el: HTMLElement; box: HTMLInputElement } {
  const root = el(
    `<div class="cv-field fc-sound-row"><span></span><div class="fc-sound-ctl">` +
      `<button class="cv-btn cv-btn-ghost" type="button">${icon('play', 14)}<span class="fc-lbl"></span></button>` +
      `<span class="cv-toggle"><input type="checkbox"><span class="cv-toggle-track"><span class="cv-toggle-knob"></span></span></span></div></div>`,
  );
  const name = q(root, ':scope > span');
  name.dataset.en = label;
  setText(name, t(label));
  const preview = q<HTMLButtonElement>(root, 'button');
  const text = q(preview, '.fc-lbl');
  text.dataset.en = 'Preview';
  setText(text, t('Preview'));
  preview.addEventListener('click', onPreview);
  const box = q<HTMLInputElement>(root, 'input');
  box.setAttribute('aria-label', t(label));
  box.addEventListener('change', () => onToggle(box.checked));
  return { el: root, box };
}

function pressOpeners(on: boolean): void {
  for (const b of Array.from(document.querySelectorAll('[data-prefs-open]'))) setAttr(b, 'aria-expanded', String(on));
}

class PreferencesDialog extends Dialog {
  private prefs: Prefs = loadPrefs();
  private own = false;
  private current = '';
  private wireRaf = 0;
  private spyRaf = 0;
  private spyMuted = 0;
  private wireD = '';
  private portY = Number.NaN;
  private readonly nav = el('<div class="cv-prefs-nav" role="tablist" aria-orientation="vertical"></div>');
  private readonly pages = el('<div class="cv-prefs-pages"></div>');
  private readonly sections = new Map<string, HTMLElement>();
  private readonly shell: { rail: HTMLElement; port: HTMLElement; shade: SVGPathElement; line: SVGPathElement };

  private readonly homeRow = checkRow('Show Home at launch', (v) => setHomeAutoShow(v));
  private readonly reopenRow = checkRow('Reopen the studio I was last in', (v) => this.change({ reopenLastStudio: v }));
  private readonly enterRow = checkRow('Press Enter to generate', (v) => this.change({ enterToGenerate: v }));

  private readonly swatches = el('<div class="cv-prefs-themes" role="group"></div>');
  private readonly tourNote = el('<p class="cv-note cv-theme-name" role="status"></p>');
  private readonly themeName = el('<p class="cv-note cv-theme-name" role="status"></p>');
  private readonly accentRow = colorRow('Accent', (hex) => setAccent(hex));
  private readonly intensityRow = sliderRow('Accent intensity (%)', 0, 150, 5, (v) => setIntensity(v / 100), { def: 100 });
  private readonly matchRow = checkRow('Match system appearance', (v) => this.change({ matchSystem: v }));
  private readonly lightRow = selectRow('Light theme', themeOptions(true), (v) => this.change({ themeLight: v }));
  private readonly darkRow = selectRow('Dark theme', themeOptions(false), (v) => this.change({ themeDark: v }));
  private readonly languageRow = selectRow('Language', LANGUAGES.map(([code, name]) => [code, name] as const), (v) => void setLanguage(v));
  private readonly sizeRow = selectRow('Interface size', [...UI_SCALE_PRESETS.map((s) => [String(s), `${Math.round(s * 100)}%`] as const), ['custom', 'Custom']], (v) => {
    if (v === 'custom') this.sizeCustom.input.focus();
    else void setScale(Number(v));
  });
  private readonly sizeCustom = numberRow('Custom size (%)', UI_SCALE_MIN * 100, UI_SCALE_MAX * 100, 5, () => undefined);
  private readonly motionRow = checkRow('Reduce motion', (v) => this.change({ reduceMotion: v }));
  private readonly titleBarRow = checkRow("Use the desktop's titlebar", () => void commands.run('desktop-title-bar').then(() => this.syncTitleBar()));
  private readonly titleBarGroup = grp('Window', this.titleBarRow.el,
    nt("Off, formcraft draws one titlebar with its menus, the window buttons and resize edges, the same on every Linux desktop. On, the desktop draws the titlebar and formcraft's menus sit in a row under it. The change applies the next time formcraft starts."));

  private readonly rememberRow = checkRow("Remember each studio's page and layout", (v) => this.change({ rememberStudio: v }));
  private readonly tabsRow = checkRow('Open documents as tabs', (v) => this.change({ openAsTabs: v }));

  private readonly countRow = sliderRow('Images per run', 1, 4, 1, (v) => this.change({ defaultImageCount: Math.round(v) }), { def: 1 });
  private readonly costRow = checkRow('Confirm before costly runs', (v) => {
    this.change({ confirmCostly: v });
    this.costLineRow.input.disabled = !v;
  });
  private readonly costLineRow = numberRow('Confirm before runs over ($)', COSTLY_RANGE.min, COSTLY_RANGE.max, 0.05, (v) => this.change({ costlyUsd: v }));
  private readonly strategyRow = selectRow('When a model does not offer your choice', STRATEGY_CHOICES, (v) => void this.saveStrategy(v as Strategy));
  private readonly strategyNote = el('<p class="cv-note" role="status" hidden></p>');
  private readonly styleRow = selectRow('Model picker layout', PICKER_STYLES, (v) => writePickerStyle(v));
  private strategy: Strategy = 'upgrade';
  private strategySeq = 0;

  private readonly connections = new ConnectionsPanel();
  private readonly library = new LibraryFilesPanel();
  private readonly filesOutput = new FilesOutputPanel();

  private readonly gpuRow = checkRow('Prefer WebGPU when available', (v) => this.change({ preferWebGpu: v }));
  private readonly gpuNote = el('<p class="cv-note fc-gpu-note" role="status"></p>');
  private readonly qualityRow = selectRow('Preview quality', PREVIEW_QUALITIES, (v) => this.change({ previewQuality: v as PreviewQuality }));

  private readonly keybinds = new KeybindsPanel();
  private readonly holdRow = sliderRow('Cheatsheet hold time (s)', HOLD_RANGE.min, HOLD_RANGE.max, 1, (v) => this.change({ cheatsheetHoldSec: Math.round(v) }), { def: HOLD_RANGE.def });

  private readonly soundsOn = checkRow('Play sounds for events', (v) => sounds.set({ enabled: v }));
  private readonly volumeRow = sliderRow('Volume (%)', 0, 100, 5, (v) => sounds.set({ volume: v / 100 }));
  private readonly eventRows = new Map<SoundEvent, { el: HTMLElement; box: HTMLInputElement }>();

  constructor() {
    super('Preferences', 840);
    this.frame.classList.add('cv-prefs-dlg');
    q(this.scrim, '.cv-dialog-head').prepend(el(`<span class="cv-prefs-headicon">${icon('settings', 16)}</span>`));

    this.buildSwatches();
    const custom = this.sizeCustom.input;
    custom.addEventListener('change', () => { if (Number.isFinite(custom.valueAsNumber)) void setScale(custom.valueAsNumber / 100); });
    const paintSize = (scale: number): void => {
      this.sizeRow.set((UI_SCALE_PRESETS as readonly number[]).includes(scale) ? String(scale) : 'custom');
      if (document.activeElement !== custom) this.sizeCustom.set(Math.round(scale * 100));
    };
    paintSize(readScale());
    document.addEventListener(UI_SCALE_EVENT, (e) => paintSize((e as CustomEvent<{ scale: number }>).detail.scale));
    void syncScale().then(paintSize);
    this.stripLanguageNames();
    for (const { id, label } of SOUND_EVENTS) {
      this.eventRows.set(
        id,
        soundRow(
          label,
          (on) => sounds.set({ perEvent: { ...sounds.settings().perEvent, [id]: on } }),
          () => sounds.preview(id),
        ),
      );
    }

    const reset = el<HTMLButtonElement>('<button class="cv-btn cv-btn-danger" type="button"></button>');
    reset.dataset.en = 'Reset All Preferences...';
    setText(reset, t('Reset All Preferences...'));
    reset.addEventListener('click', () => void this.resetAll());

    this.add('General',
      grp('Startup', this.homeRow.el, this.reopenRow.el,
        nt('The Home screen shows when formcraft starts. The brand mark at the top left opens it at any time. With the second choice on, formcraft opens in the studio you last used.'),
        desktopEntryRow()),
      grp('Behavior', this.enterRow.el,
        nt('With this on, Enter starts a run and Shift and Enter adds a new line. With it off, Enter adds a new line and the Generate button starts the run. Touch screens always add a new line.')),
      grp('Studio Tours', toursButton(),
        nt('Each studio shows a short guided tour the first time it opens. This shows them again. Help, Tour This Studio runs one at any time.')),
      grp('Reset', reset,
        nt('Puts every preference, the theme, the shortcuts and the sound settings back to how formcraft comes, then reloads the window. Your library and projects are kept.')));

    this.add('Interface',
      grp('Theme', this.swatches, this.themeName,
        nt('Theme and accent are shared with the other form apps on this device.'),
        this.accentRow.el, this.intensityRow.el,
        nt('Intensity sets how strongly the accent tints what it marks. 100% is the design as drawn.'),
        this.matchRow.el, cols(this.lightRow.el, this.darkRow.el),
        nt('Match system appearance switches between the light and dark theme chosen here when the appearance of the computer changes. A theme picked by hand stays until the next change of this choice or of the appearance.')),
      grp('Language and Size', this.languageRow.el,
        nt('English is the only language for now. More arrive as translations are added.'),
        cols(this.sizeRow.el, this.sizeCustom.el),
        nt('Interface size zooms the whole window and is kept on this device. View, Zoom In, Zoom Out and Actual Size change it too.')),
      grp('Motion', this.motionRow.el,
        nt('Turns off animated transitions. formcraft also follows the reduce-motion choice of your system.')),
      this.titleBarGroup);

    this.add('Workspace',
      grp('Studios', this.rememberRow.el,
        nt('Keeps the page you last used in each studio, such as Image or Video inside Create, for the next time formcraft starts.')),
      grp('Documents',
        nt('Choosing whether projects open as tabs arrives with projects.')));

    this.add('Generation',
      grp('Defaults', this.countRow.el,
        nt('How many images the Image page makes per run until you choose a number there. Each model keeps its own limit.'),
        this.costRow.el, this.costLineRow.el,
        nt('Asks first when a run is estimated at this amount or more (one dollar unless you change it). The confirm can raise it for you. The final charge is set by the provider.'),
        this.strategyRow.el, this.strategyNote,
        nt('Applies when you ask for a size, length or quality that the chosen model does not offer. Stop and tell me never swaps a value: the Generate button waits until you pick one the model offers.'),
        this.styleRow.el,
        nt('How the model picker lists models. The picker reads this the next time it opens.')));

    this.add('Connections',
      grp('Provider keys', this.connections.keys));

    this.add('Files and Output',
      ...(bridge() ? [] : [grp('Output folder', this.filesOutput.output)]),
      grp('File names', this.filesOutput.template));

    this.add('Library and Files',
      ...(bridge() ? [] : [grp('Engine data folder', this.library.data)]),
      grp('Character packs', buildBodyPacks(),
        nt('The bodies that characters in the Scene studio are made from. formcraft downloads a pack only when you press Install, checks it against the SHA-256 recorded in formcraft and keeps it in the data folder.')),
      grp('Characters', correctivesRow(),
        nt('Smooths elbows, knees and shoulders of the Momentum Human Rig in library poses. Off unless you turn it on here.')));

    const rendering = buildRenderingPrefs();
    this.add('Rendering',
      grp('ffmpeg', ...rendering.binaries,
        nt('formcraft runs ffmpeg as a separate program, the LGPL build from the Form family (formai-binaries) when no other is found. Every downloaded file is checked against the SHA-256 recorded in formcraft.')),
      grp('Output', ...rendering.defaults,
        nt('The format and quality the Edit export starts with until you change them there.')),
      grp('FormEncoder', ...rendering.encoder,
        nt('Adds Send to FormEncoder to the Edit export and to library items, to encode with its presets.')));

    this.add('Performance',
      grp('Graphics and previews',
        nt('WebGPU and preview quality are not used by any studio yet, so there is nothing to set here.')));

    this.add('Keyboard',
      grp('Cheatsheet', this.holdRow.el,
        nt('Hold Ctrl (Command on a Mac) on its own for this long to see the shortcuts. Press Keep open on the sheet to leave it up until Escape.')),
      grp('Shortcuts', this.keybinds.el));

    this.add('Alerts and Sounds',
      grp('Sounds', this.soundsOn.el, this.volumeRow.el,
        nt('Sounds are off until you turn them on. They are short tones made for formcraft.')),
      grp('Events', ...SOUND_EVENTS.map(({ id }) => this.eventRows.get(id)?.el).filter((n): n is HTMLElement => !!n),
        nt('Preview plays a tone even while sounds are off.')));

    const agents = new AgentsPanel(() => this.isOpen);
    const tour = el<HTMLButtonElement>('<button class="cv-btn" type="button"></button>');
    tour.dataset.en = 'Show agent dock tour again';
    setText(tour, t('Show agent dock tour again'));
    tour.addEventListener('click', () => {
      if (!showDockTourAgain(() => this.close())) setText(this.tourNote, t('The tour starts the next time you open the agent dock.'));
    });
    this.add('Agents',
      grp('Agent dock', tour, this.tourNote,
        nt('The short tour of the agent dock shows by itself once, the first time the dock opens.')),
      grp('Outside agents', ...agents.access),
      grp('Clients', ...agents.clients),
      grp('Allowed', ...agents.grants),
      grp('Recent calls', ...agents.activity),
      grp('Connect a client', ...agents.setup));

    const providers = new ProvidersPanel(() => this.isOpen);
    this.add('Providers',
      grp('Assistant', ...providers.assistant,
        nt('The Assistant is a tab of the agent dock. You ask it in words and it runs formcraft\'s own commands, the same ones as the menus, through the language model chosen below. It never starts a paid generation. It is off until you turn it on here.')),
      grp('Language model', ...providers.providers,
        nt('OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama, LM Studio, or your own OpenAI-compatible address with Add Custom. List Models asks the provider for its models. Ollama and LM Studio run on your computer or network, so their address can be changed. A key is sent only to its provider\'s address.')));

    this.add('Updates', grp('Version', ...buildUpdates()));

    const wrap = el('<div class="cv-prefs"></div>');
    wrap.append(this.pages);
    this.body.append(wrap);

    const fold = el<HTMLButtonElement>(`<button class="cv-prefs-fold" type="button">${icon('pfFold', 16)}</button>`);
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(RAIL_KEY) === '1';
    } catch {
      collapsed = false;
    }
    const paintRail = (): void => {
      setClass(this.frame, 'is-rail-collapsed', collapsed);
      const label = t(collapsed ? 'Expand tabs' : 'Collapse tabs');
      if (fold.title !== label) fold.title = label;
      fold.setAttribute('aria-label', label);
      fold.setAttribute('aria-expanded', String(!collapsed));
    };
    const remember = (on: boolean): void => {
      try {
        localStorage.setItem(RAIL_KEY, on ? '1' : '0');
      } catch {
        return;
      }
    };
    fold.addEventListener('click', () => {
      collapsed = !collapsed;
      remember(collapsed);
      paintRail();
      this.queueWire();
    });
    paintRail();
    onLanguage(paintRail);

    const rail = el('<div class="cv-prefs-rail"></div>');
    rail.append(this.nav, fold);
    const wire = el('<svg class="cv-prefs-wire" aria-hidden="true"><path class="cv-prefs-wire-shade"></path><path class="cv-prefs-wire-line"></path></svg>');
    const port = el('<span class="cv-prefs-port" aria-hidden="true"></span>');
    this.frame.prepend(rail);
    this.frame.append(wire, port);
    this.shell = { rail, port, shade: q<SVGPathElement>(wire, '.cv-prefs-wire-shade'), line: q<SVGPathElement>(wire, '.cv-prefs-wire-line') };

    this.nav.addEventListener('keydown', (e) => this.navKey(e));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !this.isOpen) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      e.preventDefault();
      this.close();
    });
    this.pages.addEventListener('scroll', () => this.queueSpy(), { passive: true });
    new ResizeObserver(() => this.queueWire()).observe(this.frame);
    window.addEventListener('resize', () => this.queueWire());
    this.swatches.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-theme-id]')?.dataset.themeId;
      if (id) setTheme(id);
    });

    this.button('Done', 'primary', () => this.close());
    this.onClose = () => {
      this.connections.clearInputs();
      pressOpeners(false);
    };
    this.scrim.addEventListener('keydown', (e) => {
      const b = e.defaultPrevented || e.isComposing ? null : shortcuts.parse(e);
      if (!b || !shortcuts.has('settings') || !shortcuts.bindings('settings').includes(b)) return;
      e.preventDefault();
      this.close();
    });

    onThemeChange(() => {
      if (this.isOpen) this.syncTheme();
    });
    onPrefs((p) => {
      if (this.own) return;
      this.prefs = p;
      if (this.isOpen) this.syncPrefs();
    });
    sounds.on(() => {
      if (this.isOpen) this.syncSounds();
    });

    this.markSection('General');
  }

  private syncTitleBar(): void {
    const cmd = commands.get('desktop-title-bar');
    setHidden(this.titleBarGroup, !cmd || !commands.enabled(cmd));
    if (cmd) this.titleBarRow.set(commands.checked(cmd));
  }

  show(section?: string): void {
    this.prefs = loadPrefs();
    this.syncPrefs();
    this.syncTheme();
    this.syncSounds();
    this.syncGpu();
    this.syncTitleBar();
    this.keybinds.refresh();
    void this.connections.refresh();
    void this.library.refresh();
    void this.filesOutput.refresh();
    void this.loadStrategy();
    const target = resolveSection(section) ?? (this.current || 'General');
    setText(this.tourNote, '');
    this.open(this.tabOf(target));
    pressOpeners(true);
    this.markSection(target);
    this.scrollToSection(target, 'auto');
    this.drawWire();
  }

  private tabOf(name: string): HTMLElement | null {
    return this.nav.querySelector<HTMLElement>(`[data-section="${name}"]`);
  }

  private add(name: string, ...content: HTMLElement[]): void {
    const tab = el<HTMLButtonElement>(`<button class="cv-prefs-railtab" type="button" role="tab" aria-selected="false"><span class="cv-prefs-tabicon">${icon(iconOf(name), 18)}</span><span class="cv-prefs-tablabel"></span></button>`);
    tab.dataset.section = name;
    tab.dataset.enTitle = name;
    tab.title = t(name);
    const label = q(tab, '.cv-prefs-tablabel');
    label.dataset.en = name;
    setText(label, t(name));
    tab.addEventListener('click', () => this.go(name));
    this.nav.append(tab);

    const page = el(
      `<section class="cv-prefs-page cv-prefs-sec" role="tabpanel"><button class="cv-prefs-sechead" type="button" aria-expanded="true">` +
        `<span class="cv-prefs-secicon">${icon(iconOf(name), 16)}</span><span class="cv-prefs-seclabel"></span><span class="cv-prefs-chev">${icon('chevronDown', 16)}</span></button>` +
        `<div class="cv-prefs-secbody"></div></section>`,
    );
    page.dataset.section = name;
    const headLabel = q(page, '.cv-prefs-seclabel');
    headLabel.dataset.en = name;
    setText(headLabel, t(name));
    q<HTMLButtonElement>(page, '.cv-prefs-sechead').addEventListener('click', () => this.foldSection(name));
    q(page, '.cv-prefs-secbody').append(...content);
    this.pages.append(page);
    this.sections.set(name, page);
  }

  private buildSwatches(): void {
    const holder = document.createElement('template');
    holder.innerHTML = themeSwatchesHtml();
    this.swatches.setAttribute('aria-label', t('Theme'));
    this.swatches.append(holder.content);
    for (const b of Array.from(this.swatches.querySelectorAll<HTMLElement>('[data-theme-id]'))) {
      const vars = THEMES[b.dataset.themeId ?? '']?.vars;
      if (!vars) continue;
      b.style.background = `linear-gradient(135deg, ${vars['--bg-primary']} 0 50%, ${vars['--bg-tertiary']} 50% 100%)`;
      b.style.borderColor = vars['--border-light'];
    }
  }

  private stripLanguageNames(): void {
    for (const o of Array.from(this.languageRow.el.querySelectorAll<HTMLOptionElement>('option'))) delete o.dataset.en;
  }

  private change(patch: Partial<Prefs>): void {
    this.own = true;
    try {
      this.prefs = updatePrefs(patch);
    } finally {
      this.own = false;
    }
    this.syncDependent();
  }

  private syncPrefs(): void {
    const p = this.prefs;
    this.homeRow.set(homeAutoShow());
    this.reopenRow.set(p.reopenLastStudio);
    this.enterRow.set(p.enterToGenerate);
    this.matchRow.set(p.matchSystem);
    this.lightRow.set(p.themeLight);
    this.darkRow.set(p.themeDark);
    this.languageRow.set(language());
    this.motionRow.set(p.reduceMotion);
    this.rememberRow.set(p.rememberStudio);
    this.tabsRow.set(p.openAsTabs);
    this.countRow.set(p.defaultImageCount);
    this.costRow.set(p.confirmCostly);
    if (document.activeElement !== this.costLineRow.input) this.costLineRow.set(p.costlyUsd);
    this.costLineRow.input.disabled = !p.confirmCostly;
    this.styleRow.set(readPickerStyle());
    this.gpuRow.set(p.preferWebGpu);
    this.qualityRow.set(p.previewQuality);
    this.holdRow.set(p.cheatsheetHoldSec);
    this.syncDependent();
  }

  private strategySelect(): HTMLSelectElement {
    return q<HTMLSelectElement>(this.strategyRow.el, 'select');
  }

  private noteStrategy(english: string): void {
    setHidden(this.strategyNote, english === '');
    setAttr(this.strategyNote, 'data-en', english);
    setText(this.strategyNote, english === '' ? '' : t(english));
  }

  private async loadStrategy(): Promise<void> {
    const mine = ++this.strategySeq;
    const select = this.strategySelect();
    try {
      const s = await getSettings();
      if (mine !== this.strategySeq) return;
      this.strategy = s.strategy;
      this.strategyRow.set(s.strategy);
      setDisabled(select, false);
      this.noteStrategy('');
    } catch {
      if (mine !== this.strategySeq) return;
      setDisabled(select, true);
      this.noteStrategy('The engine did not answer, so this choice cannot be read or changed right now.');
    }
  }

  private async saveStrategy(next: Strategy): Promise<void> {
    const mine = ++this.strategySeq;
    const select = this.strategySelect();
    setDisabled(select, true);
    try {
      const s = await putSettings({ strategy: next });
      if (mine !== this.strategySeq) return;
      this.strategy = s.strategy;
      this.strategyRow.set(s.strategy);
      this.noteStrategy('');
      promptStore.replan();
    } catch (err) {
      if (mine !== this.strategySeq) return;
      this.strategyRow.set(this.strategy);
      toast(err instanceof ApiError ? err.message : t('The choice could not be saved.'), 'error', { key: 'pref-strategy' });
    } finally {
      if (mine === this.strategySeq) setDisabled(select, false);
    }
  }

  private syncDependent(): void {
    setClass(this.lightRow.el, 'is-off', !this.prefs.matchSystem);
    setClass(this.darkRow.el, 'is-off', !this.prefs.matchSystem);
  }

  private syncTheme(): void {
    const c = readChoice();
    setText(this.themeName, THEMES[c.theme]?.label ?? '');
    this.accentRow.set(c.accentColor.toLowerCase());
    this.intensityRow.set(Math.round((c.intensity ?? 1) * 100));
    for (const b of Array.from(this.swatches.querySelectorAll<HTMLElement>('[data-theme-id]'))) {
      const on = b.dataset.themeId === c.theme;
      setClass(b, 'is-active', on);
      setAttr(b, 'aria-pressed', String(on));
    }
  }

  private syncSounds(): void {
    const s = sounds.settings();
    this.soundsOn.set(s.enabled);
    this.volumeRow.set(Math.round(s.volume * 100));
    for (const [id, row] of this.eventRows) {
      if (row.box.checked !== !!s.perEvent[id]) row.box.checked = !!s.perEvent[id];
      setClass(row.el, 'is-off', !s.enabled);
    }
  }

  private syncGpu(): void {
    const has = 'gpu' in navigator;
    const english = has ? 'This window offers WebGPU.' : 'WebGPU is not offered in this window, so formcraft uses WebGL.';
    setAttr(this.gpuNote, 'data-en', english);
    setText(this.gpuNote, t(english));
  }

  private async resetAll(): Promise<void> {
    const ok = await confirmAction(
      'Reset all preferences?',
      'Every preference, the theme, the shortcuts and the sound settings go back to how formcraft comes. Your library and projects are kept, and so are the provider keys and the download folder, which the engine holds. formcraft reloads.',
      'Reset',
      true,
    );
    if (!ok) return;
    clearStoredPreferences();
    await setScale(1).catch(() => 1);
    location.reload();
  }

  private navKey(e: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const tabs = Array.from(this.nav.children) as HTMLElement[];
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus();
  }

  private go(name: string): void {
    this.markSection(name);
    this.scrollToSection(name, 'smooth');
  }

  private markSection(name: string): void {
    if (this.current === name || !this.sections.has(name)) return;
    this.current = name;
    for (const [n, page] of this.sections) setClass(page, 'is-current', n === name);
    for (const tab of Array.from(this.nav.children) as HTMLElement[]) {
      const on = tab.dataset.section === name;
      setClass(tab, 'is-active', on);
      setAttr(tab, 'aria-selected', String(on));
    }
    this.queueWire();
  }

  private scrollToSection(name: string, behavior: ScrollBehavior): void {
    const sec = this.sections.get(name);
    if (!sec) return;
    if (sec.classList.contains('is-folded')) this.foldSection(name);
    const top = sec.getBoundingClientRect().top - this.pages.getBoundingClientRect().top + this.pages.scrollTop - 12;
    this.spyMuted = performance.now() + 700;
    this.pages.scrollTo({ top, behavior });
  }

  private foldSection(name: string): void {
    const sec = this.sections.get(name);
    if (!sec) return;
    const folded = !sec.classList.contains('is-folded');
    setClass(sec, 'is-folded', folded);
    setHidden(q(sec, '.cv-prefs-secbody'), folded);
    setAttr(q(sec, '.cv-prefs-sechead'), 'aria-expanded', String(!folded));
    this.queueWire();
    this.queueSpy();
  }

  private queueSpy(): void {
    if (this.spyRaf) return;
    this.spyRaf = requestAnimationFrame(() => {
      this.spyRaf = 0;
      const pages = this.pages;
      if (!pages.clientHeight || performance.now() < this.spyMuted) return;
      const edge = pages.getBoundingClientRect().top + 24;
      const names = Array.from(this.sections.keys());
      let best = '';
      let bestD = Infinity;
      if (pages.scrollHeight > pages.clientHeight + 4 && pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 2) {
        best = names[names.length - 1] ?? '';
      } else {
        for (const [n, sec] of this.sections) {
          const top = sec.getBoundingClientRect().top;
          const d = top <= edge ? edge - top : top - edge + 100000;
          if (d < bestD) {
            bestD = d;
            best = n;
          }
        }
      }
      if (best) this.markSection(best);
    });
  }

  private queueWire(): void {
    if (this.wireRaf) return;
    this.wireRaf = requestAnimationFrame(() => {
      this.wireRaf = 0;
      this.drawWire();
    });
  }

  private drawWire(): void {
    if (this.scrim.hidden) return;
    const s = this.shell;
    const F = this.frame.getBoundingClientRect();
    const tab = this.nav.querySelector<HTMLElement>('.cv-prefs-railtab.is-active');
    const head = this.frame.querySelector<HTMLElement>('.cv-dialog-head');
    if (!F.width || !tab || !head) return;
    const ox = F.left + this.frame.clientLeft;
    const oy = F.top + this.frame.clientTop;
    const N = this.nav.getBoundingClientRect();
    let T = tab.getBoundingClientRect();
    if (T.top < N.top || T.bottom > N.bottom) {
      this.nav.scrollTop += T.top < N.top ? T.top - N.top - 6 : T.bottom - N.bottom + 6;
      T = tab.getBoundingClientRect();
    }
    const R = s.rail.getBoundingClientRect();
    const H = head.getBoundingClientRect();
    const portY = Math.round(H.bottom - oy);
    const sx = Math.round(T.right - ox);
    const ty = Math.round(T.top - oy + T.height / 2);
    const rr = R.right - ox;
    const trunk = Math.round(rr - rr * 0.45);
    const dy = portY - ty;
    const r = 10;
    const dir = dy > 0 ? 1 : -1;
    const d =
      Math.abs(dy) < 2 * r
        ? `M ${sx} ${ty} H ${trunk} V ${portY} H -7`
        : `M ${sx} ${ty} H ${trunk - r} a ${r} ${r} 0 0 ${dir > 0 ? 1 : 0} ${r} ${dir * r} V ${portY - dir * r} a ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} ${r} ${dir * r} H -7`;
    if (d !== this.wireD) {
      this.wireD = d;
      s.shade.setAttribute('d', d);
      s.line.setAttribute('d', d);
    }
    if (portY !== this.portY) {
      this.portY = portY;
      s.port.style.transform = `translateY(${portY}px)`;
    }
  }
}

let dialog: PreferencesDialog | null = null;

export function mountPreferences(): { show(section?: string): void } {
  startPrefs();
  dialog ??= new PreferencesDialog();
  const d = dialog;
  return { show: (section) => d.show(section) };
}
