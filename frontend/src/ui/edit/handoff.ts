import type { EditStore } from '../../engine/edit/store';
import { capabilities, getMedia, type Media } from '../../io/api';
import { t } from '../i18n';
import { inDesktop, invokeHost } from '../prefs';
import { joinPath } from '../save-media';
import { toast } from '../toasts';

export type FamilyApp = 'formcut' | 'formvfx';

export const FAMILY_APPS: readonly FamilyApp[] = ['formcut', 'formvfx'];

export interface AppState {
  readonly checked: boolean;
  readonly found: boolean;
  readonly reason: string;
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
};

const STALE_MS = 15000;
const seen = new Map<FamilyApp, { at: number; found: boolean }>();
const flights = new Map<FamilyApp, Promise<boolean>>();
const listeners = new Set<() => void>();

const label = (app: FamilyApp): string => app;

export function onAppsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function appState(app: FamilyApp): AppState {
  if (!inDesktop()) return { checked: true, found: false, reason: t('Starting other apps needs the desktop version of formcraft.') };
  const hit = seen.get(app);
  if (!hit) return { checked: false, found: false, reason: t('Looking for {app}...').replace('{app}', label(app)) };
  if (hit.found) return { checked: true, found: true, reason: '' };
  return { checked: true, found: false, reason: t('{app} was not found on this computer. Install it, then try again.').replace('{app}', label(app)) };
}

export function refreshApp(app: FamilyApp, force = false): Promise<boolean> {
  if (!inDesktop()) return Promise.resolve(false);
  const hit = seen.get(app);
  if (!force && hit && Date.now() - hit.at < STALE_MS) return Promise.resolve(hit.found);
  const open = flights.get(app);
  if (open) return open;
  const run = invokeHost<string | null>('find_family_app', { app })
    .then((path) => typeof path === 'string' && path !== '')
    .catch(() => false)
    .then((found) => {
      seen.set(app, { at: Date.now(), found });
      flights.delete(app);
      for (const fn of Array.from(listeners)) fn();
      return found;
    });
  flights.set(app, run);
  return run;
}

export function refreshApps(force = false): void {
  for (const app of FAMILY_APPS) void refreshApp(app, force);
}

function candidates(media: Media, dataDir: string): string[] {
  const dir = joinPath(joinPath(dataDir, 'library'), media.id.slice(0, 2));
  const dot = media.name.lastIndexOf('.');
  const exts = [dot > 0 ? media.name.slice(dot + 1).toLowerCase() : '', MIME_EXT[media.mime] ?? ''].filter(Boolean);
  return Array.from(new Set(exts)).map((ext) => joinPath(dir, `${media.id}.${ext}`));
}

export async function sendToApp(app: FamilyApp, mediaId: string): Promise<boolean> {
  const state = appState(app);
  if (!state.found) {
    toast(state.reason, 'warning', { key: `edit-handoff-${app}` });
    return false;
  }
  try {
    const media = await getMedia(mediaId);
    const caps = await capabilities();
    let lastError = '';
    for (const path of candidates(media, caps.dataDir)) {
      try {
        await invokeHost<void>('launch_app_with_path', { app, path });
        toast(t('Sent {name} to {app}.').replace('{name}', media.name).replace('{app}', label(app)), 'success', { key: `edit-handoff-${app}` });
        return true;
      } catch (err) {
        lastError = typeof err === 'string' ? err : '';
        if (!/does not exist/i.test(lastError)) break;
      }
    }
    toast(lastError || t('{app} could not be started.').replace('{app}', label(app)), 'error', { key: `edit-handoff-${app}` });
  } catch (err) {
    console.error('[edit] hand-off', err);
    toast(t('{app} could not be started.').replace('{app}', label(app)), 'error', { key: `edit-handoff-${app}` });
  }
  return false;
}

export function selectedMediaId(store: EditStore): string | null {
  const ids = store.selection.clips;
  if (ids.length !== 1) return null;
  const found = store.elementById(ids[0]);
  const el = found?.el;
  if (!el) return null;
  return el.kind === 'video' || el.kind === 'image' || el.kind === 'audio' ? el.media.$media : null;
}

export const handoffLabel = (app: FamilyApp): string => (app === 'formcut' ? t('Open in formcut') : t('Send to formvfx'));
