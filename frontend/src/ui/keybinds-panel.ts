import '../styles/keybinds.css';
import '../styles/keybinds-more.css';
import { commands } from '../engine/commands';
import { exclusive, sceneAction } from '../engine/scene/actions';
import { canvasAction, canvasExclusive } from '../engine/canvas/actions';
import { PRESETS, SURFACES, shortcuts, type PresetId, type ShortcutAction, type Surface } from '../engine/shortcuts';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setHtml, setStyleVar, setText, setValue } from './dom';
import { bridge } from './android';
import { androidBlob } from './android-save';
import { failure } from './output-files';
import { icon } from './icons';
import { onLanguage, relabel, t } from './i18n';
import { holdSuspend, keycapsHtml, liveActions, liveLabel, surfaceNote, surfaceTitle } from './keyview';

type Mode = 'replace' | 'add';
type Recording = { kind: 'record'; action: string; mode: Mode };
type Conflict = { kind: 'conflict'; action: string; mode: Mode; binding: string };
type Active = Recording | Conflict | null;

interface RowModel {
  entry: ShortcutAction;
  label: string;
  visible: boolean;
}

type Item = { key: string; kind: 'group'; name: string; visible: boolean } | { key: string; kind: 'row'; row: RowModel };

interface SectionModel {
  surface: Surface;
  items: Item[];
  changed: number;
  shown: number;
}

interface RowRefs {
  name: HTMLElement;
  dot: HTMLElement;
  ctx: HTMLElement;
  swap: HTMLButtonElement;
  chips: HTMLElement;
  unbound: HTMLElement;
  hint: HTMLElement;
  record: HTMLButtonElement;
  add: HTMLButtonElement;
  reset: HTMLButtonElement;
  note: HTMLElement;
  noteText: HTMLElement;
  cancel: HTMLButtonElement;
}

interface SectionRefs {
  toggle: HTMLButtonElement;
  title: HTMLElement;
  note: HTMLElement;
  count: HTMLElement;
  reset: HTMLButtonElement;
  rows: HTMLElement;
}

const DISARM_MS = 5000;
const STATUS_MS = 5000;

const PANEL_HTML =
  `<div class="fc-kb">` +
  `<div class="fc-kb-bar">` +
  `<label class="fc-kb-preset"><span data-en="Preset">Preset</span><select class="cv-input" data-role="preset"></select></label>` +
  `<div class="fc-kb-find">${icon('search', 14)}<input class="cv-input" type="text" data-role="search" spellcheck="false" autocomplete="off" data-en-ph="Search actions or keys">` +
  `<button class="cv-icon-btn fc-kb-keysearch" type="button" data-do="key-search" aria-pressed="false" data-en-title="Search by pressing a key" title="Search by pressing a key">${icon('keyboard', 14)}</button></div>` +
  `<button class="cv-btn fc-kb-reset-all" type="button" data-do="reset-all"><span data-role="reset-all"></span></button>` +
  `</div>` +
  `<div class="fc-kb-io">` +
  `<p class="cv-note fc-kb-preset-note" data-role="preset-note"></p>` +
  `<span class="fc-kb-io-tools"><button class="cv-btn" type="button" data-do="import">${icon('upload', 14)}<span data-en="Import">Import</span></button>` +
  `<button class="cv-btn" type="button" data-do="export">${icon('download', 14)}<span data-en="Export">Export</span></button></span>` +
  `<input type="file" accept="application/json,.json" data-role="import-file" hidden>` +
  `</div>` +
  `<div class="fc-kb-status" role="status" aria-live="polite"></div>` +
  `<div class="fc-kb-list"><div class="fc-kb-secs"></div><p class="cv-note fc-kb-empty" hidden></p></div>` +
  `</div>`;

const SECTION_HTML =
  `<section class="fc-kb-sec">` +
  `<header class="fc-kb-sec-head">` +
  `<button class="fc-kb-sec-toggle" type="button" data-do="toggle-section" aria-expanded="true">` +
  `<span class="fc-kb-chev">${icon('chevronDown', 14)}</span><span class="fc-kb-sec-title"></span><span class="fc-kb-sec-note"></span></button>` +
  `<span class="fc-kb-sec-count"></span>` +
  `<button class="cv-btn cv-btn-ghost fc-kb-sec-reset" type="button" data-do="reset-section" data-en="Reset section">Reset section</button>` +
  `</header>` +
  `<div class="fc-kb-rows"></div>` +
  `</section>`;

