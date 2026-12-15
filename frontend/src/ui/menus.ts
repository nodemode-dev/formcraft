import { commands, type Command } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { studios } from '../engine/studios';
import { isMac } from './dom';
import { demoIds, registerHelpCommands } from './help/help-commands';
import { t } from './i18n';
import { openLibraryBrowser } from './library/library-modal';
import type { MenuDef, MenuItem } from './menu';
import { MENUS_IN_WINDOW_KEY, inTauri, menusInWindow, runTextEdit, textFieldFocused } from './native-menu';
import { recentIds, registerFileCommands } from './projects/file-commands';
import { softenLaterTools } from './projects/tiles';
import { toast } from './toasts';
import { openUploadDialog } from './upload/upload-dialog';

export function registerMissing(list: Command[]): void {
  const fresh = list.filter((c) => !commands.get(c.id));
  if (!fresh.length) return;
  commands.register(fresh);
  shortcuts.adopt(fresh);
}

export function registerEditCommands(): void {
  const edit = (id: string, label: string, keys: string[]): Command => ({
    id,
    label,
    keys,
    group: 'Edit',
    enabled: textFieldFocused,
    run: () => runTextEdit(id),
  });
  registerMissing([
    edit('undo', 'Undo', ['Mod+KeyZ']),
    edit('redo', 'Redo', ['Mod+Shift+KeyZ', 'Mod+KeyY']),
    edit('cut', 'Cut', ['Mod+KeyX']),
    edit('copy', 'Copy', ['Mod+KeyC']),
    edit('paste', 'Paste', ['Mod+KeyV']),
    edit('select-all', 'Select All', ['Mod+KeyA']),
  ]);
}

export function registerMenusInWindow(): void {
  registerMissing([
    {
      id: 'menus-in-window',
      label: 'Menus in Window',
      group: 'View',
      enabled: () => inTauri() && isMac,
      checked: menusInWindow,
      run: () => {
        const next = !menusInWindow();
        try {
          localStorage.setItem(MENUS_IN_WINDOW_KEY, next ? '1' : '0');
        } catch {
          return;
        }
        toast(t(next ? 'The menus stay in the window from the next start.' : 'The menus go to the menu bar from the next start.'), 'info', { key: 'menus-in-window' });
        commands.refresh();
      },
    },
  ]);
}

export function registerLibraryCommands(): void {
  registerMissing([
    { id: 'upload-files', label: 'Upload Files...', group: 'File', run: () => void openUploadDialog() },
    { id: 'browse-library', label: 'Browse Library...', group: 'Go', keys: ['Mod+Shift+KeyL'], run: () => openLibraryBrowser() },
  ]);
}

const studioIds = (): string[] => studios.roots().filter((s) => s.kind === 'studio').map((s) => `studio-${s.id}`);
const pageIds = (): string[] => studios.pages('create').map((s) => `page-${s.id}`);
const toolIds = (): string[] => studios.all().filter((s) => s.kind === 'tool').map((s) => `tool-${s.id}`);

export function buildMenus(native = false): MenuDef[] {
  registerLibraryCommands();
  softenLaterTools();
  registerFileCommands();
  registerHelpCommands();
  const file = (): MenuItem[] => [
    'new', 'open', { label: 'Open Recent', items: recentIds() }, '-',
    'save', 'saveAs', 'saveCopy', '-', 'exportOutput', 'revealProject', 'openOutputFolder', '-',
    'import', 'upload-files', '-', 'closeProject', ...(native ? [] : ['-', 'settings', '-', 'quit']),
  ];
  return [
    { label: 'File', items: file },
    { label: 'Edit', items: ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'select-all'] },
    { label: 'View', items: ['view-agents', 'view-panels', 'show-library', '-', 'view-terminal', 'new-terminal', 'claude-code', 'view-assistant', '-', 'zoom-in', 'zoom-out', 'zoom-reset', '-', 'theme-toggle', 'custom-title-bar', 'menus-in-window'] },
    { label: 'Studio', items: () => [...studioIds(), '-', 'library'] },
    { label: 'Create', items: pageIds },
    { label: 'Tools', items: toolIds },
    { label: 'Window', items: ['home', 'browse-library', '-', 'window-minimize', 'window-maximize', '-', 'jobs-toggle'] },
    { label: 'Help', items: () => ['welcome', 'tour-studio', '-', 'cheatsheet', 'shortcuts', 'search-commands', ...(demoIds().length ? [{ label: 'Open a Demo', items: demoIds() }] : []), '-', 'whats-new', 'report-problem', 'show-logs', '-', 'about'] },
  ];
}
