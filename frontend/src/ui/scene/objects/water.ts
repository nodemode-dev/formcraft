import * as THREE from 'three';
import type { Builder } from '../contract';
import { boundsOf, type ObjectBuilt, once, parseColor } from './common';
import { WATER_DEFAULT_COLOR, WATER_SIZE, WATER_TILE } from './palette';
import { acquireWaves, releaseWaves } from './waves';

const CACHE_KEY = 'formcraft-water-1';

const COMMON_ADD = `
uniform vec2 uWaveA;
uniform vec2 uWaveB;
`;

const NORMAL_SWAP = `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 waveA = texture2D( normalMap, vNormalMapUv + uWaveA ).xyz * 2.0 - 1.0;
  vec3 waveB = texture2D( normalMap, vNormalMapUv * 1.37 + vec2( 0.31, 0.17 ) + uWaveB ).xyz * 2.0 - 1.0;
  vec3 mapN = vec3( waveA.xy + waveB.xy, waveA.z * waveB.z );
  mapN.xy *= normalScale;
  normal = normalize( tbn * normalize( mapN ) );
#endif
`;

function plane(): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE);
  geometry.rotateX(-Math.PI / 2);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const tiles = WATER_SIZE / WATER_TILE;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tiles, uv.getY(i) * tiles);
  uv.needsUpdate = true;
  geometry.computeBoundingBox();
  return geometry;
}

export const waterBuilder: Builder = {
  kind: 'water',
  async build(obj, env) {
    const normals = acquireWaves();
    const geometry = plane();
    const offsetA = new THREE.Vector2();
    const offsetB = new THREE.Vector2();
    const material = new THREE.MeshStandardMaterial({
      color: parseColor(obj.color, WATER_DEFAULT_COLOR),
      roughness: 0.1,
      metalness: 0,
      normalMap: normals,
      normalScale: new THREE.Vector2(1, 1),
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWaveA = { value: offsetA };
      shader.uniforms.uWaveB = { value: offsetB };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COMMON_ADD}`)
        .replace('#include <normal_fragment_maps>', NORMAL_SWAP);
    };
    material.customProgramCacheKey = () => CACHE_KEY;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    const root = new THREE.Object3D();
    root.add(mesh);
    const local = geometry.boundingBox!.clone();
    let clock = 0;
    const built: ObjectBuilt = {
      root,
      pickTargets: [mesh],
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      update(next, keys) {
        if (keys.has('color')) material.color.copy(parseColor(next.color, WATER_DEFAULT_COLOR));
        env.requestRender();
      },
      tick(dt, time) {
        clock = Number.isFinite(time) ? time : clock + dt;
        offsetA.set(clock * 0.025, clock * 0.012);
        offsetB.set(-clock * 0.018, clock * 0.03);
        env.requestRender();
      },
      dispose: once(() => {
        mesh.removeFromParent();
        geometry.dispose();
        material.dispose();
        releaseWaves();
      }),
    };
    return built;
  },
};
