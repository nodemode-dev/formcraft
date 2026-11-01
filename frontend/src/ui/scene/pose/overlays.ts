import type { SceneContext } from '../context';
import { readTheme } from '../view/theme';
import { BoneLines, allPairs } from './lines';
import type { RigInfo, Rigs } from './rigs';

interface Entry {
  rig: RigInfo;
  lines: BoneLines;
}

const OPACITY = 0.7;

export class Overlays {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly ctx: SceneContext, private readonly rigs: Rigs) {
    const { store, editor, view } = ctx;
    rigs.events.on('rig', (id) => this.sync(id));
    rigs.events.on('gone', (id) => this.drop(id));
    rigs.events.on('reset', () => this.clear());
    store.on('removed', (id) => this.drop(id));
    store.on('changed', (id, keys) => {
      if (keys.includes('skeleton') || keys.includes('visible')) this.sync(id);
    });
    editor.on('pose', () => this.syncAll());
    editor.on('mode', () => this.syncAll());
    view.onFrame(() => {
      for (const e of this.entries.values()) e.lines.update();
    });
    this.syncAll();
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  private syncAll(): void {
    for (const o of this.ctx.store.objects) this.sync(o.id);
    for (const id of Array.from(this.entries.keys())) if (!this.ctx.store.has(id)) this.drop(id);
  }

  private sync(id: string): void {
    const { store, editor, view } = this.ctx;
    const obj = store.object(id);
    const rig = this.rigs.get(id);
    const want = !!obj && !!rig && obj.skeleton === true && obj.visible && editor.poseTarget !== id && editor.mode === 'build';
    const have = this.entries.get(id);
    if (!want || !rig) {
      if (have) this.drop(id);
      return;
    }
    if (have && have.rig === rig) return;
    if (have) this.drop(id);
    const lines = new BoneLines(rig.root, allPairs(rig.bones), readTheme(this.ctx.host).outline, OPACITY);
    view.scene.add(lines.object);
    this.entries.set(id, { rig, lines });
    view.requestRender();
  }

  private drop(id: string): void {
    const have = this.entries.get(id);
    if (!have) return;
    this.entries.delete(id);
    have.lines.dispose();
    this.ctx.view.requestRender();
  }

  private clear(): void {
    for (const id of Array.from(this.entries.keys())) this.drop(id);
  }
}
