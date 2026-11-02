import type { EditContext } from '../context';

export interface TabHandle {
  show?(): void;
  hide?(): void;
  dispose?(): void;
}

export type TabBuild = (page: HTMLElement, ctx: EditContext) => TabHandle | void;

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function debounce(fn: () => void, ms: number): { call(): void; cancel(): void } {
  let timer = 0;
  return {
    call() {
      window.clearTimeout(timer);
      timer = window.setTimeout(fn, ms);
    },
    cancel() {
      window.clearTimeout(timer);
    },
  };
}

export const clockText = (sec: number): string => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(r < 10 && s < 10 ? 1 : 0)}`;
};
