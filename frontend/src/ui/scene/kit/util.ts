import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export type V3 = [number, number, number];
export type Quat4 = [number, number, number, number];

export const DEG = Math.PI / 180;

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Surface = 'matte' | 'soft' | 'gloss' | 'metal' | 'glass' | 'glow' | 'leaf';

export function surfaceMaterial(kind: Surface): THREE.Material {
  switch (kind) {
    case 'soft':
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    case 'gloss':
      return new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.25 });
    case 'metal':
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.75 });
    case 'glass':
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false, envMapIntensity: 1.6 });
    case 'glow':
      return new THREE.MeshBasicMaterial({ vertexColors: true });
    case 'leaf':
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    default:
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  }
}

const mTmp = new THREE.Matrix4();
const qTmp = new THREE.Quaternion();
const eTmp = new THREE.Euler();
const vTmp = new THREE.Vector3();
const sTmp = new THREE.Vector3();

export function composeMatrix(pos: V3 = [0, 0, 0], rotDeg: V3 = [0, 0, 0], scale: number | V3 = 1): THREE.Matrix4 {
  eTmp.set(rotDeg[0] * DEG, rotDeg[1] * DEG, rotDeg[2] * DEG, 'YXZ');
  qTmp.setFromEuler(eTmp);
  if (typeof scale === 'number') sTmp.set(scale, scale, scale);
  else sTmp.set(scale[0], scale[1], scale[2]);
  vTmp.set(pos[0], pos[1], pos[2]);
  return mTmp.clone().compose(vTmp, qTmp, sTmp);
}

export function finishGeometry(geo: THREE.BufferGeometry, color?: THREE.ColorRepresentation): THREE.BufferGeometry {
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  if (geo.getAttribute('uv1')) geo.deleteAttribute('uv1');
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  if (color !== undefined) paintGeometry(geo, color);
  return geo;
}

export function paintGeometry(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): void {
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

export function mergeParts(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const indexed = list.every((g) => g.index);
  const same = indexed || list.every((g) => !g.index);
  const ready = same ? list : list.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(ready, false);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export class Parts {
  private by = new Map<Surface, THREE.BufferGeometry[]>();
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  get empty(): boolean {
    return this.by.size === 0;
  }

  scope(pos: V3, rotDeg: V3 | null, scale: number | V3 | null, fn: () => void): this {
    const top = this.stack[this.stack.length - 1] as THREE.Matrix4;
    this.stack.push(new THREE.Matrix4().multiplyMatrices(top, composeMatrix(pos, rotDeg ?? [0, 0, 0], scale ?? 1)));
    fn();
    this.stack.pop();
    return this;
  }

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, surface: Surface = 'matte', pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: number | V3 = 1, flat = false): this {
    let g = geo;
    g.applyMatrix4(composeMatrix(pos, rot, scale));
    g.applyMatrix4(this.stack[this.stack.length - 1] as THREE.Matrix4);
    if (flat) {
      if (g.index) {
        const nonIndexed = g.toNonIndexed();
        g.dispose();
        g = nonIndexed;
      }
      g.computeVertexNormals();
    }
    finishGeometry(g, color);
    const list = this.by.get(surface);
    if (list) list.push(g);
    else this.by.set(surface, [g]);
    return this;
  }

  box(w: number, h: number, d: number, pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', rot: V3 = [0, 0, 0]): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, surface, pos, rot);
  }

  rbox(w: number, h: number, d: number, r: number, pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', rot: V3 = [0, 0, 0]): this {
    return this.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), color, surface, pos, rot);
  }

  cyl(rTop: number, rBottom: number, h: number, pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', rot: V3 = [0, 0, 0], seg = 20): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1), color, surface, pos, rot);
  }

  sph(r: number, pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', scale: number | V3 = 1, seg = 16): this {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), color, surface, pos, [0, 0, 0], scale);
  }

  tor(R: number, r: number, pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', rot: V3 = [0, 0, 0], arc = Math.PI * 2, seg = 18): this {
    return this.add(new THREE.TorusGeometry(R, r, 8, seg, arc), color, surface, pos, rot);
  }

  lathe(profile: [number, number][], pos: V3, color: THREE.ColorRepresentation, surface: Surface = 'matte', seg = 20, rot: V3 = [0, 0, 0], scale: number | V3 = 1): this {
    const pts = profile.map((p) => new THREE.Vector2(p[0], p[1]));
    return this.add(new THREE.LatheGeometry(pts, seg), color, surface, pos, rot, scale);
  }

  strut(a: V3, b: V3, r: number, color: THREE.ColorRepresentation, surface: Surface = 'matte', seg = 10): this {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    if (len < 1e-6) return this;
    const geo = new THREE.CylinderGeometry(r, r, len, seg, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    geo.applyMatrix4(new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    return this.add(geo, color, surface);
  }

  rock(r: number, pos: V3, color: THREE.ColorRepresentation, seed: number, scale: number | V3 = 1, detail = 1, jitter = 0.22, surface: Surface = 'matte'): this {
    const geo = new THREE.IcosahedronGeometry(r, detail);
    const rand = rng(seed);
    const p = geo.getAttribute('position');
    const memo = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      let k = memo.get(key);
      if (k === undefined) {
        k = 1 + (rand() - 0.5) * 2 * jitter;
        memo.set(key, k);
      }
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    geo.computeVertexNormals();
    return this.add(geo, color, surface, pos, [0, 0, 0], scale, true);
  }

  build(name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [surface, list] of this.by) {
      const merged = mergeParts(list);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, surfaceMaterial(surface));
      mesh.name = surface;
      mesh.castShadow = surface !== 'glass' && surface !== 'glow';
      mesh.receiveShadow = surface !== 'glass';
      group.add(mesh);
    }
    this.by.clear();
    return group;
  }
}

