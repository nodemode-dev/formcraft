import * as THREE from 'three';
import { boneKey } from '../../../engine/scene/bones';

const NOISE = new Set(['mixamorig', 'bip', 'bip01', 'j', 'def', 'jnt', 'bone', 'ctrl', 'armature', 'rig', 'skel', 'sk']);
const FINGER = /thumb|index|middle|ring|pinky|little|finger|metacarpal|palm/;
const SPINAL = /^(spine|chest|upperchest|torso|abdomen|waist)\d*$/;

function tokens(name: string): string[] {
  const tail = name.slice(name.lastIndexOf(':') + 1).replace(/^mixamorig/i, 'mixamorig ');
  return tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .toLowerCase()
    .split(' ')
    .filter(Boolean);
}

type Side = 'Left' | 'Right' | '';

function sideOf(words: readonly string[]): Side {
  if (words.includes('left') || words.includes('l')) return 'Left';
  if (words.includes('right') || words.includes('r')) return 'Right';
  return '';
}

function partOf(rest: string): string | null {
  if (FINGER.test(rest)) return null;
  if (/^(hips?|pelvis)$/.test(rest)) return 'Hips';
  if (/^neck\d*$/.test(rest)) return 'Neck';
  if (/^head$/.test(rest)) return 'Head';
  if (/^(shoulder|clavicle|collar|collarbone)$/.test(rest)) return 'Shoulder';
  if (/^(upperarm|uparm|arm|armupper|upperarm\d*)$/.test(rest)) return 'Arm';
  if (/^(forearm|lowerarm|loarm|armlower|elbow)$/.test(rest)) return 'ForeArm';
  if (/^(hand|wrist)$/.test(rest)) return 'Hand';
  if (/^(upleg|thigh|upperleg|legupper|femur)$/.test(rest)) return 'UpLeg';
  if (/^(leg|calf|shin|lowerleg|leglower|knee|tibia)$/.test(rest)) return 'Leg';
  if (/^(foot|ankle)$/.test(rest)) return 'Foot';
  if (/^(toe|toes|toebase|ball|toe0?\d?)$/.test(rest)) return 'ToeBase';
  return null;
}

function depth(bone: THREE.Object3D): number {
  let n = 0;
  for (let at = bone.parent; at; at = at.parent) n++;
  return n;
}

export function mapBones(bones: readonly THREE.Bone[]): Map<THREE.Bone, string> {
  const out = new Map<THREE.Bone, string>();
  const taken = new Set<string>();
  const spinal: THREE.Bone[] = [];
  const ordered = [...bones].sort((a, b) => depth(a) - depth(b));
  for (const bone of ordered) {
    const words = tokens(bone.name).filter((w) => !NOISE.has(w));
    const side = sideOf(words);
    const rest = words.filter((w) => w !== 'left' && w !== 'right' && w !== 'l' && w !== 'r').join('');
    if (SPINAL.test(rest) && side === '') {
      spinal.push(bone);
      continue;
    }
    const part = partOf(rest);
    if (!part) continue;
    const limb = part !== 'Hips' && part !== 'Neck' && part !== 'Head';
    if (limb && side === '') continue;
    const name = limb ? `${side}${part}` : part;
    if (taken.has(name)) continue;
    taken.add(name);
    out.set(bone, name);
  }
  const chain = ['Spine', 'Spine1', 'Spine2'];
  const take = spinal.length <= chain.length ? chain.slice(0, spinal.length) : chain;
  spinal.slice(0, take.length).forEach((bone, i) => {
    const name = spinal.length > chain.length && i === take.length - 1 ? 'Spine2' : take[i];
    if (!taken.has(name)) {
      taken.add(name);
      out.set(bone, name);
    }
  });
  return out;
}

const NEED = ['Hips', 'Head', 'LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftForeArm', 'RightForeArm', 'LeftFoot', 'RightFoot'];

export interface Remap {
  map: Map<THREE.Bone, string>;
  complete: boolean;
  changes: number;
}

export function planRemap(bones: readonly THREE.Bone[]): Remap {
  const map = mapBones(bones);
  const names = new Set(map.values());
  const complete = NEED.every((n) => names.has(n));
  let changes = 0;
  for (const [bone, name] of map) if (boneKey(bone.name) !== boneKey(name)) changes++;
  return { map, complete, changes };
}

export function applyRemap(root: THREE.Object3D, animations: THREE.AnimationClip[], remap: Remap): THREE.AnimationClip[] {
  const renamed = new Map<string, string>();
  for (const [bone, name] of remap.map) {
    if (boneKey(bone.name) === boneKey(name)) continue;
    renamed.set(bone.name, name);
    bone.name = name;
  }
  root.traverse((node) => {
    if (node.userData && typeof node.userData.name === 'string' && renamed.has(node.userData.name)) node.userData.name = renamed.get(node.userData.name);
  });
  return animations.map((clip) => {
    const copy = clip.clone();
    for (const track of copy.tracks) {
      const dot = track.name.indexOf('.');
      const node = dot >= 0 ? track.name.slice(0, dot) : track.name;
      const next = renamed.get(node);
      if (next) track.name = `${next}${dot >= 0 ? track.name.slice(dot) : ''}`;
    }
    return copy;
  });
}
