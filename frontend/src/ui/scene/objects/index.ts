import type { Builder } from '../contract';
import { cameraBuilder } from './camera';
import { groupBuilder } from './group';
import { imageBuilder } from './image';
import { lightBuilder } from './light';
import { modelBuilder } from './model';
import { shapeBuilder } from './shape';
import { splatBuilder } from './splat';
import { videoBuilder } from './video';
import { waterBuilder } from './water';

export const BUILDERS: readonly Builder[] = [
  shapeBuilder,
  waterBuilder,
  lightBuilder,
  imageBuilder,
  videoBuilder,
  modelBuilder,
  splatBuilder,
  groupBuilder,
  cameraBuilder,
];

export { isHumanoid, normaliseBone } from './bones';
export { isAbort, MESSAGES, SELECTION_ONLY, type ObjectBuilt } from './common';
export { createPlaceholder, needsPlaceholder, type Placeholder } from './placeholder';
export {
  CAMERA_ACTIVE_COLOR,
  CAMERA_IDLE_COLOR,
  CHROMA_DEFAULT_COLOR,
  CHROMA_DEFAULT_THRESHOLD,
  LIGHT_DEFAULT_COLOR,
  LIGHT_FALLBACK,
  SELECT_COLOR,
  SHAPE_DEFAULT_COLOR,
  WATER_DEFAULT_COLOR,
} from './palette';
