import * as THREE from 'three';
import type { SkyboxId, Sun } from '../../../engine/scene/types';
import { Ibl } from './ibl';

export const TONE_MAPPING = THREE.ACESFilmicToneMapping;
export const EXPOSURE = 1;

export function configureRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = TONE_MAPPING;
  renderer.toneMappingExposure = EXPOSURE;
}

interface SkyLook {
  zenith: number;
  horizon: number;
  ground: number;
  glow: number;
  glowSize: number;
  glowDir: [number, number, number];
  stars: number;
  clouds: number;
}

const EMPTY_COLOR = new THREE.Color(0x282828);
const WARM = 0xfff1de;
const GROUND = 0x8a8a8a;
const DOME_RADIUS = 100;

const LOOKS: Record<'day' | 'night' | 'overcast', SkyLook> = {
  day: { zenith: 0x3d7fd1, horizon: 0xc4dff3, ground: 0x9ba39a, glow: 0xfff2cc, glowSize: 1, glowDir: [0.45, 0.62, 0.35], stars: 0, clouds: 0.3 },
  night: { zenith: 0x03050d, horizon: 0x151d38, ground: 0x070910, glow: 0xdbe4ff, glowSize: 0.35, glowDir: [-0.4, 0.55, -0.5], stars: 1, clouds: 0 },
  overcast: { zenith: 0x7d858e, horizon: 0xb4babf, ground: 0x7b8085, glow: 0x000000, glowSize: 0, glowDir: [0, 1, 0], stars: 0, clouds: 0.95 },
};

const STUDIO: SkyLook = { zenith: 0x9aa0a8, horizon: 0xc9ccd1, ground: 0x6f7073, glow: 0x000000, glowSize: 0, glowDir: [0, 1, 0], stars: 0, clouds: 0 };

const SUN_GAIN = 1.5;
const PANORAMA_SUN = 0.5;
const SKY_SUN: Record<SkyboxId, number> = { empty: 1, day: 1, night: 0.18, overcast: 0.25, black: 1 };
const SKY_LIGHT: Record<SkyboxId, number> = { empty: 0.9, day: 1, night: 6, overcast: 1.1, black: 0 };
const BLACK_AMBIENT = 0.5;

const VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = `
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 ground;
uniform vec3 glow;
uniform vec3 glowDir;
uniform float glowSize;
uniform float stars;
uniform float clouds;
varying vec3 vDir;
float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, ground, smoothstep(0.0, -0.22, h));
  if (glowSize > 0.0) {
    float s = max(dot(d, normalize(glowDir)), 0.0);
    col += glow * (pow(s, 500.0) * 2.5 + pow(s, 14.0) * 0.22) * glowSize;
  }
  if (stars > 0.0) {
    float s = step(0.9965, hash3(floor(d * 150.0)));
    col += vec3(s) * stars * smoothstep(0.02, 0.25, h);
  }
  if (clouds > 0.0 && h > 0.0) {
    vec2 p = d.xz / (h + 0.3) * 2.2;
    float n = fbm(p);
    float c = smoothstep(0.38, 0.8, n) * clouds * smoothstep(0.0, 0.18, h);
    col = mix(col, mix(horizon, vec3(1.0), 0.55), c);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() },
      glow: { value: new THREE.Color() },
      glowDir: { value: new THREE.Vector3(0, 1, 0) },
      glowSize: { value: 0 },
      stars: { value: 0 },
      clouds: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
}

function paintSky(material: THREE.ShaderMaterial, look: SkyLook): void {
  const u = material.uniforms;
  (u.zenith.value as THREE.Color).set(look.zenith);
  (u.horizon.value as THREE.Color).set(look.horizon);
  (u.ground.value as THREE.Color).set(look.ground);
  (u.glow.value as THREE.Color).set(look.glow);
  (u.glowDir.value as THREE.Vector3).set(...look.glowDir).normalize();
  u.glowSize.value = look.glowSize;
  u.stars.value = look.stars;
  u.clouds.value = look.clouds;
}

export class Environment {
  readonly hemisphere = new THREE.HemisphereLight(WARM, GROUND, 3);
  readonly sun = new THREE.DirectionalLight(WARM, 2);
  readonly ambient = new THREE.AmbientLight(0xffffff, BLACK_AMBIENT);
  readonly dome: THREE.Mesh;

  private readonly material: THREE.ShaderMaterial;
  private readonly ibl: Ibl;
  private id: SkyboxId = 'empty';
  private lightened = false;
  private readonly lightSky = new THREE.Color(0xf5f6f8);
  private readonly sunColor = new THREE.Color(WARM);
  private sunIntensity = 2;
  private panorama: { background: THREE.Texture | null; light: THREE.Texture | null } | null = null;

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.ibl = new Ibl(renderer);
    this.sun.castShadow = false;
    this.sun.position.set(4, 8, 3);
    this.ambient.visible = false;
    this.hemisphere.visible = false;
    this.material = skyMaterial();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 32, 16), this.material);
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    this.dome.visible = false;
    this.dome.name = 'sky';
    this.dome.onBeforeRender = (_renderer, _scene, camera): void => {
      this.dome.position.setFromMatrixPosition(camera.matrixWorld);
      this.dome.updateMatrixWorld();
    };
    scene.add(this.hemisphere, this.sun, this.ambient, this.dome);
    this.setSky('empty');
  }

  setSky(id: SkyboxId): void {
    this.id = id;
    const look = id === 'day' || id === 'night' || id === 'overcast' ? LOOKS[id] : null;
    this.dome.visible = look !== null && !this.panorama?.background;
    if (look) paintSky(this.material, look);
    this.light();
    this.paint();
  }

  setPanorama(background: THREE.Texture | null, light: THREE.Texture | null): void {
    this.panorama = background || light ? { background, light } : null;
    this.ibl.drop();
    this.setSky(this.id);
    this.applySun();
  }

  refresh(): void {
    this.ibl.forget();
    this.setSky(this.id);
  }

  private light(): void {
    const id = this.id;
    const pano = this.panorama;
    if (pano) {
      this.ambient.visible = false;
      this.hemisphere.visible = false;
      this.sun.visible = id !== 'black';
      try {
        const source = pano.light ?? (pano.background ? this.ibl.map(pano.background) : null);
        this.scene.environment = source;
      } catch {
        this.scene.environment = null;
        this.hemisphere.visible = true;
      }
      this.scene.environmentIntensity = typeof this.scene.userData.envIntensity === 'number' ? this.scene.userData.envIntensity : 1;
      return;
    }
    const look = id === 'empty' ? STUDIO : id === 'black' ? null : { ...LOOKS[id as 'day'], glowSize: 0, stars: 0, clouds: 0 };
    this.sun.visible = id !== 'black';
    this.ambient.visible = look === null;
    this.hemisphere.visible = false;
    if (!look) {
      this.scene.environment = null;
      return;
    }
    try {
      this.scene.environment = this.ibl.sky(id, () => {
        const sky = new THREE.Scene();
        const material = skyMaterial();
        paintSky(material, look);
        sky.add(new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 32, 16), material));
        return sky;
      });
      this.scene.environmentIntensity = SKY_LIGHT[id];
    } catch {
      this.scene.environment = null;
      this.hemisphere.visible = true;
    }
  }

  private applySun(): void {
    const id = this.id;
    const scale = (this.panorama ? PANORAMA_SUN : SKY_SUN[id]) * SUN_GAIN;
    this.sun.intensity = this.sunIntensity * scale;
    this.sun.color.copy(this.sunColor);
    if (id === 'night' && !this.panorama) this.sun.color.multiply(new THREE.Color(0.6, 0.72, 1));
  }

  setEditorLook(lightened: boolean, sky: THREE.Color): void {
    this.lightened = lightened;
    this.lightSky.copy(sky);
    this.paint();
  }

  private paint(): void {
    const scene = this.scene;
    if (this.panorama?.background) {
      scene.background = this.panorama.background;
      return;
    }
    if (this.id === 'empty') {
      const color = this.lightened ? this.lightSky : EMPTY_COLOR;
      if (scene.background instanceof THREE.Color) scene.background.copy(color);
      else scene.background = color.clone();
    } else if (this.id === 'black') {
      scene.background = new THREE.Color(0x000000);
    } else {
      scene.background = null;
    }
  }

  setSun(sun: Sun): void {
    const [x, y, z] = sun.direction;
    const v = new THREE.Vector3(x, y, z);
    if (v.lengthSq() < 1e-8) v.set(0.4, 0.8, 0.3);
    if (v.y < 0) v.negate();
    this.sun.position.copy(v.normalize().multiplyScalar(10));
    this.sunColor.set(sun.color);
    this.sunIntensity = sun.intensity;
    this.applySun();
    if (this.id === 'day') (this.material.uniforms.glowDir.value as THREE.Vector3).copy(v);
  }

  dispose(): void {
    this.ibl.dispose();
    this.scene.environment = null;
    this.scene.remove(this.hemisphere, this.sun, this.ambient, this.dome);
    this.dome.geometry.dispose();
    this.material.dispose();
  }
}
