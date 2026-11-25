import { describe, expect, it } from 'vitest';
import config from '../../vite.config';

type Proxy = Record<string, { target?: string; ws?: boolean }>;
const settings = config as { server?: { proxy?: Proxy; host?: unknown }; preview?: { proxy?: Proxy; host?: unknown } };

describe('vite config', () => {
  it('passes the terminal stream socket through the dev proxy', () => {
    expect(settings.server?.proxy?.['/api']?.ws).toBe(true);
  });

  it('passes the terminal stream socket through the preview proxy', () => {
    expect(settings.preview?.proxy?.['/api']?.ws).toBe(true);
  });

  it('proxies the engine on loopback and never listens beyond this machine', () => {
    expect(settings.server?.proxy?.['/api']?.target).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(settings.server?.host).toBe(false);
    expect(settings.preview?.host).toBe(false);
  });
});
