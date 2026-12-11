import { checkRow } from './controls';
import { setHidden } from './dom';
import { t } from './i18n';
import { inDesktop, invokeHost } from './prefs';
import { toast } from './toasts';

interface Status { outcome: string; appimage: boolean; enabled: boolean; path: string }

const listeners = new Set<(s: Status) => void>();
let last: Status | null = null;

function tell(s: Status): void {
  last = s;
  for (const fn of listeners) fn(s);
}

export async function setDesktopEntry(on: boolean): Promise<void> {
  if (!inDesktop()) return;
  try {
    tell(await invokeHost<Status>('desktop_entry_set', { on }));
  } catch {
    toast(t('The applications menu entry could not be changed.'), 'error', { key: 'desktop-entry' });
    if (last) tell(last);
  }
}

export function startDesktopEntry(): void {
  if (!inDesktop()) return;
  void invokeHost<Status>('desktop_entry_status').then((s) => {
    tell(s);
    if (s.outcome !== 'added') return;
    toast(t('formcraft was added to your applications menu. You can remove it now or turn this off at any time in Preferences.'), 'info', {
      key: 'desktop-entry',
      actions: [{ label: t('Remove'), run: () => void setDesktopEntry(false) }],
    });
  }).catch(() => undefined);
}

export function desktopEntryRow(): HTMLElement {
  const row = checkRow('Add to the applications menu (AppImage)', (on) => void setDesktopEntry(on));
  setHidden(row.el, true);
  const paint = (s: Status): void => {
    row.set(s.enabled);
    setHidden(row.el, !s.appimage);
  };
  listeners.add(paint);
  if (last) paint(last);
  return row.el;
}
