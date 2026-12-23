import { request } from './io/api';
import { ensureWindowKey } from './io/window-key';

export const DOCK_KEY = 'formcraft.dock';
const PATH = '/settings/dock';

function layout(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DOCK_KEY) ?? 'null');
    return v && typeof v === 'object' ? v as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

let kept = false;

function mark(on: boolean): void {
  kept = on;
  const { seen: _old, ...rest } = layout();
  try {
    localStorage.setItem(DOCK_KEY, JSON.stringify(on ? { ...rest, seen: true } : rest));
  } catch {
    return;
  }
}

export const dockTourSeen = (): boolean => kept || layout().seen === true;

export function setDockTourSeen(on: boolean): void {
  mark(on);
  void ensureWindowKey().then(() => request('PUT', PATH, { tourSeen: on })).catch(() => undefined);
}

export async function readDockTour(): Promise<void> {
  const said = await request<{ tourSeen: boolean }>('GET', PATH).catch(() => null);
  if (!said) return;
  if (said.tourSeen) mark(true);
  else if (dockTourSeen()) setDockTourSeen(true);
}

let restart: ((before: () => void) => boolean) | null = null;

export function bindDockTour(fn: (before: () => void) => boolean): void {
  restart = fn;
}

export const showDockTourAgain = (before: () => void): boolean => restart?.(before) ?? false;
