import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { download } from './download';
import { Stage, disposeTree, takeCanvas, type StageColors } from './stage';

export { takeCanvas };

export interface ClipInfo { name: string; duration: number }
export interface ModelInfo { clips: ClipInfo[]; hasMesh: boolean; hasRig: boolean }

interface Pose { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }

class NodeLines extends THREE.LineSegments {
  private readonly pairs: Array<[THREE.Object3D, THREE.Object3D]>;

  constructor(root: THREE.Object3D, color: number) {
    const pairs: Array<[THREE.Object3D, THREE.Object3D]> = [];
    root.traverse((node) => {
      if (node !== root && node.parent) pairs.push([node.parent, node]);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3));
    super(geometry, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    this.pairs = pairs;
    this.matrixAutoUpdate = false;
    this.frustumCulled = false;
    this.renderOrder = 10;
  }

  override updateMatrixWorld(force?: boolean): void {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.pairs.forEach(([a, b], i) => {
      const ea = a.matrixWorld.elements;
      const eb = b.matrixWorld.elements;
      pos.setXYZ(i * 2, ea[12], ea[13], ea[14]);
      pos.setXYZ(i * 2 + 1, eb[12], eb[13], eb[14]);
    });
    pos.needsUpdate = true;
    this.matrixWorld.identity();
    super.updateMatrixWorld(force);
  }
}

function describe(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/draco/i.test(text)) return 'This file is Draco compressed, which the viewer does not read yet.';
  if (/ktx2/i.test(text)) return 'This file uses KTX2 textures, which the viewer does not read yet.';
  return 'This file could not be read as a 3D model.';
}

export class ModelCore {
  readonly stage: Stage;

  private readonly pivot = new THREE.Group();
  private readonly accent: number;
  private root: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private rest = new Map<THREE.Object3D, Pose>();
  private morphs = new Map<THREE.Mesh, number[]>();
  private helper: THREE.Object3D | null = null;
  private running = false;
  private skeletonOn = false;
  private fitted = new THREE.Box3();
  private ticket = 0;
  private pending: AbortController | null = null;
  private dead = false;

  pace: (() => Promise<void>) | null = null;

  constructor(canvas: HTMLCanvasElement, host: HTMLElement | null, colors: StageColors, interactive: boolean, later = false) {
    this.accent = colors.accent;
    this.stage = new Stage({ canvas, host, colors, lit: true, later, antialias: true, interactive, pool: true });
    this.stage.scene.add(this.pivot);
    this.stage.hook = (dt) => this.advance(dt);
  }

  private advance(dt: number): boolean {
    if (!this.mixer || !this.running) return false;
    this.mixer.update(dt);
    return true;
  }

