import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DEG,
  Parts,
  capsuleRings,
  composeMatrix,
  disposeTree,
  finishGeometry,
  instantiate,
  mergeParts,
  paintGeometry,
  rng,
  skinByAxis,
  skinRigid,
  smoothRings,
  tube,
} from '@src/ui/scene/kit/util';

describe('rng', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = rng(42);
    const b = rng(42);
    const first = Array.from({ length: 10 }, () => a());
    const second = Array.from({ length: 10 }, () => b());
    expect(first).toEqual(second);
  });

  it('gives different sequences for different seeds', () => {
    expect(rng(1)()).not.toBe(rng(2)());
  });

  it('stays in the half open range zero to one', () => {
    const r = rng(7);
    for (let i = 0; i < 2000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('is roughly uniform', () => {
    const r = rng(123);
    let sum = 0;
    const n = 5000;
    for (let i = 0; i < n; i++) sum += r();
    expect(sum / n).toBeGreaterThan(0.47);
    expect(sum / n).toBeLessThan(0.53);
  });

  it('treats a negative seed like its unsigned form', () => {
    expect(rng(-1)()).toBe(rng(0xffffffff)());
  });
});

describe('composeMatrix', () => {
  it('is the identity by default', () => {
    expect(composeMatrix().equals(new THREE.Matrix4())).toBe(true);
  });

  it('translates', () => {
    const p = new THREE.Vector3(0, 0, 0).applyMatrix4(composeMatrix([1, 2, 3]));
    expect(p.toArray()).toEqual([1, 2, 3]);
  });

  it('rotates in degrees about Y', () => {
    const p = new THREE.Vector3(1, 0, 0).applyMatrix4(composeMatrix([0, 0, 0], [0, 90, 0]));
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(-1, 6);
  });

  it('scales uniformly or per axis', () => {
    const u = new THREE.Vector3(1, 1, 1).applyMatrix4(composeMatrix([0, 0, 0], [0, 0, 0], 2));
    expect(u.toArray()).toEqual([2, 2, 2]);
    const v = new THREE.Vector3(1, 1, 1).applyMatrix4(composeMatrix([0, 0, 0], [0, 0, 0], [1, 2, 3]));
    expect(v.toArray()).toEqual([1, 2, 3]);
  });

  it('scales before rotating and translating', () => {
    const p = new THREE.Vector3(1, 0, 0).applyMatrix4(composeMatrix([10, 0, 0], [0, 0, 90], 2));
    expect(p.x).toBeCloseTo(10, 6);
    expect(p.y).toBeCloseTo(2, 6);
  });

  it('returns an independent matrix each call', () => {
    const a = composeMatrix([1, 0, 0]);
    const b = composeMatrix([2, 0, 0]);
    expect(a.elements[12]).toBe(1);
    expect(b.elements[12]).toBe(2);
  });

  it('exposes the degree factor', () => {
    expect(DEG * 180).toBeCloseTo(Math.PI, 12);
  });
});

describe('geometry finishing', () => {
  it('paints every vertex with the colour', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    paintGeometry(geo, '#ff0000');
    const c = geo.getAttribute('color');
    expect(c.count).toBe(geo.getAttribute('position').count);
    expect(c.getX(0)).toBeCloseTo(1, 5);
    expect(c.getY(0)).toBe(0);
    expect(c.getZ(5)).toBe(0);
  });

  it('removes uv sets and keeps normals', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.setAttribute('uv1', geo.getAttribute('uv').clone());
    finishGeometry(geo);
    expect(geo.getAttribute('uv')).toBeUndefined();
    expect(geo.getAttribute('uv1')).toBeUndefined();
    expect(geo.getAttribute('normal')).toBeDefined();
  });

  it('computes missing normals and paints when a colour is given', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    finishGeometry(geo, 0x00ff00);
    expect(geo.getAttribute('normal').getZ(0)).toBeCloseTo(1, 6);
    expect(geo.getAttribute('color').getY(0)).toBeCloseTo(1, 5);
  });
});

