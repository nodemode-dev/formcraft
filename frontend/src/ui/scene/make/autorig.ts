import * as THREE from 'three';
import { BONES } from '../kit/rig';

export interface FitOptions {
  height: number;
}

export interface Fitted {
  root: THREE.Group;
  bones: THREE.Bone[];
  height: number;
  turned: boolean;
  armsFound: boolean;
}

const SAMPLES = 60000;
const MAX_WEIGHTS = 4;
const POWER = 3;
const SIDE_GAP = 0.03;
const MIN_ARM_POINTS = 150;

const FINGER = /Hand(Thumb|Index|Middle|Ring|Pinky)/;
const RIG = BONES.filter((b) => !FINGER.test(b.name));

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

interface Piece {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
}

function collect(source: THREE.Object3D): Piece[] {
  source.updateMatrixWorld(true);
  const out: Piece[] = [];
  source.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    if (!geometry.getAttribute('position')) return;
    out.push({ mesh, geometry });
  });
  return out;
}

function sample(pieces: readonly Piece[], count: number): Float32Array {
  const random = rng(7);
  const tris: Array<{ a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; area: number }> = [];
  let total = 0;
  for (const { geometry } of pieces) {
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      const a = new THREE.Vector3().fromBufferAttribute(pos, ia);
      const b = new THREE.Vector3().fromBufferAttribute(pos, ib);
      const c = new THREE.Vector3().fromBufferAttribute(pos, ic);
      const area = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).length() / 2;
      if (area > 0) {
        total += area;
        tris.push({ a, b, c, area });
      }
    }
  }
  const out = new Float32Array(count * 3);
  if (!tris.length) return out;
  const cumulative = new Float64Array(tris.length);
  let run = 0;
  tris.forEach((tri, i) => {
    run += tri.area / total;
    cumulative[i] = run;
  });
  for (let k = 0; k < count; k++) {
    const r = random();
    let lo = 0;
    let hi = tris.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    const { a, b, c } = tris[lo];
    let u = random();
    let v = random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    out[k * 3] = a.x + (b.x - a.x) * u + (c.x - a.x) * v;
    out[k * 3 + 1] = a.y + (b.y - a.y) * u + (c.y - a.y) * v;
    out[k * 3 + 2] = a.z + (b.z - a.z) * u + (c.z - a.z) * v;
  }
  return out;
}

function transformAll(pieces: readonly Piece[], matrix: THREE.Matrix4): void {
  for (const p of pieces) p.geometry.applyMatrix4(matrix);
}

function turnPoints(points: Float32Array): void {
  for (let i = 0; i < points.length; i += 3) {
    points[i] = -points[i];
    points[i + 2] = -points[i + 2];
  }
}

const select = (pts: Float32Array, test: (x: number, y: number, z: number) => boolean): number[][] => {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (let i = 0; i < pts.length; i += 3) {
    if (test(pts[i], pts[i + 1], pts[i + 2])) {
      xs.push(pts[i]);
      ys.push(pts[i + 1]);
      zs.push(pts[i + 2]);
    }
  }
  return [xs, ys, zs];
};

const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

function principal(points: THREE.Vector3[], centre: THREE.Vector3): THREE.Vector3 {
  let xx = 0;
  let xy = 0;
  let xz = 0;
  let yy = 0;
  let yz = 0;
  let zz = 0;
  for (const p of points) {
    const x = p.x - centre.x;
    const y = p.y - centre.y;
    const z = p.z - centre.z;
    xx += x * x;
    xy += x * y;
    xz += x * z;
    yy += y * y;
    yz += y * z;
    zz += z * z;
  }
  let v = new THREE.Vector3(1, -0.2, 0.01);
  for (let i = 0; i < 40; i++) {
    const nx = xx * v.x + xy * v.y + xz * v.z;
    const ny = xy * v.x + yy * v.y + yz * v.z;
    const nz = xz * v.x + yz * v.y + zz * v.z;
    v = new THREE.Vector3(nx, ny, nz);
    if (v.lengthSq() < 1e-18) return new THREE.Vector3(1, 0, 0);
    v.normalize();
  }
  return v;
}

