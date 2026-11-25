import type { Job, Media } from '@src/io/api';
import type { Folder } from '@src/io/api-library';

export function makeJob(over: Partial<Job> = {}): Job {
  return {
    id: 'j1',
    kind: 'image',
    title: '',
    status: 'queued',
    provider: null,
    model: null,
    progress: null,
    attempts: 0,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    timeoutAt: null,
    error: null,
    subscriberId: null,
    payload: {},
    results: [],
    dismissed: false,
    ...over,
  };
}

export function makeMedia(over: Partial<Media> = {}): Media {
  return {
    id: 'm1',
    kind: 'image',
    name: 'a.png',
    mime: 'image/png',
    bytes: 1,
    width: null,
    height: null,
    durationSec: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    source: 'import',
    jobId: null,
    prompt: null,
    favorite: false,
    hidden: false,
    coverId: null,
    folders: [],
    tags: [],
    ...over,
  };
}

export function makeFolder(id: string, over: Partial<Folder> = {}): Folder {
  return {
    id,
    parentId: null,
    name: id,
    color: null,
    starred: false,
    coverId: null,
    count: 0,
    recent: [],
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...over,
  };
}

export function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
