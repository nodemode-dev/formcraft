import type { SplatCore, SplatKind } from './splat-core';
import { COVER_BACKGROUND, COVER_SIZE, ViewerShell, themeColors } from './viewer-shell';
import type { ViewerOptions } from './model-viewer';

export type { SplatKind } from './splat-core';

const NO_WEBGL = 'The 3D view is not available on this device.';
const KINDS: ReadonlySet<string> = new Set(['spz', 'ply', 'splat', 'ksplat', 'sog']);

export class SplatViewer {
  readonly el: HTMLElement;

  private readonly shell: ViewerShell;
  private core: SplatCore | null = null;
  private opening: Promise<SplatCore> | null = null;
  private grid: boolean;
  private ticket = 0;
  private loaded = false;
  private dead = false;
  private readonly pace: (() => Promise<void>) | null;

  constructor(opts: ViewerOptions = {}) {
    this.grid = opts.grid === true;
    this.pace = opts.pace ?? null;
    this.shell = new ViewerShell(
      [
        { id: 'flip', icon: 'flipView', label: 'Flip upside down' },
        { id: 'grid', icon: 'gridFloor', label: 'Grid' },
        { id: 'fit', icon: 'fit', label: 'Fit to view' },
      ],
      (id) => this.tool(id),
      () => undefined,
    );
    this.el = this.shell.el;
  }

  private tool(id: string): void {
    const core = this.core;
    if (!core) return;
    if (id === 'fit') {
      core.fit();
    } else if (id === 'grid') {
      this.grid = !this.grid;
      core.stage.setGrid(this.grid);
      this.shell.press('grid', this.grid);
    } else if (id === 'flip') {
      core.setFlip(!core.flip);
      this.shell.press('flip', !core.flip);
    }
  }

  private open(): Promise<SplatCore> {
    if (this.core) return Promise.resolve(this.core);
    this.opening ??= (async () => {
      await this.pace?.();
      if (this.dead) throw new Error('superseded');
      const mod = await import('./splat-core');
      if (this.dead) throw new Error('superseded');
      await this.pace?.();
      if (this.dead) throw new Error('superseded');
      const canvas = this.shell.newCanvas();
      let core: SplatCore;
      try {
        core = new mod.SplatCore(canvas, this.shell.host, themeColors(this.el), true);
      } catch {
        throw new Error(NO_WEBGL);
      }
      core.stage.lost = () => this.shell.fail('The 3D view was interrupted.', 'Close the viewer and open the file again.');
      core.stage.setGrid(this.grid);
      core.pace = this.pace;
      this.core = core;
      return core;
    })();
    return this.opening;
  }

  async load(url: string, kind: SplatKind | null, name = ''): Promise<void> {
    if (this.dead) return;
    const ticket = ++this.ticket;
    this.loaded = false;
    if (kind !== null && !KINDS.has(kind)) {
      this.core?.clear();
      this.shell.fail('There is no preview for this 3D format.');
      throw new Error('unsupported');
    }
    this.shell.begin('Loading 3D world');
    if (this.core) {
      this.core.clear();
      this.core.stage.request();
    }
    try {
      const core = await this.open();
      await core.load(url, kind, name, (r) => this.shell.progress(r));
      if (this.dead || ticket !== this.ticket) return;
      core.stage.setGrid(this.grid);
      this.shell.show('flip', true);
      this.shell.show('grid', true);
      this.shell.show('fit', true);
      this.shell.press('flip', !core.flip);
      this.shell.press('grid', this.grid);
      this.loaded = true;
      this.shell.ready();
    } catch (err) {
      if (this.dead || ticket !== this.ticket || (err instanceof Error && err.message === 'superseded')) return;
      const text = err instanceof Error ? err.message : 'This file could not be read as a Gaussian splat.';
      this.shell.fail(text);
      throw err;
    }
  }

  async capture(size = COVER_SIZE): Promise<Blob> {
    const core = this.core;
    if (!core || !this.loaded || this.dead) throw new Error('There is no world to capture.');
    return core.snapshot(size, COVER_BACKGROUND);
  }

  relabel(): void {
    this.shell.relabel();
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.ticket++;
    this.core?.dispose();
    this.core = null;
    this.shell.destroy();
  }
}