type Joints = Record<string, THREE.Vector3>;
interface Segment {
  bone: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
}

function landmarks(pts: Float32Array, h: number): { joints: Joints; ends: Record<string, THREE.Vector3>; armsFound: boolean } {
  const at = (v: number): number => v * h;
  const torso = select(pts, (x, y) => y > at(0.5) && y < at(0.7) && Math.abs(x) < at(0.15));
  const cx = quantile(torso[0], 0.5);
  const zt = quantile(torso[2], 0.5);
  let yC = at(0.47);
  const step = h / 220;
  for (let y = at(0.62); y > at(0.2); y -= step) {
    let centre = 0;
    let left = 0;
    let right = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const py = pts[i + 1];
      if (py < y || py >= y + step * 2) continue;
      const dx = pts[i] - cx;
      if (Math.abs(dx) < at(0.02)) centre++;
      else if (dx > 0 && dx < at(0.25)) left++;
      else if (dx < 0 && dx > -at(0.25)) right++;
    }
    if (centre === 0 && left > 4 && right > 4) {
      yC = y + step * 2;
      break;
    }
  }
  const joints: Joints = {};
  const ends: Record<string, THREE.Vector3> = {};
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

  let neckY = at(0.87);
  let best = Infinity;
  const slab = h / 90;
  for (let y = at(0.8); y < at(0.93); y += slab / 2) {
    let n = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const py = pts[i + 1];
      if (py >= y && py < y + slab && Math.abs(pts[i] - cx) < at(0.12)) n++;
    }
    if (n < best) {
      best = n;
      neckY = y + slab / 2;
    }
  }
  const hipsZ = quantile(select(pts, (x, y) => y > yC && y < yC + at(0.1) && Math.abs(x - cx) < at(0.15))[2], 0.5);
  const hipsY = yC + at(0.06);
  const shoulderY = neckY - at(0.045);
  joints.Hips = v(cx, hipsY, hipsZ);
  const span = neckY - hipsY;
  joints.Spine = v(cx, hipsY + span * 0.25, zt);
  joints.Spine1 = v(cx, hipsY + span * 0.5, zt);
  joints.Spine2 = v(cx, hipsY + span * 0.75, zt);
  joints.Neck = v(cx, neckY - at(0.015), zt);
  joints.Head = v(cx, neckY + at(0.025), zt);
  ends.Head = v(cx, h, zt);

  for (const side of ['Left', 'Right'] as const) {
    const sx = side === 'Left' ? 1 : -1;
    const onSide = (x: number): boolean => (x - cx) * sx > 0;
    const hipSlab = select(pts, (x, y) => y < yC && y > yC - at(0.1) && onSide(x));
    const legX = mean(hipSlab[0]) || cx + sx * at(0.09);
    const legZ = mean(hipSlab[2]) || hipsZ;
    const hip = v(legX, yC + at(0.02), legZ);
    const shin = select(pts, (x, y) => y > at(0.08) && y < at(0.14) && onSide(x) && Math.abs(x - cx) < at(0.25));
    const ankle = v(mean(shin[0]) || legX, at(0.045), mean(shin[2]) || legZ);
    const foot = select(pts, (x, y) => y < at(0.06) && onSide(x) && Math.abs(x - cx) < at(0.25));
    const toeZ = foot[2].length ? quantile(foot[2], 0.98) : ankle.z + at(0.1);
    const toeBase = v(ankle.x, at(0.02), ankle.z + (toeZ - ankle.z) * 0.6);
    const knee = hip.clone().lerp(ankle, 0.5);
    const kneeSlab = select(pts, (x, y) => Math.abs(y - knee.y) < at(0.03) && onSide(x) && Math.abs(x - cx) < at(0.25));
    if (kneeSlab[0].length > 20) {
      knee.x = mean(kneeSlab[0]);
      knee.z = mean(kneeSlab[2]);
    }
    joints[`${side}UpLeg`] = hip;
    joints[`${side}Leg`] = knee;
    joints[`${side}Foot`] = ankle;
    joints[`${side}ToeBase`] = toeBase;
    ends[`${side}ToeBase`] = v(ankle.x, at(0.015), toeZ);
  }

  const waist = select(pts, (x, y) => y > at(0.58) && y < at(0.68) && Math.abs(x - cx) < at(0.22));
  const torsoHalf = Math.max(at(0.07), quantile(waist[0].map((x) => Math.abs(x - cx)), 0.9));
  let armsFound = false;
  for (const side of ['Left', 'Right'] as const) {
    const sx = side === 'Left' ? 1 : -1;
    const found: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length; i += 3) {
      const dx = (pts[i] - cx) * sx;
      if (dx > torsoHalf * 1.08 + at(0.01) && pts[i + 1] > yC + at(0.05) && pts[i + 1] > at(0.35) && pts[i + 1] < neckY + at(0.02)) found.push(new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]));
    }
    const spine2 = joints.Spine2;
    let start: THREE.Vector3;
    let wrist: THREE.Vector3;
    let tip: THREE.Vector3;
    let elbow: THREE.Vector3;
    if (found.length >= MIN_ARM_POINTS) {
      armsFound = true;
      const centre = found.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / found.length);
      const axis = principal(found, centre);
      const reference = new THREE.Vector3(cx + sx * torsoHalf * 0.9, shoulderY, zt);
      if (axis.dot(centre.clone().sub(reference)) < 0) axis.negate();
      const along = found.map((p) => p.clone().sub(centre).dot(axis));
      const tEnd = quantile(along, 0.985);
      const wantX = cx + sx * torsoHalf * 0.85;
      const tStart = Math.abs(axis.x) > 0.2 ? Math.min(tEnd * 0.5, (wantX - centre.x) / axis.x) : quantile(along, 0.02);
      start = centre.clone().addScaledVector(axis, tStart);
      tip = centre.clone().addScaledVector(axis, tEnd);
      const total = tEnd - tStart;
      const handLen = Math.min(at(0.09), total * 0.35);
      wrist = centre.clone().addScaledVector(axis, tEnd - handLen);
      elbow = start.clone().lerp(wrist, 0.48);
    } else {
      start = v(cx + sx * (torsoHalf + at(0.015)), shoulderY - at(0.02), zt);
      tip = v(start.x, start.y - at(0.36), zt);
      wrist = v(start.x, tip.y + at(0.08), zt);
      elbow = start.clone().lerp(wrist, 0.48);
    }
    joints[`${side}Shoulder`] = spine2.clone().lerp(start, 0.45);
    joints[`${side}Arm`] = start;
    joints[`${side}ForeArm`] = elbow;
    joints[`${side}Hand`] = wrist;
    ends[`${side}Hand`] = tip;
  }
  return { joints, ends, armsFound };
}

