import * as THREE from 'three';
import type { SceneSource } from '../../../engine/scene/types';
import type { ObjectSync } from './objects';

export const SHADOW_LAYER = 3;

const RES = 512;
const RANGE = 1.4;
const DARKNESS = 0.6;
const PAD = 0.8;
const MIN_SIDE = 2;
const MAX_SIDE = 30;
const MAX_CASTER = 14;
const BLUR = 0.16;
const OVER_SPLATS = 900;

const BLUR_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BLUR_FRAGMENT = `
uniform sampler2D tex;
uniform vec2 step;
varying vec2 vUv;
void main() {
  float sum = 0.0;
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    float f = float(i);
    float w = exp(-f * f * 0.12);
    sum += texture2D(tex, vUv + step * f).a * w;
    total += w;
  }
  gl_FragColor = vec4(0.0, 0.0, 0.0, sum / total);
}`;

const shown = (node: THREE.Object3D | null): boolean => {
  for (let at = node; at; at = at.parent) if (!at.visible) return false;
  return node !== null;
};

export class ContactShadows {
  readonly plane: THREE.Mesh;
  lastMs = 0;
  updates = 0;

  private readonly depthMaterial: THREE.MeshDepthMaterial;
  private readonly blurMaterial: THREE.ShaderMaterial;
  private readonly blurQuad: THREE.Mesh;
  private readonly blurScene = new THREE.Scene();
  private readonly blurEye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, RANGE);
  private readonly a: THREE.WebGLRenderTarget;
  private readonly b: THREE.WebGLRenderTarget;
  private readonly clear = new THREE.Color();
  private enabled = true;
  private signature = '';

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly sync: ObjectSync,
    private readonly source: SceneSource,
    private readonly overSplats?: () => boolean,
    private readonly floorAt?: (x: number, y: number, z: number) => number | null,
  ) {
    const options = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: true, generateMipmaps: false };
    this.a = new THREE.WebGLRenderTarget(RES, RES, options);
    this.b = new THREE.WebGLRenderTarget(RES, RES, { ...options, depthBuffer: false });
    this.depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending });
    this.depthMaterial.onBeforeCompile = (shader): void => {
      shader.uniforms.darkness = { value: DARKNESS };
      shader.fragmentShader = 'uniform float darkness;\n' + shader.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 1.5 ) * darkness );');
    };
    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null }, step: { value: new THREE.Vector2() } },
      vertexShader: BLUR_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.blurQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMaterial);
    this.blurQuad.frustumCulled = false;
    this.blurScene.add(this.blurQuad);

    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(Math.PI / 2);
    this.plane = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ map: this.a.texture, color: 0x000000, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    this.plane.name = 'contact-shadow';
    this.plane.renderOrder = -10;
    this.plane.frustumCulled = false;
    this.plane.visible = false;
    this.plane.raycast = (): void => undefined;
    this.plane.position.y = 0.003;
    scene.add(this.plane);
    this.eye.up.set(0, 0, 1);
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) this.plane.visible = false;
    this.signature = '';
  }

  private floor = 0;

  private casters(): { ids: string[]; box: THREE.Box3 } {
    const ids: string[] = [];
    const box = new THREE.Box3();
    const one = new THREE.Box3();
    const size = new THREE.Vector3();
    for (const obj of this.source.doc.objects) {
      if (obj.kind !== 'model' && obj.kind !== 'shape') continue;
      if (obj.kind === 'model' && obj.role === 'set') continue;
      const root = this.sync.rootOf(obj.id);
      if (!shown(root)) continue;
      const b = this.sync.boundsOf(obj.id);
      if (!b || b.isEmpty()) continue;
      one.copy(b);
      one.getSize(size);
      if (size.x > MAX_CASTER || size.z > MAX_CASTER || one.min.y > this.floor + RANGE || one.max.y < this.floor) continue;
      ids.push(obj.id);
      box.union(one);
    }
    return { ids, box };
  }

  private sign(ids: string[], box: THREE.Box3): string {
    let bones = 0;
    for (const id of ids) {
      const skinned = this.sync.builtOf(id)?.skinned;
      if (!skinned) continue;
      for (const bone of skinned.bones) {
        const e = bone.matrixWorld.elements;
        bones += e[12] * 1.1 + e[13] * 1.3 + e[14] * 1.7 + e[0] * 0.3 + e[5] * 0.5 + e[10] * 0.7 + e[1] * 0.2 + e[4] * 0.4 + e[8] * 0.6 + e[2] * 0.9;
      }
    }
    return [this.sync.version, this.floor.toFixed(3), ids.length, box.min.toArray().map((n) => n.toFixed(3)).join(), box.max.toArray().map((n) => n.toFixed(3)).join(), bones.toFixed(4)].join('|');
  }

  update(force = false): void {
    if (!this.enabled) {
      this.plane.visible = false;
      return;
    }
    this.scene.updateMatrixWorld();
    const onSplats = this.overSplats?.() === true;
    this.plane.renderOrder = onSplats ? OVER_SPLATS : -10;
    let found = this.casters();
    if (onSplats && this.floorAt && found.ids.length > 0) {
      const level = this.floorAt((found.box.min.x + found.box.max.x) / 2, found.box.min.y + 0.5, (found.box.min.z + found.box.max.z) / 2) ?? 0;
      if (Math.abs(level - this.floor) > 0.005) {
        this.floor = level;
        found = this.casters();
      }
    } else if (!onSplats && this.floor !== 0) {
      this.floor = 0;
      found = this.casters();
    }
    const { ids, box } = found;
    if (ids.length === 0) {
      this.plane.visible = false;
      this.signature = '';
      return;
    }
    const signature = this.sign(ids, box);
    if (!force && signature === this.signature) {
      this.plane.visible = true;
      return;
    }
    this.signature = signature;
    const started = performance.now();
    this.render(ids, box);
    this.lastMs = performance.now() - started;
    this.updates++;
  }

  private render(ids: string[], box: THREE.Box3): void {
    const { renderer, scene } = this;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const side = Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) + PAD * 2));
    const half = side / 2;
    this.eye.left = -half;
    this.eye.right = half;
    this.eye.top = half;
    this.eye.bottom = -half;
    this.eye.position.set(cx, this.floor, cz);
    this.eye.lookAt(cx, this.floor + 1, cz);
    this.eye.updateProjectionMatrix();
    this.eye.updateMatrixWorld(true);
    this.eye.layers.set(SHADOW_LAYER);

    const marked: THREE.Object3D[] = [];
    for (const id of ids) {
      this.sync.rootOf(id)?.traverse((node) => {
        node.layers.enable(SHADOW_LAYER);
        marked.push(node);
      });
    }
    const hidden: THREE.Object3D[] = [];
    for (const child of scene.children) {
      if (child !== this.sync.content && child.visible) {
        child.visible = false;
        hidden.push(child);
      }
    }
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    const prevClear = this.clear.getHex();
    const prevBackground = scene.background;
    const prevEnvironment = scene.environment;
    try {
      scene.background = null;
      scene.environment = null;
      scene.overrideMaterial = this.depthMaterial;
      renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.a);
      renderer.render(scene, this.eye);
      scene.overrideMaterial = null;
      const radius = BLUR / side;
      this.blur(this.a, this.b, radius, 0);
      this.blur(this.b, this.a, radius, 1);
      this.blur(this.a, this.b, radius * 0.5, 0);
      this.blur(this.b, this.a, radius * 0.5, 1);
    } finally {
      scene.overrideMaterial = null;
      scene.background = prevBackground;
      scene.environment = prevEnvironment;
      for (const node of marked) node.layers.disable(SHADOW_LAYER);
      for (const child of hidden) child.visible = true;
      renderer.autoClear = prevAuto;
      renderer.setClearColor(prevClear, prevAlpha);
      renderer.setRenderTarget(prevTarget);
    }
    this.plane.position.set(cx, this.floor + 0.003, cz);
    this.plane.scale.set(side, 1, side);
    this.plane.visible = true;
  }

  private blur(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, radius: number, axis: 0 | 1): void {
    const u = this.blurMaterial.uniforms;
    u.tex.value = from.texture;
    (u.step.value as THREE.Vector2).set(axis === 0 ? radius / 4 : 0, axis === 1 ? radius / 4 : 0);
    this.renderer.setRenderTarget(to);
    this.renderer.clear();
    this.renderer.render(this.blurScene, this.blurEye);
  }

  dispose(): void {
    this.scene.remove(this.plane);
    this.plane.geometry.dispose();
    (this.plane.material as THREE.Material).dispose();
    this.a.dispose();
    this.b.dispose();
    this.depthMaterial.dispose();
    this.blurMaterial.dispose();
    this.blurQuad.geometry.dispose();
  }
}
