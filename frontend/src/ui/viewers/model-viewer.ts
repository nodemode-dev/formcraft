import { download } from './download';
import { convertToGlb, type Convertible } from './fbx-convert';
import type { ModelCore } from './model-core';
import { COVER_BACKGROUND, COVER_SIZE, ViewerShell, themeColors } from './viewer-shell';

export interface ViewerOptions { grid?: boolean; pace?: () => Promise<void> }
export type ModelKind = 'glb' | 'gltf' | Convertible;

const CONVERTING: Record<Convertible, string> = { fbx: 'Converting the FBX file', obj: 'Converting the OBJ file', stl: 'Converting the STL file' };

const NO_WEBGL = 'The 3D view is not available on this device.';

export class ModelViewer {
  readonly el: HTMLElement;

  private readonly shell: ViewerShell;
  private core: ModelCore | null = null;
  private opening: Promise<ModelCore> | null = null;
  private grid: boolean;
  private skeleton = false;
  private ticket = 0;
  private loaded = false;
  private dead = false;
  private readonly pace: (() => Promise<void>) | null;

  constructor(opts: ViewerOptions = {}) {
    this.grid = opts.grid === true;
    this.pace = opts.pace ?? null;
    this.shell = new ViewerShell(
      [
        { id: 'skeleton', icon: 'skeleton', label: 'Skeleton' },
        { id: 'grid', icon: 'gridFloor', label: 'Grid' },
        { id: 'fit', icon: 'fit', label: 'Fit to view' },
      ],
      (id) => this.tool(id),
      (index) => this.core?.play(index),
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
    } else if (id === 'skeleton') {
      this.skeleton = !this.skeleton;
      core.setSkeleton(this.skeleton);
      this.shell.press('skeleton', this.skeleton);
    }
  }

  private open(): Promise<ModelCore> {
    if (this.core) return Promise.resolve(this.core);
    this.opening ??= (async () => {
      await this.pace?.();
      if (this.dead) throw new Error('superseded');
      const mod = await import('./model-core');
      if (this.dead) throw new Error('superseded');
      await this.pace?.();
      if (this.dead) throw new Error('superseded');
      const canvas = this.shell.newCanvas(mod.takeCanvas());
      let core: ModelCore;
      try {
        core = new mod.ModelCore(canvas, this.shell.host, themeColors(this.el), true, this.pace !== null);
      } catch {
        throw new Error(NO_WEBGL);
      }
      core.stage.lost = () => this.shell.fail('The 3D view was interrupted.', 'Close the viewer and open the file again.');
      core.stage.setGrid(this.grid);
      core.pace = this.pace;
      this.core = core;
      if (this.pace) {
        await this.pace();
        if (this.dead) throw new Error('superseded');
        core.stage.light();
      }
      return core;
    })();
    return this.opening;
  }

  private async convert(url: string, kind: Convertible): Promise<string> {
    const bytes = await download(url, (r) => this.shell.progress(r), new AbortController().signal);
    const made = await convertToGlb(bytes, kind);
    return URL.createObjectURL(made.glb);
  }

  async load(url: string, kind: ModelKind): Promise<void> {
    if (this.dead) return;
    const ticket = ++this.ticket;
    this.loaded = false;
    const convert = kind === 'glb' || kind === 'gltf' ? null : kind;
    if (convert !== null && !(convert in CONVERTING)) {
      this.core?.clear();
      this.shell.fail('There is no preview for this 3D format.');
      throw new Error('unsupported');
    }
    this.shell.begin(convert ? CONVERTING[convert] : 'Loading 3D model');
    if (this.core) {
      this.core.clear();
      this.core.stage.request();
    }
    try {
      const core = await this.open();
      const from = convert ? await this.convert(url, convert) : url;
      let info;
      try {
        if (this.dead || ticket !== this.ticket) return;
        info = await core.load(from, (r) => this.shell.progress(r));
      } finally {
        if (from !== url) URL.revokeObjectURL(from);
      }
      if (this.dead || ticket !== this.ticket) return;
      this.skeleton = info.hasRig && !info.hasMesh;
      core.setSkeleton(this.skeleton);
      core.stage.setGrid(this.grid);
      this.shell.setClips(info.clips, info.clips.length ? 0 : -1);
      this.shell.show('skeleton', info.hasRig);
      this.shell.show('grid', true);
      this.shell.show('fit', true);
      this.shell.press('skeleton', this.skeleton);
      this.shell.press('grid', this.grid);
      core.play(info.clips.length ? 0 : -1);
      this.loaded = true;
      this.shell.ready();
    } catch (err) {
      if (this.dead || ticket !== this.ticket || (err instanceof Error && err.message === 'superseded')) return;
      const text = err instanceof Error ? err.message : 'This file could not be read as a 3D model.';
      this.shell.fail(text);
      throw err;
    }
  }

  async capture(size = COVER_SIZE): Promise<Blob> {
    const core = this.core;
    if (!core || !this.loaded || this.dead) throw new Error('There is no model to capture.');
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
