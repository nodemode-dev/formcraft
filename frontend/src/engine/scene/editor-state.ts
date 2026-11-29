import { Emitter } from '../emitter';
import type { EditorEvent, EditorEvents, EditorSource, GizmoMode, GizmoSpace, SceneMode, SceneSource } from './types';
import { SCENE_FPS } from './types';
import { EPS, clamp } from './tl-core';
import { ViewportState } from './viewport';
import { DEFAULT_SNAP, cleanSnap } from './doc';
import type { SnapSteps } from './types';

export type EscapeLayer = 'camera-view' | 'pose' | 'selection';

export interface SelectionHost {
  readonly selected: string | null;
  select(id: string | null): unknown;
}

export interface TimelinePick {
  kind: 'key' | 'strip';
  objectId: string;
  id: string;
}

export class EditorState implements EditorSource {
  readonly viewport = new ViewportState();
  private readonly emitter = new Emitter<EditorEvents>();
  private readonly rigged = new Set<string>();
  private mode_: SceneMode = 'build';
  private cameraView_ = false;
  private pose_: string | null = null;
  private playhead_ = 0;
  private playing_ = false;
  private grid_ = true;
  private gizmoMode_: GizmoMode = 'move';
  private space_: GizmoSpace = 'world';
  private snapping_ = true;
  private snap_: SnapSteps = { ...DEFAULT_SNAP };
  private outliner_ = true;
  private timeline_ = false;
  private busy_ = false;
  private focusRows_ = false;
  private stats_ = false;
  private pick_: TimelinePick | null = null;

  constructor(private readonly scene: SceneSource) {
    scene.on('selection', (id) => {
      if (this.pose_ && id !== this.pose_) this.setPoseTarget(null);
    });
    scene.on('removed', (id) => {
      this.rigged.delete(id);
      this.viewport.forget(id);
      if (this.pose_ === id) this.setPoseTarget(null);
      if (this.pick_ && this.pick_.objectId === id) this.setTimelinePick(null);
    });
    scene.on('timeline', () => {
      const d = scene.doc.timeline.duration;
      if (this.playhead_ > d) this.setPlayhead(d);
    });
    scene.on('reset', () => this.resetForScene());
  }

  get mode(): SceneMode {
    return this.mode_;
  }

  get cameraView(): boolean {
    return this.cameraView_;
  }

  get poseTarget(): string | null {
    return this.pose_;
  }

  get playhead(): number {
    return this.playhead_;
  }

  get playing(): boolean {
    return this.playing_;
  }

  get grid(): boolean {
    return this.grid_;
  }

  get gizmoMode(): GizmoMode {
    return this.gizmoMode_;
  }

  get gizmoSpace(): GizmoSpace {
    return this.gizmoMode_ === 'scale' ? 'local' : this.space_;
  }

  get snapping(): boolean {
    return this.snapping_;
  }

  get outlinerOpen(): boolean {
    return this.outliner_;
  }

  get timelineOpen(): boolean {
    return this.timeline_ && this.mode_ === 'build';
  }

  get busy(): boolean {
    return this.busy_;
  }

  get timelineFocus(): boolean {
    return this.focusRows_;
  }

  get stats(): boolean {
    return this.stats_;
  }

  get timelinePick(): TimelinePick | null {
    return this.pick_;
  }

  get playbackContext(): boolean {
    return this.mode_ === 'record' || this.timelineOpen || this.playing_;
  }

  get duration(): number {
    return this.scene.doc.timeline.duration;
  }

  get fps(): number {
    return this.scene.doc.timeline.fps || SCENE_FPS;
  }

