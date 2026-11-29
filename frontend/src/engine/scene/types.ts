import type { ObjectMaterial } from './material';
import type { SceneEnvMap } from './env-map';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Bezier = [number, number, number, number];

export const SCENE_FORMAT = 1;
export const SCENE_FPS = 30;
export const DEFAULT_DURATION = 10;
export const MIN_DURATION = 1;
export const MAX_DURATION = 60;
export const HISTORY_LIMIT = 64;
export const MAX_CAMERAS = 6;
export const SENSOR_HEIGHT_MM = 24;
export const DEFAULT_FOCAL_MM = 17;
export const MIN_FOCAL_MM = 10;
export const MAX_FOCAL_MM = 200;
export const KEY_MERGE_SEC = 0.001;
export const DEFAULT_STRIP_SEC = 1;
export const TRANSITION_GAP_SEC = 0.3;
export const PASTE_OFFSET: Vec3 = [0.5, 0, 0.5];

export const EASE = {
  linear: [0, 0, 1, 1],
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
  inOut: [0.42, 0, 0.58, 1],
} as const satisfies Record<string, Bezier>;

export type EaseName = keyof typeof EASE;

export interface Transform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export type ObjectKind = 'shape' | 'water' | 'light' | 'image' | 'video' | 'model' | 'splat' | 'group' | 'camera';
export type ShapeKey = 'cube' | 'sphere' | 'cylinder' | 'torus' | 'cone' | 'capsule';
export type ModelRole = 'object' | 'character' | 'creature' | 'set';
export type AssetRef = { kit: string } | { $media: string };

export interface Pose {
  rig: string;
  bones: Record<string, Quat>;
  hips?: Vec3;
}

export interface PlaneOptions {
  aspect: number;
  chroma: { on: boolean; color: string; threshold: number };
}

export interface SceneObject {
  id: string;
  kind: ObjectKind;
  name: string;
  parent: string | null;
  transform: Transform;
  color: string;
  locked: boolean;
  visible: boolean;
  asset: AssetRef | null;
  shape?: ShapeKey;
  role?: ModelRole;
  skeleton?: boolean;
  pose?: Pose | null;
  light?: { intensity: number; distance: number };
  plane?: PlaneOptions;
  camera?: { focal: number };
  material?: ObjectMaterial;
  data?: Record<string, unknown>;
}

export interface Keyframe {
  id: string;
  time: number;
  transform: Transform;
  ease: Bezier;
}

export interface Track {
  objectId: string;
  keys: Keyframe[];
}

export type ClipSource = { kit: string } | { $media: string; clip?: number } | { embedded: number };

export interface Strip {
  id: string;
  objectId: string;
  source: ClipSource;
  name: string;
  start: number;
  length: number;
  loop: boolean;
  fitted: boolean;
  blend: Bezier | null;
}

export interface Timeline {
  duration: number;
  fps: number;
  tracks: Track[];
  strips: Strip[];
}

export type AspectId = '16:9' | '3:2' | '1:1' | '2:3' | '9:16';
export type SkyboxId = 'empty' | 'day' | 'night' | 'overcast' | 'black';
export type PackSkyId = `pack:${string}`;
export const isPackSky = (id: unknown): id is PackSkyId => typeof id === 'string' && id.startsWith('pack:') && id.length > 5 && id.length <= 80;

export const ASPECTS: readonly AspectId[] = ['16:9', '3:2', '1:1', '2:3', '9:16'];
export const SKYBOXES: readonly SkyboxId[] = ['empty', 'day', 'night', 'overcast', 'black'];

export const OUTPUT_SIZES: Readonly<Record<AspectId, { still: readonly [number, number]; video: readonly [number, number] }>> = {
  '16:9': { still: [1280, 720], video: [1280, 720] },
  '9:16': { still: [720, 1280], video: [720, 1280] },
  '3:2': { still: [1536, 1024], video: [1200, 800] },
  '2:3': { still: [1024, 1536], video: [800, 1200] },
  '1:1': { still: [1024, 1024], video: [1080, 1080] },
};

export interface Sun {
  direction: Vec3;
  color: string;
  intensity: number;
}

export interface ViewPose {
  position: Vec3;
  rotation: Vec3;
}

export interface SceneEnvironment {
  asset: { $media: string };
  collider: { $media: string } | null;
  pano: { $media: string } | null;
  scale: number;
  groundOffset: number;
  name: string;
}

export interface SnapSteps {
  move: number;
  rotate: number;
  scale: number;
  grid: boolean;
}

export interface SceneEditorPrefs {
  display?: string;
  ortho?: boolean;
  overlays?: Record<string, boolean>;
  snapping?: boolean;
  snap?: SnapSteps;
}

export interface SceneDoc {
  editorPrefs?: SceneEditorPrefs;
  format: typeof SCENE_FORMAT;
  objects: SceneObject[];
  activeCamera: string;
  view: ViewPose;
  aspect: AspectId;
  skybox: SkyboxId | PackSkyId;
  sun: Sun;
  timeline: Timeline;
  prompt: string;
  environment: SceneEnvironment | null;
  envMap?: SceneEnvMap | null;
}

export type ChangeReason = 'user' | 'undo' | 'redo' | 'load' | 'timeline' | 'paste';
export type EnvKey = 'aspect' | 'skybox' | 'sun' | 'view' | 'activeCamera' | 'prompt' | 'environment' | 'envMap';

export type SceneEvents = {
  reset: [];
  added: [id: string, reason: ChangeReason];
  removed: [id: string, reason: ChangeReason];
  changed: [id: string, keys: readonly (keyof SceneObject)[], reason: ChangeReason];
  order: [];
  env: [keys: readonly EnvKey[]];
  timeline: [];
  selection: [id: string | null];
  history: [];
  dirty: [dirty: boolean];
};

export type SceneEvent = keyof SceneEvents;

export interface SceneSource {
  readonly doc: Readonly<SceneDoc>;
  readonly selected: string | null;
  object(id: string): Readonly<SceneObject> | undefined;
  on<E extends SceneEvent>(event: E, fn: (...args: SceneEvents[E]) => void): () => void;
}

export type SceneMode = 'build' | 'record';
export type GizmoMode = 'move' | 'rotate' | 'scale';
export type GizmoSpace = 'world' | 'local';

export type EditorEvents = {
  mode: [mode: SceneMode];
  cameraView: [on: boolean];
  pose: [objectId: string | null];
  playhead: [time: number];
  playing: [on: boolean];
  grid: [on: boolean];
  gizmo: [];
  panels: [];
  busy: [on: boolean];
};

export type EditorEvent = keyof EditorEvents;

export interface EditorSource {
  readonly mode: SceneMode;
  readonly cameraView: boolean;
  readonly poseTarget: string | null;
  readonly playhead: number;
  readonly playing: boolean;
  readonly grid: boolean;
  readonly gizmoMode: GizmoMode;
  readonly gizmoSpace: GizmoSpace;
  readonly snapping: boolean;
  readonly outlinerOpen: boolean;
  readonly timelineOpen: boolean;
  readonly busy: boolean;
  on<E extends EditorEvent>(event: E, fn: (...args: EditorEvents[E]) => void): () => void;
}
