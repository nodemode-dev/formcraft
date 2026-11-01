import type { SceneObject } from './types';
import { compose, identity, invertAffine, multiply, type Mat } from './matrix';

export type Lookup = (id: string) => Readonly<SceneObject> | undefined;

export function childrenOf(objects: readonly SceneObject[], parent: string | null): SceneObject[] {
  return objects.filter((o) => o.parent === parent);
}

export function descendantsOf(objects: readonly SceneObject[], id: string): SceneObject[] {
  const out: SceneObject[] = [];
  const queue = [id];
  const seen = new Set<string>([id]);
  while (queue.length) {
    const at = queue.shift() as string;
    for (const o of objects) {
      if (o.parent === at && !seen.has(o.id)) {
        seen.add(o.id);
        out.push(o);
        queue.push(o.id);
      }
    }
  }
  return out;
}

export function ancestorsOf(lookup: Lookup, id: string): Readonly<SceneObject>[] {
  const out: Readonly<SceneObject>[] = [];
  const seen = new Set<string>([id]);
  let cur = lookup(id)?.parent ?? null;
  while (cur && !seen.has(cur)) {
    const p = lookup(cur);
    if (!p) break;
    seen.add(cur);
    out.push(p);
    cur = p.parent;
  }
  return out;
}

export function depthOf(lookup: Lookup, id: string): number {
  return ancestorsOf(lookup, id).length;
}

export function worldMatrix(lookup: Lookup, id: string | null): Mat {
  if (!id) return identity();
  const chain = [lookup(id), ...ancestorsOf(lookup, id)].filter((o): o is Readonly<SceneObject> => !!o);
  let m = identity();
  for (let i = chain.length - 1; i >= 0; i--) m = multiply(m, compose(chain[i].transform));
  return m;
}

export function parentWorld(lookup: Lookup, id: string): Mat {
  return worldMatrix(lookup, lookup(id)?.parent ?? null);
}

export function relativeMatrix(lookup: Lookup, oldParent: string | null, newParent: string | null): Mat | null {
  const inv = invertAffine(worldMatrix(lookup, newParent));
  return inv ? multiply(inv, worldMatrix(lookup, oldParent)) : null;
}

export function isAncestor(lookup: Lookup, ancestor: string, id: string): boolean {
  return ancestorsOf(lookup, id).some((a) => a.id === ancestor);
}

export function siblingsOf(objects: readonly SceneObject[], id: string): SceneObject[] {
  const me = objects.find((o) => o.id === id);
  return me ? objects.filter((o) => o.parent === me.parent) : [];
}

export function topMost(objects: readonly SceneObject[], ids: readonly string[]): string[] {
  const set = new Set(ids);
  const byId = new Map(objects.map((o) => [o.id, o]));
  return ids.filter((id) => {
    let cur = byId.get(id)?.parent ?? null;
    while (cur) {
      if (set.has(cur)) return false;
      cur = byId.get(cur)?.parent ?? null;
    }
    return byId.has(id);
  });
}
