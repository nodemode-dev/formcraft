import * as THREE from 'three';
import { CONTENT_LAYER } from '../contract';

export const MASK_LAYER = 2;
export const OUTLINE_PERIOD = 3;

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = `
uniform sampler2D mask;
uniform vec2 texel;
uniform vec3 pale;
uniform vec3 deep;
uniform float pulse;
varying vec2 vUv;
float at(vec2 offset) {
  return texture2D(mask, vUv + offset).r;
}
void main() {
  if (at(vec2(0.0)) < 0.5) discard;
  float lowest = min(min(at(vec2(texel.x, 0.0)), at(vec2(-texel.x, 0.0))), min(at(vec2(0.0, texel.y)), at(vec2(0.0, -texel.y))));
  if (lowest > 0.5) discard;
  gl_FragColor = vec4(mix(pale, deep, pulse), 1.0);
  #include <colorspace_fragment>
}`;

export class Outline {
  private readonly target = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: true, generateMipmaps: false });
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, fog: false, toneMapped: false });
  private readonly white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false, toneMapped: false });
  private readonly quad: THREE.Mesh;
  private readonly overlay = new THREE.Scene();
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2();
  private readonly clear = new THREE.Color();
  private marked: THREE.Object3D[] = [];
  private markedRoot: THREE.Object3D | null = null;
  private markedVersion = -1;

  readonly pale = new THREE.Color(0xfdba74);
  readonly deep = new THREE.Color(0xc2410c);

  constructor() {
    this.target.texture.minFilter = THREE.NearestFilter;
    this.target.texture.magFilter = THREE.NearestFilter;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        mask: { value: this.target.texture },
        texel: { value: new THREE.Vector2() },
        pale: { value: this.pale },
        deep: { value: this.deep },
        pulse: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.overlay.add(this.quad);
  }

  private unmark(): void {
    for (const node of this.marked) node.layers.disable(MASK_LAYER);
    this.marked = [];
    this.markedRoot = null;
  }

  private mark(root: THREE.Object3D, version: number): void {
    if (this.markedRoot === root && this.markedVersion === version) return;
    this.unmark();
    root.traverse((node) => {
      if (!node.layers.isEnabled(CONTENT_LAYER)) return;
      node.layers.enable(MASK_LAYER);
      this.marked.push(node);
    });
    this.markedRoot = root;
    this.markedVersion = version;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, root: THREE.Object3D | null, content: THREE.Object3D, version: number, seconds: number): void {
    if (!root || !root.visible) {
      if (this.markedRoot) this.unmark();
      return;
    }
    this.mark(root, version);
    if (this.marked.length === 0) return;

    renderer.getDrawingBufferSize(this.size);
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y);

    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    const prevClear = this.clear.getHex();
    const prevBackground = scene.background;
    const prevMask = camera.layers.mask;
    const hidden: THREE.Object3D[] = [];
    for (const child of scene.children) {
      if (child !== content && child.visible) {
        child.visible = false;
        hidden.push(child);
      }
    }
    try {
      scene.background = null;
      renderer.autoClear = false;
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, false);
      root.visible = false;
      camera.layers.set(CONTENT_LAYER);
      scene.overrideMaterial = this.black;
      renderer.render(scene, camera);
      root.visible = true;
      camera.layers.set(MASK_LAYER);
      scene.overrideMaterial = this.white;
      renderer.render(scene, camera);
    } finally {
      root.visible = true;
      scene.overrideMaterial = null;
      scene.background = prevBackground;
      camera.layers.mask = prevMask;
      for (const child of hidden) child.visible = true;
      renderer.setClearColor(prevClear, prevAlpha);
    }
    const ratio = renderer.getPixelRatio();
    (this.material.uniforms.texel.value as THREE.Vector2).set(ratio / this.size.x, ratio / this.size.y);
    this.material.uniforms.pulse.value = 0.5 + 0.5 * Math.sin((seconds / OUTLINE_PERIOD) * Math.PI * 2);
    renderer.setRenderTarget(prevTarget);
    renderer.render(this.overlay, this.eye);
    renderer.autoClear = prevAuto;
  }

  release(): void {
    if (this.markedRoot) this.unmark();
  }

  dispose(): void {
    this.unmark();
    this.target.dispose();
    this.black.dispose();
    this.white.dispose();
    this.quad.geometry.dispose();
    this.material.dispose();
  }
}

