import { Emitter, type Unsubscribe } from './emitter';

const emitter = new Emitter<{ queued: [] }>();

let queue: string[] = [];

export function queueForEdit(mediaIds: readonly string[]): void {
  const ids = mediaIds.filter((id) => typeof id === 'string' && id !== '');
  if (!ids.length) return;
  queue = [...queue, ...ids];
  emitter.emit('queued');
}

export function drainEditQueue(): string[] {
  const out = queue;
  queue = [];
  return out;
}

export const pendingForEdit = (): number => queue.length;

export const onEditQueued = (fn: () => void): Unsubscribe => emitter.on('queued', fn);
