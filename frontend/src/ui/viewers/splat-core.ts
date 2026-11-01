import * as THREE from 'three';
import { PackedSplats, Readback, SparkRenderer, SplatAccumulator, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import { download } from './download';
import { Stage, type StageColors } from './stage';

export type SplatKind = 'spz' | 'ply' | 'splat' | 'ksplat' | 'sog';

const TYPES: Record<SplatKind, SplatFileType> = {
  spz: SplatFileType.SPZ,
  ply: SplatFileType.PLY,
  splat: SplatFileType.SPLAT,
  ksplat: SplatFileType.KSPLAT,
  sog: SplatFileType.PCSOGSZIP,
};

const SAMPLES = 80000;
const TRIM = 0.02;
const SETTLE_MS = 9000;
const DRAIN_MS = 20000;
const INIT_MS = 60000;

export class SplatCore {
  readonly stage: Stage;

  private readonly spark: SparkRenderer;
  private readonly abort = new AbortController();
  private mesh: SplatMesh | null = null;
  private local = new THREE.Box3();
  private flipped = true;
  private fitted = new THREE.Box3();
  private ticket = 0;
  private dead = false;
  private dirty = 0;

  pace: (() => Promise<void>) | null = null;

  constructor(canvas: HTMLCanvasElement, host: HTMLElement | null, colors: StageColors, interactive: boolean) {
    this.stage = new Stage({ canvas, host, colors, lit: false, antialias: false, interactive });
    this.spark = new SparkRenderer({
      renderer: this.stage.renderer,
      onDirty: () => {
        if (this.dead) return;
        this.dirty++;
        this.stage.request();
      },
    });
    this.stage.scene.add(this.spark);
  }

  async load(url: string, kind: SplatKind | null, name: string, onProgress: (ratio: number) => void): Promise<void> {
    this.clear();
    const mine = ++this.ticket;
    let mesh: SplatMesh | null = null;
    let timer = 0;
    try {
      const bytes = await download(url, onProgress, this.abort.signal);
      if (this.dead || mine !== this.ticket) throw new Error('superseded');
      mesh = new SplatMesh({ fileBytes: bytes, fileType: kind ? TYPES[kind] : undefined, fileName: name });
      const guard = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('timeout')), INIT_MS);
      });
      await Promise.race([mesh.initialized, guard]);
    } catch (err) {
      mesh?.dispose();
      if (err instanceof Error && err.message === 'superseded') throw err;
      if (this.abort.signal.aborted) throw new Error('superseded');
      throw new Error('This file could not be read as a Gaussian splat.');
    } finally {
      window.clearTimeout(timer);
    }
    if (this.dead || mine !== this.ticket) {
      mesh.dispose();
      throw new Error('superseded');
    }
    const count = mesh.packedSplats?.numSplats ?? mesh.extSplats?.numSplats ?? 0;
    if (count <= 0) {
      mesh.dispose();
      throw new Error('This file holds no Gaussians.');
    }
    await this.pace?.();
    if (this.dead || mine !== this.ticket) {
      mesh.dispose();
      throw new Error('superseded');
    }
    this.mesh = mesh;
    this.stage.scene.add(mesh);
    this.local = this.bounds(mesh, count);
    this.orient();
  }

  private bounds(mesh: SplatMesh, count: number): THREE.Box3 {
    const stride = Math.max(1, Math.ceil(count / SAMPLES));
    const size = Math.ceil(count / stride);
    const xs = new Float32Array(size);
    const ys = new Float32Array(size);
    const zs = new Float32Array(size);
    let used = 0;
    mesh.forEachSplat((index, center) => {
      if (index % stride !== 0 || used >= size) return;
      xs[used] = center.x;
      ys[used] = center.y;
      zs[used] = center.z;
      used++;
    });
    const cut = used > 60 ? Math.floor(used * TRIM) : 0;
    const pick = (a: Float32Array): [number, number] => {
      const s = a.subarray(0, used).sort();
      return [s[cut], s[used - 1 - cut]];
    };
    const [x0, x1] = pick(xs);
    const [y0, y1] = pick(ys);
    const [z0, z1] = pick(zs);
    return new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  }

  private orient(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    const lb = this.local;
    const box = this.flipped
      ? new THREE.Box3(new THREE.Vector3(lb.min.x, -lb.max.y, -lb.max.z), new THREE.Vector3(lb.max.x, -lb.min.y, -lb.min.z))
      : lb.clone();
    const size = box.getSize(new THREE.Vector3());
    const largest = Math.max(size.x, size.y, size.z);
    const scale = Number.isFinite(largest) && largest > 0 ? 2 / largest : 1;
    const center = box.getCenter(new THREE.Vector3());
    mesh.quaternion.set(this.flipped ? 1 : 0, 0, 0, this.flipped ? 0 : 1);
    mesh.scale.setScalar(scale);
    mesh.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    this.fitted = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(0, (size.y * scale) / 2, 0),
      new THREE.Vector3(size.x * scale, Math.max(size.y * scale, 0.01), size.z * scale),
    );
    this.stage.frame(this.fitted);
  }

  setFlip(on: boolean): void {
    this.flipped = on;
    this.orient();
  }

  get flip(): boolean {
    return this.flipped;
  }

  fit(): void {
    this.stage.frame(this.fitted);
  }

  clear(): void {
    if (!this.mesh) return;
    this.stage.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }

  private async settle(): Promise<void> {
    const until = performance.now() + SETTLE_MS;
    let quiet = 0;
    let seen = this.dirty;
    while (performance.now() < until && quiet < 4) {
      this.stage.renderNow();
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (this.dirty !== seen) {
        seen = this.dirty;
        quiet = 0;
      } else if (!this.spark.sorting && this.spark.activeSplats > 0) {
        quiet++;
      }
    }
  }

  snapshot(size: number, background: number): Promise<Blob> {
    return this.stage.snapshot(size, background, () => this.settle());
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.abort.abort();
    this.stage.release();
    this.clear();
    this.stage.scene.remove(this.spark);
    this.spark.sortDirty = false;
    this.drain(performance.now() + DRAIN_MS);
  }

  private busy(): boolean {
    const spark = this.spark;
    return spark.sorting || [spark.sortWorker, spark.lodWorker].some((w) => w !== null && Object.keys(w.messages).length > 0);
  }

  private drain(until: number): void {
    if (this.busy() && performance.now() < until) {
      window.setTimeout(() => this.drain(until), 40);
      return;
    }
    this.spark.dispose();
    for (const quad of [PackedSplats.fullScreenQuad, Readback.fullScreenQuad, SplatAccumulator.fullScreenQuad]) {
      quad.dispose();
      (quad.material as THREE.Material).dispose();
    }
    this.stage.dispose();
  }
}
