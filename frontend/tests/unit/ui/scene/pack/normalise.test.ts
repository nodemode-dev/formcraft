import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BONES, REST } from '@src/ui/scene/kit/rig';
import { normaliseCharacter } from '@src/ui/scene/pack/normalise';
import { buildRig, humanoidSpecs, kitPosition } from '../../../_support/CF06';

const base = { rig: null, facing: '+z' as const, height: null, scale: null };

function namesOf(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverse((n) => {
    if ((n as THREE.Bone).isBone) out.push(n.name);
  });
  return out;
}

describe('normaliseCharacter refusals', () => {
  it('refuses a model with no skeleton', () => {
    const plain = new THREE.Group();
    plain.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    expect(() => normaliseCharacter(plain, base)).toThrow(/no skeleton/);
  });

  it('refuses a skeleton whose bones cannot be matched, naming what is missing', () => {
    const specs = [
      { name: 'Root', parent: null, at: [0, 1, 0] as [number, number, number] },
      { name: 'Thing', parent: 'Root', at: [0, 1.5, 0] as [number, number, number] },
    ];
    const { source } = buildRig(specs);
    expect(() => normaliseCharacter(source, base)).toThrow(/could not be matched.*Hips/);
  });

  it('refuses a skeleton missing a leg', () => {
    const specs = humanoidSpecs().filter((s) => !s.name.startsWith('Right') || s.name === 'RightShoulder' || s.name === 'RightArm' || s.name === 'RightForeArm' || s.name === 'RightHand' || s.name === 'RightUpLeg');
    const { source } = buildRig(specs);
    expect(() => normaliseCharacter(source, base)).toThrow(/RightLeg/);
  });

  it('refuses a mesh with no skin weights', () => {
    const { source } = buildRig(humanoidSpecs(), 1, false);
    expect(() => normaliseCharacter(source, base)).toThrow(/no usable mesh/);
  });

  it('refuses a character whose hips sit at or below its feet', () => {
    const specs = humanoidSpecs().map((s) => (s.name === 'Hips' ? { ...s, at: [0, -0.5, 0] as [number, number, number] } : s));
    const { source } = buildRig(specs);
    expect(() => normaliseCharacter(source, base)).toThrow(/hips/);
  });
});

