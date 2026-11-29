import type { ShellMounts } from '../app';
import { commands } from '../engine/commands';
import { CaptionButtons } from './caption-buttons';
import { DocTabs } from './doc-tabs';
import { MenuBar } from './menu';
import { buildMenus, registerEditCommands, registerMenusInWindow } from './menus';
import { NativeMenus, wantsNativeMenus } from './native-menu';
import { SaveLabel } from './save-label';
import { TitleTools } from './titlebar-tools';
import '../styles/menu.css';
import '../styles/titlebar.css';

export interface TitleBarHandle {
  refresh(): void;
  setDocument(name: string | null, modified: boolean): void;
  setRenamer(fn: ((name: string) => boolean | Promise<boolean>) | null): void;
}

let mounted: TitleBarHandle | null = null;

export const titleBar = (): TitleBarHandle | null => mounted;

export function mountTitleBar(m: ShellMounts): TitleBarHandle {
  if (mounted) return mounted;
  registerEditCommands();
  registerMenusInWindow();
  new CaptionButtons(m.titlebar);
  const tools = new TitleTools(m.titleTools);
  const tabs = new DocTabs(m.tabs, m.docTitle);
  const saved = new SaveLabel();
  m.docTitle.after(saved.el);
  new MenuBar(m.menubar, buildMenus());
  let native: NativeMenus | null = null;
  if (wantsNativeMenus()) {
    native = new NativeMenus(() => buildMenus(true));
    void native.build().catch(() => undefined);
    commands.on('change', () => native?.refresh());
  }
  mounted = {
    refresh: () => {
      tools.refresh();
      native?.refresh();
    },
    setDocument: (name, modified) => {
      tabs.setDocument(name, modified);
      saved.setDirty(modified);
    },
    setRenamer: (fn) => tabs.setRenamer(fn),
  };
  return mounted;
}
