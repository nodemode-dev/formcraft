import '../styles/keybinds.css';
import '../styles/keybinds-more.css';
import { commands } from '../engine/commands';
import { sceneAction } from '../engine/scene/actions';
import { PRESETS, shortcuts } from '../engine/shortcuts';
import { el, patchList, q, setAttr, setClass, setHidden, setHtml, setText } from './dom';
import { ICONS, icon } from './icons';
import { onLanguage, t } from './i18n';
import { activeSurface, isHoldSuspended, keycapsHtml, liveActions, liveLabel, surfaceTitle } from './keyview';
import { loadPrefs } from './prefs';

Object.assign(ICONS, {
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.8h6l-.9 5.6 3.1 3.4H6.8l3.1-3.4z"/><path d="M12 12.8v7.4"/></svg>',
});

const holdMs = (): number => loadPrefs().cheatsheetHoldSec * 1000;
const MOD_CODES_MAC = new Set(['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);
const MOD_CODES_PLAIN = new Set(['ControlLeft', 'ControlRight']);

interface SheetRow {
  action: string;
  label: string;
  bindings: string[];
  enabled: boolean;
}

interface SheetGroup {
  key: string;
  title: string;
  rows: SheetRow[];
}

let mounted = false;

function recording(): boolean {
  const cmd = commands.get('scene.mode');
  return cmd !== undefined && commands.checked(cmd);
}

function typingNow(): boolean {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement)) return false;
  if (a.isContentEditable) return true;
  if (a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return true;
  return a instanceof HTMLInputElement && !/^(button|checkbox|radio|range|color|file|submit|reset|image)$/.test(a.type);
}

function collect(query: string): SheetGroup[] {
  const surface = activeSurface();
  const order = surface === 'global' ? ['global' as const] : [surface, 'global' as const];
  const groups = new Map<string, SheetGroup>();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const record = surface === 'scene' && recording();
  for (const s of order) {
    for (const a of liveActions(s)) {
      if (!a.bindings.length) continue;
      const cmd = commands.get(a.action);
      const label = liveLabel(a.action);
      if (!cmd || label === null) continue;
      if (s === 'scene' && !words.length) {
        const gate = sceneAction(a.action)?.gate ?? [];
        if ((record && gate.includes('build')) || (!record && gate.includes('record'))) continue;
      }
      if (words.length) {
        const hay = [label, a.group, ...a.bindings.map((b) => shortcuts.format(b))].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
      }
      const name = a.group || 'Other';
      let g = groups.get(name);
      if (!g) {
        g = { key: name, title: t(name), rows: [] };
        groups.set(name, g);
      }
      g.rows.push({ action: a.action, label, bindings: a.bindings, enabled: commands.enabled(cmd) });
    }
  }
  return Array.from(groups.values());
}

const GROUP_HTML = '<section class="fc-sheet-group"><h3 class="fc-sheet-group-title"></h3><ul class="fc-sheet-list"></ul></section>';
const ROW_HTML = '<li class="fc-sheet-row"><span class="fc-sheet-name"></span><span class="fc-sheet-keys"></span></li>';

export function mountCheatsheet(): void {
  if (mounted) return;
  mounted = true;

  const host = document.getElementById('overlay-root') ?? document.body;
  const root = el(
    `<div class="fc-sheet" hidden aria-hidden="true"><div class="fc-sheet-card">` +
      `<div class="fc-sheet-head"><span class="fc-sheet-title" data-en="Keyboard shortcuts">${t('Keyboard shortcuts')}</span>` +
      `<label class="fc-sheet-find">${icon('search', 14)}<input class="cv-input" type="text" spellcheck="false" autocomplete="off" data-en-ph="Search shortcuts" placeholder="${t('Search shortcuts')}" aria-label="${t('Search shortcuts')}"></label>` +
      `<span class="fc-sheet-tools"><span class="fc-sheet-meta"></span>` +
      `<button class="fc-sheet-pin" type="button" aria-pressed="false">${icon('pin', 14)}<span class="fc-sheet-pin-text"><span data-en="Keep open">${t('Keep open')}</span><span data-en="Esc to close">${t('Esc to close')}</span></span></button>` +
      `</span></div>` +
      `<div class="fc-sheet-groups"></div>` +
      `<p class="fc-sheet-empty" hidden data-en="No shortcuts are set for this area.">${t('No shortcuts are set for this area.')}</p>` +
      `<div class="fc-sheet-foot"><span data-en="Hold Ctrl or Cmd to peek. Press ? or choose Help, Shortcut Cheatsheet to keep it open.">${t('Hold Ctrl or Cmd to peek. Press ? or choose Help, Shortcut Cheatsheet to keep it open.')}</span>` +
      `<button class="cv-btn fc-sheet-custom" type="button" data-en="Change shortcuts">${t('Change shortcuts')}</button></div>` +
      `</div></div>`,
  );
  host.appendChild(root);
  const meta = q(root, '.fc-sheet-meta');
  const card = q(root, '.fc-sheet-card');
  const pin = q<HTMLButtonElement>(root, '.fc-sheet-pin');
  const groupsEl = q(root, '.fc-sheet-groups');
  const empty = q(root, '.fc-sheet-empty');
  const find = q<HTMLInputElement>(root, '.fc-sheet-find input');

  let timer: number | null = null;
  let shown = false;
  let pinned = false;
  let dragging = false;
  let returnTo: HTMLElement | null = null;

  const renderRow = (node: HTMLElement, row: SheetRow): void => {
    setText(q(node, '.fc-sheet-name'), row.label);
    setClass(node, 'is-off', !row.enabled);
    const html = row.bindings.map((b) => `<span class="fc-keyset">${keycapsHtml(b)}</span>`).join('');
    setHtml(q(node, '.fc-sheet-keys'), html, `${shortcuts.isMac ? 'm' : 'p'}|${row.bindings.join('|')}`);
  };

  const makeRow = (row: SheetRow): HTMLElement => {
    const node = el(ROW_HTML);
    renderRow(node, row);
    return node;
  };

  const renderGroup = (node: HTMLElement, g: SheetGroup): void => {
    setText(q(node, '.fc-sheet-group-title'), g.title);
    patchList(q(node, '.fc-sheet-list'), g.rows, { key: (r) => r.action, create: makeRow, update: renderRow });
  };

  const render = (): void => {
    const groups = collect(find.value.trim());
    const preset = PRESETS.find((p) => p.id === shortcuts.preset)?.label ?? '';
    const mode = activeSurface() === 'scene' ? ` · ${t(recording() ? 'Record mode' : 'Build mode')}` : '';
    setText(meta, `${surfaceTitle(activeSurface())}${mode} · ${t(preset)}`);
    setHidden(empty, groups.length > 0);
    patchList(groupsEl, groups, {
      key: (g) => g.key,
      create: (g) => {
        const node = el(GROUP_HTML);
        renderGroup(node, g);
        return node;
      },
      update: renderGroup,
    });
  };

  const show = (): void => {
    if (shown) return;
    shown = true;
    find.value = '';
    render();
    setHidden(root, false);
    requestAnimationFrame(() => {
      if (shown) root.classList.add('is-in');
    });
  };

  const hide = (): void => {
    if (!shown) return;
    shown = false;
    root.classList.remove('is-in');
    setHidden(root, true);
  };

  const cancel = (): void => {
    if (pinned) return;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    hide();
  };

  const setPinned = (on: boolean): void => {
    if (pinned === on) return;
    pinned = on;
    if (on && timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    setClass(root, 'is-pinned', on);
    setClass(pin, 'is-on', on);
    setAttr(pin, 'aria-pressed', String(on));
    setAttr(root, 'aria-hidden', on ? 'false' : 'true');
    if (on) {
      const at = document.activeElement;
      returnTo = at instanceof HTMLElement && at !== document.body ? at : null;
      show();
      find.focus({ preventScroll: true });
    } else {
      hide();
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      returnTo = null;
    }
  };

  const blocked = (): boolean => isHoldSuspended() || dragging || typingNow();

  const arm = (): void => {
    if (timer !== null || shown || blocked()) return;
    timer = window.setTimeout(() => {
      timer = null;
      if (!blocked()) show();
    }, holdMs());
  };

  find.addEventListener('input', render);
  q<HTMLButtonElement>(root, '.fc-sheet-custom').addEventListener('click', () => {
    setPinned(false);
    void commands.run('shortcuts');
  });
  commands.register({
    id: 'cheatsheet',
    label: () => t('Shortcut Cheatsheet'),
    group: 'Help',
    keys: ['Shift+Slash'],
    description: 'Show the shortcuts that work in the open studio and mode. Press Esc to close it.',
    run: () => setPinned(!pinned),
  });

  const isModKey = (e: KeyboardEvent): boolean => (shortcuts.isMac ? MOD_CODES_MAC : MOD_CODES_PLAIN).has(e.code);
  const modHeld = (e: KeyboardEvent): boolean => (shortcuts.isMac ? e.metaKey : e.ctrlKey);
  const alone = (e: KeyboardEvent): boolean => !e.altKey && !e.shiftKey && !(shortcuts.isMac ? e.ctrlKey : e.metaKey);

  pin.addEventListener('click', () => setPinned(!pinned));

  window.addEventListener(
    'keydown',
    (e) => {
      if (pinned) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setPinned(false);
        }
        return;
      }
      if (!isModKey(e)) {
        cancel();
        return;
      }
      if (e.repeat) return;
      if (alone(e)) arm();
      else cancel();
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (isModKey(e) || !modHeld(e)) cancel();
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.buttons !== 0 && !(e.target instanceof Node && card.contains(e.target))) dragging = true;
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (dragging && e.buttons === 0) dragging = false;
    },
    { capture: true, passive: true },
  );
  for (const type of ['pointerup', 'pointercancel', 'dragend'] as const) {
    window.addEventListener(type, () => (dragging = false), { capture: true, passive: true });
  }
  window.addEventListener('blur', () => {
    dragging = false;
    cancel();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
  for (const type of ['pointerdown', 'wheel', 'contextmenu'] as const) {
    window.addEventListener(
      type,
      (e) => {
        if (e.target instanceof Node && card.contains(e.target)) return;
        cancel();
      },
      { capture: true, passive: true },
    );
  }

  onLanguage(() => {
    if (shown) render();
  });
  shortcuts.on('change', () => {
    if (shown) render();
  });
}
