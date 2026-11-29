import { SCENE_FPS } from '../../../engine/scene/types';
import { localJobs } from '../../../engine/local-jobs';
import { studios } from '../../../engine/studios';
import { ApiError } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { announceOutput } from '../../projects/outputs';
import { driverOf } from '../timeline/driver';
import { registerOnce, sceneCommand } from '../view/commands';
import { captureStill } from './capture';
import { Controls } from './controls';
import { Cover } from './cover';
import { engineEncodes } from './engine-api';
import { recordVideo, type RecordPlan } from './record';
import { Review } from './review';
import { announce, saveArtifact, saveFailure } from './save';
import { findSupport, unavailableReason, usable, windowCodec, type Support } from './support';
import { Cancelled, guard, isCancel, type Artifact, type EncodePath, type OutputKind, type Phase, type Run } from './types';

const STOP_GRACE_MS = 1500;
const SAVE_MS = 120000;

export interface OutputApi {
  capture(): Promise<void>;
  record(): Promise<void>;
  cancel(): void;
  readonly running: OutputKind | null;
}

export class OutputController implements OutputApi {
  private readonly controls: Controls;
  private readonly cover: Cover;
  private readonly review: Review;
  private abort: AbortController | null = null;
  private current: OutputKind | null = null;
  private phase: Phase | null = null;
  private starting = false;
  private support: Support | null = null;
  private ticket = 0;
  private uploading = false;

  constructor(private readonly ctx: SceneContext) {
    this.controls = new Controls(ctx.slots['top-centre'], { capture: () => void this.capture(), record: () => void this.record() });
    this.cover = new Cover(ctx.slots.overlay, () => this.cancel());
    this.review = new Review(ctx);
  }

  get running(): OutputKind | null {
    return this.current;
  }

  mount(): void {
    const { ctx } = this;
    const { editor, store } = ctx;
    registerOnce([
      sceneCommand(ctx, 'scene.capture', () => void this.capture(), { enabled: () => this.ready() }),
      sceneCommand(ctx, 'scene.record', () => void this.record(), { enabled: () => this.ready() }),
      sceneCommand(ctx, 'scene.cancelOutput', () => this.cancel(), { enabled: () => this.current !== null }),
    ]);
    editor.on('mode', () => {
      this.paint();
      if (editor.mode === 'record') void this.refresh(true);
    });
    editor.on('busy', () => this.paint());
    store.on('env', (keys) => {
      if (keys.includes('aspect')) void this.refresh(false);
    });
    store.on('reset', () => this.cancel());
    studios.on('active', () => {
      if (studios.activeRoot === 'scene') this.revisit();
      else this.review.suspend();
    });
    this.paint();
    if (editor.mode === 'record') void this.refresh(true);
  }

  private ready(): boolean {
    return this.current === null && !this.starting && !this.ctx.view.outputActive && this.ctx.editor.mode === 'record';
  }

  private recordNote(): string | null {
    const s = this.support;
    return s && !usable(s) ? unavailableReason(s) : null;
  }

  private paint(): void {
    const { editor } = this.ctx;
    this.controls.paint({ visible: editor.mode === 'record', running: this.current, recordNote: this.recordNote() });
  }

  private async refresh(fetchEngine: boolean): Promise<void> {
    const { view } = this.ctx;
    const [w, h] = view.videoSize();
    const ticket = ++this.ticket;
    const known = this.support;
    const engine = fetchEngine || !known ? await engineEncodes() : known.engine;
    const win = await windowCodec(w, h, this.ctx.editor.fps || SCENE_FPS);
    if (ticket !== this.ticket) return;
    this.support = { window: win, engine };
    this.paint();
    this.ctx.commands.refresh();
  }

  private revisit(): void {
    this.review.resume();
  }

  async capture(): Promise<void> {
    if (!this.ready()) return;
    const passes = this.controls.withPasses;
    await this.execute('still', (run) => captureStill(this.ctx, run, passes), false);
  }

  async record(): Promise<void> {
    if (!this.ready()) return;
    this.starting = true;
    let plan: RecordPlan | null = null;
    try {
      const { view } = this.ctx;
      const [w, h] = view.videoSize();
      const fps = this.ctx.editor.fps || SCENE_FPS;
      const support = await findSupport(w, h, fps);
      this.support = support;
      this.paint();
      if (!usable(support)) {
        this.ctx.toast(unavailableReason(support), 'warning', { key: 'scene-output-no-encoder' });
      } else {
        const paths: EncodePath[] = [];
        if (support.engine) paths.push('engine');
        if (support.window) paths.push('window');
        const passes = this.controls.withPasses;
        if (passes && !support.engine) {
          this.ctx.toast(t('Depth and mask videos need the engine video encoder, which is not available, so only the main video is recorded.'), 'warning', { key: 'scene-output-passes' });
        }
        plan = { paths, codec: support.window, fps, passes };
      }
    } finally {
      this.starting = false;
    }
    if (!plan || !this.ready()) return;
    const chosen = plan;
    await this.execute('video', (run) => recordVideo(this.ctx, run, chosen), true);
  }

