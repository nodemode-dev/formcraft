import { q, setAttr, setDisabled, setHidden, setText, setTitle, setValue } from '../dom';
import { onLanguage, t } from '../i18n';
import type { EditFiles } from './files';
import { FAMILY_APPS, appState, onAppsChange, refreshApps, type FamilyApp } from './handoff';
import type { EditShell } from './skeleton';

export interface HeaderDeps {
  files: EditFiles;
  exporting(): boolean;
  openExport(): void;
  cancelExport(): void;
  exitProject(): void;
  openShortcuts(): void;
  handoff(app: FamilyApp): void;
  canHandoff(): boolean;
}

export interface HeaderApi {
  paint(): void;
  say(text: string): void;
}

const SAY_MS = 4000;

export function mountHeader(shell: EditShell, deps: HeaderDeps): HeaderApi {
  const { head } = shell;
  const { files } = deps;
  const input = q<HTMLInputElement>(head, '.fc-ed-name');
  const status = q(head, '.fc-ed-status');
  const exportBtn = q<HTMLButtonElement>(head, '.fc-ed-export');
  const menuBtn = q<HTMLButtonElement>(head, '.fc-ed-menu-btn');
  const menu = q(head, '.fc-ed-menu');
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('.fc-ed-menu-item'));
  let said = '';
  let sayTimer = 0;

  const paint = (): void => {
    const locked = deps.exporting();
    setValue(input, files.name);
    setDisabled(input, locked || files.unreadable !== null);
    const live = files.busy ? t('Saving...') : files.dirty ? t('Unsaved changes') : files.id !== null ? t('All changes saved') : '';
    setText(status, said || live);
    setDisabled(exportBtn, files.unreadable !== null);
    setAttr(exportBtn, 'aria-busy', String(locked));
    setDisabled(menuBtn, locked);
    for (const item of items) {
      const app = item.dataset.menu as FamilyApp;
      if (FAMILY_APPS.includes(app)) {
        const state = appState(app);
        const clip = deps.canHandoff();
        setDisabled(item, locked || !state.found || !clip);
        setTitle(item, !state.found ? state.reason : clip ? '' : t('Select one clip with media first.'));
      } else {
        setDisabled(item, locked && item.dataset.menu !== 'shortcuts');
      }
    }
    if (locked) closeMenu(false);
  };

  const commit = (): void => {
    const raw = input.value.trim();
    if (!raw || raw === files.name) {
      input.value = files.name;
      return;
    }
    void files.rename(raw).then((ok) => {
      if (!ok) input.value = files.name;
      paint();
    });
  };

  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      input.value = files.name;
      input.blur();
    }
  });
  input.addEventListener('blur', commit);

  const closeMenu = (focus: boolean): void => {
    if (menu.hidden) return;
    setHidden(menu, true);
    setAttr(menuBtn, 'aria-expanded', 'false');
    if (focus) menuBtn.focus({ preventScroll: true });
  };
  const openMenu = (): void => {
    refreshApps();
    paint();
    setHidden(menu, false);
    setAttr(menuBtn, 'aria-expanded', 'true');
    items.find((i) => !i.disabled)?.focus({ preventScroll: true });
  };

  menuBtn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu(false)));
  menu.addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-ed-menu-item') : null;
    if (!item || item.disabled) return;
    closeMenu(false);
    const id = item.dataset.menu;
    if (id === 'exit') deps.exitProject();
    else if (id === 'shortcuts') deps.openShortcuts();
    else if (id === 'formcut' || id === 'formvfx') deps.handoff(id);
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const live = items.filter((i) => !i.disabled);
    if (!live.length) return;
    const at = live.indexOf(document.activeElement as HTMLButtonElement);
    const next = (at + (e.key === 'ArrowDown' ? 1 : live.length - 1)) % live.length;
    live[next].focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && e.target instanceof Node && !menu.contains(e.target) && !menuBtn.contains(e.target)) closeMenu(false);
  });

  exportBtn.addEventListener('click', () => (deps.exporting() ? deps.cancelExport() : deps.openExport()));

  files.on(paint);
  onAppsChange(paint);
  onLanguage(paint);
  paint();

  return {
    paint,
    say(text: string): void {
      window.clearTimeout(sayTimer);
      said = text;
      paint();
      if (text) {
        sayTimer = window.setTimeout(() => {
          said = '';
          paint();
        }, SAY_MS);
      }
    },
  };
}