describe('mergeParts', () => {
  const prepared = (geo: THREE.BufferGeometry): THREE.BufferGeometry => finishGeometry(geo, '#ffffff');

  it('merges indexed geometries and sums their vertices', () => {
    const a = prepared(new THREE.BoxGeometry(1, 1, 1));
    const b = prepared(new THREE.BoxGeometry(2, 2, 2));
    const total = a.getAttribute('position').count + b.getAttribute('position').count;
    const merged = mergeParts([a, b]);
    expect(merged.getAttribute('position').count).toBe(total);
    expect(merged.boundingBox?.max.x).toBeCloseTo(1, 6);
    expect(merged.boundingSphere).not.toBeNull();
  });

  it('merges a mix of indexed and non-indexed geometries', () => {
    const a = prepared(new THREE.BoxGeometry(1, 1, 1));
    const b = prepared(new THREE.BoxGeometry(1, 1, 1).toNonIndexed());
    const merged = mergeParts([a, b]);
    expect(merged.index).toBeNull();
    expect(merged.getAttribute('position').count).toBe(36 * 2);
  });
});

describe('Parts', () => {
  it('starts empty and stops being empty after an add', () => {
    const parts = new Parts();
    expect(parts.empty).toBe(true);
    parts.box(1, 1, 1, [0, 0, 0], '#fff');
    expect(parts.empty).toBe(false);
  });

  it('builds one mesh per surface with its name', () => {
    const group = new Parts().box(1, 1, 1, [0, 0, 0], '#fff').sph(0.5, [2, 0, 0], '#f00', 'gloss').box(1, 1, 1, [4, 0, 0], '#0f0').build('Thing');
    expect(group.name).toBe('Thing');
    expect(group.children.map((c) => c.name).sort()).toEqual(['gloss', 'matte']);
  });

  it('merges parts of one surface into a single mesh covering all of them', () => {
    const group = new Parts().box(1, 1, 1, [0, 0, 0], '#fff').box(1, 1, 1, [10, 0, 0], '#fff').build('x');
    expect(group.children).toHaveLength(1);
    const box = new THREE.Box3().setFromObject(group);
    expect(box.min.x).toBeCloseTo(-0.5, 5);
    expect(box.max.x).toBeCloseTo(10.5, 5);
  });

  it('applies the position given to add', () => {
    const group = new Parts().box(2, 2, 2, [0, 5, 0], '#fff').build('x');
    const box = new THREE.Box3().setFromObject(group);
    expect(box.min.y).toBeCloseTo(4, 5);
    expect(box.max.y).toBeCloseTo(6, 5);
  });

  it('offsets parts inside a scope and restores afterwards', () => {
    const parts = new Parts();
    parts.scope([100, 0, 0], null, null, () => {
      parts.box(1, 1, 1, [0, 0, 0], '#fff', 'gloss');
    });
    parts.box(1, 1, 1, [0, 0, 0], '#fff', 'matte');
    const group = parts.build('x');
    const gloss = new THREE.Box3().setFromObject(group.getObjectByName('gloss') as THREE.Object3D);
    const matte = new THREE.Box3().setFromObject(group.getObjectByName('matte') as THREE.Object3D);
    expect(gloss.min.x).toBeCloseTo(99.5, 5);
    expect(matte.min.x).toBeCloseTo(-0.5, 5);
  });

  it('combines nested scopes', () => {
    const parts = new Parts();
    parts.scope([10, 0, 0], null, null, () => {
      parts.scope([5, 0, 0], null, 2, () => {
        parts.box(1, 1, 1, [0, 0, 0], '#fff');
      });
    });
    const box = new THREE.Box3().setFromObject(parts.build('x'));
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(15, 5);
    expect(box.max.x - box.min.x).toBeCloseTo(2, 5);
  });

  it('skips a strut of zero length', () => {
    const parts = new Parts().strut([1, 1, 1], [1, 1, 1], 0.1, '#fff');
    expect(parts.empty).toBe(true);
  });

  it('stretches a strut between its end points', () => {
    const group = new Parts().strut([0, 0, 0], [0, 4, 0], 0.1, '#fff').build('x');
    const box = new THREE.Box3().setFromObject(group);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(box.max.y).toBeCloseTo(4, 5);
  });

  it('makes glass and glow surfaces not cast shadows', () => {
    const group = new Parts().box(1, 1, 1, [0, 0, 0], '#fff', 'glass').box(1, 1, 1, [3, 0, 0], '#fff', 'glow').box(1, 1, 1, [6, 0, 0], '#fff', 'matte').build('x');
    const flags = Object.fromEntries(group.children.map((c) => [c.name, [(c as THREE.Mesh).castShadow, (c as THREE.Mesh).receiveShadow]]));
    expect(flags.glass).toEqual([false, false]);
    expect(flags.glow).toEqual([false, true]);
    expect(flags.matte).toEqual([true, true]);
  });

  it('is empty again after a build', () => {
    const parts = new Parts().box(1, 1, 1, [0, 0, 0], '#fff');
    parts.build('x');
    expect(parts.empty).toBe(true);
  });

  it('makes rocks that are repeatable for a seed and differ between seeds', () => {
    const verts = (seed: number): number[] => {
      const g = new Parts().rock(1, [0, 0, 0], '#888', seed).build('r').children[0] as THREE.Mesh;
      return Array.from(g.geometry.getAttribute('position').array).slice(0, 30);
    };
    expect(verts(5)).toEqual(verts(5));
    expect(verts(5)).not.toEqual(verts(6));
  });
});