export interface Ring {
  s: number;
  a: number;
  b: number;
}

export function tube(origin: V3, dir: V3, rings: Ring[], radial = 14): THREE.BufferGeometry {
  const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const ref = Math.abs(d.z) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3().crossVectors(d, ref).normalize();
  const front = new THREE.Vector3().crossVectors(side, d).normalize();
  const pos = new Float32Array(rings.length * radial * 3);
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i] as Ring;
    for (let k = 0; k < radial; k++) {
      const ang = (k / radial) * Math.PI * 2;
      const ca = Math.cos(ang) * ring.a;
      const sb = Math.sin(ang) * ring.b;
      const o = (i * radial + k) * 3;
      pos[o] = origin[0] + d.x * ring.s + side.x * ca + front.x * sb;
      pos[o + 1] = origin[1] + d.y * ring.s + side.y * ca + front.y * sb;
      pos[o + 2] = origin[2] + d.z * ring.s + side.z * ca + front.z * sb;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const k1 = (k + 1) % radial;
      const v00 = i * radial + k;
      const v01 = i * radial + k1;
      const v10 = (i + 1) * radial + k;
      const v11 = (i + 1) * radial + k1;
      index.push(v00, v10, v01, v10, v11, v01);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const first = rings[0] as Ring;
  const last = rings[rings.length - 1] as Ring;
  if (first.a + first.b < 1e-6) for (let k = 0; k < radial; k++) nrm.setXYZ(k, -d.x, -d.y, -d.z);
  if (last.a + last.b < 1e-6) for (let k = 0; k < radial; k++) nrm.setXYZ((rings.length - 1) * radial + k, d.x, d.y, d.z);
  return geo;
}