const ROW_HTML =
  `<div class="fc-kb-row" role="group">` +
  `<div class="fc-kb-line">` +
  `<span class="fc-kb-name"></span><span class="fc-kb-dot" hidden></span><span class="fc-kb-ctx"></span>` +
  `<div class="fc-kb-binds"><div class="fc-kb-chips"></div><span class="fc-kb-unbound" data-en="Unbound">Unbound</span><span class="fc-kb-hint" hidden></span></div>` +
  `<div class="fc-kb-tools">` +
  `<button class="cv-btn fc-kb-record" type="button" data-do="record" aria-pressed="false">${icon('keyboard', 14)}<span data-en="Record">Record</span></button>` +
  `<button class="cv-icon-btn fc-kb-add" type="button" data-do="add" aria-pressed="false">${icon('plus', 14)}</button>` +
  `<button class="cv-icon-btn fc-kb-undo" type="button" data-do="reset">${icon('undo', 14)}</button>` +
  `</div></div>` +
  `<div class="fc-kb-note" hidden><span class="fc-kb-note-text" role="status"></span>` +
  `<span class="fc-kb-note-tools"><button class="cv-btn cv-btn-primary" type="button" data-do="force" data-en="Rebind anyway">Rebind anyway</button>` +
  `<button class="cv-btn" type="button" data-do="swap" data-en="Swap">Swap</button>` +
  `<button class="cv-btn cv-btn-ghost" type="button" data-do="cancel" data-en="Cancel">Cancel</button></span></div>` +
  `</div>`;

const CHIP_HTML = `<span class="fc-kb-chip"><span class="fc-keyset"></span><button class="fc-kb-x" type="button" data-do="remove">${icon('close', 10)}</button></span>`;
const GROUP_HTML = `<div class="fc-kb-group"></div>`;

function keyWords(binding: string): string {
  const parts = binding.split('+');
  const code = parts.pop() ?? '';
  const mac = shortcuts.isMac;
  const mods = parts.map((m) =>
    m === 'Mod' ? (mac ? 'cmd command' : 'ctrl control') : m === 'Ctrl' ? (mac ? 'ctrl control' : 'meta win super') : m === 'Alt' ? 'alt option' : 'shift',
  );
  return [...mods, shortcuts.format(code), code, shortcuts.format(binding)].join(' ');
}

function haystack(entry: ShortcutAction, label: string): string {
  return [label, entry.group, surfaceTitle(entry.surface), ...entry.bindings.map(keyWords)].join(' ').toLowerCase();
}

const fill = (text: string, values: Record<string, string>): string => text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);

const plain = (label: string): string => label.replace(/(\.\.\.|…)$/, '');

function contextLabel(entry: ShortcutAction): string {
  const gate = sceneAction(entry.action)?.gate ?? [];
  const mode = gate.includes('build') ? t('Build mode') : gate.includes('record') ? t('Record mode') : '';
  return mode ? `${surfaceTitle(entry.surface)} · ${mode}` : surfaceTitle(entry.surface);
}

function sameContext(a: string, b: string): boolean {
  const x = sceneAction(a);
  const y = sceneAction(b);
  if (x && y && exclusive(x.gate, y.gate)) return false;
  const c = canvasAction(a);
  const d = canvasAction(b);
  return !(c && d && canvasExclusive(c.gate, d.gate));
}

export class KeybindsPanel {
  readonly el: HTMLElement;