describe('tube', () => {
  const rings = [
    { s: 0, a: 0, b: 0 },
    { s: 1, a: 0.5, b: 0.5 },
    { s: 2, a: 0, b: 0 },
  ];

  it('makes rings of radial vertices and two triangles per quad', () => {
    const geo = tube([0, 0, 0], [0, 1, 0], rings, 8);
    expect(geo.getAttribute('position').count).toBe(24);
    expect(geo.index?.count).toBe(2 * 8 * 3 * 2);
  });

  it('places rings along the direction at their distance', () => {
    const geo = tube([1, 2, 3], [0, 2, 0], rings, 8);
    const pos = geo.getAttribute('position');
    expect(pos.getY(0)).toBeCloseTo(2, 6);
    expect(pos.getY(8)).toBeCloseTo(3, 6);
    expect(pos.getY(16)).toBeCloseTo(4, 6);
  });

  it('keeps the ring radius from the axis', () => {
    const geo = tube([0, 0, 0], [0, 1, 0], rings, 12);
    const pos = geo.getAttribute('position');
    for (let k = 0; k < 12; k++) {
      expect(Math.hypot(pos.getX(12 + k), pos.getZ(12 + k))).toBeCloseTo(0.5, 5);
    }
  });

  it('points the normals of a closed end along the axis', () => {
    const geo = tube([0, 0, 0], [0, 1, 0], rings, 8);
    const n = geo.getAttribute('normal');
    expect(n.getY(0)).toBeCloseTo(-1, 6);
    expect(n.getY(16)).toBeCloseTo(1, 6);
  });

  it('handles a direction along z', () => {
    const geo = tube([0, 0, 0], [0, 0, 1], rings, 8);
    const pos = geo.getAttribute('position');
    expect(pos.getZ(8)).toBeCloseTo(1, 6);
    expect(Number.isFinite(pos.getX(9))).toBe(true);
  });
});

