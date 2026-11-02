import * as THREE from 'three';
import type { SceneObject } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import type { SkinnedInfo } from '../contract';
import { normaliseBone } from '../objects/bones';

export type HandSide = 'right' | 'left';

interface HandLink {
  of: string;
  side: HandSide;
  p: [number, number, number];
  q: [number, number, number, number];
  s: [number, number, number];
}

const FINGER = /thumb|index|middle|ring|pinky|pinkie|finger|metacarpal|twist/;
const GRIP_MAX = 0.45;
const GRIP_PUSH = 0.03;
const watched = new WeakSet<SceneContext>();

export function handTarget(ctx: SceneContext): string | null {
  const id = ctx.store.selected;
  const o = id ? ctx.store.object(id) : undefined;
  return o && o.kind === 'model' && o.role === 'character' ? o.id : null;
}

function sideOf(name: string): HandSide | null {
  if (/right/.test(name) || /(^|[._-])r$/.test(name) || /hand(slot)?r$/.test(name) || /^r[._-]/.test(name)) return 'right';
  if (/left/.test(name) || /(^|[._-])l$/.test(name) || /hand(slot)?l$/.test(name) || /^l[._-]/.test(name)) return 'left';
  return null;
}

export function handBone(info: SkinnedInfo | null | undefined, side: HandSide): THREE.Bone | null {
  let best: THREE.Bone | null = null;
  let score = 0;
  for (const bone of info?.bones ?? []) {
    const n = normaliseBone(bone.name);
    if (!n.includes('hand') || FINGER.test(n) || sideOf(n) !== side) continue;
    const mark = n.includes('slot') ? 2 : 1;
    if (mark > score) {
      best = bone;
      score = mark;
    }
  }
  return best;
}

function linkOf(o: Readonly<SceneObject> | undefined): HandLink | null {
  const h = o?.data?.hand;
  if (!h || typeof h !== 'object') return null;
  const v = h as Partial<HandLink>;
  const ok = (a: unknown, n: number): boolean => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
  if (typeof v.of !== 'string' || (v.side !== 'right' && v.side !== 'left') || !ok(v.p, 3) || !ok(v.q, 4) || !ok(v.s, 3)) return null;
  return v as HandLink;
}

function release(root: THREE.Object3D, keepWorld: boolean): void {
  const home = root.userData.handHome as THREE.Object3D | undefined;
  delete root.userData.handBone;
  delete root.userData.handKey;
  delete root.userData.handHome;
  if (!home) return;
  if (keepWorld) home.attach(root);
  else home.add(root);
}

function fromDoc(root: THREE.Object3D, o: Readonly<SceneObject>): void {
  const tr = o.transform;
  root.position.set(tr.position[0], tr.position[1], tr.position[2]);
  root.rotation.set(tr.rotation[0], tr.rotation[1], tr.rotation[2]);
  root.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
  root.updateMatrix();
}

function reconcile(ctx: SceneContext, id: string, moved: boolean, rebuilt = false): void {
  const root = ctx.view.sync.rootOf(id);
  const o = ctx.store.object(id);
  if (!root || !o) return;
  const link = linkOf(o);
  const key = link ? JSON.stringify(link) : '';
  const held = !!root.userData.handBone;
  if (held) {
    const same = root.userData.handKey === key && !rebuilt;
    if (same && !moved) return;
    release(root, false);
    if (!link || moved) fromDoc(root, o);
    if (moved && same) ctx.store.update(id, { data: { hand: null } }, { history: false });
    if (!link || (moved && same)) {
      ctx.view.requestRender();
      return;
    }
  }
  if (!link) return;
  const bone = handBone(ctx.view.builtFor(link.of)?.skinned, link.side);
  if (!bone) return;
  root.userData.handHome = root.parent;
  root.userData.handBone = true;
  root.userData.handKey = key;
  bone.add(root);
  root.position.set(...link.p);
  root.quaternion.set(...link.q);
  root.scale.set(...link.s);
  root.updateMatrix();
  ctx.view.requestRender();
}

export async function holdInHand(ctx: SceneContext, objectId: string, charId: string, side: HandSide): Promise<boolean> {
  const [char, prop] = await Promise.all([ctx.view.whenBuilt(charId), ctx.view.whenBuilt(objectId)]);
  const o = ctx.store.object(objectId);
  if (!char || !prop || !o) return false;
  const bone = handBone(char.skinned, side);
  if (!bone) {
    ctx.toast(t('This character has no hand bone to hold things.'), 'warning', { key: 'scene-hand' });
    return false;
  }
  const root = prop.root;
  if (root.userData.handBone) release(root, true);
  char.root.updateWorldMatrix(true, true);
  const tall = ctx.view.boundsOf(charId)?.getSize(new THREE.Vector3()).y ?? 1.7;
  const box = ctx.view.boundsOf(objectId);
  if (!box) return false;
  const longest = Math.max(...box.getSize(new THREE.Vector3()).toArray());
  const cap = tall * GRIP_MAX;
  if (longest > cap) root.scale.multiplyScalar(cap / longest);
  root.updateMatrixWorld(true);
  const hand = bone.getWorldPosition(new THREE.Vector3());
  const arm = hand.clone().sub(bone.parent ? bone.parent.getWorldPosition(new THREE.Vector3()) : hand.clone().setY(hand.y + 1));
  if (arm.lengthSq() < 1e-8) arm.set(0, -1, 0);
  arm.normalize();
  const aim = hand.addScaledVector(arm, tall * GRIP_PUSH);
  const after = ctx.view.boundsOf(objectId) ?? box;
  const shift = aim.sub(after.getCenter(new THREE.Vector3()));
  const at = root.getWorldPosition(new THREE.Vector3()).add(shift);
  root.position.copy(root.parent ? root.parent.worldToLocal(at) : at);
  root.updateMatrixWorld(true);
  const home = root.parent;
  bone.attach(root);
  const link: HandLink = {
    of: charId,
    side,
    p: [root.position.x, root.position.y, root.position.z],
    q: [root.quaternion.x, root.quaternion.y, root.quaternion.z, root.quaternion.w],
    s: [root.scale.x, root.scale.y, root.scale.z],
  };
  if (home) home.attach(root);
  const transform = {
    position: [root.position.x, root.position.y, root.position.z] as [number, number, number],
    rotation: [root.rotation.x, root.rotation.y, root.rotation.z] as [number, number, number],
    scale: [root.scale.x, root.scale.y, root.scale.z] as [number, number, number],
  };
  ctx.store.update(objectId, { transform, data: { hand: link } }, { label: t('Put in hand') });
  reconcile(ctx, objectId, false);
  return true;
}

export function watchHands(ctx: SceneContext): void {
  if (watched.has(ctx)) return;
  watched.add(ctx);
  ctx.store.on('changed', (id, keys) => {
    if (keys.includes('transform') || keys.includes('data')) reconcile(ctx, id, keys.includes('transform'));
  });
  ctx.view.events.on('built', (id) => {
    const own = ctx.store.object(id);
    if (linkOf(own)) reconcile(ctx, id, false, true);
    for (const o of ctx.store.doc.objects) if (linkOf(o)?.of === id) reconcile(ctx, o.id, false, true);
  });
}
