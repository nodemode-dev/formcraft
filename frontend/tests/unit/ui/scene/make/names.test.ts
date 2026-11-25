import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyRemap, mapBones, planRemap } from '@src/ui/scene/make/names';

function chain(names: string[]): THREE.Bone[] {
  const bones = names.map((n) => {
    const b = new THREE.Bone();
    b.name = n;
    return b;
  });
  bones.forEach((b, i) => {
    if (i > 0) bones[i - 1].add(b);
  });
  return bones;
}

function flat(names: string[]): THREE.Bone[] {
  const root = new THREE.Bone();
  root.name = 'Root';
  return names.map((n) => {
    const b = new THREE.Bone();
    b.name = n;
    root.add(b);
    return b;
  });
}

const namesOf = (map: Map<THREE.Bone, string>): string[] => [...map.values()].sort();

describe('mapBones naming schemes', () => {
  it('maps a mixamo style prefix', () => {
    const bones = flat(['mixamorig:Hips', 'mixamorig:LeftArm', 'mixamorig:RightForeArm', 'mixamorig:LeftUpLeg', 'mixamorig:RightFoot', 'mixamorig:Head']);
    expect(namesOf(mapBones(bones))).toEqual(['Head', 'Hips', 'LeftArm', 'LeftUpLeg', 'RightFoot', 'RightForeArm']);
  });

  it('maps dotted and underscore side suffixes', () => {
    const bones = flat(['upper_arm.L', 'upper_arm.R', 'thigh_l', 'thigh_r']);
    const map = mapBones(bones);
    expect(map.get(bones[0])).toBe('LeftArm');
    expect(map.get(bones[1])).toBe('RightArm');
    expect(map.get(bones[2])).toBe('LeftUpLeg');
    expect(map.get(bones[3])).toBe('RightUpLeg');
  });

  it('maps camel case sides and common limb synonyms', () => {
    const bones = flat(['LeftShoulder', 'RightClavicle', 'LeftLowerArm', 'RightWrist', 'LeftCalf', 'RightAnkle', 'LeftToes']);
    const map = mapBones(bones);
    expect(map.get(bones[0])).toBe('LeftShoulder');
    expect(map.get(bones[1])).toBe('RightShoulder');
    expect(map.get(bones[2])).toBe('LeftForeArm');
    expect(map.get(bones[3])).toBe('RightHand');
    expect(map.get(bones[4])).toBe('LeftLeg');
    expect(map.get(bones[5])).toBe('RightFoot');
    expect(map.get(bones[6])).toBe('LeftToeBase');
  });

  it('maps pelvis to hips and ignores a namespace', () => {
    const bones = flat(['Armature:Pelvis', 'Armature:Neck1']);
    const map = mapBones(bones);
    expect(map.get(bones[0])).toBe('Hips');
    expect(map.get(bones[1])).toBe('Neck');
  });

  it('skips finger bones', () => {
    const bones = flat(['LeftHandThumb1', 'RightHandIndex2', 'LeftHand', 'LeftPinky']);
    const map = mapBones(bones);
    expect(map.has(bones[0])).toBe(false);
    expect(map.has(bones[1])).toBe(false);
    expect(map.has(bones[3])).toBe(false);
    expect(map.get(bones[2])).toBe('LeftHand');
  });

  it('skips a limb bone with no side but keeps hips, neck and head', () => {
    const bones = flat(['Arm', 'Foot', 'Hips', 'Neck', 'Head']);
    const map = mapBones(bones);
    expect(map.has(bones[0])).toBe(false);
    expect(map.has(bones[1])).toBe(false);
    expect(namesOf(map)).toEqual(['Head', 'Hips', 'Neck']);
  });

  it('skips unknown bones', () => {
    expect(mapBones(flat(['Tail', 'Cape', 'Prop'])).size).toBe(0);
  });

  it('returns an empty map for no bones', () => {
    expect(mapBones([]).size).toBe(0);
  });
});