function segmentsOf(joints: Joints, ends: Record<string, THREE.Vector3>): Segment[] {
  const seg = (bone: string, a: THREE.Vector3, b: THREE.Vector3): Segment => ({ bone, a, b });
  const out: Segment[] = [
    seg('Hips', joints.Hips, joints.Spine),
    seg('Spine', joints.Spine, joints.Spine1),
    seg('Spine1', joints.Spine1, joints.Spine2),
    seg('Spine2', joints.Spine2, joints.Neck),
    seg('Neck', joints.Neck, joints.Head),
    seg('Head', joints.Head, ends.Head),
  ];
  for (const side of ['Left', 'Right']) {
    out.push(
      seg('Hips', joints.Hips, joints[`${side}UpLeg`]),
      seg('Spine2', joints.Spine2, joints[`${side}Shoulder`]),
      seg(`${side}Shoulder`, joints[`${side}Shoulder`], joints[`${side}Arm`]),
      seg(`${side}Arm`, joints[`${side}Arm`], joints[`${side}ForeArm`]),
      seg(`${side}ForeArm`, joints[`${side}ForeArm`], joints[`${side}Hand`]),
      seg(`${side}Hand`, joints[`${side}Hand`], ends[`${side}Hand`]),
      seg(`${side}UpLeg`, joints[`${side}UpLeg`], joints[`${side}Leg`]),
      seg(`${side}Leg`, joints[`${side}Leg`], joints[`${side}Foot`]),
      seg(`${side}Foot`, joints[`${side}Foot`], joints[`${side}ToeBase`]),
      seg(`${side}ToeBase`, joints[`${side}ToeBase`], ends[`${side}ToeBase`]),
    );
  }
  return out;
}

