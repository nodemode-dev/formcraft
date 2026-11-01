import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { calm } from './idle';

export interface StageColors { background: number; grid: number; accent: number }

export interface StageOptions {
  canvas: HTMLCanvasElement;
  host: HTMLElement | null;
  colors: StageColors;
  lit: boolean;
  later?: boolean;
  antialias: boolean;
  interactive: boolean;
  pool?: boolean;
}

const FOV = 50;
const KEEP_MS = 45000;
const PAD = 1.1;
const DIAGONAL = new THREE.Vector3(1, 0.7, 1).normalize();
const POLL_MS = 8;

const sharedSeen = new WeakSet<object>();
let sharedRefs: Array<WeakRef<THREE.Texture>> = [];

if (typeof WeakRef === 'function') {
  const original = THREE.EventDispatcher.prototype.addEventListener as (type: string, listener: unknown) => void;
  THREE.EventDispatcher.prototype.addEventListener = function (this: THREE.EventDispatcher, type: string, listener: unknown): void {
    if (type === 'dispose' && (this as unknown as THREE.Texture).isTexture === true && !sharedSeen.has(this)) {
      sharedSeen.add(this);
      sharedRefs.push(new WeakRef(this as unknown as THREE.Texture));
    }
    original.call(this, type, listener);
  } as typeof THREE.EventDispatcher.prototype.addEventListener;
}

function forgetShared(renderer: THREE.WebGLRenderer): void {
  const live: Array<WeakRef<THREE.Texture>> = [];
  for (const ref of sharedRefs) {
    const tex = ref.deref();
    if (!tex) continue;
    live.push(ref);
    if (renderer.properties.has(tex)) tex.dispose();
  }
  sharedRefs = live;
}

function disposeTexture(tex: THREE.Texture): void {
  const data = (tex.source as { data?: unknown } | undefined)?.data;
  tex.dispose();
  if (typeof ImageBitmap !== 'undefined' && data instanceof ImageBitmap) data.close();
}

export function disposeMaterial(mat: THREE.Material): void {
  for (const value of Object.values(mat)) {
    if (value && (value as THREE.Texture).isTexture) disposeTexture(value as THREE.Texture);
  }
  mat.dispose();
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh & { skeleton?: THREE.Skeleton };
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) disposeMaterial(mat);
    mesh.skeleton?.dispose();
    if ((node as THREE.InstancedMesh).isInstancedMesh) (node as THREE.InstancedMesh).dispose();
  });
}

