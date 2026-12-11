import { setClass } from './dom';
import { STORAGE_KEY as THEME_KEY, THEMES, readChoice, setTheme } from './themes';

export type PreviewQuality = 'low' | 'balanced' | 'high';

export interface Prefs {
  reopenLastStudio: boolean;
  enterToGenerate: boolean;
  matchSystem: boolean;
  themeLight: string;
  themeDark: string;
  uiScale: number;
  reduceMotion: boolean;
  rememberStudio: boolean;
  openAsTabs: boolean;
  defaultImageCount: number;
  confirmCostly: boolean;
  costlyUsd: number;
  comfyuiUrl: string;
  preferWebGpu: boolean;
  previewQuality: PreviewQuality;
  cheatsheetHoldSec: number;
}

export const HOLD_RANGE = { min: 1, max: 5, def: 1 } as const;
export const COSTLY_RANGE = { min: 0.05, max: 100 } as const;

export const PREFS_KEY = 'formcraft.prefs';
export const HOME_KEY = 'formcraft.home.autoShow';
export const RAIL_KEY = 'formcraft.prefsRailCollapsed';

export const UI_SCALES: ReadonlyArray<readonly [string, string]> = [
  ['0.8', '80%'],
  ['0.9', '90%'],
  ['1', '100%'],
  ['1.1', '110%'],
  ['1.25', '125%'],
  ['1.5', '150%'],
  ['1.75', '175%'],
  ['2', '200%'],
];

export const PREVIEW_QUALITIES: ReadonlyArray<readonly [PreviewQuality, string]> = [
  ['low', 'Low (fastest)'],
  ['balanced', 'Balanced'],
  ['high', 'High (sharpest)'],
];

export const DEFAULT_PREFS: Prefs = {
  reopenLastStudio: true,
  enterToGenerate: false,
  matchSystem: false,
  themeLight: 'light',
  themeDark: 'form-dark',
  uiScale: 1,
  reduceMotion: false,
  rememberStudio: true,
  openAsTabs: true,
  defaultImageCount: 1,
  confirmCostly: true,
  costlyUsd: 1,
  comfyuiUrl: '',
  preferWebGpu: true,
  previewQuality: 'balanced',
  cheatsheetHoldSec: HOLD_RANGE.def,
};

const SCALE_VALUES = UI_SCALES.map(([v]) => Number(v));
const QUALITY_IDS = PREVIEW_QUALITIES.map(([v]) => v);
const MAX_ADDRESS = 200;

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const flag = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const whole = (v: unknown, lo: number, hi: number, d: number): number => Math.round(num(v, lo, hi, d));
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);

function themeOf(v: unknown, light: boolean, d: string): string {
  return typeof v === 'string' && THEMES[v] && !!THEMES[v].light === light ? v : d;
}

function scaleOf(v: unknown, d: number): number {
  const n = num(v, SCALE_VALUES[0], SCALE_VALUES[SCALE_VALUES.length - 1], d);
  return SCALE_VALUES.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best), d);
}

export function cleanAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\/+$/, '');
  if (!text) return '';
  if (text.length > MAX_ADDRESS || /[\u0000-\u001f\u007f\s]/.test(text)) return null;
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? text : null;
  } catch {
    return null;
  }
}

