import * as THREE from 'three';
import { DEFAULT_FOCAL_MM, type SceneSource } from '../../../engine/scene/types';
import { CONTENT_LAYER } from '../contract';
import { fovFromFocal } from './framing';
import type { ObjectSync } from './objects';
import { OUT_FAR, OUT_NEAR, docWorld } from './rig';

export interface OutputFrame {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  canvas(): OffscreenCanvas | HTMLCanvasElement;
}

export interface OutputHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  source: SceneSource;
  sync: ObjectSync;
  enter(): () => void;
  around(draw: () => void): void;
  hasSplats(): boolean;
  settleSplats(draw: () => void, limitMs: number): Promise<void>;
}

const SAMPLES = 4;
const STILL_SPLAT_MS = 9000;
const FRAME_SPLAT_MS = 700;

export class OutputSession {
  readonly camera = new THREE.PerspectiveCamera(60, 1, OUT_NEAR, OUT_FAR);

  private readonly target: THREE.WebGLRenderTarget;
  private readonly raw: Uint8Array;
  private readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  private sheet: OffscreenCanvas | HTMLCanvasElement | null = null;
  private restore: (() => void) | null;
  private done = false;
  private drawn = false;

  constructor(private readonly host: OutputHost, readonly width: number, readonly height: number) {
    this.target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
      samples: SAMPLES,
      generateMipmaps: false,
    });
    this.raw = new Uint8Array(width * height * 4);
    this.rgba = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
    this.camera.layers.set(CONTENT_LAYER);
    this.restore = host.enter();
  }

  private pose(): void {
    const { source, sync } = this.host;
    const id = source.doc.activeCamera;
    const obj = source.object(id);
    const node = sync.rootOf(id);
    let world: THREE.Matrix4;
    if (node) {
      node.updateWorldMatrix(true, false);
      world = node.matrixWorld;
    } else {
      world = docWorld(source, id);
    }
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    world.decompose(p, q, new THREE.Vector3());
    this.camera.position.copy(p);
    this.camera.quaternion.copy(q);
    const focal = obj?.camera?.focal;
    this.camera.fov = fovFromFocal(typeof focal === 'number' && focal > 0 ? focal : DEFAULT_FOCAL_MM);
    this.camera.aspect = this.width / this.height;
    this.camera.near = OUT_NEAR;
    this.camera.far = OUT_FAR;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  private draw = (): void => {
    const { renderer, scene } = this.host;
    const prev = renderer.getRenderTarget();
    scene.updateMatrixWorld(true);
    this.pose();
    renderer.setRenderTarget(this.target);
    try {
      this.host.around(() => renderer.render(scene, this.camera));
    } finally {
      renderer.setRenderTarget(prev);
    }
  };

  async renderFrame(final = false): Promise<OutputFrame> {
    if (this.done) throw new Error('The output session has ended.');
    await this.host.sync.settleBuilt();
    this.draw();
    if (this.host.hasSplats()) {
      await this.host.settleSplats(this.draw, final ? STILL_SPLAT_MS : FRAME_SPLAT_MS);
    }
    this.read();
    this.drawn = true;
    return { width: this.width, height: this.height, rgba: this.rgba, canvas: () => this.paint() };
  }

  private read(): void {
    const { renderer } = this.host;
    renderer.readRenderTargetPixels(this.target, 0, 0, this.width, this.height, this.raw);
    const row = this.width * 4;
    for (let y = 0; y < this.height; y++) {
      this.rgba.set(this.raw.subarray((this.height - 1 - y) * row, (this.height - y) * row), y * row);
    }
  }

  private paint(): OffscreenCanvas | HTMLCanvasElement {
    if (!this.sheet) {
      if (typeof OffscreenCanvas === 'function') {
        this.sheet = new OffscreenCanvas(this.width, this.height);
      } else {
        const canvas = document.createElement('canvas');
        canvas.width = this.width;
        canvas.height = this.height;
        this.sheet = canvas;
      }
    }
    const ctx = this.sheet.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('The capture produced no image.');
    ctx.putImageData(new ImageData(this.rgba, this.width, this.height), 0, 0);
    return this.sheet;
  }

  async blob(): Promise<Blob> {
    if (!this.drawn) throw new Error('Nothing has been rendered yet.');
    const sheet = this.paint();
    if ('convertToBlob' in sheet) return await sheet.convertToBlob({ type: 'image/png' });
    return await new Promise<Blob>((resolve, reject) => {
      (sheet as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error('The capture produced no image.'))), 'image/png');
    });
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    this.target.dispose();
    this.sheet = null;
    const restore = this.restore;
    this.restore = null;
    restore?.();
  }
}
