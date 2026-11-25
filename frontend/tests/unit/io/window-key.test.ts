import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Seen = { url: string; method: string; key: string | null };
type Answer = (url: string, method: string, key: string | null) => Response;

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let seen: Seen[] = [];
let original: typeof window.fetch;

function engine(answer: Answer): void {
  const fake = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const key = new Headers(init?.headers).get('X-Formcraft-Window-Key');
    seen.push({ url, method, key });
    return Promise.resolve(answer(url, method, key));
  };
  window.fetch = fake as typeof window.fetch;
  globalThis.fetch = window.fetch;
}

async function load(): Promise<typeof import('@src/io/window-key')> {
  vi.resetModules();
  return import('@src/io/window-key');
}

beforeEach(() => {
  seen = [];
  original = window.fetch;
  sessionStorage.clear();
});

afterEach(() => {
  window.fetch = original;
  globalThis.fetch = original;
  delete (window as unknown as { __FORMCRAFT_WINDOW_KEY?: unknown }).__FORMCRAFT_WINDOW_KEY;
});

describe('window key', () => {
  it('claims the key from the engine when nothing gave one', async () => {
    engine((url) => (url === '/api/window/key' ? json(200, { key: 'k1' }) : json(404, {})));
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('k1');
    expect(seen.some((s) => s.url === '/api/window/key' && s.method === 'POST')).toBe(true);
    expect(sessionStorage.getItem('formcraft-window-key')).toBe('k1');
  });

  it('uses a key the shell injected and removes it from the window', async () => {
    (window as unknown as { __FORMCRAFT_WINDOW_KEY?: unknown }).__FORMCRAFT_WINDOW_KEY = 'shell-key';
    engine(() => json(200, {}));
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('shell-key');
    expect('__FORMCRAFT_WINDOW_KEY' in window).toBe(false);
    expect(seen.some((s) => s.url === '/api/window/key')).toBe(false);
  });

  it('keeps a remembered key after a reload when the engine still accepts it', async () => {
    sessionStorage.setItem('formcraft-window-key', 'kept');
    engine((url, _m, key) => (url === '/api/window/ticket' && key === 'kept' ? json(200, { ticket: 't' }) : json(409, {})));
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('kept');
    expect(seen.some((s) => s.url === '/api/window/key')).toBe(false);
  });

  it('claims a new key when the remembered one is refused', async () => {
    sessionStorage.setItem('formcraft-window-key', 'stale');
    engine((url) => (url === '/api/window/ticket' ? json(403, {}) : url === '/api/window/key' ? json(200, { key: 'new' }) : json(404, {})));
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('new');
  });

  it('has no key when the engine is unreachable', async () => {
    engine(() => { throw new TypeError('down'); });
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('');
    expect(await mod.streamTicket()).toBe('');
  });

  it('adds the key to engine calls and not to other sites', async () => {
    engine((url) => (url === '/api/window/key' ? json(200, { key: 'k2' }) : json(200, {})));
    const mod = await load();
    await mod.loadWindowKey();
    seen = [];
    await window.fetch('/api/terminal');
    await window.fetch('https://elsewhere.example/api/terminal');
    await window.fetch('/assets/x.png');
    expect(seen.map((s) => s.key)).toEqual(['k2', null, null]);
  });

  it('fetches a stream ticket with the key', async () => {
    engine((url, _m, key) => (url === '/api/window/key' ? json(200, { key: 'k3' }) : url === '/api/window/ticket' && key === 'k3' ? json(200, { ticket: 'tk' }) : json(403, {})));
    const mod = await load();
    await mod.loadWindowKey();
    expect(await mod.streamTicket()).toBe('tk');
  });

  it('gives an empty ticket when the engine refuses one', async () => {
    engine((url) => (url === '/api/window/key' ? json(200, { key: 'k4' }) : json(403, {})));
    const mod = await load();
    await mod.loadWindowKey();
    expect(await mod.streamTicket()).toBe('');
  });

  it('tries again for the key once the engine answers, with one claim for calls at once', async () => {
    let up = false;
    engine((url) => {
      if (!up) throw new TypeError('down');
      return url === '/api/window/key' ? json(200, { key: 'late' }) : json(404, {});
    });
    const mod = await load();
    await mod.loadWindowKey();
    expect(mod.windowKey()).toBe('');
    up = true;
    seen = [];
    await Promise.all([mod.ensureWindowKey(), mod.ensureWindowKey(), mod.ensureWindowKey()]);
    expect(mod.windowKey()).toBe('late');
    expect(seen.filter((s) => s.url === '/api/window/key')).toHaveLength(1);
  });
});
