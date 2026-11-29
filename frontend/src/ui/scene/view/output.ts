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
  bare(draw: () => void): void;
  prepare?(): void;
  hasSplats(): boolean;
  settleSplats(draw: () => void, limitMs: number): Promise<void>;
}

export type PassKind = 'depth' | 'mask';

interface PassTargets {
  scene: THREE.WebGLRenderTarget;
  flat: THREE.WebGLRenderTarget;
  depthTexture: THREE.DepthTexture;
  material: THREE.ShaderMaterial;
  quad: THREE.Mesh;
  stage: THREE.Scene;
  shot: THREE.OrthographicCamera;
}

const PASS_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const PASS_FRAGMENT = `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform float near;
uniform float far;
uniform float lo;
uniform float hi;
uniform float mode;
varying vec2 vUv;
#include <packing>
void main() {
  float v = 0.0;
  if (mode > 0.5) {
    v = clamp((texture2D(tColor, vUv).a - 0.04) / 0.86, 0.0, 1.0);
  } else {
    float d = texture2D(tDepth, vUv).x;
    if (d < 1.0) {
      float dist = -perspectiveDepthToViewZ(d, near, far);
      v = 1.0 - clamp((dist - lo) / max(hi - lo, 0.0001), 0.0, 1.0);
    }
  }
  gl_FragColor = vec4(vec3(v), 1.0);
}`;

const shown = (node: THREE.Object3D | null): boolean => {
  if (!node) return false;
  for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
  return true;
};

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
  private pass: PassTargets | null = null;

  constructor(private readonly host: OutputHost, readonly width: number, readonly height: number) {
    this.target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
      samples: SAMPLES,
      generateMipmaps: false,
    });
    Object.assign(this.target, { isXRRenderTarget: true });
    this.target.texture.internalFormat = 'RGBA8';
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
    this.host.prepare?.();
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

  async passBlob(kind: PassKind): Promise<Blob> {
    if (this.done) throw new Error('The output session has ended.');
    await this.host.sync.settleBuilt();
    const pass = this.passTargets();
    const draw = (): void => this.drawPass(pass);
    draw();
    if (this.host.hasSplats()) await this.host.settleSplats(draw, STILL_SPLAT_MS);
    return await this.flatten(pass, kind);
  }

  private passTargets(): PassTargets {
    if (this.pass) return this.pass;
    const { width, height } = this;
    const depthTexture = new THREE.DepthTexture(width, height);
    const scene = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
      depthTexture,
      samples: SAMPLES,
      generateMipmaps: false,
    });
    const flat = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      depthBuffer: false,
      generateMipmaps: false,
    });
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: scene.texture },
        tDepth: { value: depthTexture },
        near: { value: OUT_NEAR },
        far: { value: OUT_FAR },
        lo: { value: 0 },
        hi: { value: 1 },
        mode: { value: 0 },
      },
      vertexShader: PASS_VERTEX,
      fragmentShader: PASS_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const stage = new THREE.Scene();
    stage.add(quad);
    this.pass = { scene, flat, depthTexture, material, quad, stage, shot: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    return this.pass;
  }

  private drawPass(pass: PassTargets): void {
    const { renderer, scene } = this.host;
    const prev = renderer.getRenderTarget();
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    scene.updateMatrixWorld(true);
    this.pose();
    renderer.setRenderTarget(pass.scene);
    renderer.setClearColor(0x000000, 0);
    try {
      this.host.around(() => this.host.bare(() => renderer.render(scene, this.camera)));
    } finally {
      renderer.setClearColor(color, alpha);
      renderer.setRenderTarget(prev);
    }
  }

  private depthRange(): [number, number] {
    const { source, sync } = this.host;
    const box = new THREE.Box3();
    const water = new THREE.Box3();
    for (const o of source.doc.objects) {
      if (o.kind === 'camera' || o.kind === 'light' || o.kind === 'group' || !shown(sync.rootOf(o.id))) continue;
      const b = sync.boundsOf(o.id);
      if (b) (o.kind === 'water' ? water : box).union(b);
    }
    if (box.isEmpty()) box.copy(water);
    const { near, far, matrixWorldInverse } = this.camera;
    if (box.isEmpty()) return [near, far];
    let lo = Infinity;
    let hi = -Infinity;
    const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(matrixWorldInverse);
      lo = Math.min(lo, -p.z);
      hi = Math.max(hi, -p.z);
    }
    lo = Math.max(lo, near);
    return [lo, Math.min(Math.max(hi, lo + 0.001), far)];
  }

  async passFrames(): Promise<{ depth: Uint8ClampedArray<ArrayBuffer>; mask: Uint8ClampedArray<ArrayBuffer> }> {
    if (this.done) throw new Error('The output session has ended.');
    const pass = this.passTargets();
    this.drawPass(pass);
    return { depth: this.flatRgba(pass, 'depth'), mask: this.flatRgba(pass, 'mask') };
  }

  private async flatten(pass: PassTargets, kind: PassKind): Promise<Blob> {
    return await this.encode(this.flatRgba(pass, kind));
  }

  private flatRgba(pass: PassTargets, kind: PassKind): Uint8ClampedArray<ArrayBuffer> {
    const { renderer } = this.host;
    const [lo, hi] = this.depthRange();
    const u = pass.material.uniforms;
    u.near.value = this.camera.near;
    u.far.value = this.camera.far;
    u.lo.value = lo;
    u.hi.value = hi;
    u.mode.value = kind === 'mask' ? 1 : 0;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(pass.flat);
    try {
      renderer.render(pass.stage, pass.shot);
    } finally {
      renderer.setRenderTarget(prev);
    }
    const raw = new Uint8Array(this.width * this.height * 4);
    renderer.readRenderTargetPixels(pass.flat, 0, 0, this.width, this.height, raw);
    const grey = new Uint8ClampedArray(new ArrayBuffer(raw.length));
    const row = this.width * 4;
    for (let y = 0; y < this.height; y++) {
      grey.set(raw.subarray((this.height - 1 - y) * row, (this.height - y) * row), y * row);
    }
    return grey;
  }

  private async encode(rgba: Uint8ClampedArray<ArrayBuffer>): Promise<Blob> {
    let sheet: OffscreenCanvas | HTMLCanvasElement;
    if (typeof OffscreenCanvas === 'function') {
      sheet = new OffscreenCanvas(this.width, this.height);
    } else {
      sheet = document.createElement('canvas');
      sheet.width = this.width;
      sheet.height = this.height;
    }
    const ctx = sheet.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('The capture produced no image.');
    ctx.putImageData(new ImageData(rgba, this.width, this.height), 0, 0);
    if ('convertToBlob' in sheet) return await sheet.convertToBlob({ type: 'image/png' });
    return await new Promise<Blob>((resolve, reject) => {
      (sheet as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error('The capture produced no image.'))), 'image/png');
    });
  }

  private dropPass(): void {
    const pass = this.pass;
    this.pass = null;
    if (!pass) return;
    pass.scene.dispose();
    pass.flat.dispose();
    pass.depthTexture.dispose();
    pass.material.dispose();
    pass.quad.geometry.dispose();
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    this.target.dispose();
    this.dropPass();
    this.sheet = null;
    const restore = this.restore;
    this.restore = null;
    restore?.();
  }
}