  private readonly preset: HTMLSelectElement;
  private readonly search: HTMLInputElement;
  private readonly status: HTMLElement;
  private readonly list: HTMLElement;
  private readonly secs: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly resetAllBtn: HTMLButtonElement;
  private readonly resetAllLabel: HTMLElement;
  private readonly presetNote: HTMLElement;
  private readonly importFile: HTMLInputElement;
  private readonly keyBtn: HTMLButtonElement;
  private chord: string | null = null;
  private keyRelease: (() => void) | null = null;
  private listeningKey = false;
  private readonly presetOptions = new Map<string, HTMLOptionElement>();
  private readonly rowRefs = new WeakMap<HTMLElement, RowRefs>();
  private readonly secRefs = new WeakMap<HTMLElement, SectionRefs>();
  private readonly collapsed = new Set<Surface>();
  private readonly swallow = new Set<string>();
  private active: Active = null;
  private query = '';
  private armed = false;
  private armTimer = 0;
  private statusTimer = 0;
  private writing = false;
  private dirty = false;
  private release: (() => void) | null = null;
  private watch: IntersectionObserver | null = null;
  private upBound = false;

  constructor() {
    this.el = el(PANEL_HTML);
    this.preset = q<HTMLSelectElement>(this.el, '[data-role="preset"]');
    this.search = q<HTMLInputElement>(this.el, '[data-role="search"]');
    this.status = q(this.el, '.fc-kb-status');
    this.list = q(this.el, '.fc-kb-list');
    this.secs = q(this.el, '.fc-kb-secs');
    this.empty = q(this.el, '.fc-kb-empty');
    this.resetAllBtn = q<HTMLButtonElement>(this.el, '[data-do="reset-all"]');
    this.resetAllLabel = q(this.el, '[data-role="reset-all"]');
    this.presetNote = q(this.el, '[data-role="preset-note"]');
    this.importFile = q<HTMLInputElement>(this.el, '[data-role="import-file"]');
    this.keyBtn = q<HTMLButtonElement>(this.el, '[data-do="key-search"]');
    this.importFile.addEventListener('change', () => void this.readImport());
    for (const p of PRESETS) {
      const o = document.createElement('option');
      o.value = p.id;
      this.presetOptions.set(p.id, o);
      this.preset.append(o);
    }
    relabel(this.el);

    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('keydown', this.onRootKey);
    this.el.addEventListener('focusout', (e) => {
      if (this.armed && e.target === this.resetAllBtn) this.disarm();
    });
    this.search.addEventListener('input', () => {
      this.chord = null;
      this.stopKeySearch();
      const next = this.search.value.trim().toLowerCase();
      if (next && !this.query) setStyleVar(this.list, 'min-height', getComputedStyle(this.list).height);
      else if (!next) setStyleVar(this.list, 'min-height', '');
      this.query = next;
      this.refresh();
    });
    this.preset.addEventListener('change', () => {
      this.endAll();
      shortcuts.setPreset(this.preset.value as PresetId);
      this.refresh();
    });

    shortcuts.on('change', () => {
      if (!this.writing && this.active?.kind === 'conflict') this.active = null;
      this.schedule();
    });
    commands.on('change', () => this.schedule());
    onLanguage(() => {
      relabel(this.el);
      this.refresh();
    });
    this.refresh();
  }

