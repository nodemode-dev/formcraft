import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Seen = { url: string; method: string; key: string | null };

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const host = { context: () => '', openSettings: () => undefined, layerOpen: () => false, firstRun: () => false };

let seen: Seen[] = [];
let original: typeof window.fetch;
let sockets: string[] = [];
let allowed = false;

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  readyState = 0;
  binaryType = 'blob';
  constructor(readonly url: string) { sockets.push(url); }
  addEventListener(): void { return; }
  send(): void { return; }
  close(): void { return; }
}

function engine(claimed: string | null): void {
  const fake = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const key = new Headers(init?.headers).get('X-Formcraft-Window-Key');
    seen.push({ url, method, key });
    if (url === '/api/window/key') return Promise.resolve(claimed ? json(200, { key: claimed }) : json(409, { error: { code: 'window_key_claimed', message: 'taken' } }));
    if (key !== claimed || !claimed) return Promise.resolve(json(403, { error: { code: 'window_key_required', message: 'Only the formcraft window can do this.' } }));
    if (url === '/api/window/ticket') return Promise.resolve(json(200, { ticket: 'tick et' }));
    if (url === '/api/terminal') return Promise.resolve(json(200, { terminals: [{ id: 'a', title: 'Shell', kind: 'shell', alive: true }] }));
    if (url === '/api/agent/status') return Promise.resolve(json(200, { claude: { installed: true }, codex: { installed: false, said: 'Not found.' }, agentsAllowed: allowed }));
    if (url.startsWith('/api/agent/') && !allowed) return Promise.resolve(json(403, { error: { code: 'agents_off', message: 'engine words' } }));
    if (url === '/api/agent/codex/open') return Promise.resolve(json(200, { id: 'x', title: 'Codex', kind: 'codex', alive: true }));
    return Promise.resolve(json(404, {}));
  };
  window.fetch = fake as typeof window.fetch;
  globalThis.fetch = window.fetch;
}

async function adapter() {
  vi.resetModules();
  const keys = await import('@src/io/window-key');
  const dock = await import('@src/dock-adapter');
  return { keys, dock: dock.formcraftDock(host) };
}

beforeEach(() => {
  seen = [];
  sockets = [];
  allowed = false;
  original = window.fetch;
  sessionStorage.clear();
  vi.stubGlobal('WebSocket', FakeSocket);
});

afterEach(() => {
  window.fetch = original;
  globalThis.fetch = original;
  vi.unstubAllGlobals();
});

describe('dock adapter and the window key', () => {
  it('sends the window key on dock requests', async () => {
    engine('secret');
    const { keys, dock } = await adapter();
    await keys.loadWindowKey();
    const list = await dock.terminal.list();
    expect(list.map((t) => t.id)).toEqual(['a']);
    expect(seen.find((s) => s.url === '/api/terminal')?.key).toBe('secret');
    expect(dock.keyHeaders?.()).toEqual({ 'X-Formcraft-Window-Key': 'secret' });
  });

  it('claims the key itself when the window started before the engine', async () => {
    engine('secret');
    const { dock } = await adapter();
    await dock.terminal.list();
    expect(seen[0]?.url).toBe('/api/window/key');
    expect(seen.find((s) => s.url === '/api/terminal')?.key).toBe('secret');
  });

  it('opens the terminal stream with a fresh ticket', async () => {
    engine('secret');
    const { keys, dock } = await adapter();
    await keys.loadWindowKey();
    await dock.terminal.channel('t/1');
    expect(sockets).toHaveLength(1);
    const url = new URL(sockets[0]!);
    expect(url.pathname).toBe('/api/terminal/t%2F1/stream');
    expect(url.searchParams.get('ticket')).toBe('tick et');
    expect(url.protocol).toBe('ws:');
  });

  it('reports a refusal when another window holds the key', async () => {
    engine(null);
    const { dock } = await adapter();
    const err = await dock.terminal.list().then(() => null, (e: unknown) => e);
    expect(dock.errors.kind?.(err)).toBe('refused');
    expect(dock.keyHeaders?.()).toEqual({});
  });

  it('tells a second window that another window holds the key instead of the bare refusal', async () => {
    engine(null);
    const { dock } = await adapter();
    const { KEY_HELD } = await import('@src/dock-adapter');
    const err = await dock.terminal.open('shell', { cols: 80, rows: 24 }).then(() => null, (e: unknown) => e);
    expect(dock.errors.message(err)).toBe(KEY_HELD);
  });

  it('keeps the engine refusal words for a window that holds a key the engine no longer takes', async () => {
    engine('secret');
    const { keys, dock } = await adapter();
    await keys.loadWindowKey();
    engine('other');
    const err = await dock.terminal.list().then(() => null, (e: unknown) => e);
    expect(dock.errors.message(err)).toBe('Only the formcraft window can do this.');
  });
});

describe('dock adapter and the agents switch', () => {
  it('marks every program with the off note while agents are off, keeping installed programs installed', async () => {
    engine('secret');
    const { dock } = await adapter();
    const { AGENTS_OFF } = await import('@src/dock-adapter');
    const status = await dock.agentStatus();
    expect(status?.claude).toMatchObject({ installed: true, note: AGENTS_OFF });
    expect(status?.codex).toMatchObject({ installed: false, note: AGENTS_OFF });
  });

  it('shows the program note again once agents are on, without a reload', async () => {
    engine('secret');
    const { dock } = await adapter();
    expect((await dock.agentStatus())?.claude?.note).toBeTruthy();
    allowed = true;
    const status = await dock.agentStatus();
    expect(status?.claude?.note).toBeUndefined();
    expect(status?.codex?.note).toBe('Not found.');
  });

  it('turns the engine refusal into the off message and a refused kind', async () => {
    engine('secret');
    const { dock } = await adapter();
    const { AGENTS_OFF } = await import('@src/dock-adapter');
    const err = await dock.terminal.open('codex', { cols: 80, rows: 24 }).then(() => null, (e: unknown) => e);
    expect(dock.errors.kind?.(err)).toBe('refused');
    expect(dock.errors.message(err)).toBe(AGENTS_OFF);
    allowed = true;
    expect((await dock.terminal.open('codex', { cols: 80, rows: 24 })).kind).toBe('codex');
  });
});
