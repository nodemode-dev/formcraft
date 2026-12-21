import type * as THREE from 'three';

const SKIP: ReadonlySet<string> = new Set([
  'twist', 'roll', 'helper', 'corrective', 'deform', 'def', 'org', 'mch', 'tweak', 'ik', 'pole', 'target', 'ctrl', 'control',
  'end', 'top', 'tip', 'thumb', 'index', 'middle', 'ring', 'pinky', 'little', 'finger', 'fingers', 'metacarpal', 'palm',
  'eye', 'eyes', 'eyelid', 'lid', 'lids', 'ear', 'ears', 'jaw', 'tongue', 'teeth', 'tooth', 'lip', 'lips', 'chin', 'brow', 'brows',
  'cheek', 'cheeks', 'forehead', 'nose', 'temple', 'face', 'proc', 'null', 'world', 'subtalar', 'talocrural', 'transversetarsal',
]);

const MIN_MAIN = 3;

export function nameTokens(name: string): string[] {
  const tail = name.slice(name.lastIndexOf(':') + 1).replace(/^mixamorig/i, '');
  return tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z]+/g, ' ')
    .toLowerCase()
    .split(' ')
    .filter(Boolean);
}

export const isMainBone = (name: string): boolean => !nameTokens(name).some((t) => SKIP.has(t));

export function mainBones(bones: readonly THREE.Bone[]): THREE.Bone[] {
  const main = bones.filter((b) => isMainBone(b.name));
  return main.length >= MIN_MAIN ? main : [...bones];
}

export function boneLabel(name: string): string {
  const words = nameTokens(name);
  if (words.length === 0) return name;
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