function clean(raw: unknown): Prefs {
  const r = plain(raw) ? raw : {};
  const d = DEFAULT_PREFS;
  return {
    reopenLastStudio: flag(r.reopenLastStudio, d.reopenLastStudio),
    enterToGenerate: flag(r.enterToGenerate, d.enterToGenerate),
    matchSystem: flag(r.matchSystem, d.matchSystem),
    themeLight: themeOf(r.themeLight, true, d.themeLight),
    themeDark: themeOf(r.themeDark, false, d.themeDark),
    uiScale: scaleOf(r.uiScale, d.uiScale),
    reduceMotion: flag(r.reduceMotion, d.reduceMotion),
    rememberStudio: flag(r.rememberStudio, d.rememberStudio),
    openAsTabs: flag(r.openAsTabs, d.openAsTabs),
    defaultImageCount: whole(r.defaultImageCount, 1, 4, d.defaultImageCount),
    confirmCostly: flag(r.confirmCostly, d.confirmCostly),
    costlyUsd: Math.round(num(r.costlyUsd, COSTLY_RANGE.min, COSTLY_RANGE.max, d.costlyUsd) * 100) / 100,
    comfyuiUrl: cleanAddress(r.comfyuiUrl) ?? d.comfyuiUrl,
    preferWebGpu: flag(r.preferWebGpu, d.preferWebGpu),
    previewQuality: pick(r.previewQuality, QUALITY_IDS, d.previewQuality),
    cheatsheetHoldSec: whole(r.cheatsheetHoldSec, HOLD_RANGE.min, HOLD_RANGE.max, d.cheatsheetHoldSec),
  };
}

let memory: Prefs | null = null;
const listeners = new Set<(p: Prefs) => void>();

function readRaw(): string | null {
  try {
    return localStorage.getItem(PREFS_KEY);
  } catch {
    return null;
  }
}

export function loadPrefs(): Prefs {
  const raw = readRaw();
  if (raw === null) return memory ? { ...memory } : { ...DEFAULT_PREFS };
  try {
    return clean(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: Prefs): Prefs {
  const next = clean(p);
  const before = JSON.stringify(loadPrefs());
  const json = JSON.stringify(next);
  if (readRaw() !== json) {
    try {
      localStorage.setItem(PREFS_KEY, json);
      memory = null;
    } catch {
      memory = next;
    }
  }
  if (json !== before) {
    for (const fn of Array.from(listeners)) {
      try {
        fn({ ...next });
      } catch (err) {
        console.error('[prefs]', err);
      }
    }
  }
  return next;
}

export function updatePrefs(patch: Partial<Prefs>): Prefs {
  return savePrefs({ ...loadPrefs(), ...patch });
}

export function onPrefs(fn: (p: Prefs) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function homeAutoShow(): boolean {
  try {
    const v = localStorage.getItem(HOME_KEY);
    return v !== '0';
  } catch {
    return true;
  }
}

export function setHomeAutoShow(on: boolean): void {
  try {
    localStorage.setItem(HOME_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

export function clearStoredPreferences(): void {
  memory = null;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('formcraft.') || k === THEME_KEY) localStorage.removeItem(k);
  } catch {
    return;
  }
}

export const inDesktop = (): boolean => '__TAURI_INTERNALS__' in window;

export async function invokeHost<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

let scheme: MediaQueryList | null = null;
let schemeListener: (() => void) | null = null;
let followed = '';

function followSystemTheme(p: Prefs): void {
  const sig = `${p.matchSystem}|${p.themeLight}|${p.themeDark}`;
  if (sig === followed || typeof matchMedia !== 'function') return;
  followed = sig;
  scheme ??= matchMedia('(prefers-color-scheme: dark)');
  const mq = scheme;
  if (schemeListener) {
    mq.removeEventListener('change', schemeListener);
    schemeListener = null;
  }
  if (!p.matchSystem) return;
  const apply = (): void => {
    const id = mq.matches ? p.themeDark : p.themeLight;
    if (readChoice().theme !== id) setTheme(id);
  };
  schemeListener = apply;
  mq.addEventListener('change', apply);
  apply();
}

export function applyUiPrefs(p: Prefs): void {
  setClass(document.body, 'animations-disabled', p.reduceMotion);
  const zoom = p.uiScale === 1 ? '' : String(p.uiScale);
  const root = document.documentElement;
  if (root.style.zoom !== zoom) {
    root.style.zoom = zoom;
    if (zoom) root.style.setProperty('--cv-zoom', zoom);
    else root.style.removeProperty('--cv-zoom');
    window.dispatchEvent(new Event('resize'));
  }
  followSystemTheme(p);
}

let started = false;

export function startPrefs(): void {
  if (started) return;
  started = true;
  applyUiPrefs(loadPrefs());
  onPrefs(applyUiPrefs);
}
