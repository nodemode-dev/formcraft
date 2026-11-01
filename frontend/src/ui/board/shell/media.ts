import type { Item } from '../../../engine/board/doc';
import type { BoardStore, NewItem } from '../../../engine/board/store';
import type { ItemKind } from '../../../engine/board/types';
import { getMedia, mediaThumbUrl, type Media } from '../../../io/api';
import { inDesktop, invokeHost } from '../../prefs';

export const NOMINAL: Readonly<Record<ItemKind, number>> = { image: 1, video: 1, note: 0.62, link: 0.62, colour: 1 };

export const aspectOf = (i: Item): number => i.aspect ?? NOMINAL[i.kind];

const BUCKETS = [128, 256, 512, 1024, 2048] as const;

export function thumbWidth(cssWidth: number): number {
  const need = cssWidth * Math.min(2, window.devicePixelRatio || 1);
  return BUCKETS.find((b) => b >= need) ?? BUCKETS[BUCKETS.length - 1];
}

export const thumbUrl = (mediaId: string, cssWidth: number): string => mediaThumbUrl(mediaId, thumbWidth(cssWidth));

export function itemFromMedia(m: Media, section: string | null = null): NewItem | null {
  if (m.kind !== 'image' && m.kind !== 'video') return null;
  const aspect = m.width && m.height && m.width > 0 && m.height > 0 ? m.height / m.width : undefined;
  return { kind: m.kind, asset: { $media: m.id }, aspect, section };
}

export function parseWebUrl(text: string): URL | null {
  const s = text.trim();
  if (!/^https?:\/\//i.test(s) || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.hostname ? u : null;
  } catch {
    return null;
  }
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
};

export async function openExternal(url: string): Promise<void> {
  if (!parseWebUrl(url)) return;
  if (inDesktop()) {
    try {
      await invokeHost<void>('open_url', { url });
      return;
    } catch {
      return;
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

const asked = new Set<string>();
const queue: string[] = [];
let running = 0;
const LANES = 4;

export function learnAspects(store: BoardStore): void {
  for (const item of store.items) {
    const id = item.asset?.$media;
    if (!id || item.aspect !== undefined || asked.has(id)) continue;
    asked.add(id);
    queue.push(id);
  }
  pump(store);
}

function pump(store: BoardStore): void {
  while (running < LANES && queue.length) {
    const id = queue.shift() as string;
    running++;
    void getMedia(id)
      .then((m) => {
        if (!m.width || !m.height) return;
        const aspect = m.height / m.width;
        for (const item of store.items) if (item.asset?.$media === id && item.aspect === undefined) store.updateItem(item.id, { aspect });
      })
      .catch(() => undefined)
      .finally(() => {
        running--;
        pump(store);
      });
  }
}
