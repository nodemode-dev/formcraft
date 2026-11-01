import * as THREE from 'three';
import type { PlaneOptions } from '../../../engine/scene/types';
import { parseColor } from './common';
import { CHROMA_DEFAULT_COLOR, CHROMA_DEFAULT_THRESHOLD } from './palette';

const SOFTNESS = 0.08;

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const FRAGMENT = `
uniform sampler2D map;
uniform vec3 uKey;
uniform float uThreshold;
uniform float uSoftness;
uniform float uKeyOn;
varying vec2 vUv;

vec2 chromaOf( vec3 c ) {
  return vec2( -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b, 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b );
}

void main() {
  vec4 tex = texture2D( map, vUv );
  #ifdef DECODE_VIDEO
    vec3 encoded = tex.rgb;
    tex = sRGBTransferEOTF( tex );
  #else
    vec3 encoded = sRGBTransferOETF( tex ).rgb;
  #endif
  float alpha = tex.a;
  if ( uKeyOn > 0.5 ) {
    float d = distance( chromaOf( encoded ), chromaOf( uKey ) );
    alpha *= smoothstep( uThreshold, uThreshold + uSoftness, d );
  }
  if ( alpha < 0.004 ) discard;
  gl_FragColor = vec4( tex.rgb, alpha );
  #include <colorspace_fragment>
}
`;

export function createPlaneMaterial(map: THREE.Texture, plane: PlaneOptions | undefined): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      uKey: { value: new THREE.Vector3(0, 1, 0) },
      uThreshold: { value: CHROMA_DEFAULT_THRESHOLD },
      uSoftness: { value: SOFTNESS },
      uKeyOn: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  if ((map as THREE.VideoTexture).isVideoTexture) material.defines.DECODE_VIDEO = '';
  applyChroma(material, plane);
  return material;
}

export function applyChroma(material: THREE.ShaderMaterial, plane: PlaneOptions | undefined): void {
  const chroma = plane?.chroma;
  const u = material.uniforms;
  u.uKeyOn.value = chroma?.on ? 1 : 0;
  const key = parseColor(chroma?.color, CHROMA_DEFAULT_COLOR).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  (u.uKey.value as THREE.Vector3).set(key.r, key.g, key.b);
  const threshold = chroma?.threshold;
  u.uThreshold.value = typeof threshold === 'number' && Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : CHROMA_DEFAULT_THRESHOLD;
}