  async load(url: string, onProgress: (ratio: number) => void): Promise<ModelInfo> {
    this.clear();
    const mine = ++this.ticket;
    this.pending?.abort();
    const ctl = new AbortController();
    this.pending = ctl;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    let gltf;
    try {
      const bytes = await download(url, onProgress, ctl.signal);
      await this.pace?.();
      if (ctl.signal.aborted) throw new Error('superseded');
      gltf = await loader.parseAsync(bytes.buffer as ArrayBuffer, THREE.LoaderUtils.extractUrlBase(url));
    } catch (err) {
      if (ctl.signal.aborted) throw new Error('superseded');
      throw new Error(describe(err));
    }
    const root = gltf.scene;
    if (this.dead || mine !== this.ticket) {
      disposeTree(root);
      throw new Error('superseded');
    }
    this.root = root;
    this.clips = gltf.animations ?? [];
    this.pivot.add(root);
    let meshes = 0;
    let bones = 0;
    root.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) meshes++;
      if ((node as THREE.Bone).isBone) bones++;
      this.rest.set(node, { p: node.position.clone(), q: node.quaternion.clone(), s: node.scale.clone() });
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh.morphTargetInfluences) this.morphs.set(mesh, mesh.morphTargetInfluences.slice());
    });
    this.normalise(root);
    const rig = bones > 0 || (meshes === 0 && this.rest.size > 1);
    if (rig) this.buildHelper(root, bones > 0);
    this.mixer = this.clips.length ? new THREE.AnimationMixer(root) : null;
    return {
      clips: this.clips.map((c, i) => ({ name: c.name || `Clip ${i + 1}`, duration: c.duration })),
      hasMesh: meshes > 0,
      hasRig: rig,
    };
  }

  private normalise(root: THREE.Object3D): void {
    this.pivot.scale.setScalar(1);
    this.pivot.position.set(0, 0, 0);
    this.pivot.updateMatrixWorld(true);
    let vertices = 0;
    root.traverse((node) => {
      const geometry = (node as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      vertices += geometry?.getAttribute('position')?.count ?? 0;
    });
    const box = new THREE.Box3().setFromObject(root, vertices < 400000);
    if (box.isEmpty()) {
      root.traverse((node) => box.expandByPoint(new THREE.Vector3().setFromMatrixPosition(node.matrixWorld)));
    }
    const size = box.getSize(new THREE.Vector3());
    const largest = Math.max(size.x, size.y, size.z);
    const scale = Number.isFinite(largest) && largest > 0 ? 2 / largest : 1;
    const center = box.getCenter(new THREE.Vector3());
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y) || !Number.isFinite(center.z)) center.set(0, 0, 0);
    const floor = Number.isFinite(box.min.y) ? box.min.y : 0;
    this.pivot.scale.setScalar(scale);
    this.pivot.position.set(-center.x * scale, -floor * scale, -center.z * scale);
    this.pivot.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(0, ((box.max.y - floor) * scale) / 2, 0),
      new THREE.Vector3(size.x * scale, Math.max(size.y * scale, 0.01), size.z * scale),
    );
    this.fitted = fitted;
    this.stage.frame(fitted);
  }

  private buildHelper(root: THREE.Object3D, bones: boolean): void {
    const helper: THREE.Object3D = bones ? new THREE.SkeletonHelper(root) : new NodeLines(root, this.accent);
    if (bones) {
      const skeleton = helper as THREE.SkeletonHelper;
      skeleton.setColors(new THREE.Color(this.accent), new THREE.Color(this.accent));
      const mat = skeleton.material as THREE.LineBasicMaterial;
      mat.depthTest = false;
      mat.transparent = true;
      skeleton.renderOrder = 10;
    }
    helper.visible = this.skeletonOn;
    this.helper = helper;
    this.stage.addHelper(helper);
  }

  get hasHelper(): boolean {
    return this.helper !== null;
  }

  setSkeleton(on: boolean): void {
    this.skeletonOn = on;
    if (this.helper) this.helper.visible = on;
    this.stage.request();
  }

  play(index: number): void {
    const mixer = this.mixer;
    if (!mixer) return;
    mixer.stopAllAction();
    this.running = false;
    this.restore();
    const clip = this.clips[index];
    if (clip) {
      mixer.clipAction(clip).reset().play();
      this.running = true;
    }
    this.stage.request();
  }

  private restore(): void {
    for (const [node, pose] of this.rest) {
      node.position.copy(pose.p);
      node.quaternion.copy(pose.q);
      node.scale.copy(pose.s);
    }
    for (const [mesh, values] of this.morphs) {
      if (mesh.morphTargetInfluences) values.forEach((v, i) => (mesh.morphTargetInfluences![i] = v));
    }
  }

  fit(): void {
    this.stage.frame(this.fitted);
  }

  clear(): void {
    this.running = false;
    this.mixer?.stopAllAction();
    if (this.root) this.mixer?.uncacheRoot(this.root);
    this.mixer = null;
    if (this.helper) {
      this.stage.removeHelper(this.helper);
      (this.helper as THREE.LineSegments).geometry?.dispose();
      ((this.helper as THREE.LineSegments).material as THREE.Material | undefined)?.dispose();
      this.helper = null;
    }
    if (this.root) {
      this.pivot.remove(this.root);
      disposeTree(this.root);
      this.root = null;
    }
    this.clips = [];
    this.rest.clear();
    this.morphs.clear();
  }

  snapshot(size: number, background: number): Promise<Blob> {
    return this.stage.snapshot(size, background);
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.pending?.abort();
    this.clear();
    this.stage.dispose();
  }
}
