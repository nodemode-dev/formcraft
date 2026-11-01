import type { CheckMenuItem, MenuItem as NativeItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu';
import { commands } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { isMac } from './dom';
import { onLanguage, t } from './i18n';
import { itemsOf, type MenuDef, type MenuItem } from './menu';
import { APP_NAME } from '../version';

export const MENUS_IN_WINDOW_KEY = 'formcraft.menusInWindow';

export const inTauri = (): boolean => '__TAURI_INTERNALS__' in window;

export function menusInWindow(): boolean {
  try {
    return localStorage.getItem(MENUS_IN_WINDOW_KEY) === '1';
  } catch {
    return false;
  }
}

export const wantsNativeMenus = (): boolean => inTauri() && isMac && !menusInWindow();

const KEY_NAMES: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
  Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab',
  Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

const MOD_NAMES: Record<string, string> = { Mod: 'CmdOrCtrl', Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift' };

export function accelerator(binding: string | undefined): string | null {
  if (!binding) return null;
  const parts = binding.split('+');
  const code = parts.pop() ?? '';
  const out: string[] = [];
  for (const p of parts) {
    const name = MOD_NAMES[p];
    if (!name) return null;
    out.push(name);
  }
  if (/^Key[A-Z]$/.test(code)) out.push(code.slice(3));
  else if (/^Digit\d$/.test(code)) out.push(code.slice(5));
  else if (/^F([1-9]|1[0-2])$/.test(code)) out.push(code);
  else if (KEY_NAMES[code]) out.push(KEY_NAMES[code]);
  else return null;
  return out.join('+');
}

export const TEXT_EDITS: ReadonlySet<string> = new Set(['undo', 'redo', 'cut', 'copy', 'paste', 'select-all']);

const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image']);

export function textFieldFocused(): boolean {
  const a = document.activeElement;
  if (a instanceof HTMLTextAreaElement) return !a.readOnly && !a.disabled;
  if (a instanceof HTMLInputElement) return !NOT_TEXT.has(a.type) && !a.readOnly && !a.disabled;
  return a instanceof HTMLElement && a.isContentEditable;
}

function domEdit(action: string): void {
  const a = document.activeElement;
  if (action === 'select-all') {
    if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) a.select();
    else document.execCommand('selectAll');
    return;
  }
  if (action === 'paste') {
    const read = navigator.clipboard?.readText?.bind(navigator.clipboard);
    if (read) {
      void read()
        .then((text) => {
          document.execCommand('insertText', false, text);
        })
        .catch(() => {
          document.execCommand('paste');
        });
      return;
    }
    document.execCommand('paste');
    return;
  }
  document.execCommand(action);
}

export function runTextEdit(action: string): void {
  if (inTauri() && isMac) {
    void import('@tauri-apps/api/core')
      .then((m) => m.invoke('text_edit', { action }))
      .catch(() => domEdit(action));
    return;
  }
  domEdit(action);
}

type Entry = Submenu | NativeItem | PredefinedMenuItem | CheckMenuItem;
type Live = { setEnabled(on: boolean): Promise<void>; setChecked?(on: boolean): Promise<void> };

export class NativeMenus {
  private items: Array<{ id: string; item: Live }> = [];
  private building = false;
  private again = false;
  private stateTimer = 0;
  private buildTimer = 0;

  constructor(private readonly menus: () => MenuDef[]) {
    for (const ev of ['pointerup', 'keyup', 'focusin', 'focusout'] as const) {
      window.addEventListener(ev, () => {
        if (this.items.length) this.refresh();
      }, { passive: true });
    }
    onLanguage(() => this.rebuild());
    shortcuts.on('change', () => this.rebuild());
  }

  async build(): Promise<void> {
    if (this.building) {
      this.again = true;
      return;
    }
    this.building = true;
    try {
      const api = await import('@tauri-apps/api/menu');
      const live: typeof this.items = [];
      const make = async (spec: MenuItem): Promise<Entry | null> => {
        if (spec === '-') return api.PredefinedMenuItem.new({ item: 'Separator' });
        if (typeof spec === 'object') {
          const inner = (await Promise.all(spec.items.map(make))).filter((x): x is Entry => x !== null);
          return api.Submenu.new({ text: t(spec.label), items: inner });
        }
        const cmd = commands.get(spec);
        if (!cmd) return null;
        const acc = accelerator(shortcuts.bindings(spec)[0]);
        const opts = {
          text: t(commands.label(cmd)),
          enabled: this.enabled(spec),
          action: () => {
            void commands.run(spec);
            this.refresh();
          },
        };
        let item: CheckMenuItem | NativeItem;
        if (cmd.checked) {
          const withState = { ...opts, checked: commands.checked(cmd) };
          try {
            item = await api.CheckMenuItem.new(acc ? { ...withState, accelerator: acc } : withState);
          } catch {
            item = await api.CheckMenuItem.new(withState);
          }
        } else {
          try {
            item = await api.MenuItem.new(acc ? { ...opts, accelerator: acc } : opts);
          } catch {
            item = await api.MenuItem.new(opts);
          }
        }
        live.push({ id: spec, item });
        return item;
      };
      const appItems: Entry[] = [];
      if (commands.get('about')) {
        const about = await make('about');
        if (about) appItems.push(about);
      } else {
        appItems.push(await api.PredefinedMenuItem.new({ item: { About: { name: APP_NAME } }, text: t('About formcraft') }));
      }
      appItems.push(await api.PredefinedMenuItem.new({ item: 'Separator' }));
      if (commands.get('settings')) {
        const prefs = await make('settings');
        if (prefs) appItems.push(prefs);
        appItems.push(await api.PredefinedMenuItem.new({ item: 'Separator' }));
      }
      appItems.push(await api.PredefinedMenuItem.new({ item: 'Hide' }));
      appItems.push(await api.PredefinedMenuItem.new({ item: 'Quit' }));
      const top: Entry[] = [await api.Submenu.new({ text: APP_NAME, items: appItems })];
      for (const def of this.menus()) {
        const list = itemsOf(def);
        const inner = (await Promise.all(list.map(make))).filter((x): x is Entry => x !== null);
        top.push(await api.Submenu.new({ text: t(def.label), items: inner }));
      }
      const menu = await api.Menu.new({ items: top });
      await menu.setAsAppMenu();
      this.items = live;
      document.documentElement.classList.add('has-native-menus');
    } finally {
      this.building = false;
      if (this.again) {
        this.again = false;
        void this.build().catch(() => undefined);
      }
    }
  }

  rebuild(): void {
    if (!this.items.length) return;
    window.clearTimeout(this.buildTimer);
    this.buildTimer = window.setTimeout(() => void this.build().catch(() => undefined), 300);
  }

  private enabled(id: string): boolean {
    if (TEXT_EDITS.has(id) && textFieldFocused()) return true;
    const cmd = commands.get(id);
    return !!cmd && commands.enabled(cmd);
  }

  refresh(): void {
    if (this.stateTimer) return;
    this.stateTimer = window.setTimeout(() => {
      this.stateTimer = 0;
      for (const { id, item } of this.items) {
        const cmd = commands.get(id);
        if (!cmd) continue;
        void item.setEnabled(this.enabled(id)).catch(() => undefined);
        if (cmd.checked && item.setChecked) void item.setChecked(commands.checked(cmd)).catch(() => undefined);
      }
    }, 150);
  }
}