export function capsuleRings(len: number, r0: number, r1: number, flat = 1, caps = 5, mids = 2, capA = true, capB = true): Ring[] {
  const rings: Ring[] = [];
  if (capA) {
    for (let j = caps; j >= 0; j--) {
      const th = (j / caps) * (Math.PI / 2);
      rings.push({ s: -r0 * Math.sin(th), a: Math.max(0, r0 * Math.cos(th)), b: Math.max(0, r0 * Math.cos(th)) * flat });
    }
  } else {
    rings.push({ s: 0, a: 0, b: 0 }, { s: 0, a: r0, b: r0 * flat });
  }
  for (let m = 1; m <= mids; m++) {
    const u = m / (mids + 1);
    const r = r0 + (r1 - r0) * u;
    rings.push({ s: len * u, a: r, b: r * flat });
  }
  if (capB) {
    for (let j = 0; j <= caps; j++) {
      const th = (j / caps) * (Math.PI / 2);
      rings.push({ s: len + r1 * Math.sin(th), a: Math.max(0, r1 * Math.cos(th)), b: Math.max(0, r1 * Math.cos(th)) * flat });
    }
  } else {
    rings.push({ s: len, a: r1, b: r1 * flat }, { s: len, a: 0, b: 0 });
  }
  const out: Ring[] = [];
  for (const r of rings) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.s - r.s) < 1e-7 && Math.abs(prev.a - r.a) < 1e-7 && Math.abs(prev.b - r.b) < 1e-7) continue;
    out.push(r);
  }
  return out;
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

export function smoothRings(points: [number, number, number][], sub = 3): Ring[] {
  const out: Ring[] = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)] as [number, number, number];
    const p1 = points[i] as [number, number, number];
    const p2 = points[i + 1] as [number, number, number];
    const p3 = points[Math.min(n - 1, i + 2)] as [number, number, number];
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      out.push({
        s: p1[0] + (p2[0] - p1[0]) * t,
        a: Math.max(0, catmull(p0[1], p1[1], p2[1], p3[1], t)),
        b: Math.max(0, catmull(p0[2], p1[2], p2[2], p3[2], t)),
      });
    }
  }
  const last = points[n - 1] as [number, number, number];
  out.push({ s: last[0], a: last[1], b: last[2] });
  return out;
}

export interface Stop {
  s: number;
  bone: number;
}

export function skinByAxis(geo: THREE.BufferGeometry, origin: V3, dir: V3, stops: Stop[]): void {
  const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  const first = stops[0] as Stop;
  const last = stops[stops.length - 1] as Stop;
  for (let v = 0; v < n; v++) {
    const s = (pos.getX(v) - origin[0]) * d.x + (pos.getY(v) - origin[1]) * d.y + (pos.getZ(v) - origin[2]) * d.z;
    const o = v * 4;
    if (s <= first.s) {
      idx[o] = first.bone;
      wgt[o] = 1;
    } else if (s >= last.s) {
      idx[o] = last.bone;
      wgt[o] = 1;
    } else {
      let i = 0;
      while (i < stops.length - 2 && s >= (stops[i + 1] as Stop).s) i++;
      const a = stops[i] as Stop;
      const b = stops[i + 1] as Stop;
      const u = (s - a.s) / (b.s - a.s);
      const w = u * u * (3 - 2 * u);
      if (a.bone === b.bone) {
        idx[o] = a.bone;
        wgt[o] = 1;
      } else {
        idx[o] = a.bone;
        wgt[o] = 1 - w;
        idx[o + 1] = b.bone;
        wgt[o + 1] = w;
      }
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
}

export function skinRigid(geo: THREE.BufferGeometry, bone: number): void {
  const n = geo.getAttribute('position').count;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    idx[v * 4] = bone;
    wgt[v * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(m)) for (const x of m) x.dispose();
    else if (m) m.dispose();
    const sk = (o as THREE.SkinnedMesh).skeleton;
    if (sk) sk.dispose();
  });
}

export function instantiate(template: THREE.Object3D): THREE.Object3D {
  let skinned = false;
  template.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true;
  });
  const copy = skinned ? SkeletonUtils.clone(template) : template.clone(true);
  const map = new Map<THREE.Material, THREE.Material>();
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material): THREE.Material => {
      let c = map.get(m);
      if (!c) {
        c = m.clone();
        map.set(m, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  copy.updateMatrixWorld(true);
  return copy;
}
