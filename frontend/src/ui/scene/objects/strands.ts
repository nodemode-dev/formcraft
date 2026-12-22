import * as THREE from 'three';

const MIN_PIXELS = 1.15;
const ROOT = 1e-4;

type Kind = 'hair' | 'strand';
type Shader = THREE.WebGLProgramParametersWithUniforms;

export function strandKind(mat: THREE.Material | null | undefined): Kind | null {
  const kind = mat?.userData?.formcraft as unknown;
  return kind === 'hair' || kind === 'strand' ? kind : null;
}

function turnable(geometry: THREE.BufferGeometry): boolean {
  if (geometry.getAttribute('strandSide')) return true;
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  if (!position || !uv || position.count % 2 !== 0) return false;
  const n = position.count;
  const side = new Float32Array(n * 4);
  const along = new Float32Array(n * 3);
  const mid = new Float32Array((n / 2) * 3);
  let strand = 0;
  for (let i = 0; i < n; i += 2) {
    const at = (i / 2) * 3;
    const a = [position.getX(i), position.getY(i), position.getZ(i)];
    const b = [position.getX(i + 1), position.getY(i + 1), position.getZ(i + 1)];
    for (let k = 0; k < 3; k++) {
      mid[at + k] = (a[k] + b[k]) / 2;
      side[i * 4 + k] = a[k] - mid[at + k];
      side[(i + 1) * 4 + k] = b[k] - mid[at + k];
    }
    if (uv.getY(i) <= ROOT) strand++;
    const pick = 1 + ((strand * 0.618034) % 1) * 0.999;
    side[i * 4 + 3] = -pick;
    side[(i + 1) * 4 + 3] = pick;
  }
  const pairs = n / 2;
  for (let p = 0; p < pairs; p++) {
    const from = p > 0 && uv.getY(p * 2) > ROOT ? p - 1 : p;
    const to = p + 1 < pairs && uv.getY((p + 1) * 2) > ROOT ? p + 1 : p;
    const d = [0, 1, 2].map((k) => mid[to * 3 + k] - mid[from * 3 + k]);
    const long = Math.hypot(d[0], d[1], d[2]) || 1;
    for (const v of [p * 2, p * 2 + 1]) for (let k = 0; k < 3; k++) along[v * 3 + k] = d[k] / long;
  }
  geometry.setAttribute('strandSide', new THREE.BufferAttribute(side, 4));
  geometry.setAttribute('strandAlong', new THREE.BufferAttribute(along, 3));
  return true;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 strandSide;
attribute vec3 strandAlong;
uniform float strandView;
varying vec3 vStrand;
varying vec3 vOut;
varying float vCover;
varying float vAcross;
varying float vDown;
varying float vWide;
varying float vPick;
`;

const VERTEX_PLACE = /* glsl */ `
vec4 strandTurn = vec4( strandAlong, 0.0 );
#ifdef USE_SKINNING
  strandTurn = skinMatrix * strandTurn;
#endif
vStrand = normalize( ( modelViewMatrix * strandTurn ).xyz );
vOut = normalize( vNormal );
float strandHalf = length( ( modelViewMatrix * vec4( strandSide.xyz, 0.0 ) ).xyz );
vec3 strandEye = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( - mvPosition.xyz );
vec3 strandAcross = cross( vStrand, strandEye );
strandAcross = length( strandAcross ) > 1e-4 ? normalize( strandAcross ) : vec3( 1.0, 0.0, 0.0 );
float strandPixel = ( isOrthographic ? 1.0 : - mvPosition.z ) / ( projectionMatrix[ 1 ][ 1 ] * strandView );
float strandWide = max( strandHalf, strandPixel * ${MIN_PIXELS.toFixed(2)} );
vCover = clamp( strandHalf / max( strandWide, 1e-9 ), 0.0, 1.0 );
vAcross = sign( strandSide.w );
#ifdef STRAND_WISPS
  if ( abs( strandSide.w ) - 1.0 > max( vCover * 1.4, 0.45 ) ) strandWide = 0.0;
#endif
vWide = strandWide / strandPixel;
vPick = abs( strandSide.w ) - 1.0;
vDown = uv.y;
mvPosition.xyz += strandAcross * vAcross * strandWide;
gl_Position = projectionMatrix * mvPosition;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vStrand;
varying vec3 vOut;
varying float vCover;
varying float vAcross;
varying float vDown;
varying float vWide;
varying float vPick;
`;

const FRAGMENT_LIGHT = /* glsl */ `
void RE_Direct_Strand( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 T = normalize( vStrand );
  vec3 N = normalize( vOut );
  vec3 L = directLight.direction;
  vec3 V = geometryViewDir;
  vec3 H = normalize( L + V );
  float around = dot( N, L );
  float soft = saturate( ( around + 0.35 ) / 1.35 );
  float along = sqrt( max( 0.0, 1.0 - pow2( dot( T, L ) ) ) );
  vec3 light = directLight.color * soft;
  reflectedLight.directDiffuse += light * mix( 0.55, 1.0, along ) * BRDF_Lambert( material.diffuseColor ) * 1.25;
  float first = dot( normalize( T - 0.09 * N ), H );
  float second = dot( normalize( T + 0.14 * N ), H );
  float shine = pow( max( 0.0, 1.0 - first * first ), 70.0 );
  float glow = pow( max( 0.0, 1.0 - second * second ), 14.0 );
  vec3 tint = sqrt( max( material.diffuseColor, vec3( 0.0 ) ) );
  reflectedLight.directSpecular += light * saturate( around * 2.0 + 0.4 ) * ( vec3( 0.014 ) * shine + 0.07 * tint * glow );
}
void RE_IndirectSpecular_Strand( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseColor;
  reflectedLight.indirectSpecular += radiance * sqrt( max( material.diffuseColor, vec3( 0.0 ) ) ) * 0.02;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Strand
#undef RE_IndirectSpecular
#define RE_IndirectSpecular RE_IndirectSpecular_Strand
`;

const FRAGMENT_COVER = /* glsl */ `
#ifdef STRAND_WISPS
  float strandEdge = max( fwidth( diffuseColor.a ), 0.3 );
  float strandHairs = saturate( ( diffuseColor.a - 0.3 ) / strandEdge + 0.5 );
  float strandFade = 1.0 - smoothstep( 0.62 + 0.25 * vPick, 1.0, vDown );
  diffuseColor.a = mix( 1.0, strandHairs, smoothstep( 6.0, 16.0, vWide ) ) * strandFade * opacity;
  #ifdef STRAND_SOFT
    if ( diffuseColor.a > 0.98 || diffuseColor.a < 0.01 ) discard;
  #else
    if ( diffuseColor.a <= 0.98 * opacity ) discard;
  #endif
#else
  diffuseColor.a = clamp( vCover, 0.35, 1.0 ) * ( 1.0 - 0.85 * smoothstep( 0.45, 1.0, vDown ) ) * opacity;
#endif
diffuseColor.rgb *= mix( 0.5, 1.0, smoothstep( 0.0, 0.3, vDown ) );
`;

const FRAGMENT_NORMAL = /* glsl */ `
#include <normal_fragment_begin>
normal = normalize( vOut );
nonPerturbedNormal = normal;
`;

const VIEW = new THREE.Vector2();

function rewrite(shader: Shader, kind: Kind, soft: boolean, view: { value: number }): void {
  shader.uniforms.strandView = view;
  shader.defines = { ...shader.defines, ...(kind === 'hair' ? { STRAND_WISPS: '' } : {}), ...(soft ? { STRAND_SOFT: '' } : {}) };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
    .replace('#include <begin_vertex>', 'vec3 transformed = position - strandSide.xyz;')
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_PLACE}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
    .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${FRAGMENT_LIGHT}`)
    .replace('#include <alphatest_fragment>', FRAGMENT_COVER)
    .replace('#include <normal_fragment_begin>', FRAGMENT_NORMAL);
}