describe('mapBones duplicates and spine', () => {
  it('gives a canonical name to only one of two bones that would collide, preferring the shallower', () => {
    const shallow = new THREE.Bone();
    shallow.name = 'LeftArm';
    const deep = new THREE.Bone();
    deep.name = 'LeftUpperArm';
    const holder = new THREE.Bone();
    holder.name = 'Holder';
    holder.add(deep);
    const root = new THREE.Bone();
    root.name = 'Root';
    root.add(shallow);
    root.add(holder);
    const map = mapBones([deep, shallow]);
    expect(map.get(shallow)).toBe('LeftArm');
    expect(map.has(deep)).toBe(false);
  });

  it('numbers a single spine bone as Spine', () => {
    const bones = flat(['Spine']);
    expect(mapBones(bones).get(bones[0])).toBe('Spine');
  });

  it('numbers two and three spine bones in order', () => {
    const two = flat(['Spine', 'Chest']);
    expect([...mapBones(two).values()]).toEqual(['Spine', 'Spine1']);
    const three = flat(['Spine', 'Spine1', 'Chest']);
    expect([...mapBones(three).values()]).toEqual(['Spine', 'Spine1', 'Spine2']);
  });

  it('keeps the last of four or more spine bones as Spine2', () => {
    const bones = flat(['Spine', 'Spine1', 'Spine2', 'Chest', 'UpperChest']);
    const map = mapBones(bones);
    expect(map.size).toBe(3);
    expect(map.get(bones[0])).toBe('Spine');
    expect(map.get(bones[1])).toBe('Spine1');
    expect(map.get(bones[2])).toBe('Spine2');
    expect(map.has(bones[3])).toBe(false);
  });

  it('orders spine bones by hierarchy depth, not by list order', () => {
    const bones = chain(['Hips', 'Spine', 'Chest']);
    const map = mapBones([bones[2], bones[1], bones[0]]);
    expect(map.get(bones[1])).toBe('Spine');
    expect(map.get(bones[2])).toBe('Spine1');
  });

  it('does not treat a sided spine bone as spine', () => {
    const bones = flat(['Spine.L']);
    expect(mapBones(bones).size).toBe(0);
  });
});

const FULL = [
  'mixamorig:Hips', 'mixamorig:Head', 'mixamorig:LeftArm', 'mixamorig:RightArm', 'mixamorig:LeftUpLeg', 'mixamorig:RightUpLeg',
  'mixamorig:LeftLeg', 'mixamorig:RightLeg', 'mixamorig:LeftForeArm', 'mixamorig:RightForeArm', 'mixamorig:LeftFoot', 'mixamorig:RightFoot',
];

describe('planRemap', () => {
  it('is complete with no changes for a mixamo skeleton', () => {
    const plan = planRemap(flat(FULL));
    expect(plan.complete).toBe(true);
    expect(plan.changes).toBe(0);
  });

  it('counts the bones that need renaming', () => {
    const plan = planRemap(flat(['pelvis', 'head', 'upper_arm.L', 'upper_arm.R', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'forearm.L', 'forearm.R', 'foot.L', 'foot.R']));
    expect(plan.complete).toBe(true);
    expect(plan.changes).toBe(11);
  });

  it('is incomplete when a required bone is missing', () => {
    const plan = planRemap(flat(FULL.filter((n) => !n.endsWith('RightFoot'))));
    expect(plan.complete).toBe(false);
  });

  it('is incomplete for no bones', () => {
    const plan = planRemap([]);
    expect(plan.complete).toBe(false);
    expect(plan.changes).toBe(0);
  });
});

describe('applyRemap', () => {
  it('renames bones, userData names and animation tracks without touching the source clips', () => {
    const bones = flat(['pelvis', 'upper_arm_L']);
    const root = new THREE.Group();
    root.add(bones[0], bones[1]);
    bones[1].userData.name = 'upper_arm_L';
    const clip = new THREE.AnimationClip('walk', 1, [
      new THREE.VectorKeyframeTrack('pelvis.position', [0, 1], [0, 0, 0, 0, 1, 0]),
      new THREE.QuaternionKeyframeTrack('upper_arm_L.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
      new THREE.VectorKeyframeTrack('Unrelated.position', [0, 1], [0, 0, 0, 0, 0, 0]),
    ]);
    const plan = planRemap(bones);
    const out = applyRemap(root, [clip], plan);
    expect(bones[0].name).toBe('Hips');
    expect(bones[1].name).toBe('LeftArm');
    expect(bones[1].userData.name).toBe('LeftArm');
    expect(out).toHaveLength(1);
    expect(out[0].tracks.map((t) => t.name)).toEqual(['Hips.position', 'LeftArm.quaternion', 'Unrelated.position']);
    expect(clip.tracks.map((t) => t.name)).toEqual(['pelvis.position', 'upper_arm_L.quaternion', 'Unrelated.position']);
  });

  it('leaves names alone when they already match', () => {
    const bones = flat(['mixamorig:Hips']);
    const root = new THREE.Group();
    root.add(bones[0]);
    const clip = new THREE.AnimationClip('c', 1, [new THREE.VectorKeyframeTrack('mixamorig:Hips.position', [0, 1], [0, 0, 0, 0, 0, 0])]);
    const out = applyRemap(root, [clip], planRemap(bones));
    expect(bones[0].name).toBe('mixamorig:Hips');
    expect(out[0].tracks[0].name).toBe('mixamorig:Hips.position');
  });

  it('returns no clips for no animations', () => {
    const bones = flat(['pelvis']);
    expect(applyRemap(bones[0], [], planRemap(bones))).toEqual([]);
  });
});
