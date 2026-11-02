import * as THREE from 'three';
import type { SceneView } from './scene-view';

export class Ibl {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly skies = new Map<string, THREE.WebGLRenderTarget>();
  private mapped: THREE.WebGLRenderTarget | null = null;
  private source: THREE.Texture | null = null;
  private current: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  sky(key: string, make: () => THREE.Scene): THREE.Texture {
    let target = this.skies.get(key);
    if (!target) {
      const scene = make();
      target = this.pmrem.fromScene(scene, 0, 0.1, 1000);
      this.skies.set(key, target);
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      });
    }
    this.current = target;
    return target.texture;
  }

  map(texture: THREE.Texture): THREE.Texture {
    if (this.mapped && this.source === texture) {
      this.current = this.mapped;
      return this.mapped.texture;
    }
    this.source = texture;
    if (texture.mapping === THREE.UVMapping) texture.mapping = THREE.EquirectangularReflectionMapping;
    if (texture.colorSpace === THREE.NoColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
    const next = this.pmrem.fromEquirectangular(texture);
    this.drop();
    this.mapped = next;
    this.current = next;
    return next.texture;
  }

  drop(): void {
    this.mapped?.dispose();
    this.mapped = null;
    this.source = null;
  }

  forget(): void {
    this.drop();
    for (const target of this.skies.values()) target.dispose();
    this.skies.clear();
    this.current = null;
  }

  get loaded(): boolean {
    return this.current !== null;
  }

  dispose(): void {
    this.drop();
    this.forget();
    this.pmrem.dispose();
  }
}

export function setEnvironmentMap(ctx: { readonly view: Pick<SceneView, 'setPanorama'> }, texture: THREE.Texture | null): void {
  ctx.view.setPanorama(texture, null);
}
