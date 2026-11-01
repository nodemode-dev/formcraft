export function boneKey(name: string): string {
  const tail = name.slice(name.lastIndexOf(':') + 1);
  return tail.replace(/^mixamorig/i, '').toLowerCase();
}

export function boneKeys(names: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const n of names) out.add(boneKey(n));
  return out;
}

export function matchingBones(rigNames: Iterable<string>, clipNames: Iterable<string>): number {
  const rig = boneKeys(rigNames);
  let count = 0;
  for (const k of boneKeys(clipNames)) if (rig.has(k)) count++;
  return count;
}

export const sameRig = (rigNames: Iterable<string>, clipNames: Iterable<string>): boolean => matchingBones(rigNames, clipNames) > 0;
