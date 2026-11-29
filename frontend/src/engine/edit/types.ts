export const TICKS_PER_SECOND = 120000;

export const EDIT_DOC_VERSION = 1;

export type Tick = number;

export interface Rational {
  num: number;
  den: number;
}

export interface MediaRef {
  $media: string;
}

export type TrackGroup = 'overlay' | 'main' | 'audio';

export type TrackType = 'video' | 'audio' | 'text' | 'graphic' | 'effect';

export type ElementKind = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'graphic' | 'effect';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  | 'add';

export type SegmentMode = 'step' | 'linear' | 'bezier';

export type TangentMode = 'auto' | 'aligned' | 'broken' | 'flat';

export type Extrapolation = 'hold' | 'linear';

export type Bezier4 = [number, number, number, number];

export type KeyValue = number | [number, number, number, number];

export interface Keyframe {
  id: string;
  t: Tick;
  v: KeyValue;
  seg: SegmentMode;
  curve?: Bezier4;
  tangent: TangentMode;
}

export interface AnimCurve {
  keys: Keyframe[];
  pre: Extrapolation;
  post: Extrapolation;
}

export type AnimMap = Record<string, AnimCurve>;

export interface Transform2D {
  x: number;
  y: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
}

export interface EffectInstance {
  id: string;
  type: string;
  enabled: boolean;
  params: Record<string, number>;
}

export type MaskKind = 'split' | 'bars' | 'rectangle' | 'ellipse' | 'heart' | 'diamond' | 'star' | 'text' | 'pen';

export type StrokeAlign = 'inside' | 'center' | 'outside';

export interface PenPoint {
  x: number;
  y: number;
}

export interface Mask {
  kind: MaskKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  scale: number;
  feather: number;
  invert: boolean;
  stroke: number;
  strokeColor: string;
  strokeAlign: StrokeAlign;
  innerRatio?: number;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  points?: PenPoint[];
  closed?: boolean;
}

export interface TextStyle {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  plate: boolean;
  plateColor: string;
  plateRadius: number;
  strokeWidth: number;
  strokeColor: string;
  shadow: boolean;
}

export type GraphicShape = 'rectangle' | 'ellipse' | 'polygon' | 'star';

export interface GraphicStyle {
  shape: GraphicShape;
  fill: string;
  stroke: number;
  strokeColor: string;
  lastStroke: number;
  sides: number;
  points: number;
  depth: number;
  radius: number;
}

export interface ElementBase {
  id: string;
  kind: ElementKind;
  name: string;
  start: Tick;
  duration: Tick;
  hidden: boolean;
  muted: boolean;
  transform: Transform2D;
  blend: BlendMode;
  anim: AnimMap;
  effects: EffectInstance[];
  mask: Mask | null;
  fadeIn?: Tick;
  fadeOut?: Tick;
  dissolveIn?: Tick;
}

export interface MediaElementFields {
  media: MediaRef;
  sourceDuration: Tick;
  trimStart: Tick;
  trimEnd: Tick;
  speed: number;
  keepPitch: boolean;
  volumeDb: number;
  width: number;
  height: number;
  reverse?: boolean;
}

export interface VideoElement extends ElementBase, MediaElementFields {
  kind: 'video';
  hasAudio: boolean;
  audioExtracted: boolean;
  freeze?: boolean;
}

export interface ImageElement extends ElementBase {
  kind: 'image';
  media: MediaRef;
  width: number;
  height: number;
}

export interface AudioElement extends ElementBase, MediaElementFields {
  kind: 'audio';
  extractedFrom?: string;
}

export interface TextElement extends ElementBase {
  kind: 'text';
  text: TextStyle;
}

export interface StickerElement extends ElementBase {
  kind: 'sticker';
  sticker: string;
  width: number;
  height: number;
}

export interface GraphicElement extends ElementBase {
  kind: 'graphic';
  graphic: GraphicStyle;
  width: number;
  height: number;
}

export interface EffectElement extends ElementBase {
  kind: 'effect';
}

export type EditElement =
  | VideoElement
  | ImageElement
  | AudioElement
  | TextElement
  | StickerElement
  | GraphicElement
  | EffectElement;

export interface EditTrack {
  id: string;
  group: TrackGroup;
  type: TrackType;
  name: string;
  muted: boolean;
  hidden: boolean;
  locked?: boolean;
  solo?: boolean;
  height?: number;
  elements: EditElement[];
}

export interface Bookmark {
  id: string;
  t: Tick;
  note: string;
  color: string;
  duration: Tick;
}

export interface EditScene {
  id: string;
  name: string;
  main: boolean;
  tracks: EditTrack[];
  bookmarks: Bookmark[];
}

export type BackgroundKind = 'color' | 'gradient' | 'blur' | 'transparent';

export interface Background {
  kind: BackgroundKind;
  color: string;
  gradient: string;
  blur: number;
}

export type CanvasMode = 'preset' | 'custom' | 'original';

export interface CanvasSize {
  width: number;
  height: number;
  mode: CanvasMode;
  lastCustom: { width: number; height: number } | null;
  original: { width: number; height: number } | null;
}

export type GuideKind = 'none' | 'grid' | 'safe';

export interface GuideState {
  kind: GuideKind;
  cols: number;
  rows: number;
}

export interface TimelineView {
  zoom: number;
  scrollX: number;
  scrollY: number;
  snapping: boolean;
  ripple: boolean;
  playhead: Tick;
  markIn?: Tick;
  markOut?: Tick;
}

export interface EditDoc {
  version: number;
  kind: 'edit';
  fps: Rational;
  canvas: CanvasSize;
  background: Background;
  guides: GuideState;
  scenes: EditScene[];
  currentScene: string;
  view: TimelineView;
}

export type PlacementStrategy = 'explicit' | 'first-available' | 'preferred-index' | 'above-source' | 'always-new';

export interface ParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  animatable: boolean;
  unit?: string;
}

export interface RenderSurface {
  readonly width: number;
  readonly height: number;
  readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  scratch(width: number, height: number): RenderSurface;
}

export type FrameSource = CanvasImageSource | null;

export interface MediaResolver {
  videoFrame(mediaId: string, sourceTick: Tick): FrameSource;
  image(mediaId: string): FrameSource;
  sticker(key: string): FrameSource;
}

export interface Selection {
  clips: string[];
  keyframes: { element: string; prop: string; key: string }[];
  maskPoints: number[];
}
