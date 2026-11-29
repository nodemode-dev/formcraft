import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('@src/ui/notices');

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import('@src/ui/notices');
}

function box(): HTMLElement {
  const node = document.querySelector<HTMLElement>('.fc-notices-text');
  if (!node) throw new Error('no notices box');
  return node;
}

beforeEach(() => {
  document.body.replaceChildren();
  const root = document.createElement('div');
  root.id = 'overlay-root';
  document.body.append(root);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('third-party notices', () => {
  it('shows the text the engine serves from /api/notices, asked once', async () => {
    const fetch = vi.fn(async () => new Response('python: fastapi 0.141.1\nLicence: MIT\n', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const m = await fresh();
    m.showNotices();
    await vi.waitFor(() => expect(box().textContent).toContain('python: fastapi 0.141.1'));
    expect(fetch).toHaveBeenCalledWith('/api/notices', expect.anything());
    await m.fillNotices();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('says where the same text is installed when the engine cannot serve it, and asks again next time', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    const m = await fresh();
    m.showNotices();
    await vi.waitFor(() => expect(box().textContent).toContain('THIRD-PARTY-NOTICES.txt'));
    fetch.mockImplementation(async () => new Response('crate: tauri 2.10.0\n', { status: 200 }));
    await m.fillNotices();
    expect(box().textContent).toContain('crate: tauri 2.10.0');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reserves the box before the text arrives', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const m = await fresh();
    m.showNotices();
    expect(box().textContent).toBe('Loading the notices...');
  });
});