function distance(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, tmp: THREE.Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-12 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  tmp.set(a.x + abx * t - p.x, a.y + aby * t - p.y, a.z + abz * t - p.z);
  return tmp.length();
}

function weigh(geometry: THREE.BufferGeometry, segments: readonly Segment[], index: ReadonlyMap<string, number>, cx: number, h: number): void {
  const pos = geometry.getAttribute('position');
  const count = pos.count;
  const ids = new Uint16Array(count * MAX_WEIGHTS);
  const weights = new Float32Array(count * MAX_WEIGHTS);
  const p = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const gap = h * SIDE_GAP;
  const eps = h * 0.004;
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(pos, i);
    const side = p.x - cx;
    const acc = new Map<number, number>();
    for (const s of segments) {
      if (s.bone.startsWith('Left') && side < -gap) continue;
      if (s.bone.startsWith('Right') && side > gap) continue;
      const w = 1 / Math.pow(distance(p, s.a, s.b, tmp) + eps, POWER);
      const bi = index.get(s.bone) ?? 0;
      acc.set(bi, Math.max(acc.get(bi) ?? 0, w));
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_WEIGHTS);
    const sum = top.reduce((a, e) => a + e[1], 0) || 1;
    top.forEach(([bi, w], k) => {
      ids[i * MAX_WEIGHTS + k] = bi;
      weights[i * MAX_WEIGHTS + k] = w / sum;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ids, MAX_WEIGHTS));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, MAX_WEIGHTS));
}

export function fitHumanoid(source: THREE.Object3D, opts: FitOptions): Fitted | null {
  const pieces = collect(source);
  if (!pieces.length) return null;
  const box = new THREE.Box3();
  for (const p of pieces) {
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) box.union(p.geometry.boundingBox);
  }
  const size = box.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0 || size.y < Math.max(size.x, size.z) * 0.45) return null;
  const h = opts.height;
  const k = h / size.y;
  const centre = box.getCenter(new THREE.Vector3());
  const norm = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  transformAll(pieces, norm);
  let pts = sample(pieces, SAMPLES);
  const lowFeet = select(pts, (_x, y) => y < h * 0.06);
  const calf = select(pts, (_x, y) => y > h * 0.1 && y < h * 0.2);
  const mid = quantile(calf[2], 0.5);
  const forward = quantile(lowFeet[2], 0.98) - mid;
  const backward = mid - quantile(lowFeet[2], 0.02);
  const turned = backward > forward * 1.15;
  if (turned) {
    transformAll(pieces, new THREE.Matrix4().makeRotationY(Math.PI));
    turnPoints(pts);
  }
  pts = pts.slice();
  const { joints, ends, armsFound } = landmarks(pts, h);

  const bones: THREE.Bone[] = [];
  const byName = new Map<string, THREE.Bone>();
  const index = new Map<string, number>();
  for (const def of RIG) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    byName.set(def.name, bone);
    index.set(def.name, bones.length);
    bones.push(bone);
  }
  for (const def of RIG) {
    const bone = byName.get(def.name) as THREE.Bone;
    const here = joints[def.name] ?? new THREE.Vector3();
    if (def.parent) {
      const parent = byName.get(def.parent) as THREE.Bone;
      const there = joints[def.parent] ?? new THREE.Vector3();
      bone.position.copy(here).sub(there);
      parent.add(bone);
    } else {
      bone.position.copy(here);
    }
  }
  const root = new THREE.Group();
  root.name = 'Character';
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const segments = segmentsOf(joints, ends);
  const cx = joints.Hips.x;
  for (const { mesh, geometry } of pieces) {
    weigh(geometry, segments, index, cx, h);
    const skinned = new THREE.SkinnedMesh(geometry, mesh.material);
    skinned.name = mesh.name || 'Body';
    skinned.bind(skeleton, new THREE.Matrix4());
    root.add(skinned);
  }
  root.updateMatrixWorld(true);
  return { root, bones, height: h, turned, armsFound };
}
