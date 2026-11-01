import * as THREE from 'three';
import { CONTENT_LAYER, EDITOR_LAYER } from '../contract';

const EXTENT = 900;
const SNAP = 5;
const FADE = 80;
const GROUND = 300;

const VERTEX = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = `
uniform vec3 lineColor;
uniform vec3 eye;
uniform float minor;
uniform float major;
uniform float fade;
varying vec3 vWorld;
float lines(vec2 p, float cell) {
  vec2 q = p / cell;
  vec2 g = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(1e-5));
  return 1.0 - min(min(g.x, g.y), 1.0);
}
void main() {
  float spread = fwidth(vWorld.x / 0.5) + fwidth(vWorld.z / 0.5);
  float fine = lines(vWorld.xz, 0.5) * minor * (1.0 - smoothstep(0.35, 0.9, spread));
  float wide = lines(vWorld.xz, 2.5) * major;
  float a = max(fine, wide);
  a *= 1.0 - smoothstep(fade * 0.2, fade, distance(vWorld.xz, eye.xz));
  if (a < 0.003) discard;
  gl_FragColor = vec4(lineColor, a);
  #include <colorspace_fragment>
}`;

export class Floor {
  readonly grid: THREE.Mesh;
  readonly ground: THREE.Mesh;

  private readonly material: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        lineColor: { value: new THREE.Color(0xffffff) },
        eye: { value: new THREE.Vector3() },
        minor: { value: 0.07 },
        major: { value: 0.14 },
        fade: { value: FADE },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.PlaneGeometry(EXTENT, EXTENT);
    plane.rotateX(-Math.PI / 2);
    this.grid = new THREE.Mesh(plane, this.material);
    this.grid.name = 'grid';
    this.grid.renderOrder = -1;
    this.grid.frustumCulled = false;
    this.grid.layers.set(EDITOR_LAYER);
    this.grid.onBeforeRender = (_renderer, _scene, camera): void => {
      const eye = this.material.uniforms.eye.value as THREE.Vector3;
      eye.setFromMatrixPosition(camera.matrixWorld);
      this.grid.position.set(Math.round(eye.x / SNAP) * SNAP, 0, Math.round(eye.z / SNAP) * SNAP);
      this.grid.updateMatrixWorld();
    };
    const flat = new THREE.PlaneGeometry(GROUND, GROUND);
    flat.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ visible: false }));
    this.ground.name = 'ground';
    this.ground.layers.set(CONTENT_LAYER);
    scene.add(this.grid, this.ground);
  }

  get visible(): boolean {
    return this.grid.visible;
  }

  setVisible(on: boolean): void {
    this.grid.visible = on;
  }

  setLook(lightBackground: boolean): void {
    (this.material.uniforms.lineColor.value as THREE.Color).set(lightBackground ? 0x303030 : 0xffffff);
  }

  dispose(): void {
    this.grid.parent?.remove(this.grid, this.ground);
    this.grid.geometry.dispose();
    this.material.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
  }
}
