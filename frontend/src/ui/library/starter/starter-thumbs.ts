import { calm } from '../../viewers/idle';
import { putStarterThumb, starterFileUrl, type StarterItem } from './api-starter';

const SIZE = 512;
const TIMEOUT_MS = 20000;

const queue: StarterItem[] = [];
const queued = new Set<string>();
const done = new Set<string>();
const failed = new Set<string>();
let running = false;
let notify: (uid: string) => void = () => undefined;

export const renderedStamp = (uid: string): string => (done.has(uid) ? '&r=1' : '');

export function onRendered(fn: (uid: string) => void): void {
  notify = fn;
}

export function wantThumbs(items: readonly StarterItem[]): void {
  for (const item of items) {
    if (item.kind !== '3d' || item.thumb || done.has(item.uid) || failed.has(item.uid) || queued.has(item.uid)) continue;
    if (!/\.(glb|gltf)$/i.test(item.file)) continue;
    queued.add(item.uid);
    queue.push(item);
  }
  if (!running) void drain();
}

export function dropQueue(): void {
  queue.length = 0;
  queued.clear();
}

async function one(item: StarterItem): Promise<void> {
  const { ModelViewer } = await import('../../viewers/model-viewer');
  const v = new ModelViewer({ pace: calm });
  let timer = 0;
  try {
    const stalled = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    stalled.catch(() => undefined);
    await Promise.race([v.load(starterFileUrl(item.uid), item.file.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb'), stalled]);
    await calm();
    const blob = await Promise.race([v.capture(SIZE), stalled]);
    await putStarterThumb(item.uid, blob);
  } finally {
    window.clearTimeout(timer);
    v.dispose();
  }
}

function rank(uid: string): number {
  const tile = document.querySelector<HTMLElement>(`.fc-ls-tile[data-id="${CSS.escape(uid)}"]`);
  if (!tile) return 2;
  const r = tile.getBoundingClientRect();
  const box = tile.closest<HTMLElement>('.fc-ls-scroll')?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  return r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right ? 0 : 1;
}

function takeNext(): StarterItem {
  let best = 0;
  let bestRank = 3;
  for (let i = 0; i < queue.length && bestRank > 0; i++) {
    const r = rank(queue[i].uid);
    if (r < bestRank) {
      best = i;
      bestRank = r;
    }
  }
  return queue.splice(best, 1)[0];
}

async function drain(): Promise<void> {
  running = true;
  try {
    while (queue.length) {
      const item = takeNext();
      queued.delete(item.uid);
      await calm();
      try {
        await one(item);
        done.add(item.uid);
        notify(item.uid);
      } catch (err) {
        failed.add(item.uid);
        console.warn('[starter] thumbnail', item.uid, err);
      }
    }
  } finally {
    running = false;
  }
}
