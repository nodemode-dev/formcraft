import type { ModelView } from '../../../engine/canvas/types';

export const NATIVE = 512;
export const SCALE_RANGE = { min: 0.1, max: 3 } as const;
export const FOV_RANGE = { min: 20, max: 90 } as const;
export const PITCH_RANGE = { min: -1.45, max: 1.45 } as const;
export const TARGET_Y = 0.4;
const BASE_OFFSET: readonly [number, number, number] = [1.5, 1.1, 1.5];

type Three = typeof import('three');

export const clampView = (v: ModelView): ModelView => ({
  scale: Math.min(SCALE_RANGE.max, Math.max(SCALE_RANGE.min, Number.isFinite(v.scale) ? v.scale : 1)),
  yaw: Number.isFinite(v.yaw) ? v.yaw : 0,
  pitch: Math.min(PITCH_RANGE.max, Math.max(PITCH_RANGE.min, Number.isFinite(v.pitch) ? v.pitch : 0)),
  fov: Math.min(FOV_RANGE.max, Math.max(FOV_RANGE.min, Number.isFinite(v.fov) ? v.fov : 45)),
});

export function cameraFor(view: ModelView): { position: [number, number, number]; target: [number, number, number] } {
  const [ox, oy, oz] = BASE_OFFSET;
  const radius = Math.hypot(ox, oy, oz);
  const azimuth = Math.atan2(ox, oz) + view.yaw;
  const elevation = Math.min(PITCH_RANGE.max, Math.max(PITCH_RANGE.min, Math.asin(oy / radius) + view.pitch));
  const flat = Math.cos(elevation) * radius;
  return {
    position: [Math.sin(azimuth) * flat, TARGET_Y + Math.sin(elevation) * radius, Math.cos(azimuth) * flat],
    target: [0, TARGET_Y, 0],
  };
}

export class ModelRig {
  readonly canvas: HTMLCanvasElement;

  private three: Three | null = null;
  private renderer: import('three').WebGLRenderer | null = null;
  private scene: import('three').Scene | null = null;
  private camera: import('three').PerspectiveCamera | null = null;
  private pivot: import('three').Group | null = null;
  private fitted = 1;
  private dead = false;

  constructor(readonly width = NATIVE, readonly height = NATIVE) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
  }

  async load(url: string): Promise<void> {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    const res = await fetch(url);
    if (!res.ok) throw new Error('The model file could not be downloaded.');
    const bytes = await res.arrayBuffer();
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(bytes, '');
    if (this.dead) {
      disposeTree(gltf.scene);
      throw new Error('superseded');
    }
    this.three = THREE;
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(this.width, this.height, false);
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 2));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.2));
    const lights: Array<[number, number, number, number]> = [
      [2, 10, 8, 2],
      [-6, 6, -4, 1.2],
      [0, 4, 10, 1],
    ];
    for (const [x, y, z, power] of lights) {
      const light = new THREE.DirectionalLight(0xffffff, power);
      light.position.set(x, y, z);
      scene.add(light);
    }
    const pivot = new THREE.Group();
    pivot.add(gltf.scene);
    pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
    const size = box.getSize(new THREE.Vector3());
    const largest = Math.max(size.x, size.y, size.z);
    this.fitted = Number.isFinite(largest) && largest > 0 ? 2 / largest : 1;
    const centre = box.getCenter(new THREE.Vector3());
    gltf.scene.position.set(-centre.x, -box.min.y, -centre.z);
    scene.add(pivot);
    this.scene = scene;
    this.pivot = pivot;
    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.05, 100);
  }

  draw(raw: ModelView): void {
    const { three: THREE, renderer, scene, camera, pivot } = this;
    if (!THREE || !renderer || !scene || !camera || !pivot || this.dead) return;
    const view = clampView(raw);
    pivot.scale.setScalar(this.fitted * view.scale);
    const cam = cameraFor(view);
    camera.fov = view.fov;
    camera.aspect = this.width / this.height;
    camera.position.set(...cam.position);
    camera.lookAt(new THREE.Vector3(...cam.target));
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  async png(view: ModelView): Promise<Blob> {
    this.draw(view);
    return await new Promise<Blob>((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The model could not be drawn.'))), 'image/png');
    });
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    if (this.scene) disposeTree(this.scene);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.scene = null;
    this.pivot = null;
    this.camera = null;
  }
}

function disposeTree(root: import('three').Object3D): void {
  root.traverse((node) => {
    const mesh = node as import('three').Mesh;
    mesh.geometry?.dispose?.();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      for (const value of Object.values(m)) {
        const tex = value as { isTexture?: boolean; dispose?: () => void } | null;
        if (tex && tex.isTexture) tex.dispose?.();
      }
      m.dispose();
    }
  });
}

export async function renderModel(url: string, view: ModelView): Promise<Blob> {
  const rig = new ModelRig();
  try {
    await rig.load(url);
    return await rig.png(view);
  } finally {
    rig.dispose();
  }
}
