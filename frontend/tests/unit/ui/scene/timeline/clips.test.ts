import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SkinnedInfo } from '@src/ui/scene/contract';
import { prepareClip, rawClip } from '@src/ui/scene/timeline/clips';

function infoFor(names: string[]): SkinnedInfo {
  const root = new THREE.Group();
  const bones = names.map((n) => {
    const b = new THREE.Bone();
    b.name = n;
    root.add(b);
    return b;
  });
  return { root, skeleton: new THREE.Skeleton(bones), bones, clips: [], humanoid: true };
}

const quat = (node: string, times: number[] = [0, 1]): THREE.QuaternionKeyframeTrack =>
  new THREE.QuaternionKeyframeTrack(`${node}.quaternion`, times, times.flatMap(() => [0, 0, 0, 1]));
const pos = (node: string, values: number[]): THREE.VectorKeyframeTrack => new THREE.VectorKeyframeTrack(`${node}.position`, [0, 1], values);
const scl = (node: string): THREE.VectorKeyframeTrack => new THREE.VectorKeyframeTrack(`${node}.scale`, [0, 1], [1, 1, 1, 2, 2, 2]);

describe('prepareClip track matching', () => {
  it('keeps tracks whose node names match exactly', () => {
    const info = infoFor(['Hips', 'Spine']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [quat('Hips'), quat('Spine')]), info, false, null);
    expect(out.tracks.map((t) => t.name)).toEqual(['Hips.quaternion', 'Spine.quaternion']);
  });

  it('retargets a prefixed bone name onto the matching target bone', () => {
    const info = infoFor(['Hips', 'LeftArm']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [quat('mixamorigLeftArm')]), info, false, null);
    expect(out.tracks.map((t) => t.name)).toEqual(['LeftArm.quaternion']);
  });

  it('matches regardless of letter case', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [quat('hips')]), info, false, null);
    expect(out.tracks.map((t) => t.name)).toEqual(['Hips.quaternion']);
  });

  it('drops tracks for nodes the target does not have', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [quat('Hips'), quat('Tail')]), info, false, null);
    expect(out.tracks).toHaveLength(1);
  });

  it('drops tracks with unparseable names', () => {
    const info = infoFor(['Hips']);
    const odd = new THREE.QuaternionKeyframeTrack('quaternion', [0], [0, 0, 0, 1]);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [odd]), info, false, null);
    expect(out.tracks).toHaveLength(0);
  });

  it('does not change the clip it was given', () => {
    const info = infoFor(['Hips']);
    const raw = new THREE.AnimationClip('c', -1, [quat('mixamorigHips'), quat('Tail')]);
    prepareClip(raw, info, false, null);
    expect(raw.tracks.map((t) => t.name)).toEqual(['mixamorigHips.quaternion', 'Tail.quaternion']);
  });
});

