import * as THREE from 'three';
import type { Builder } from '../contract';
import type { SceneObject } from '../../../engine/scene/types';
import { boundsOf, hitMesh, markEditor, type ObjectBuilt, once, parseColor, unpickable } from './common';
import { LIGHT_DECAY, LIGHT_DEFAULT_COLOR, LIGHT_FALLBACK, LIGHT_GAIN, MARKER_HALO, MARKER_HIT_RADIUS, MARKER_RADIUS } from './palette';

let glow: { texture: THREE.CanvasTexture; refs: number } | null = null;

function acquireGlow(): THREE.CanvasTexture {
  if (!glow) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext('2d');
    if (g) {
      const ramp = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      ramp.addColorStop(0, 'rgba(255,255,255,0.95)');
      ramp.addColorStop(0.25, 'rgba(255,255,255,0.45)');
      ramp.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ramp;
      g.fillRect(0, 0, 64, 64);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    glow = { texture, refs: 0 };
  }
  glow.refs++;
  return glow.texture;
}

function releaseGlow(): void {
  if (!glow) return;
  glow.refs--;
  if (glow.refs > 0) return;
  glow.texture.dispose();
  glow = null;
}

function setup(light: THREE.PointLight, obj: Readonly<SceneObject>): void {
  const spec = obj.light ?? LIGHT_FALLBACK;
  light.intensity = Math.max(0, Number.isFinite(spec.intensity) ? spec.intensity : LIGHT_FALLBACK.intensity) * LIGHT_GAIN;
  light.distance = Math.max(0, Number.isFinite(spec.distance) ? spec.distance : LIGHT_FALLBACK.distance);
}

export const lightBuilder: Builder = {
  kind: 'light',
  async build(obj, env) {
    const color = parseColor(obj.color, LIGHT_DEFAULT_COLOR);
    const light = new THREE.PointLight(color, 1, 0, LIGHT_DECAY);
    setup(light, obj);
    const markerGeometry = new THREE.SphereGeometry(MARKER_RADIUS, 16, 12);
    const markerMaterial = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    const haloMaterial = new THREE.SpriteMaterial({
      map: acquireGlow(),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const halo = new THREE.Sprite(haloMaterial);
    halo.scale.setScalar(MARKER_HALO);
    unpickable(halo);
    const hit = hitMesh(new THREE.SphereGeometry(MARKER_HIT_RADIUS, 10, 8));
    const editor = new THREE.Object3D();
    editor.add(marker, halo, hit);
    markEditor(editor);
    const root = new THREE.Object3D();
    root.add(light, editor);
    const local = new THREE.Box3(
      new THREE.Vector3(-MARKER_RADIUS, -MARKER_RADIUS, -MARKER_RADIUS),
      new THREE.Vector3(MARKER_RADIUS, MARKER_RADIUS, MARKER_RADIUS),
    );
    const built: ObjectBuilt = {
      root,
      helpers: [editor],
      pickTargets: [hit, marker],
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      update(next, keys) {
        if (keys.has('color')) {
          const tint = parseColor(next.color, LIGHT_DEFAULT_COLOR);
          light.color.copy(tint);
          markerMaterial.color.copy(tint);
          haloMaterial.color.copy(tint);
        }
        if (keys.has('light')) setup(light, next);
        env.requestRender();
      },
      dispose: once(() => {
        root.remove(light, editor);
        light.dispose();
        markerGeometry.dispose();
        markerMaterial.dispose();
        haloMaterial.dispose();
        hit.geometry.dispose();
        (hit.material as THREE.Material).dispose();
        releaseGlow();
      }),
    };
    return built;
  },
};
