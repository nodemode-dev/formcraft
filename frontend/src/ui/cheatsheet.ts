import '../styles/keybinds.css';
import { commands } from '../engine/commands';
import { PRESETS, shortcuts } from '../engine/shortcuts';
import { el, patchList, q, setClass, setHidden, setHtml, setText } from './dom';
import { onLanguage, t } from './i18n';
import { activeSurface, isHoldSuspended, keycapsHtml, liveActions, liveLabel, surfaceTitle } from './keyview';

const HOLD_MS = 1000;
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

function collect(): SheetGroup[] {
  const surface = activeSurface();
  const order = surface === 'global' ? ['global' as const] : [surface, 'global' as const];
  const groups = new Map<string, SheetGroup>();
  for (const s of order) {
    for (const a of liveActions(s)) {
      if (!a.bindings.length) continue;
      const cmd = commands.get(a.action);
      const label = liveLabel(a.action);
      if (!cmd || label === null) continue;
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
      `<div class="fc-sheet-head"><span class="fc-sheet-title" data-en="Keyboard shortcuts">${t('Keyboard shortcuts')}</span><span class="fc-sheet-meta"></span></div>` +
      `<div class="fc-sheet-groups"></div>` +
      `<p class="fc-sheet-empty" hidden data-en="No shortcuts are set for this area.">${t('No shortcuts are set for this area.')}</p>` +
      `</div></div>`,
  );
  host.appendChild(root);
  const meta = q(root, '.fc-sheet-meta');
  const groupsEl = q(root, '.fc-sheet-groups');
  const empty = q(root, '.fc-sheet-empty');

  let timer: number | null = null;
  let shown = false;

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
    const groups = collect();
    const preset = PRESETS.find((p) => p.id === shortcuts.preset)?.label ?? '';
    setText(meta, `${surfaceTitle(activeSurface())} · ${t(preset)}`);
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
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    hide();
  };

  const arm = (): void => {
    if (timer !== null || shown || isHoldSuspended()) return;
    timer = window.setTimeout(() => {
      timer = null;
      if (!isHoldSuspended()) show();
    }, HOLD_MS);
  };

  const isModKey = (e: KeyboardEvent): boolean => (shortcuts.isMac ? MOD_CODES_MAC : MOD_CODES_PLAIN).has(e.code);
  const modHeld = (e: KeyboardEvent): boolean => (shortcuts.isMac ? e.metaKey : e.ctrlKey);
  const alone = (e: KeyboardEvent): boolean => !e.altKey && !e.shiftKey && !(shortcuts.isMac ? e.ctrlKey : e.metaKey);

  window.addEventListener(
    'keydown',
    (e) => {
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
  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
  for (const type of ['pointerdown', 'wheel', 'contextmenu'] as const) window.addEventListener(type, cancel, { capture: true, passive: true });

  onLanguage(() => {
    if (shown) render();
  });
}