describe('prepareClip foreign clips', () => {
  it('keeps only rotation tracks, plus hips position', () => {
    const info = infoFor(['Hips', 'Spine']);
    const raw = new THREE.AnimationClip('c', -1, [quat('Spine'), pos('Spine', [0, 0, 0, 1, 1, 1]), scl('Spine'), pos('Hips', [0, 1, 0, 0, 1, 0])]);
    const out = prepareClip(raw, info, true, null);
    expect(out.tracks.map((t) => t.name).sort()).toEqual(['Hips.position', 'Spine.quaternion']);
  });

  it('keeps position and scale tracks of a native clip', () => {
    const info = infoFor(['Hips', 'Spine']);
    const raw = new THREE.AnimationClip('c', -1, [pos('Spine', [0, 0, 0, 1, 1, 1]), scl('Spine')]);
    expect(prepareClip(raw, info, false, null).tracks).toHaveLength(2);
  });

  it('rescales hips motion so its first sample matches the target rest height', () => {
    const info = infoFor(['Hips']);
    const raw = new THREE.AnimationClip('c', -1, [pos('Hips', [0, 2, 0, 0, 4, 0])]);
    const out = prepareClip(raw, info, true, new THREE.Vector3(0, 1, 0));
    expect(Array.from(out.tracks[0].values)).toEqual([0, 1, 0, 0, 2, 0]);
  });

  it('leaves hips motion alone when no rest position is known', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [pos('Hips', [0, 2, 0, 0, 4, 0])]), info, true, null);
    expect(Array.from(out.tracks[0].values)).toEqual([0, 2, 0, 0, 4, 0]);
  });

  it('leaves hips motion alone when its first sample is at the origin', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [pos('Hips', [0, 0, 0, 0, 4, 0])]), info, true, new THREE.Vector3(0, 1, 0));
    expect(Array.from(out.tracks[0].values)).toEqual([0, 0, 0, 0, 4, 0]);
  });

  it('refuses an absurd scale ratio', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [pos('Hips', [0, 1e-5, 0, 0, 1e-5, 0])]), info, true, new THREE.Vector3(0, 100, 0));
    expect(Array.from(out.tracks[0].values)[1]).toBeCloseTo(1e-5, 10);
  });

  it('does not rescale a native clip', () => {
    const info = infoFor(['Hips']);
    const out = prepareClip(new THREE.AnimationClip('c', -1, [pos('Hips', [0, 2, 0, 0, 4, 0])]), info, false, new THREE.Vector3(0, 1, 0));
    expect(Array.from(out.tracks[0].values)).toEqual([0, 2, 0, 0, 4, 0]);
  });
});

describe('prepareClip duration', () => {
  it('keeps the original length when the remaining tracks are shorter', () => {
    const info = infoFor(['Hips']);
    const raw = new THREE.AnimationClip('c', 5, [quat('Hips', [0, 1]), quat('Tail', [0, 5])]);
    expect(prepareClip(raw, info, false, null).duration).toBe(5);
  });

  it('does not shrink below the remaining tracks', () => {
    const info = infoFor(['Hips']);
    const raw = new THREE.AnimationClip('c', 2, [quat('Hips', [0, 4])]);
    expect(prepareClip(raw, info, false, null).duration).toBe(4);
  });

  it('returns an empty clip with the original length when nothing matches', () => {
    const out = prepareClip(new THREE.AnimationClip('c', 3, [quat('Nope', [0, 3])]), infoFor(['Hips']), false, null);
    expect(out.tracks).toEqual([]);
    expect(out.duration).toBe(3);
  });
});

describe('rawClip', () => {
  it('reads an embedded clip by index', async () => {
    const clip = new THREE.AnimationClip('walk', 1, []);
    const info = { ...infoFor(['Hips']), clips: [clip] };
    const out = await rawClip({} as never, { embedded: 0 }, info);
    expect(out).toEqual({ clip, foreign: false, loop: null });
  });

  it('returns null for a missing embedded clip or missing skin info', async () => {
    expect(await rawClip({} as never, { embedded: 3 }, infoFor(['Hips']))).toBeNull();
    expect(await rawClip({} as never, { embedded: 0 }, null)).toBeNull();
  });

  it('reads a kit clip and its loop flag', async () => {
    const clip = new THREE.AnimationClip('idle', 1, []);
    clip.userData = { loop: false };
    const kit = { clip: async (id: string) => (id === 'idle' ? clip : new THREE.AnimationClip('other', 1, [])) };
    const out = await rawClip(kit as never, { kit: 'idle' }, null);
    expect(out?.clip).toBe(clip);
    expect(out?.loop).toBe(false);
    expect(out?.foreign).toBe(false);
  });

  it('reports a null loop when the kit clip has no boolean flag', async () => {
    const clip = new THREE.AnimationClip('idle', 1, []);
    clip.userData = { loop: 'yes' };
    const out = await rawClip({ clip: async () => clip } as never, { kit: 'idle' }, null);
    expect(out?.loop).toBeNull();
  });
});
