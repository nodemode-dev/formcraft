import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitHumanoid } from '@src/ui/scene/make/autorig';
import { BONES } from '@src/ui/scene/kit/rig';

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  mesh.position.set(x, y, z);
  return mesh;
}

function person(opts: { arms?: boolean; flip?: boolean } = {}): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) {
    g.add(boxAt(0.12, 0.82, 0.12, sx * 0.1, 0.49, 0));
    g.add(boxAt(0.12, 0.08, 0.3, sx * 0.1, 0.04, 0.08));
    if (opts.arms !== false) g.add(boxAt(0.57, 0.08, 0.08, sx * 0.465, 1.42, 0));
  }
  g.add(boxAt(0.36, 0.6, 0.2, 0, 1.2, 0));
  g.add(boxAt(0.08, 0.05, 0.08, 0, 1.525, 0));
  g.add(boxAt(0.18, 0.25, 0.2, 0, 1.675, 0));
  if (opts.flip) g.rotation.y = Math.PI;
  return g;
}

const RIG_NAMES = BONES.filter((b) => !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name)).map((b) => b.name);

describe('fitHumanoid refusals', () => {
  it('returns null for a model with no mesh', () => {
    expect(fitHumanoid(new THREE.Group(), { height: 1.8 })).toBeNull();
  });

  it('ignores meshes that are already skinned', () => {
    const geo = new THREE.BoxGeometry(1, 2, 1);
    const g = new THREE.Group();
    g.add(new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial()));
    expect(fitHumanoid(g, { height: 1.8 })).toBeNull();
  });

  it('returns null for a shape that is much wider than it is tall', () => {
    const g = new THREE.Group();
    g.add(boxAt(4, 1, 1, 0, 0.5, 0));
    expect(fitHumanoid(g, { height: 1.8 })).toBeNull();
  });

  it('returns null for a flat degenerate mesh', () => {
    const g = new THREE.Group();
    g.add(boxAt(1, 0, 1, 0, 0, 0));
    expect(fitHumanoid(g, { height: 1.8 })).toBeNull();
  });
});

describe('fitHumanoid on a simple figure', () => {
  const fitted = fitHumanoid(person(), { height: 1.8 });

  it('builds the skeleton without fingers in rig order', () => {
    expect(fitted).not.toBeNull();
    expect(fitted?.bones.map((b) => b.name)).toEqual(RIG_NAMES);
    expect(fitted?.root.name).toBe('Character');
  });

  it('reports the requested height and that it needed no turning', () => {
    expect(fitted?.height).toBe(1.8);
    expect(fitted?.turned).toBe(false);
  });

  it('finds the arms of a figure with arms out', () => {
    expect(fitted?.armsFound).toBe(true);
  });

  it('places the hips near the middle of the body and the head near the top', () => {
    const world = (name: string): THREE.Vector3 => {
      const bone = fitted?.bones.find((b) => b.name === name) as THREE.Bone;
      return bone.getWorldPosition(new THREE.Vector3());
    };
    expect(world('Hips').y).toBeGreaterThan(0.7);
    expect(world('Hips').y).toBeLessThan(1.1);
    expect(world('Head').y).toBeGreaterThan(1.5);
    expect(world('Head').y).toBeLessThan(1.8);
    expect(world('LeftFoot').y).toBeLessThan(0.2);
  });

  it('keeps left on the positive x side and right on the negative side', () => {
    const world = (name: string): THREE.Vector3 => (fitted?.bones.find((b) => b.name === name) as THREE.Bone).getWorldPosition(new THREE.Vector3());
    expect(world('LeftUpLeg').x).toBeGreaterThan(0);
    expect(world('RightUpLeg').x).toBeLessThan(0);
    expect(world('LeftHand').x).toBeGreaterThan(0.3);
    expect(world('RightHand').x).toBeLessThan(-0.3);
  });

  it('parents bones as the rig defines', () => {
    for (const def of BONES) {
      const bone = fitted?.bones.find((b) => b.name === def.name);
      if (!bone) continue;
      expect(bone.parent?.name ?? null).toBe(def.parent ?? 'Character');
    }
  });

  it('binds a skinned mesh whose weights are normalised and index valid bones', () => {
    const skinned = fitted?.root.children.filter((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
    expect(skinned).toHaveLength(9);
    expect(skinned.length).toBeGreaterThan(0);
    for (const mesh of skinned) {
      const ids = mesh.geometry.getAttribute('skinIndex');
      const w = mesh.geometry.getAttribute('skinWeight');
      for (let v = 0; v < w.count; v += 7) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          sum += w.getComponent(v, k);
          expect(ids.getComponent(v, k)).toBeLessThan(RIG_NAMES.length);
        }
        expect(sum).toBeCloseTo(1, 4);
      }
    }
  });

  it('never weights a vertex clearly on one side to a bone of the other side', () => {
    const skinned = fitted?.root.children.filter((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
    let checked = 0;
    for (const mesh of skinned) {
      const w = mesh.geometry.getAttribute('skinWeight');
      const ids = mesh.geometry.getAttribute('skinIndex');
      const pos = mesh.geometry.getAttribute('position');
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v);
        if (Math.abs(x) < 0.1) continue;
        const wrong = x > 0 ? 'Right' : 'Left';
        for (let k = 0; k < 4; k++) {
          if (w.getComponent(v, k) > 0) expect(RIG_NAMES[ids.getComponent(v, k)].startsWith(wrong)).toBe(false);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('is repeatable for the same input', () => {
    const again = fitHumanoid(person(), { height: 1.8 });
    const a = (fitted?.bones[0] as THREE.Bone).position.toArray();
    const b = (again?.bones[0] as THREE.Bone).position.toArray();
    expect(b).toEqual(a);
  });
});

describe('fitHumanoid variations', () => {
  it('scales the skeleton to the requested height', () => {
    const tall = fitHumanoid(person(), { height: 3.6 });
    const short = fitHumanoid(person(), { height: 1.8 });
    const head = (f: typeof tall): number => (f?.bones.find((b) => b.name === 'Head') as THREE.Bone).getWorldPosition(new THREE.Vector3()).y;
    expect(head(tall) / head(short)).toBeCloseTo(2, 1);
  });

  it('turns a figure that faces backwards and reports it', () => {
    const fitted = fitHumanoid(person({ flip: true }), { height: 1.8 });
    expect(fitted?.turned).toBe(true);
  });

  it('does not report arms for a figure without arms', () => {
    const fitted = fitHumanoid(person({ arms: false }), { height: 1.8 });
    expect(fitted).not.toBeNull();
    expect(fitted?.armsFound).toBe(false);
    const hand = fitted?.bones.find((b) => b.name === 'LeftHand') as THREE.Bone;
    expect(hand.getWorldPosition(new THREE.Vector3()).x).toBeGreaterThan(0);
  });

  it('respects the transform of the source object', () => {
    const moved = person();
    moved.position.set(5, 3, -2);
    moved.scale.setScalar(2);
    const fitted = fitHumanoid(moved, { height: 1.8 });
    const hips = (fitted?.bones.find((b) => b.name === 'Hips') as THREE.Bone).getWorldPosition(new THREE.Vector3());
    expect(hips.y).toBeLessThan(1.2);
    expect(Math.abs(hips.x)).toBeLessThan(0.2);
  });
});
