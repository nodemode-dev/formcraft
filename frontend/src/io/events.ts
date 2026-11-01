import { EVENTS_PATH, type Job } from './api';
import { Emitter } from '../engine/emitter';

export type ConnectionState = 'connecting' | 'open' | 'retrying' | 'closed';

export interface LibraryEvent { op: 'added' | 'removed' | 'changed'; id: string }
export interface CollectionEvent { kind: 'folder' | 'tag' | 'character' | 'project'; op: 'added' | 'changed' | 'removed'; id: string }
export interface HelloEvent { version: string }
export interface WarningEvent { message: string }

type StreamEvents = {
  job: [job: Job];
  library: [event: LibraryEvent];
  collection: [event: CollectionEvent];
  warning: [event: WarningEvent];
  hello: [event: HelloEvent];
  connection: [state: ConnectionState];
};

const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000];

const emitter = new Emitter<StreamEvents>();
let source: EventSource | null = null;
let state: ConnectionState = 'closed';
let attempt = 0;
let timer: number | undefined;
let wanted = false;

function setState(next: ConnectionState): void {
  if (state === next) return;
  state = next;
  emitter.emit('connection', next);
}

function parse<T>(raw: MessageEvent): T | null {
  try {
    return JSON.parse(String(raw.data)) as T;
  } catch {
    console.warn('[events] unreadable event data');
    return null;
  }
}

function open(): void {
  if (!wanted || source) return;
  setState(attempt === 0 ? 'connecting' : 'retrying');
  const es = new EventSource(EVENTS_PATH);
  source = es;
  es.addEventListener('open', () => {
    attempt = 0;
    setState('open');
  });
  es.addEventListener('hello', (e) => {
    const data = parse<HelloEvent>(e as MessageEvent);
    if (data) emitter.emit('hello', data);
  });
  es.addEventListener('job', (e) => {
    const data = parse<Job>(e as MessageEvent);
    if (data) emitter.emit('job', data);
  });
  es.addEventListener('library', (e) => {
    const data = parse<LibraryEvent>(e as MessageEvent);
    if (data) emitter.emit('library', data);
  });
  es.addEventListener('collection', (e) => {
    const data = parse<CollectionEvent>(e as MessageEvent);
    if (data) emitter.emit('collection', data);
  });
  es.addEventListener('warning', (e) => {
    const data = parse<WarningEvent>(e as MessageEvent);
    if (data) emitter.emit('warning', data);
  });
  es.addEventListener('error', () => {
    es.close();
    if (source === es) source = null;
    if (!wanted) return;
    setState('retrying');
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    attempt++;
    window.clearTimeout(timer);
    timer = window.setTimeout(open, delay);
  });
}

export function connectEvents(): void {
  if (wanted) return;
  wanted = true;
  attempt = 0;
  open();
}

export function disconnectEvents(): void {
  wanted = false;
  window.clearTimeout(timer);
  source?.close();
  source = null;
  setState('closed');
}

export function connectionState(): ConnectionState {
  return state;
}

export const onJob = (fn: (job: Job) => void): (() => void) => emitter.on('job', fn);
export const onLibrary = (fn: (event: LibraryEvent) => void): (() => void) => emitter.on('library', fn);
export const onCollection = (fn: (event: CollectionEvent) => void): (() => void) => emitter.on('collection', fn);
export const onWarning = (fn: (event: WarningEvent) => void): (() => void) => emitter.on('warning', fn);
export const onHello = (fn: (event: HelloEvent) => void): (() => void) => emitter.on('hello', fn);

export function onConnection(fn: (state: ConnectionState) => void, immediate = true): () => void {
  const off = emitter.on('connection', fn);
  if (immediate) fn(state);
  return off;
}