  refresh(): void {
    this.dirty = false;
    this.validateActive();
    const terms = this.query.split(/[\s+]+/).filter(Boolean);
    const live = liveActions();
    const sections: SectionModel[] = [];
    let shownTotal = 0;
    let changedTotal = 0;

    for (const surface of SURFACES) {
      const own = live.filter((a) => a.surface === surface);
      if (!own.length) continue;
      const groups = new Map<string, RowModel[]>();
      let changed = 0;
      let shown = 0;
      for (const entry of own) {
        const label = liveLabel(entry.action) ?? entry.action;
        const hay = terms.length ? haystack(entry, label) : '';
        const visible = terms.every((w) => hay.includes(w)) && (this.chord === null || entry.bindings.includes(this.chord));
        if (entry.customised) changed++;
        if (visible) shown++;
        const list = groups.get(entry.group);
        const row = { entry, label, visible };
        if (list) list.push(row);
        else groups.set(entry.group, [row]);
      }
      const items: Item[] = [];
      for (const [name, rows] of groups) {
        if (name) items.push({ key: `g:${name}`, kind: 'group', name, visible: rows.some((r) => r.visible) });
        for (const row of rows) items.push({ key: `a:${row.entry.action}`, kind: 'row', row });
      }
      sections.push({ surface, items, changed, shown });
      shownTotal += shown;
      changedTotal += changed;
    }

    patchList(this.secs, sections, {
      key: (s) => s.surface,
      create: (s) => {
        const node = this.createSection(s);
        this.paintSection(node, s);
        return node;
      },
      update: (node, s) => this.paintSection(node, s),
    });

    setHidden(this.empty, shownTotal > 0);
    setText(this.empty, live.length ? t('No matching shortcuts.') : t('No shortcuts are defined yet.'));
    for (const p of PRESETS) setText(this.presetOptions.get(p.id) ?? null, t(p.label));
    setValue(this.preset, shortcuts.preset);
    const note = t(PRESETS.find((p) => p.id === shortcuts.preset)?.note ?? '');
    setText(
      this.presetNote,
      changedTotal
        ? `${note} ${fill(t(changedTotal === 1 ? '{n} of your own change stays on top.' : '{n} of your own changes stay on top.'), { n: String(changedTotal) })}`
        : `${note} ${t('No changes of your own yet.')}`,
    );
    setAttr(this.keyBtn, 'aria-pressed', String(this.listeningKey));
    setClass(this.keyBtn, 'is-active', this.listeningKey);
    if (changedTotal === 0 && this.armed) {
      this.armed = false;
      window.clearTimeout(this.armTimer);
    }
    setText(this.resetAllLabel, this.armed ? fill(t('Confirm reset ({n})'), { n: String(changedTotal) }) : t('Reset all'));
    setDisabled(this.resetAllBtn, changedTotal === 0);
    setClass(this.resetAllBtn, 'is-armed', this.armed);
  }

  private schedule(): void {
    if (this.dirty) return;
    this.dirty = true;
    queueMicrotask(() => {
      if (this.dirty) this.refresh();
    });
  }

  private validateActive(): void {
    const a = this.active;
    if (!a) return;
    const alive = shortcuts.entry(a.action) !== undefined && commands.get(a.action) !== undefined;
    const entry = alive ? shortcuts.entry(a.action) : undefined;
    if (a.kind === 'conflict' && (!entry || this.clashes(a.binding, entry.surface, a.action).length === 0)) this.active = null;
    else if (a.kind === 'record' && !alive) {
      this.stopListening();
      this.active = null;
    }
  }

  private createSection(s: SectionModel): HTMLElement {
    const node = el(SECTION_HTML);
    node.dataset.surface = s.surface;
    this.secRefs.set(node, {
      toggle: q<HTMLButtonElement>(node, '.fc-kb-sec-toggle'),
      title: q(node, '.fc-kb-sec-title'),
      note: q(node, '.fc-kb-sec-note'),
      count: q(node, '.fc-kb-sec-count'),
      reset: q<HTMLButtonElement>(node, '.fc-kb-sec-reset'),
      rows: q(node, '.fc-kb-rows'),
    });
    relabel(node);
    return node;
  }

  private paintSection(node: HTMLElement, s: SectionModel): void {
    const r = this.secRefs.get(node);
    if (!r) return;
    const open = this.query !== '' || this.chord !== null || !this.collapsed.has(s.surface);
    setHidden(node, s.shown === 0);
    setClass(node, 'is-collapsed', !open);
    setAttr(r.toggle, 'aria-expanded', String(open));
    setText(r.title, surfaceTitle(s.surface));
    setText(r.note, surfaceNote(s.surface));
    setText(r.count, s.changed ? fill(t('{n} changed'), { n: String(s.changed) }) : '');
    setDisabled(r.reset, s.changed === 0);
    setHidden(r.rows, !open);
    const paint = (n: HTMLElement, i: Item): void => (i.kind === 'group' ? this.paintGroup(n, i) : this.paintRow(n, i.row));
    patchList<Item>(r.rows, s.items, {
      key: (i) => i.key,
      create: (i) => {
        const n = i.kind === 'group' ? el(GROUP_HTML) : this.createRow(i.row);
        paint(n, i);
        return n;
      },
      update: paint,
    });
  }

  private paintGroup(node: HTMLElement, item: Extract<Item, { kind: 'group' }>): void {
    setText(node, t(item.name));
    setHidden(node, !item.visible);
  }

