import * as THREE from 'three';
import type { RigMatch, SkinnedInfo } from '../contract';
import { detectRig } from '../pack/rigtables';

export function normaliseBone(name: string): string {
  const cut = name.lastIndexOf(':');
  const tail = (cut >= 0 ? name.slice(cut + 1) : name).toLowerCase();
  return tail.startsWith('mixamorig') ? tail.slice('mixamorig'.length) : tail;
}

const LEFT = /left|(^|[._-])l([._-]|$)|(arm|leg|thigh|shin|calf|foot|hand|shoulder)l$/;
const RIGHT = /right|(^|[._-])r([._-]|$)|(arm|leg|thigh|shin|calf|foot|hand|shoulder)r$/;
const ARM = /arm(?!ature)/;
const LEG = /leg|thigh|femur|calf|shin/;

export function isHumanoid(names: Iterable<string>): boolean {
  const list = [...names].map((n) => normaliseBone(n).replace(/^\d+/, ''));
  const some = (test: (n: string) => boolean): boolean => list.some(test);
  const hips = some((n) => n.includes('hips') || n.includes('pelvis') || n === 'hip');
  const spine = some((n) => n.includes('spine') || n.includes('chest'));
  const head = some((n) => n.includes('head'));
  const arms = some((n) => ARM.test(n) && LEFT.test(n)) && some((n) => ARM.test(n) && RIGHT.test(n));
  const legs = some((n) => LEG.test(n) && LEFT.test(n)) && some((n) => LEG.test(n) && RIGHT.test(n));
  return hips && spine && head && arms && legs;
}

export function describeSkinned(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]): SkinnedInfo | null {
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((node) => {
    const skinned = node as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton) skeletons.add(skinned.skeleton);
  });
  if (skeletons.size === 0) return null;
  const ordered = [...skeletons].sort((a, b) => b.bones.length - a.bones.length);
  const seen = new Set<THREE.Bone>();
  const bones: THREE.Bone[] = [];
  for (const skeleton of ordered) {
    for (const bone of skeleton.bones) {
      if (seen.has(bone)) continue;
      seen.add(bone);
      bones.push(bone);
    }
  }
  const rig = matchRig(bones);
  return { root, skeleton: ordered[0], bones, clips, humanoid: rig !== null || isHumanoid(bones.map((b) => b.name)), rig };
}

export function matchRig(bones: readonly THREE.Bone[]): RigMatch | null {
  const table = detectRig(bones.map((b) => b.name));
  if (!table) return null;
  const byName = new Map(bones.map((b) => [b.name, b]));
  const mapped = new Map<string, THREE.Bone>();
  for (const [kit, name] of Object.entries(table.overrides)) {
    const bone = byName.get(name);
    if (bone) mapped.set(kit, bone);
  }
  return { id: table.id, bones: mapped };
}