  cancel(): void {
    const abort = this.abort;
    if (!abort || abort.signal.aborted || (this.phase === 'saving' && (this.current !== 'video' || this.uploading))) return;
    abort.abort();
    this.show('stopping');
  }

  private stopWithin(signal: AbortSignal): Promise<never> {
    return new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => window.setTimeout(() => reject(new Cancelled()), STOP_GRACE_MS), { once: true });
    });
  }

  private show(phase: Phase, done?: number, total?: number): void {
    this.phase = phase;
    this.cover.show(phase, done, total);
  }

  private async execute(kind: OutputKind, work: (run: Run) => Promise<Artifact>, immediate: boolean): Promise<void> {
    const ctx = this.ctx;
    const { editor, view } = ctx;
    if (this.current || editor.busy || view.outputActive) return;
    const abort = new AbortController();
    this.abort = abort;
    this.current = kind;
    this.phase = null;
    const local = kind === 'video' ? localJobs.start('scene.record', t('Scene recording'), () => this.cancel()) : null;
    const run: Run = {
      kind,
      signal: abort.signal,
      phase: (phase, done, total) => {
        if (abort.signal.aborted && phase !== 'stopping') return;
        this.show(phase, done, total);
        if (typeof done === 'number' && typeof total === 'number' && total > 0) local?.progress(done / total);
      },
    };
    editor.setBusy(true);
    this.cover.begin(immediate, kind === 'video');
    this.cover.show(kind === 'video' ? 'recording' : 'capturing');
    this.paint();
    let artifact: Artifact | null = null;
    let failure: string | null = null;
    const playhead = editor.playhead;
    try {
      const working = work(run);
      working.catch(() => undefined);
      artifact = await Promise.race([working, this.stopWithin(abort.signal)]);
      if (abort.signal.aborted) throw new Cancelled();
      if (artifact.kind === 'still' || !artifact.media) {
        this.uploading = true;
        this.cover.stopsWhileSaving(false);
        run.phase('saving');
        try {
          await guard(saveArtifact(ctx, artifact), null, SAVE_MS, t('The library did not take the file in time.'));
        } catch (err) {
          failure = saveFailure(err);
          console.error('[scene] save', err);
          ctx.toast(failure, 'error', { key: 'scene-output-save' });
        }
      } else if (artifact.media) {
        artifact.commit();
        announce(ctx, artifact.media);
      }
    } catch (err) {
      artifact = null;
      if (!isCancel(err)) {
        console.error('[scene] output', err);
        const again = kind === 'video' ? () => void this.record() : () => void this.capture();
        ctx.toast(this.failureText(kind, err), 'error', { key: 'scene-output-failed', actions: [{ label: t('Retry'), run: again }] });
      } else if (kind === 'video') {
        ctx.toast(t('Recording stopped. No video was saved and the scene is as it was.'), 'info', { key: 'scene-output-failed' });
      }
    } finally {
      this.uploading = false;
      if (view.outputActive) {
        view.endOutput();
        try {
          driverOf(ctx)?.applyAt(playhead);
        } catch (err) {
          console.error('[scene] restoring the playhead pose', err);
        }
        view.requestRender();
      }
      editor.setBusy(false);
      this.current = null;
      this.abort = null;
      this.phase = null;
      this.cover.end();
      this.paint();
      ctx.commands.refresh();
    }
    if (local) {
      if (artifact && !failure) local.done(artifact.media ? [artifact.media.id] : []);
      else if (artifact || !abort.signal.aborted) local.fail(failure ?? t('The recording stopped before it finished.'));
      else local.cancelled();
    }
    if (artifact) this.present(artifact, failure);
  }

  private failureText(kind: OutputKind, err: unknown): string {
    const base = kind === 'video' ? t('The recording stopped before it finished.') : t('The frame could not be captured.');
    const detail = err instanceof ApiError || err instanceof Error ? err.message : '';
    return detail ? `${base} ${detail}` : base;
  }

  private present(artifact: Artifact, failure: string | null): void {
    const announced = artifact.kind === 'video' && artifact.media !== null;
    if (announced && artifact.media) {
      const ids = [artifact.media.id, artifact.depth?.media?.id, artifact.mask?.media?.id].filter((id): id is string => !!id);
      announceOutput(ids, t('Your recording is ready.'), 'scene-output-ready');
    }
    if (studios.activeRoot === 'scene') {
      this.review.show(artifact, failure, true);
      return;
    }
    this.review.show(artifact, failure, false);
    if (announced) return;
    this.ctx.toast(artifact.kind === 'video' ? t('Your recording is ready.') : t('Your capture is ready.'), 'success', {
      key: 'scene-output-ready',
      actions: [{ label: t('Review'), run: () => void studios.activate('scene') }],
    });
  }
}
