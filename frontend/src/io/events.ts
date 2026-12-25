import { EVENTS_PATH, onChanged, request, type Job } from './api';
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
const LOOK_MS = 5000;
const QUIET_MS = 17000;
const PONG_MS = 3000;
const SLOW_MS = 8000;
const LATE_MS = 1000;
const OPEN_MS = 6000;
const ECHO_MS = 400;

const emitter = new Emitter<StreamEvents>();
let source: EventSource | null = null;
let state: ConnectionState = 'closed';
let attempt = 0;
let timer: number | undefined;
let wanted = false;
let stream = '';
let streams = 0;
let asked = 0;
let heard = 0;
let probe: number | undefined;
let opening: number | undefined;
let echo: number | undefined;
let unbind: (() => void) | null = null;

/** Calls fn each time the person comes back to the window: shown again, thawed, focused, or resumed by the phone's app. */
export function onReturn(fn: () => void): () => void {
  const seen = (): void => { if (document.visibilityState === 'visible') fn(); };
  const names = ['pageshow', 'focus', 'online', 'form-resume'];
  document.addEventListener('visibilitychange', seen);
  document.addEventListener('resume', seen);
  for (const n of names) window.addEventListener(n, seen);
  return () => {
    document.removeEventListener('visibilitychange', seen);
    document.removeEventListener('resume', seen);
    for (const n of names) window.removeEventListener(n, seen);
  };
}

function forget(): void {
  window.clearTimeout(probe);
  window.clearTimeout(opening);
  window.clearTimeout(timer);
  probe = opening = timer = undefined;
  source?.close();
  source = null;
}

function renew(): void {
  forget();
  attempt = 1;
  setState('retrying');
  open();
}

function lost(): void {
  forget();
  setState('retrying');
  const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
  attempt++;
  timer = window.setTimeout(open, delay);
}

function ping(es: EventSource): void {
  const n = ++asked;
  const sent = performance.now();
  let answered = false;
  const wait = (ms: number, last: boolean): void => {
    const from = performance.now();
    probe = window.setTimeout(() => {
      probe = undefined;
      if (source !== es) return;
      if (performance.now() - from > ms + LATE_MS) ping(es);
      else if (!answered && !last) wait(SLOW_MS - (performance.now() - sent), true);
      else renew();
    }, ms);
  };
  wait(PONG_MS, false);
  request<{ live: boolean }>('POST', `/events/ping?stream=${stream}&n=${n}`).then(
    (r) => {
      answered = true;
      if (!r.live && source === es && n === asked) renew();
    },
    () => { answered = true; },
  );
}

/** Asks the engine for an answer over the event stream; a stream that stays silent is replaced. */
export function checkEvents(): void {
  if (!wanted || probe !== undefined) return;
  if (!source) renew();
  else if (opening === undefined) ping(source);
}

function watch(): () => void {
  const back = onReturn(checkEvents);
  const beat = window.setInterval(() => {
    if (source && document.visibilityState === 'visible' && performance.now() - heard > QUIET_MS) checkEvents();
  }, LOOK_MS);
  const own = onChanged(() => {
    const since = performance.now();
    echo ??= window.setTimeout(() => {
      echo = undefined;
      if (heard < since) checkEvents();
    }, ECHO_MS);
  });
  return () => {
    back();
    own();
    window.clearInterval(beat);
    window.clearTimeout(echo);
    echo = undefined;
  };
}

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
  stream = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++streams}`;
  const es = new EventSource(`${EVENTS_PATH}?stream=${stream}`);
  source = es;
  opening = window.setTimeout(lost, OPEN_MS);
  for (const name of ['hello', 'job', 'library', 'collection', 'warning', 'ping', 'pong']) {
    es.addEventListener(name, () => { heard = performance.now(); });
  }
  es.addEventListener('pong', (e) => {
    if (parse<{ n: number }>(e as MessageEvent)?.n !== asked) return;
    window.clearTimeout(probe);
    probe = undefined;
  });
  es.addEventListener('open', () => {
    attempt = 0;
    setState('open');
  });
  es.addEventListener('hello', (e) => {
    window.clearTimeout(opening);
    opening = undefined;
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
    if (source === es && wanted) lost();
    else es.close();
  });
}

export function connectEvents(): void {
  if (wanted) return;
  wanted = true;
  attempt = 0;
  unbind = watch();
  open();
}

export function disconnectEvents(): void {
  wanted = false;
  unbind?.();
  unbind = null;
  forget();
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

/** Calls fn when a stream that was lost is open again, so that what was missed can be read. */
export function onRegained(fn: () => void): () => void {
  let gone = false;
  return onConnection((s) => {
    if (s === 'retrying') gone = true;
    else if (s === 'open' && gone) {
      gone = false;
      fn();
    }
  }, false);
}
