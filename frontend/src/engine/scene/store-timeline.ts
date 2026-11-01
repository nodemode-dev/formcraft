import type { Bezier, ClipSource, SceneObject, Strip, Timeline, Transform } from './types';
import { cloneTransform } from './ease';
import {
  addKey, addStrip, addTransition, autoKey, deleteKey, fail, fitStrip, hasKeys, moveKey, moveStrip, removeStrip, removeTransition, rowStrips, sampleAt,
  setDuration, setKeyEase, setStripLoop, setTransitionEase, trimStrip, weightsAt, sameTimeline,
  type Edit, type Fail, type Outcome, type RowWeights,
} from './timeline';

export interface TimelineHost {
  readonly timeline: Timeline;
  readonly baseline: Timeline;
  object(id: string): Readonly<SceneObject> | undefined;
  commitTimeline(label: string, next: Timeline): boolean;
  saveBaseline(): boolean;
  restoreBaseline(): boolean;
}

export type TlResult = { ok: true; id?: string; value?: number; replaced?: boolean } | Fail;

type Step = Outcome<Edit & { replaced?: boolean }>;

export class TimelineEditor {
  constructor(private readonly host: TimelineHost) {}

  get modified(): boolean {
    return !sameTimeline(this.host.timeline, this.host.baseline);
  }

  hasKeys(objectId: string): boolean {
    return hasKeys(this.host.timeline, objectId);
  }

  sample(objectId: string, t: number): Transform | null {
    return sampleAt(this.host.timeline, objectId, t);
  }

  weights(objectId: string, t: number): RowWeights {
    return weightsAt(this.host.timeline, objectId, t);
  }

  strips(objectId: string): Strip[] {
    return rowStrips(this.host.timeline, objectId);
  }

  addKey(objectId: string, time: number, transform?: Transform): TlResult {
    const o = this.host.object(objectId);
    if (!o) return fail('missing');
    return this.run('Add keyframe', addKey(this.host.timeline, objectId, cloneTransform(transform ?? o.transform), time));
  }

  autoKey(objectId: string, time: number, transform?: Transform): TlResult {
    const o = this.host.object(objectId);
    if (!o) return fail('missing');
    return this.run('Update keyframe', autoKey(this.host.timeline, objectId, cloneTransform(transform ?? o.transform), time));
  }

  moveKey(objectId: string, keyId: string, time: number): TlResult {
    return this.run('Move keyframe', moveKey(this.host.timeline, objectId, keyId, time));
  }

  deleteKey(objectId: string, keyId: string): TlResult {
    return this.run('Delete keyframe', deleteKey(this.host.timeline, objectId, keyId));
  }

  setEase(objectId: string, keyId: string, ease: Bezier | string): TlResult {
    return this.run('Change easing', setKeyEase(this.host.timeline, objectId, keyId, ease));
  }

  addStrip(objectId: string, source: ClipSource, name: string, opts: { start?: number; length?: number; loop?: boolean; id?: string } = {}): TlResult {
    const o = this.host.object(objectId);
    if (!o || o.kind !== 'model') return fail('missing');
    return this.run('Add clip', addStrip(this.host.timeline, objectId, source, name, opts));
  }

  moveStrip(stripId: string, start: number): TlResult {
    return this.run('Move clip', moveStrip(this.host.timeline, stripId, start));
  }

  trimStrip(stripId: string, length: number): TlResult {
    return this.run('Trim clip', trimStrip(this.host.timeline, stripId, length));
  }

  fitStrip(stripId: string, clipLength: number): TlResult {
    return this.run('Fit clip', fitStrip(this.host.timeline, stripId, clipLength));
  }

  setLoop(stripId: string, loop: boolean): TlResult {
    return this.run(loop ? 'Loop clip' : 'Play clip once', setStripLoop(this.host.timeline, stripId, loop));
  }

  removeStrip(stripId: string): TlResult {
    return this.run('Remove clip', removeStrip(this.host.timeline, stripId));
  }

  addTransition(stripId: string, ease?: Bezier | string): TlResult {
    return this.run('Add blend', addTransition(this.host.timeline, stripId, ease));
  }

  removeTransition(stripId: string): TlResult {
    return this.run('Remove blend', removeTransition(this.host.timeline, stripId));
  }

  setTransitionEase(stripId: string, ease: Bezier | string): TlResult {
    return this.run('Change blend curve', setTransitionEase(this.host.timeline, stripId, ease));
  }

  setDuration(seconds: number): TlResult {
    return this.run('Set length', setDuration(this.host.timeline, seconds));
  }

  save(): boolean {
    return this.host.saveBaseline();
  }

  cancel(): boolean {
    return this.host.restoreBaseline();
  }

  private run(label: string, out: Step): TlResult {
    if (!out.ok) return out;
    this.host.commitTimeline(label, out.timeline);
    return { ok: true, id: out.id, value: out.value, replaced: 'replaced' in out ? out.replaced : undefined };
  }
}