export function asStrands(mat: THREE.Material, soft = false): void {
  const kind = strandKind(mat);
  const std = mat as THREE.MeshStandardMaterial;
  if (!kind || !std.isMeshStandardMaterial) return;
  const view = { value: 1080 };
  std.userData.strandPlain ??= { alphaTest: std.alphaTest, transparent: std.transparent, depthWrite: std.depthWrite, roughness: std.roughness };
  const blended = soft || kind === 'strand';
  std.alphaTest = 0;
  std.transparent = blended;
  std.depthWrite = !blended;
  std.side = THREE.DoubleSide;
  std.roughness = 0.75;
  std.metalness = 0;
  std.envMapIntensity = 0.6;
  std.onBeforeCompile = (shader) => rewrite(shader, kind, soft, view);
  std.customProgramCacheKey = () => `strands:${kind}:${soft}`;
  std.userData.strandView = view;
}

function track(mesh: THREE.Mesh, before?: () => void): void {
  mesh.onBeforeRender = (renderer, _scene, _camera, _geometry, material) => {
    before?.();
    const view = material.userData.strandView as { value: number } | undefined;
    if (!view) return;
    const target = renderer.getRenderTarget();
    view.value = target ? target.height : renderer.getDrawingBufferSize(VIEW).y;
  };
}

export const SOFT = 'strandSoft';

function softTwin(mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial): void {
  const soft = mat.clone();
  asStrands(soft, true);
  const twin = mesh.clone(false);
  twin.material = soft;
  twin.name = '';
  twin.position.set(0, 0, 0);
  twin.quaternion.identity();
  twin.scale.set(1, 1, 1);
  twin.userData = { [SOFT]: true };
  twin.castShadow = false;
  twin.receiveShadow = false;
  twin.frustumCulled = false;
  twin.renderOrder = 1;
  twin.raycast = () => undefined;
  track(twin, () => {
    const now = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    soft.color.copy(now.color);
    soft.opacity = now.opacity;
  });
  mesh.add(twin);
}

export function layStrands(mesh: THREE.Mesh): boolean {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (mesh.userData[SOFT] || !strandKind(mat) || !turnable(mesh.geometry)) return false;
  asStrands(mat);
  mesh.receiveShadow = false;
  track(mesh);
  if (strandKind(mat) === 'hair' && !mesh.children.some((c) => c.userData[SOFT])) softTwin(mesh, mat as THREE.MeshStandardMaterial);
  return true;
}

export function plainStrands(root: THREE.Object3D): void {
  const twins: THREE.Object3D[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (node.userData[SOFT]) twins.push(node);
    else if (!mesh.isMesh || !mesh.geometry.getAttribute('strandSide')) return;
    else {
      mesh.geometry = mesh.geometry.clone();
      mesh.geometry.deleteAttribute('strandSide');
      mesh.geometry.deleteAttribute('strandAlong');
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone();
      const { strandPlain, formcraft } = mat.userData as { strandPlain?: object; formcraft?: unknown };
      Object.assign(mat, strandPlain);
      mat.userData = { formcraft };
      mesh.material = mat;
    }
  });
  for (const twin of twins) twin.removeFromParent();
}
