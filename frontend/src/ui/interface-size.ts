import { loadPrefs } from './prefs';
import { UI_SCALE_EVENT, bootScale, readScale, setScale, syncScale } from './ui-scale';

const KEY = 'formai.uiScale';

function kept(): boolean {
  try { return localStorage.getItem(KEY) !== null; } catch { return true; }
}

function mark(scale: number): void {
  if ('__TAURI_INTERNALS__' in window) return;
  const root = document.documentElement;
  const want = scale === 1 ? '' : String(scale);
  if (root.style.getPropertyValue('--cv-zoom') === want) return;
  if (want) root.style.setProperty('--cv-zoom', want);
  else root.style.removeProperty('--cv-zoom');
  window.dispatchEvent(new Event('resize'));
}

export function startScale(): void {
  bootScale();
  mark(readScale());
  document.addEventListener(UI_SCALE_EVENT, (e) => mark((e as CustomEvent<{ scale: number }>).detail.scale));
  const older = loadPrefs().uiScale;
  if (!kept() && older !== 1) void setScale(older);
  else void syncScale();
}