describe('normaliseCharacter result', () => {
  it('returns a named group holding the source and a rig node', () => {
    const { source } = buildRig(humanoidSpecs());
    const out = normaliseCharacter(source, base);
    expect(out.root.name).toBe('PackCharacter');
    expect(out.root.children).toContain(source);
    expect(out.root.children.some((c) => c.name === 'PackRig')).toBe(true);
    expect(out.root.animations).toEqual([]);
  });

  it('renames matched bones to the kit names and counts them', () => {
    const { source } = buildRig(humanoidSpecs('mixamorig:'));
    const out = normaliseCharacter(source, { ...base, rig: 'mixamo-prefixed' });
    const names = namesOf(out.root);
    for (const n of ['Hips', 'Spine', 'Spine2', 'Head', 'LeftArm', 'RightArm', 'LeftToeBase', 'RightFoot']) expect(names).toContain(n);
    expect(names.some((n) => n.startsWith('mixamorig'))).toBe(false);
    expect(out.mapped).toBe(humanoidSpecs().length);
  });

  it('adds the kit bones the source did not have and lists them', () => {
    const { source } = buildRig(humanoidSpecs());
    const out = normaliseCharacter(source, base);
    expect(out.made).toContain('LeftHandThumb1');
    expect(out.made).toContain('RightHandPinky2');
    expect(out.made).not.toContain('Hips');
    const names = namesOf(out.root);
    for (const def of BONES) expect(names).toContain(def.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('puts the hips at the kit rest height directly above the origin', () => {
    const { source, bones } = buildRig(humanoidSpecs());
    const out = normaliseCharacter(source, base);
    const rig = out.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    const hips = bones.get('Hips') as THREE.Bone;
    const at = kitPosition(hips, rig);
    expect(at.x).toBeCloseTo(0, 5);
    expect(at.z).toBeCloseTo(0, 5);
    expect(at.y).toBeCloseTo(REST.Hips[1], 5);
  });

  it('puts the lowest vertex on the ground in kit space', () => {
    const { source, bones } = buildRig(humanoidSpecs());
    const out = normaliseCharacter(source, base);
    const rig = out.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    const foot = kitPosition(bones.get('LeftFoot') as THREE.Bone, rig);
    expect(foot.y).toBeGreaterThan(0);
    expect(foot.y).toBeLessThan(REST.Hips[1]);
  });

  it('gives the same kit layout for a model of twice the size, with a larger outer scale', () => {
    const small = buildRig(humanoidSpecs());
    const big = buildRig(humanoidSpecs(), 2);
    const a = normaliseCharacter(small.source, base);
    const b = normaliseCharacter(big.source, base);
    const rigA = a.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    const rigB = b.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    for (const name of ['Head', 'LeftHand', 'RightFoot', 'LeftUpLeg']) {
      const pa = kitPosition(small.bones.get(name) as THREE.Bone, rigA);
      const pb = kitPosition(big.bones.get(name) as THREE.Bone, rigB);
      expect(pb.distanceTo(pa)).toBeLessThan(1e-4);
    }
    expect(b.root.scale.x / a.root.scale.x).toBeCloseTo(2, 5);
  });

  it('reports the real height of the mesh', () => {
    const { source } = buildRig(humanoidSpecs());
    expect(normaliseCharacter(source, base).height).toBeCloseTo(1.8, 2);
  });

  it('scales the whole character by the scale option', () => {
    const one = normaliseCharacter(buildRig(humanoidSpecs()).source, base);
    const two = normaliseCharacter(buildRig(humanoidSpecs()).source, { ...base, scale: 2 });
    expect(two.root.scale.x / one.root.scale.x).toBeCloseTo(2, 5);
    expect(two.height).toBeCloseTo(one.height * 2, 4);
  });

  it('fits the character to a requested height', () => {
    const out = normaliseCharacter(buildRig(humanoidSpecs()).source, { ...base, height: 1.2 });
    expect(out.height).toBeCloseTo(1.2, 4);
  });

  it('drops animations carried by the source', () => {
    const { source } = buildRig(humanoidSpecs());
    source.animations = [new THREE.AnimationClip('x', 1, [])];
    normaliseCharacter(source, base);
    expect(source.animations).toEqual([]);
  });
});

describe('normaliseCharacter orientation', () => {
  it('swaps left and right when the source sides are mirrored', () => {
    const { source, bones } = buildRig(humanoidSpecs('', true));
    const out = normaliseCharacter(source, base);
    const rig = out.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    const left = namesOf(out.root).includes('LeftArm');
    expect(left).toBe(true);
    const originalLeftArm = bones.get('LeftArm') as THREE.Bone;
    expect(originalLeftArm.name).toBe('RightArm');
    expect(kitPosition(originalLeftArm, rig).x).toBeLessThan(0);
  });

  it('keeps the left bones on the positive x side for a normal source', () => {
    const { source, bones } = buildRig(humanoidSpecs());
    const out = normaliseCharacter(source, base);
    const rig = out.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    expect(kitPosition(bones.get('LeftArm') as THREE.Bone, rig).x).toBeGreaterThan(0);
    expect(kitPosition(bones.get('RightArm') as THREE.Bone, rig).x).toBeLessThan(0);
  });

  it('turns a character facing the other way using the facing option when there are no toes', () => {
    const specs = humanoidSpecs('', true, false);
    const { source, bones } = buildRig(specs);
    const out = normaliseCharacter(source, { ...base, facing: '-z' });
    const rig = out.root.children.find((c) => c.name === 'PackRig') as THREE.Object3D;
    expect(kitPosition(bones.get('LeftArm') as THREE.Bone, rig).x).toBeGreaterThan(0);
    expect(kitPosition(bones.get('RightArm') as THREE.Bone, rig).x).toBeLessThan(0);
  });
});

describe('normaliseCharacter hiding', () => {
  it('removes named non-bone nodes before measuring', () => {
    const { source } = buildRig(humanoidSpecs());
    const sword = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    sword.name = 'Sword';
    source.add(sword);
    normaliseCharacter(source, { ...base, hideNodes: ['Sword'] });
    expect(sword.parent).toBeNull();
  });

  it('removes nodes matching the rig table patterns', () => {
    const { source } = buildRig(humanoidSpecs());
    const shield = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    shield.name = '2H_Axe';
    source.add(shield);
    normaliseCharacter(source, { ...base, rig: 'kaykit' });
    expect(shield.parent).toBeNull();
  });

  it('keeps unrelated static meshes and places them under the rig node', () => {
    const { source } = buildRig(humanoidSpecs());
    const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    prop.name = 'Hat';
    source.add(prop);
    const out = normaliseCharacter(source, base);
    expect(prop.parent?.name).toBe('PackRig');
    expect(out.root.children.some((c) => c.name === 'PackRig')).toBe(true);
  });
});
