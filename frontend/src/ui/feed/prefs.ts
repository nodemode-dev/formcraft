import { Emitter } from '../../engine/emitter';
import type { FeedView } from './model';

const VIEW_KEY = 'formcraft.feedView';
const PLAY_KEY = 'formcraft.feedAutoplay';
const VIEWED_KEY = 'formcraft.feedViewed';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export const feedPrefs: { view: FeedView; autoplay: boolean } = {
  view: read(VIEW_KEY) === 'list' ? 'list' : 'grid',
  autoplay: read(PLAY_KEY) !== '0',
};

const emitter = new Emitter<{ change: [] }>();

export const onFeedPrefs = (fn: () => void): (() => void) => emitter.on('change', fn);

export function setFeedView(view: FeedView): void {
  if (feedPrefs.view === view) return;
  feedPrefs.view = view;
  write(VIEW_KEY, view);
  emitter.emit('change');
}

export function setFeedAutoplay(on: boolean): void {
  if (feedPrefs.autoplay === on) return;
  feedPrefs.autoplay = on;
  write(PLAY_KEY, on ? '1' : '0');
  emitter.emit('change');
}

export function lastViewed(page: string): string {
  try {
    const all = JSON.parse(read(VIEWED_KEY) ?? '{}') as Record<string, unknown>;
    const id = all[page];
    return typeof id === 'string' ? id : '';
  } catch {
    return '';
  }
}

export function rememberViewed(page: string, id: string): void {
  let all: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(read(VIEWED_KEY) ?? '{}') as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) all = parsed as Record<string, unknown>;
  } catch {
    all = {};
  }
  all[page] = id;
  write(VIEWED_KEY, JSON.stringify(all));
}
