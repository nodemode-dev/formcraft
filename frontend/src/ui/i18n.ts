export type LangCode = string;
type Table = Record<string, string>;

export const LANGUAGES: ReadonlyArray<readonly [LangCode, string]> = [['en', 'English']];

const LOADERS: Record<string, () => Promise<Table>> = {};
const RTL = new Set(['ar', 'he', 'fa', 'ur']);
const STORAGE_KEY = 'formcraft.language';

const tables = new Map<string, Table>([['en', {}]]);
const listeners = new Set<() => void>();
let current: LangCode = 'en';
let wanted: LangCode = 'en';

function savedLanguage(): LangCode {
  try {
    return localStorage.getItem(STORAGE_KEY) || 'en';
  } catch {
    return 'en';
  }
}

function parentOf(code: LangCode): LangCode | undefined {
  const dash = code.indexOf('-');
  return dash > 0 ? code.slice(0, dash) : undefined;
}

export const language = (): LangCode => current;

export function t(english: string): string {
  if (current === 'en') return english;
  const tail = english.endsWith('...') ? '...' : english.endsWith(':') && !english.endsWith('::') ? ':' : '';
  const base = tail ? english.slice(0, -tail.length) : english;
  const parent = parentOf(current);
  const look = (k: string): string | undefined => tables.get(current)?.[k] ?? (parent ? tables.get(parent)?.[k] : undefined);
  const hit = look(base);
  if (hit !== undefined) return `${hit}${tail}`;
  return (tail ? look(english) : undefined) ?? english;
}

export function tn(n: number, one: string, other: string): string {
  const form = t(n === 1 ? one : other);
  let shown = String(n);
  try {
    shown = new Intl.NumberFormat(current).format(n);
  } catch {
    shown = String(n);
  }
  return form.replace('{n}', shown);
}

export function registerTable(code: LangCode, table: Table): void {
  tables.set(code, { ...(tables.get(code) ?? {}), ...table });
}

export function registerLoader(code: LangCode, loader: () => Promise<Table>): void {
  LOADERS[code] = loader;
}

export function onLanguage(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function relabel(root: ParentNode): void {
  for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-en]'))) {
    const text = t(n.dataset.en ?? '');
    if (n.textContent !== text) n.textContent = text;
  }
  for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-en-title]'))) {
    const text = t(n.dataset.enTitle ?? '');
    if (n.title !== text) n.title = text;
    if (n.hasAttribute('aria-label') && n.getAttribute('aria-label') !== text) n.setAttribute('aria-label', text);
  }
  for (const n of Array.from(root.querySelectorAll<HTMLInputElement>('[data-en-ph]'))) {
    const text = t(n.dataset.enPh ?? '');
    if (n.placeholder !== text) n.placeholder = text;
  }
}

async function load(code: LangCode): Promise<boolean> {
  let found = false;
  for (const c of [parentOf(code), code]) {
    if (!c) continue;
    if (tables.has(c)) {
      found = true;
      continue;
    }
    const loader = LOADERS[c];
    if (!loader) continue;
    tables.set(c, await loader());
    found = true;
  }
  return found;
}

function apply(code: LangCode): void {
  current = code;
  const root = document.documentElement;
  if (root.lang !== code) root.lang = code;
  const dir = RTL.has(parentOf(code) ?? code) ? 'rtl' : 'ltr';
  if (root.dir !== dir) root.dir = dir;
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch (err) {
      console.error('[i18n]', err);
    }
  }
  relabel(document.body);
}

export async function setLanguage(code: LangCode): Promise<boolean> {
  wanted = code;
  let ok = false;
  try {
    ok = code === 'en' || (await load(code));
  } catch {
    ok = false;
  }
  if (!ok || wanted !== code) return false;
  if (code !== current) apply(code);
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    return true;
  }
  return true;
}

export async function startLanguage(): Promise<void> {
  const saved = savedLanguage();
  if (saved === 'en') return;
  try {
    if (await load(saved)) {
      current = saved;
      document.documentElement.lang = saved;
      document.documentElement.dir = RTL.has(parentOf(saved) ?? saved) ? 'rtl' : 'ltr';
    }
  } catch {
    current = 'en';
  }
}
