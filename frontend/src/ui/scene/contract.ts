import type * as THREE from 'three';
import type { ObjectKind, ModelRole, SceneObject, ShapeKey, SkyboxId } from '../../engine/scene/types';

export const CONTENT_LAYER = 0;
export const EDITOR_LAYER = 1;

export interface BuildEnv {
  mediaUrl(id: string): string;
  kit: KitApi;
  signal: AbortSignal;
  entrance: boolean;
  requestRender(): void;
}

export interface SkinnedInfo {
  root: THREE.Object3D;
  skeleton: THREE.Skeleton;
  bones: readonly THREE.Bone[];
  clips: readonly THREE.AnimationClip[];
  humanoid: boolean;
  rig?: RigMatch | null;
}

export interface RigMatch {
  id: string;
  bones: ReadonlyMap<string, THREE.Bone>;
}

export interface ModelPart {
  key: string;
  label: string;
  meshes: readonly THREE.Mesh[];
}

export interface MorphSet {
  names: readonly string[];
}

export interface Built {
  root: THREE.Object3D;
  helpers?: THREE.Object3D[];
  pickTargets?: THREE.Object3D[];
  skinned?: SkinnedInfo | null;
  parts?: readonly ModelPart[];
  morphs?: MorphSet | null;
  bounds?(): THREE.Box3;
  update?(obj: Readonly<SceneObject>, keys: ReadonlySet<keyof SceneObject>): void;
  tick?(dt: number, time: number): void;
  seek?(time: number): void;
  dispose(): void;
}

export interface Builder {
  kind: ObjectKind;
  build(obj: Readonly<SceneObject>, env: BuildEnv): Promise<Built>;
}

export type KitCategory = 'characters' | 'objects' | 'sets' | 'creatures' | 'shapes' | 'animations' | 'skybox' | 'poses';

export interface KitItem {
  id: string;
  category: KitCategory;
  name: string;
  description: string;
  kind?: ObjectKind;
  role?: ModelRole;
  shape?: ShapeKey;
  skybox?: SkyboxId;
  rig?: string;
  seconds?: number;
}

export interface KitPose {
  id: string;
  name: string;
  rig: string;
  bones: Record<string, [number, number, number, number]>;
}

export interface KitApi {
  readonly items: readonly KitItem[];
  item(id: string): KitItem | undefined;
  model(id: string): Promise<THREE.Object3D>;
  clip(id: string): Promise<THREE.AnimationClip>;
  pose(id: string): KitPose | undefined;
  thumb(id: string): Promise<string>;
}