describe('capsuleRings', () => {
  it('runs from the first cap to the last cap and ends closed', () => {
    const rings = capsuleRings(2, 0.3, 0.2);
    expect(rings[0].s).toBeCloseTo(-0.3, 6);
    expect(rings[0].a).toBeCloseTo(0, 6);
    const last = rings[rings.length - 1];
    expect(last.s).toBeCloseTo(2.2, 6);
    expect(last.a).toBeCloseTo(0, 6);
  });

  it('is monotonic along its length', () => {
    const rings = capsuleRings(1, 0.2, 0.2);
    for (let i = 1; i < rings.length; i++) expect(rings[i].s).toBeGreaterThanOrEqual(rings[i - 1].s);
  });

  it('interpolates the radius over the middle rings', () => {
    const rings = capsuleRings(3, 1, 0.4, 1, 3, 2);
    const mids = rings.filter((r) => r.s > 0 && r.s < 3);
    expect(mids.map((r) => r.a)).toEqual([0.8, 0.6].map((v) => expect.closeTo(v, 6)));
  });

  it('flattens the second axis', () => {
    const rings = capsuleRings(1, 0.5, 0.5, 0.5);
    const mid = rings.find((r) => r.s > 0 && r.s < 1) as { a: number; b: number };
    expect(mid.b).toBeCloseTo(mid.a * 0.5, 6);
  });

  it('makes a flat open end when a cap is off', () => {
    const rings = capsuleRings(1, 0.3, 0.3, 1, 5, 2, false, false);
    expect(rings[0]).toEqual({ s: 0, a: 0, b: 0 });
    expect(rings[1]).toEqual({ s: 0, a: 0.3, b: 0.3 });
    expect(rings[rings.length - 1]).toEqual({ s: 1, a: 0, b: 0 });
  });

  it('never repeats an identical ring', () => {
    const rings = capsuleRings(1, 0.3, 0.3);
    for (let i = 1; i < rings.length; i++) {
      const same = rings[i].s === rings[i - 1].s && rings[i].a === rings[i - 1].a && rings[i].b === rings[i - 1].b;
      expect(same).toBe(false);
    }
  });
});

describe('smoothRings', () => {
  it('passes through the control points at the knots', () => {
    const pts: [number, number, number][] = [[0, 1, 1], [1, 2, 2], [2, 1, 1]];
    const rings = smoothRings(pts, 4);
    expect(rings).toHaveLength(2 * 4 + 1);
    expect(rings[0]).toEqual({ s: 0, a: 1, b: 1 });
    expect(rings[4].s).toBe(1);
    expect(rings[4].a).toBeCloseTo(2, 6);
    expect(rings[rings.length - 1]).toEqual({ s: 2, a: 1, b: 1 });
  });

  it('never returns a negative radius', () => {
    const rings = smoothRings([[0, 0, 0], [1, 5, 5], [2, 0, 0], [3, 5, 5]], 6);
    for (const r of rings) {
      expect(r.a).toBeGreaterThanOrEqual(0);
      expect(r.b).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps a constant radius constant', () => {
    const rings = smoothRings([[0, 2, 2], [1, 2, 2], [2, 2, 2]], 3);
    for (const r of rings) expect(r.a).toBeCloseTo(2, 6);
  });

  it('returns only the end point for a single point', () => {
    expect(smoothRings([[5, 1, 1]])).toEqual([{ s: 5, a: 1, b: 1 }]);
  });
});

describe('skinning', () => {
  function line(ys: number[]): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(ys.flatMap((y) => [0, y, 0]), 3));
    return geo;
  }

  const weights = (geo: THREE.BufferGeometry, v: number): number[] => Array.from({ length: 4 }, (_, i) => geo.getAttribute('skinWeight').getComponent(v, i));
  const ids = (geo: THREE.BufferGeometry, v: number): number[] => Array.from({ length: 4 }, (_, i) => geo.getAttribute('skinIndex').getComponent(v, i));

  it('skinByAxis clamps before the first stop and after the last', () => {
    const geo = line([-5, 50]);
    skinByAxis(geo, [0, 0, 0], [0, 1, 0], [{ s: 0, bone: 2 }, { s: 1, bone: 5 }]);
    expect(ids(geo, 0)[0]).toBe(2);
    expect(weights(geo, 0)[0]).toBe(1);
    expect(ids(geo, 1)[0]).toBe(5);
    expect(weights(geo, 1)[0]).toBe(1);
  });

  it('skinByAxis blends two bones with a smooth step and weights that sum to one', () => {
    const geo = line([0.5, 0.25]);
    skinByAxis(geo, [0, 0, 0], [0, 1, 0], [{ s: 0, bone: 1 }, { s: 1, bone: 2 }]);
    expect(weights(geo, 0)[0]).toBeCloseTo(0.5, 6);
    expect(weights(geo, 0)[1]).toBeCloseTo(0.5, 6);
    expect(ids(geo, 0).slice(0, 2)).toEqual([1, 2]);
    const w = weights(geo, 1);
    expect(w[0] + w[1]).toBeCloseTo(1, 6);
    expect(w[1]).toBeCloseTo(0.25 * 0.25 * (3 - 0.5), 6);
  });

  it('skinByAxis picks the right pair among several stops', () => {
    const geo = line([1.5]);
    skinByAxis(geo, [0, 0, 0], [0, 1, 0], [{ s: 0, bone: 0 }, { s: 1, bone: 1 }, { s: 2, bone: 2 }]);
    expect(ids(geo, 0).slice(0, 2)).toEqual([1, 2]);
    expect(weights(geo, 0)[0]).toBeCloseTo(0.5, 6);
  });

  it('skinByAxis gives full weight when two stops share a bone', () => {
    const geo = line([0.5]);
    skinByAxis(geo, [0, 0, 0], [0, 1, 0], [{ s: 0, bone: 3 }, { s: 1, bone: 3 }]);
    expect(ids(geo, 0)[0]).toBe(3);
    expect(weights(geo, 0)).toEqual([1, 0, 0, 0]);
  });

  it('skinByAxis normalises the direction and honours the origin', () => {
    const geo = line([10]);
    skinByAxis(geo, [0, 8, 0], [0, 7, 0], [{ s: 0, bone: 1 }, { s: 4, bone: 2 }]);
    expect(weights(geo, 0)[0]).toBeCloseTo(0.5, 6);
  });

  it('skinRigid binds every vertex to one bone', () => {
    const geo = line([0, 1, 2]);
    skinRigid(geo, 7);
    for (let v = 0; v < 3; v++) {
      expect(ids(geo, v)).toEqual([7, 0, 0, 0]);
      expect(weights(geo, v)).toEqual([1, 0, 0, 0]);
    }
  });
});