  private createRow(model: RowModel): HTMLElement {
    const node = el(ROW_HTML);
    node.dataset.action = model.entry.action;
    this.rowRefs.set(node, {
      name: q(node, '.fc-kb-name'),
      dot: q(node, '.fc-kb-dot'),
      ctx: q(node, '.fc-kb-ctx'),
      swap: q<HTMLButtonElement>(node, '[data-do="swap"]'),
      chips: q(node, '.fc-kb-chips'),
      unbound: q(node, '.fc-kb-unbound'),
      hint: q(node, '.fc-kb-hint'),
      record: q<HTMLButtonElement>(node, '[data-do="record"]'),
      add: q<HTMLButtonElement>(node, '[data-do="add"]'),
      reset: q<HTMLButtonElement>(node, '[data-do="reset"]'),
      note: q(node, '.fc-kb-note'),
      noteText: q(node, '.fc-kb-note-text'),
      cancel: q<HTMLButtonElement>(node, '[data-do="cancel"]'),
    });
    relabel(node);
    return node;
  }

  private paintRow(node: HTMLElement, row: RowModel): void {
    const r = this.rowRefs.get(node);
    if (!r) return;
    const { entry, label } = row;
    const here = this.active && this.active.action === entry.action ? this.active : null;
    const recording = here?.kind === 'record' ? here : null;
    const conflict = here?.kind === 'conflict' ? here : null;
    const mac = shortcuts.isMac ? 'm' : 'p';

    setHidden(node, !row.visible);
    setClass(node, 'is-custom', entry.customised);
    setClass(node, 'is-recording', recording !== null);
    setClass(node, 'has-conflict', conflict !== null);
    setText(r.name, label);
    setHidden(r.dot, !entry.customised);
    setAttr(r.dot, 'title', t('Changed from the preset'));
    setText(r.ctx, contextLabel(entry));

    const paintChip = (chip: HTMLElement, b: string): void => {
      setHtml(q(chip, '.fc-keyset'), keycapsHtml(b), `${mac}|${b}`);
      const name = shortcuts.format(b);
      setAttr(q(chip, '.fc-kb-x'), 'aria-label', fill(t('Remove {key}'), { key: name }));
      setAttr(q(chip, '.fc-kb-x'), 'title', fill(t('Remove {key}'), { key: name }));
    };
    patchList<string>(r.chips, entry.bindings, {
      key: (b) => b,
      create: (b) => {
        const chip = el(CHIP_HTML);
        paintChip(chip, b);
        return chip;
      },
      update: paintChip,
    });
    setHidden(r.chips, recording !== null || entry.bindings.length === 0);
    setHidden(r.unbound, recording !== null || entry.bindings.length > 0);
    setHidden(r.hint, recording === null);
    if (recording) setText(r.hint, recording.mode === 'add' ? t('Press the key combination to add. Esc cancels.') : t('Press the new key combination. Esc cancels.'));

    const rec = recording?.mode === 'replace';
    const add = recording?.mode === 'add';
    setAttr(r.record, 'aria-pressed', String(rec));
    setClass(r.record, 'is-on', rec);
    setAttr(r.record, 'aria-label', fill(t('Record a new key for {name}'), { name: label }));
    setAttr(r.record, 'title', t('Replaces the current keys with the next combination you press'));
    setAttr(r.add, 'aria-pressed', String(add));
    setClass(r.add, 'is-active', add);
    setAttr(r.add, 'aria-label', fill(t('Add another key for {name}'), { name: label }));
    setAttr(r.add, 'title', t('Add another key'));
    setDisabled(r.reset, !entry.customised);
    setAttr(r.reset, 'aria-label', fill(t('Reset {name} to the preset'), { name: label }));
    setAttr(r.reset, 'title', t('Reset to the preset'));

    setHidden(r.note, conflict === null);
    setHidden(r.swap, conflict?.mode !== 'replace');
    if (conflict) {
      const names = this.clashes(conflict.binding, entry.surface, entry.action)
        .map((a) => plain(liveLabel(a) ?? a))
        .join(', ');
      setText(r.noteText, fill(t('{key} is already used by {names}.'), { key: shortcuts.format(conflict.binding), names }));
    }
  }