  on<E extends EditorEvent>(event: E, fn: (...args: EditorEvents[E]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  isRigged(id: string): boolean {
    return this.rigged.has(id);
  }

  setRigged(id: string, on: boolean): void {
    if (on === this.rigged.has(id)) return;
    if (on) this.rigged.add(id);
    else this.rigged.delete(id);
    if (!on && this.pose_ === id && !this.canPose(id)) this.setPoseTarget(null);
    this.emitter.emit('panels');
  }

  canPose(id: string | null): boolean {
    if (!id || this.mode_ !== 'build' || this.busy_ || this.cameraView_) return false;
    const o = this.scene.object(id);
    return !!o && o.kind === 'model' && (o.role === 'character' || this.rigged.has(id));
  }

  setMode(mode: SceneMode): boolean {
    if (mode === this.mode_ || this.busy_) return false;
    const poseWas = this.pose_;
    const viewWas = this.cameraView_;
    this.mode_ = mode;
    if (mode === 'record') {
      this.pose_ = null;
      this.cameraView_ = true;
    } else this.cameraView_ = false;
    if (poseWas !== this.pose_) this.emitter.emit('pose', this.pose_);
    if (viewWas !== this.cameraView_) this.emitter.emit('cameraView', this.cameraView_);
    this.emitter.emit('mode', mode);
    this.emitter.emit('panels');
    return true;
  }

  toggleMode(): boolean {
    return this.setMode(this.mode_ === 'build' ? 'record' : 'build');
  }

  setCameraView(on: boolean): boolean {
    if (on === this.cameraView_ || (this.mode_ === 'record' && !on)) return false;
    this.cameraView_ = on;
    if (on && this.pose_) {
      this.pose_ = null;
      this.emitter.emit('pose', null);
    }
    this.emitter.emit('cameraView', on);
    return true;
  }

  setPoseTarget(id: string | null): boolean {
    if (id === this.pose_) return false;
    if (id !== null && !this.canPose(id)) return false;
    this.pose_ = id;
    this.emitter.emit('pose', id);
    return true;
  }

  togglePose(id?: string | null): boolean {
    const target = id ?? this.scene.selected;
    return this.setPoseTarget(this.pose_ ? null : target);
  }

  setPlayhead(t: number): boolean {
    if (!Number.isFinite(t)) return false;
    const next = clamp(t, 0, this.duration);
    if (next === this.playhead_) return false;
    this.playhead_ = next;
    this.emitter.emit('playhead', next);
    return true;
  }

  seekFrame(frame: number): boolean {
    return this.setPlayhead(frame / this.fps);
  }

  stepFrames(count: number): boolean {
    return this.setPlayhead(Math.round(this.playhead_ * this.fps) / this.fps + count / this.fps);
  }

  setPlaying(on: boolean): boolean {
    if (on === this.playing_ || (on && this.busy_)) return false;
    if (on && this.playhead_ >= this.duration - EPS) this.setPlayhead(0);
    this.playing_ = on;
    this.emitter.emit('playing', on);
    return true;
  }

  togglePlay(): boolean {
    return this.setPlaying(!this.playing_);
  }

  advance(dt: number): boolean {
    if (!this.playing_ || !Number.isFinite(dt) || dt < 0) return this.playing_;
    const next = this.playhead_ + dt;
    if (next >= this.duration - EPS) {
      this.setPlayhead(this.duration);
      this.setPlaying(false);
      return false;
    }
    this.setPlayhead(next);
    return true;
  }

  setGrid(on: boolean): boolean {
    if (on === this.grid_) return false;
    this.grid_ = on;
    this.emitter.emit('grid', on);
    return true;
  }

  toggleGrid(): boolean {
    return this.setGrid(!this.grid_);
  }

  setGizmoMode(mode: GizmoMode): boolean {
    if (mode === this.gizmoMode_) return false;
    this.gizmoMode_ = mode;
    this.emitter.emit('gizmo');
    return true;
  }

  setGizmoSpace(space: GizmoSpace): boolean {
    if (this.gizmoMode_ === 'scale' || space === this.space_) return false;
    this.space_ = space;
    this.emitter.emit('gizmo');
    return true;
  }

  toggleSpace(): boolean {
    return this.setGizmoSpace(this.space_ === 'world' ? 'local' : 'world');
  }

  get snapSteps(): Readonly<SnapSteps> {
    return this.snap_;
  }

  setSnapSteps(next: Partial<SnapSteps>): boolean {
    const clean = cleanSnap({ ...this.snap_, ...next });
    if (JSON.stringify(clean) === JSON.stringify(this.snap_)) return false;
    this.snap_ = clean;
    this.emitter.emit('gizmo');
    return true;
  }

  setSnapping(on: boolean): boolean {
    if (on === this.snapping_) return false;
    this.snapping_ = on;
    this.emitter.emit('gizmo');
    return true;
  }

  toggleSnapping(): boolean {
    return this.setSnapping(!this.snapping_);
  }

  setOutlinerOpen(on: boolean): boolean {
    if (on === this.outliner_) return false;
    this.outliner_ = on;
    this.emitter.emit('panels');
    return true;
  }

  setTimelineOpen(on: boolean): boolean {
    if (on === this.timeline_ || (on && this.mode_ === 'record')) return false;
    this.timeline_ = on;
    if (!on) this.pick_ = null;
    this.emitter.emit('panels');
    return true;
  }

  toggleTimeline(): boolean {
    return this.setTimelineOpen(!this.timeline_);
  }

  setTimelineFocus(on: boolean): boolean {
    if (on === this.focusRows_) return false;
    this.focusRows_ = on;
    this.emitter.emit('panels');
    return true;
  }

  setStats(on: boolean): boolean {
    if (on === this.stats_) return false;
    this.stats_ = on;
    this.emitter.emit('panels');
    return true;
  }

  setTimelinePick(pick: TimelinePick | null): boolean {
    const same = pick === this.pick_ || (!!pick && !!this.pick_ && pick.kind === this.pick_.kind && pick.id === this.pick_.id && pick.objectId === this.pick_.objectId);
    if (same) return false;
    this.pick_ = pick;
    this.emitter.emit('panels');
    return true;
  }

  setBusy(on: boolean): boolean {
    if (on === this.busy_) return false;
    this.busy_ = on;
    if (on && this.playing_) this.setPlaying(false);
    this.emitter.emit('busy', on);
    return true;
  }

  escape(selection: SelectionHost): EscapeLayer | null {
    if (this.cameraView_ && this.mode_ === 'build') {
      this.setCameraView(false);
      return 'camera-view';
    }
    if (this.pose_) {
      this.setPoseTarget(null);
      return 'pose';
    }
    if (selection.selected) {
      selection.select(null);
      return 'selection';
    }
    return null;
  }

  private resetForScene(): void {
    this.rigged.clear();
    this.viewport.forget();
    this.pick_ = null;
    if (this.playing_) this.setPlaying(false);
    this.setPlayhead(0);
    if (this.pose_) this.setPoseTarget(null);
    this.emitter.emit('panels');
  }
}