describe('disposeTree and instantiate', () => {
  it('disposes geometry and materials of every mesh', () => {
    const geo = new THREE.BoxGeometry();
    const mat = new THREE.MeshBasicMaterial();
    let geoGone = 0;
    let matGone = 0;
    geo.addEventListener('dispose', () => geoGone++);
    mat.addEventListener('dispose', () => matGone++);
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geo, mat));
    disposeTree(root);
    expect(geoGone).toBe(1);
    expect(matGone).toBe(1);
  });

  it('disposes every material of a multi material mesh', () => {
    const mats = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    let gone = 0;
    for (const m of mats) m.addEventListener('dispose', () => gone++);
    const root = new THREE.Mesh(new THREE.BoxGeometry(), mats);
    disposeTree(root);
    expect(gone).toBe(2);
  });

  it('gives a copy its own materials, shared once per source material', () => {
    const shared = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const src = new THREE.Group();
    src.add(new THREE.Mesh(new THREE.BoxGeometry(), shared), new THREE.Mesh(new THREE.BoxGeometry(), shared));
    const copy = instantiate(src);
    const [a, b] = copy.children as THREE.Mesh[];
    expect(a.material).not.toBe(shared);
    expect(a.material).toBe(b.material);
    expect((a.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff0000);
    (a.material as THREE.MeshStandardMaterial).color.set(0x00ff00);
    expect(shared.color.getHex()).toBe(0xff0000);
  });

  it('shares geometry between the copy and the source', () => {
    const geo = new THREE.BoxGeometry();
    const src = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    const copy = instantiate(src) as THREE.Mesh;
    expect(copy).not.toBe(src);
    expect(copy.geometry).toBe(geo);
  });

  it('copies a skinned model with its own skeleton', () => {
    const bone = new THREE.Bone();
    const geo = new THREE.BoxGeometry();
    skinRigid(geo, 0);
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    const root = new THREE.Group();
    root.add(bone, mesh);
    mesh.bind(new THREE.Skeleton([bone]));
    const copy = instantiate(root);
    const copied = copy.children.find((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
    expect(copied.skeleton).not.toBe(mesh.skeleton);
    expect(copied.skeleton.bones[0]).not.toBe(bone);
    expect(copy.children.includes(copied.skeleton.bones[0])).toBe(true);
  });
});
