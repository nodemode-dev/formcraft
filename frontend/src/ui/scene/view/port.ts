import type { ViewPose } from '../../../engine/scene/types';
import type { Gestures } from './gizmo';

export interface ViewPort extends Gestures {
  select(id: string | null): void;
  selection?(): readonly string[];
  setSelection?(ids: readonly string[], primary?: string | null): void;
  persistView(pose: ViewPose): void;
  cameraView(on: boolean): void;
}
