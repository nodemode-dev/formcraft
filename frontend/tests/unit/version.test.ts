import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VERSION } from '@src/version';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relative: string): string => readFileSync(resolve(REPO, relative), 'utf-8');
const escaped = (): string => VERSION.replace(/\./g, '\\.');

describe('the version sites', () => {
  it('is three dot separated integers', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is the same in the interface, its package file and its lock file', () => {
    const pkg = JSON.parse(read('frontend/package.json'));
    const lock = JSON.parse(read('frontend/package-lock.json'));
    expect(pkg.version).toBe(VERSION);
    expect(lock.version).toBe(VERSION);
    expect(lock.packages[''].version).toBe(VERSION);
  });

  it('is the same in the engine and the desktop shell', () => {
    expect(read('backend/app/core/config.py')).toMatch(new RegExp(`^VERSION = "${escaped()}"$`, 'm'));
    expect(JSON.parse(read('src-tauri/tauri.conf.json')).version).toBe(VERSION);
    expect(read('src-tauri/Cargo.toml')).toMatch(new RegExp(`^version = "${escaped()}"$`, 'm'));
    expect(read('src-tauri/Cargo.lock')).toMatch(new RegExp(`^name = "formcraft"\\r?\\nversion = "${escaped()}"$`, 'm'));
  });

  it('is the same in the app manifest and the agent bundle manifest', () => {
    expect(JSON.parse(read('setup/form-app.json')).version).toBe(VERSION);
    expect(JSON.parse(read('setup/mcpb/manifest.json')).version).toBe(VERSION);
  });

  it('heads the changelog, the licence register and the README badge', () => {
    expect(read('CHANGELOG.md')).toMatch(new RegExp(`^## ${escaped()} `, 'm'));
    expect(read('LICENSES.md')).toMatch(new RegExp(`^Version v${escaped()} `, 'm'));
    expect(read('README.md')).toContain(`version-v${VERSION}-`);
  });
});