  private readonly onClick = (e: MouseEvent): void => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-do]');
    if (!btn || !this.el.contains(btn) || btn.disabled) return;
    const action = btn.closest<HTMLElement>('.fc-kb-row')?.dataset.action ?? '';
    const surface = btn.closest<HTMLElement>('.fc-kb-sec')?.dataset.surface as Surface | undefined;
    switch (btn.dataset.do) {
      case 'record':
        this.toggleRecord(action, 'replace');
        break;
      case 'add':
        this.toggleRecord(action, 'add');
        break;
      case 'remove':
        this.remove(action, btn.closest<HTMLElement>('.fc-kb-chip')?.dataset.key ?? '');
        break;
      case 'reset':
        this.resetOne(action);
        break;
      case 'force':
        this.force();
        break;
      case 'swap':
        this.swap();
        break;
      case 'key-search':
        this.startKeySearch();
        break;
      case 'import':
        this.importFile.click();
        break;
      case 'export':
        this.exportFile();
        break;
      case 'cancel':
        this.dismiss();
        break;
      case 'reset-section':
        if (surface) this.resetSection(surface);
        break;
      case 'toggle-section':
        if (surface) this.toggleSection(surface);
        break;
      case 'reset-all':
        this.resetAll();
        break;
    }
  };

  private readonly onRootKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.active?.kind === 'conflict') {
        e.preventDefault();
        e.stopPropagation();
        this.dismiss();
      } else if (e.target === this.search && this.search.value) {
        e.preventDefault();
        e.stopPropagation();
        this.search.value = '';
        this.query = '';
        this.chord = null;
        setStyleVar(this.list, 'min-height', '');
        this.refresh();
      }
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target;
    if (target instanceof HTMLButtonElement || target instanceof HTMLSelectElement || target instanceof HTMLInputElement) e.stopPropagation();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    const a = this.active;
    if (a?.kind !== 'record') {
      this.stopListening();
      return;
    }
    if (!this.visible()) {
      this.cancelRecord();
      return;
    }
    if (e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      this.cancelRecord();
      this.focusRecord(a.action);
      return;
    }
    const binding = shortcuts.parse(e);
    if (!binding) return;
    this.swallow.add(e.code);
    this.commit(a, binding);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!this.swallow.delete(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private readonly onPointer = (e: PointerEvent): void => {
    const a = this.active;
    if (a?.kind !== 'record') return;
    const target = e.target as Element | null;
    const row = this.rowNode(a.action);
    const own = a.mode === 'add' ? '[data-do="add"]' : '[data-do="record"]';
    if (row && target && row.contains(target) && target.closest(own)) return;
    this.cancelRecord();
  };

  private readonly onAway = (): void => {
    this.swallow.clear();
    this.cancelRecord();
  };

  private visible(): boolean {
    return this.el.isConnected && this.el.getClientRects().length > 0;
  }

  private rowNode(action: string): HTMLElement | null {
    return this.el.querySelector<HTMLElement>(`.fc-kb-row[data-action="${CSS.escape(action)}"]`);
  }

  private focusRecord(action: string): void {
    this.rowNode(action)?.querySelector<HTMLElement>('[data-do="record"]')?.focus();
  }

  private clashes(binding: string, surface: Surface, action: string): string[] {
    return shortcuts
      .conflicts(binding, surface, action)
      .filter((c) => commands.get(c.action) !== undefined && sameContext(action, c.action))
      .map((c) => c.action);
  }

  private swap(): void {
    const a = this.active;
    if (a?.kind !== 'conflict' || a.mode !== 'replace') return;
    const entry = shortcuts.entry(a.action);
    this.active = null;
    if (!entry) {
      this.refresh();
      return;
    }
    const others = this.clashes(a.binding, entry.surface, a.action);
    const old = entry.bindings.filter((b) => b !== a.binding);
    this.writing = true;
    try {
      for (const other of others) {
        const o = shortcuts.entry(other);
        if (o) shortcuts.set(other, [...o.bindings.filter((b) => b !== a.binding), ...old.filter((b) => !o.bindings.includes(b))]);
      }
      shortcuts.set(a.action, [a.binding]);
    } finally {
      this.writing = false;
    }
    const name = plain(liveLabel(a.action) ?? a.action);
    const names = others.map((x) => plain(liveLabel(x) ?? x)).join(', ');
    this.say(fill(t('{name} and {names} swapped keys. {name} now uses {key}.'), { key: shortcuts.format(a.binding), name, names }));
    this.refresh();
    this.focusRecord(a.action);
  }

  private startKeySearch(): void {
    if (this.listeningKey) {
      this.stopKeySearch();
      this.refresh();
      return;
    }
    this.endAll();
    this.listeningKey = true;
    this.keyRelease = holdSuspend();
    if (!this.upBound) {
      this.upBound = true;
      window.addEventListener('keyup', this.onKeyUp, true);
    }
    window.addEventListener('keydown', this.onSearchKey, true);
    window.addEventListener('pointerdown', this.onSearchAway, true);
    setAttr(this.search, 'placeholder', t('Press the key combination to look for. Esc cancels.'));
    this.search.value = '';
    this.query = '';
    this.chord = null;
    this.refresh();
  }

  private stopKeySearch(): void {
    if (!this.listeningKey) return;
    this.listeningKey = false;
    window.removeEventListener('keydown', this.onSearchKey, true);
    window.removeEventListener('pointerdown', this.onSearchAway, true);
    this.keyRelease?.();
    this.keyRelease = null;
    setAttr(this.search, 'placeholder', t('Search actions or keys'));
  }

  private readonly onSearchKey = (e: KeyboardEvent): void => {
    if (!this.listeningKey) return;
    if (!this.visible()) {
      this.stopKeySearch();
      return;
    }
    if (e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      this.stopKeySearch();
      this.refresh();
      return;
    }
    const binding = shortcuts.parse(e);
    if (!binding) return;
    this.swallow.add(e.code);
    this.stopKeySearch();
    this.chord = binding;
    this.search.value = shortcuts.format(binding);
    setStyleVar(this.list, 'min-height', getComputedStyle(this.list).height);
    this.refresh();
  };

  private readonly onSearchAway = (e: PointerEvent): void => {
    if (e.target instanceof Node && this.keyBtn.contains(e.target)) return;
    this.stopKeySearch();
    this.refresh();
  };

  private exportFile(): void {
    const blob = new Blob([shortcuts.exportJson()], { type: 'application/json' });
    if (bridge()) {
      void androidBlob(blob, 'formcraft-shortcuts.json').then(
        (name) => this.say(name ? t('Shortcuts exported.') : ''),
        (err: unknown) => this.say(failure(err)),
      );
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'formcraft-shortcuts.json';
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.say(t('Shortcuts exported.'));
  }

  private async readImport(): Promise<void> {
    const file = this.importFile.files?.[0];
    this.importFile.value = '';
    if (!file) return;
    try {
      const n = shortcuts.importJson(await file.text());
      this.endAll();
      this.say(fill(t('Imported {n} custom shortcuts.'), { n: String(n) }));
    } catch {
      this.say(t('That file is not a FormCraft shortcuts file.'));
    }
    this.refresh();
  }

  private toggleRecord(action: string, mode: Mode): void {
    if (!action) return;
    const a = this.active;
    if (a?.kind === 'record' && a.action === action && a.mode === mode) {
      this.cancelRecord();
      return;
    }
    this.endAll();
    this.active = { kind: 'record', action, mode };
    this.startListening();
    this.refresh();
  }

  private startListening(): void {
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('pointerdown', this.onPointer, true);
    window.addEventListener('blur', this.onAway);
    document.addEventListener('visibilitychange', this.onAway);
    if (!this.upBound) {
      this.upBound = true;
      window.addEventListener('keyup', this.onKeyUp, true);
    }
    this.release = holdSuspend();
    this.watch = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last && !last.isIntersecting) this.cancelRecord();
    });
    this.watch.observe(this.el);
  }

  private stopListening(): void {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('pointerdown', this.onPointer, true);
    window.removeEventListener('blur', this.onAway);
    document.removeEventListener('visibilitychange', this.onAway);
    this.watch?.disconnect();
    this.watch = null;
    this.release?.();
    this.release = null;
  }

  private endAll(): void {
    this.stopKeySearch();
    this.stopListening();
    this.active = null;
  }

  private cancelRecord(): void {
    if (this.active?.kind !== 'record') {
      this.stopListening();
      return;
    }
    this.endAll();
    this.refresh();
  }

  private commit(a: Recording, binding: string): void {
    this.endAll();
    const entry = shortcuts.entry(a.action);
    if (!entry || !commands.get(a.action)) {
      this.refresh();
      return;
    }
    const key = shortcuts.format(binding);
    const unchanged = a.mode === 'add' ? entry.bindings.includes(binding) : entry.bindings.length === 1 && entry.bindings[0] === binding;
    if (unchanged) {
      this.say(fill(t('{key} is already set for this action.'), { key }));
      this.refresh();
      return;
    }
    if (this.clashes(binding, entry.surface, a.action).length) {
      this.active = { kind: 'conflict', action: a.action, mode: a.mode, binding };
      this.refresh();
      this.rowNode(a.action)?.querySelector<HTMLElement>('[data-do="cancel"]')?.focus();
      return;
    }
    this.apply(a.action, a.mode, binding, []);
    this.refresh();
  }

  private apply(action: string, mode: Mode, binding: string, from: string[]): void {
    this.writing = true;
    try {
      for (const other of from) {
        const o = shortcuts.entry(other);
        if (o) shortcuts.set(other, o.bindings.filter((b) => b !== binding));
      }
      const current = shortcuts.bindings(action).filter((b) => b !== binding);
      shortcuts.set(action, mode === 'add' ? [...current, binding] : [binding]);
    } finally {
      this.writing = false;
    }
    const key = shortcuts.format(binding);
    const name = plain(liveLabel(action) ?? action);
    if (from.length) {
      const names = from.map((a) => plain(liveLabel(a) ?? a)).join(', ');
      this.say(fill(t('{key} moved from {names} to {name}.'), { key, names, name }));
    } else {
      this.say(fill(t('{key} assigned to {name}.'), { key, name }));
    }
  }

  private force(): void {
    const a = this.active;
    if (a?.kind !== 'conflict') return;
    const entry = shortcuts.entry(a.action);
    this.active = null;
    if (entry) this.apply(a.action, a.mode, a.binding, this.clashes(a.binding, entry.surface, a.action));
    this.refresh();
    this.focusRecord(a.action);
  }

  private dismiss(): void {
    const a = this.active;
    if (a?.kind !== 'conflict') return;
    this.active = null;
    this.refresh();
    this.focusRecord(a.action);
  }

  private remove(action: string, binding: string): void {
    const entry = shortcuts.entry(action);
    if (!entry || !binding) return;
    const chip = this.rowNode(action)?.querySelector<HTMLElement>(`.fc-kb-chip[data-key="${CSS.escape(binding)}"]`);
    const hadFocus = !!chip && chip.contains(document.activeElement);
    this.writing = true;
    try {
      shortcuts.set(action, entry.bindings.filter((b) => b !== binding));
    } finally {
      this.writing = false;
    }
    this.refresh();
    if (hadFocus) this.focusRecord(action);
  }

  private resetOne(action: string): void {
    if (this.active?.action === action) this.endAll();
    shortcuts.revert(action);
    this.refresh();
  }

  private resetSection(surface: Surface): void {
    this.endAll();
    shortcuts.resetSurface(surface);
    this.refresh();
  }

  private toggleSection(surface: Surface): void {
    if (this.collapsed.has(surface)) this.collapsed.delete(surface);
    else this.collapsed.add(surface);
    this.refresh();
  }

  private resetAll(): void {
    if (!this.armed) {
      this.armed = true;
      window.clearTimeout(this.armTimer);
      this.armTimer = window.setTimeout(() => this.disarm(), DISARM_MS);
      this.refresh();
      return;
    }
    this.armed = false;
    window.clearTimeout(this.armTimer);
    this.endAll();
    shortcuts.resetAll();
    this.say(t('All shortcuts are back to the preset.'));
    this.refresh();
  }

  private disarm(): void {
    if (!this.armed) return;
    this.armed = false;
    window.clearTimeout(this.armTimer);
    this.refresh();
  }

  private say(message: string): void {
    setText(this.status, message);
    window.clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => setText(this.status, ''), STATUS_MS);
  }
}