export function rootZoom(): number {
  const z = parseFloat(document.documentElement.style.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

interface Spare { renderer: THREE.WebGLRenderer; timer: number }

let spare: Spare | null = null;
const claimed = new WeakMap<HTMLCanvasElement, THREE.WebGLRenderer>();

async function retire(renderer: THREE.WebGLRenderer): Promise<void> {
  await calm();
  const canvas = renderer.domElement;
  const lost = renderer.getContext().isContextLost();
  renderer.dispose();
  if (!lost) renderer.forceContextLoss();
  canvas.width = 1;
  canvas.height = 1;
}

function park(renderer: THREE.WebGLRenderer): void {
  if (spare || renderer.getContext().isContextLost()) {
    void retire(renderer);
    return;
  }
  const entry: Spare = { renderer, timer: 0 };
  entry.timer = window.setTimeout(() => {
    if (spare === entry) spare = null;
    void retire(renderer);
  }, KEEP_MS);
  spare = entry;
}

export function takeCanvas(): HTMLCanvasElement | null {
  const found = spare;
  if (!found) return null;
  spare = null;
  window.clearTimeout(found.timer);
  if (found.renderer.getContext().isContextLost()) {
    void retire(found.renderer);
    return null;
  }
  claimed.set(found.renderer.domElement, found.renderer);
  return found.renderer.domElement;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  readonly controls: OrbitControls | null;
  readonly canvas: HTMLCanvasElement;
  hook: ((dt: number) => boolean) | null = null;
  lost: (() => void) | null = null;

  private readonly host: HTMLElement | null;
  private readonly colors: StageColors;
  private readonly helpers: THREE.Object3D[] = [];
  private readonly watcher: ResizeObserver | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private grid: THREE.GridHelper | null = null;
  private gridOn = false;
  private box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  private raf = 0;
  private last = 0;
  private w = 0;
  private h = 0;
  private framed = false;
  private released = false;
  private dead = false;
  private readonly pooled: boolean;

  constructor(opts: StageOptions) {
    this.canvas = opts.canvas;
    this.host = opts.host;
    this.colors = opts.colors;
    this.pooled = opts.pool === true;
    const kept = claimed.get(opts.canvas);
    claimed.delete(opts.canvas);
    this.renderer = kept ?? new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: opts.antialias, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(opts.colors.background, 1);
    if (kept) this.renderer.clear();
    this.scene.background = new THREE.Color(opts.colors.background);
    if (opts.lit) {
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      if (!opts.later) this.light();
    }
    this.scene.add(this.camera);
    opts.canvas.addEventListener('webglcontextlost', this.onLost);
    if (opts.interactive) {
      const controls = new OrbitControls(this.camera, opts.canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      controls.screenSpacePanning = true;
      controls.addEventListener('change', () => this.request());
      this.controls = controls;
    } else {
      this.controls = null;
    }
    if (opts.host && typeof ResizeObserver === 'function') {
      this.watcher = new ResizeObserver(() => this.resize());
      this.watcher.observe(opts.host);
    }
  }

  light(): void {
    if (this.dead || this.envTarget) return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.5;
    room.dispose();
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x45454f, 0.45));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    const fill = new THREE.DirectionalLight(0xc4d2ff, 0.8);
    fill.position.set(-4, 2, -3);
    const front = new THREE.DirectionalLight(0xffffff, 0.6);
    front.position.set(0, 1, 6);
    this.camera.add(front);
    this.scene.add(key, fill);
  }

  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.stop();
    this.lost?.();
  };

  addHelper(node: THREE.Object3D): void {
    this.helpers.push(node);
    this.scene.add(node);
  }

  removeHelper(node: THREE.Object3D): void {
    const at = this.helpers.indexOf(node);
    if (at >= 0) this.helpers.splice(at, 1);
    this.scene.remove(node);
  }

  resize(): boolean {
    const host = this.host;
    if (!host || this.dead) return false;
    const z = rootZoom();
    const w = Math.round(host.clientWidth * z);
    const h = Math.round(host.clientHeight * z);
    if (w < 2 || h < 2 || (w === this.w && h === this.h)) return false;
    const first = this.w === 0;
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.controls) {
      this.controls.rotateSpeed = z;
      this.controls.panSpeed = z;
    }
    if (first) this.frame(this.box);
    this.request();
    return true;
  }

  get sized(): boolean {
    return this.w > 0;
  }

  frame(box: THREE.Box3): void {
    this.box.copy(box);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius, 1e-6);
    if (this.controls && this.framed) {
      const damped = this.controls.enableDamping;
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = damped;
    }
    this.framed = true;
    this.place(this.camera, sphere.center, r, this.camera.aspect);
    if (this.controls) {
      this.controls.target.copy(sphere.center);
      this.controls.minDistance = r * 0.05;
      this.controls.maxDistance = r * 30;
      this.controls.update();
    }
    this.rebuildGrid();
    this.request();
  }

  private place(camera: THREE.PerspectiveCamera, center: THREE.Vector3, r: number, aspect: number): void {
    const v = THREE.MathUtils.degToRad(camera.fov);
    const hAngle = 2 * Math.atan(Math.tan(v / 2) * aspect);
    const dist = (r / Math.sin(Math.min(v, hAngle) / 2)) * PAD;
    camera.position.copy(center).addScaledVector(DIAGONAL, dist);
    camera.near = r * 0.01;
    camera.far = dist + r * 200;
    camera.aspect = aspect;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
  }

  setGrid(on: boolean): void {
    this.gridOn = on;
    this.rebuildGrid();
    this.request();
  }

  private rebuildGrid(): void {
    if (this.grid) {
      this.removeHelper(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
      this.grid = null;
    }
    if (!this.gridOn) return;
    const size = this.box.getSize(new THREE.Vector3());
    const span = Math.max(2, Math.ceil(Math.max(size.x, size.z) * 1.6));
    const grid = new THREE.GridHelper(span, span * 2, this.colors.grid, this.colors.grid);
    const mat = grid.material as THREE.LineBasicMaterial;
    mat.transparent = true;
    mat.opacity = 0.45;
    mat.depthWrite = false;
    const center = this.box.getCenter(new THREE.Vector3());
    grid.position.set(center.x, this.box.min.y, center.z);
    this.grid = grid;
    this.addHelper(grid);
  }

  request(): void {
    if (this.dead || this.released || this.raf) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    if (this.dead) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    let more = this.hook ? this.hook(dt) : false;
    if (this.controls?.update()) more = true;
    this.render();
    if (more) this.request();
    else this.last = 0;
  };

  render(): void {
    if (this.dead || !this.sized) return;
    this.renderer.render(this.scene, this.camera);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
  }

  async snapshot(size: number, background: number, settle?: () => Promise<void>): Promise<Blob> {
    const backdrop = this.scene.background;
    const prev = {
      pr: this.renderer.getPixelRatio(),
      pos: this.camera.position.clone(),
      quat: this.camera.quaternion.clone(),
      aspect: this.camera.aspect,
      near: this.camera.near,
      far: this.camera.far,
      grid: this.grid?.visible ?? false,
    };
    const sphere = this.box.getBoundingSphere(new THREE.Sphere());
    if (this.grid) this.grid.visible = false;
    this.scene.background = new THREE.Color(background);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.place(this.camera, sphere.center, Math.max(sphere.radius, 1e-6), 1);
    try {
      if (settle) await settle();
      const sheet = this.sheet(size);
      this.renderer.render(this.scene, this.camera);
      if (sheet) return await this.readBack(size, sheet);
      return await new Promise<Blob>((resolve, reject) => {
        this.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The capture produced no image.'))), 'image/png');
      });
    } finally {
      if (!this.dead) {
        if (this.grid) this.grid.visible = prev.grid;
        this.scene.background = backdrop;
        this.renderer.setPixelRatio(prev.pr);
        if (this.w > 0) this.renderer.setSize(this.w, this.h, false);
        this.camera.position.copy(prev.pos);
        this.camera.quaternion.copy(prev.quat);
        this.camera.aspect = prev.aspect;
        this.camera.near = prev.near;
        this.camera.far = prev.far;
        this.camera.updateProjectionMatrix();
        this.request();
      }
    }
  }

  private sheet(size: number): OffscreenCanvasRenderingContext2D | null {
    if (typeof OffscreenCanvas !== 'function' || typeof WebGL2RenderingContext === 'undefined') return null;
    if (!(this.renderer.getContext() instanceof WebGL2RenderingContext)) return null;
    return new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  }

  private async readBack(size: number, sheet: OffscreenCanvasRenderingContext2D): Promise<Blob> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const row = size * 4;
    const bytes = new Uint8ClampedArray(row * size);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes.byteLength, gl.STREAM_READ);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try {
      for (;;) {
        if (this.dead || !fence || gl.isContextLost()) throw new Error('The capture was interrupted.');
        const state = gl.clientWaitSync(fence, 0, 0);
        if (state === gl.WAIT_FAILED) throw new Error('The capture produced no image.');
        if (state !== gl.TIMEOUT_EXPIRED) break;
        await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    } finally {
      if (fence) gl.deleteSync(fence);
      gl.deleteBuffer(buffer);
    }
    const upright = new Uint8ClampedArray(bytes.length);
    for (let y = 0; y < size; y++) upright.set(bytes.subarray((size - 1 - y) * row, (size - y) * row), y * row);
    sheet.putImageData(new ImageData(upright, size, size), 0, 0);
    return await sheet.canvas.convertToBlob({ type: 'image/png' });
  }

  renderNow(): void {
    if (!this.dead) this.renderer.render(this.scene, this.camera);
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.stop();
    this.watcher?.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.controls?.dispose();
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.release();
    if (this.grid) {
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
    }
    disposeTree(this.scene);
    this.envTarget?.dispose();
    this.scene.environment = null;
    this.scene.background = null;
    this.scene.clear();
    forgetShared(this.renderer);
    if (this.pooled) {
      this.canvas.remove();
      park(this.renderer);
      return;
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.canvas.remove();
  }
}
