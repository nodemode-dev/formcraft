import { jobs } from '../../../engine/jobs';
import { models } from '../../../engine/models';
import { getJob, type Job, type Media, type WindowModel } from '../../../io/api';
import { patchMediaMeta, type MetaMedia } from '../../../io/api-media-meta';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { ensureCover } from '../../viewers/cover';
import type { SceneContext } from '../context';
import { spotInFront } from '../presets/place';
import { setEnvironment } from '../world';
import { Chips, type Chip } from './chips';
import { readyCharacter, loadGlb } from './glb';
import { landModel } from './land';
import { PAGE_FOR, acceptsPicture, clipPrompt, glbCandidates, modelsFor, optionsFor, picturesFor, resultsOf, submit } from './request';
import { holdInHand } from '../hand';
import { setReference } from './portrait';
import { estimateHeight, estimateSize } from './size';
import type { MakeKind, MakeSpec, Phase, Spot } from './types';

class Stop extends Error {}

interface Task {
  id: number;
  spec: MakeSpec;
  label: string;
  spot: Spot | null;
  size: number;
  phase: Phase;
  progress: number | null;
  note: string;
  chip: Chip | null;
  jobId: string | null;
  detached: boolean;
  cancelled: boolean;
  abort: AbortController;
  stopFollow: (() => void) | null;
}

const POLL_MS = 5000;
const SPREAD = 0.9;
const CHARACTER_STYLE = 'full body character standing straight in a T-pose with arms out to the sides, facing forward, neutral expression, plain background';

const TEXT: Record<Phase, string> = {
  queued: 'Waiting in the queue',
  running: 'Generating',
  rigging: 'Rigging',
  fitting: 'Fitting a skeleton',
  placing: 'Placing',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

function nameFrom(spec: MakeSpec): string {
  const words = spec.prompt.trim().replace(/\s+/g, ' ');
  if (words) return words.length > 40 ? `${words.slice(0, 39)}...` : words;
  const base = spec.picture?.name.replace(/\.[a-z0-9]{1,8}$/i, '').trim();
  if (base) return base;
  return spec.kind === 'character' ? 'Character' : spec.kind === 'world' ? 'World' : 'Object';
}

const isStaticFirst = (list: readonly MetaMedia[]): MetaMedia | undefined => list[0];

export class Tracker {
  private readonly chips: Chips;
  private readonly tasks = new Map<number, Task>();
  private serial = 0;

  constructor(private readonly ctx: SceneContext) {
    this.chips = new Chips(ctx);
    ctx.store.on('reset', () => this.detach());
  }

  get running(): number {
    return this.tasks.size;
  }

  private detach(): void {
    for (const task of this.tasks.values()) {
      task.detached = true;
      task.chip?.remove();
      task.chip = null;
      task.spot = null;
    }
  }

  private reserve(spot: Spot): Spot {
    const e = this.ctx.view.camera.matrixWorld.elements;
    const len = Math.hypot(e[0], e[2]) || 1;
    const rx = e[0] / len;
    const rz = e[2] / len;
    let at = spot;
    for (let step = 1; step < 12; step++) {
      const busy = [...this.tasks.values()].some((o) => o.spot && Math.hypot(o.spot.x - at.x, o.spot.z - at.z) < SPREAD * 0.8);
      if (!busy) break;
      const side = step % 2 === 1 ? 1 : -1;
      const reach = Math.ceil(step / 2) * SPREAD * side;
      at = { x: spot.x + rx * reach, y: spot.y, z: spot.z + rz * reach };
    }
    return at;
  }

  async start(spec: MakeSpec, model: WindowModel): Promise<boolean> {
    const first = prepareFirst(spec, model);
    const spot = spec.kind === 'world' ? null : this.reserve(spotInFront(this.ctx));
    const sent = await submit(model, first.page, first.prompt, first.media, first.options);
    if (!sent) return false;
    void this.launch(spec, sent.job, spot);
    return true;
  }

  private async launch(spec: MakeSpec, job: Job, spot: Spot | null): Promise<void> {
    const sent = { job };
    const world = spec.kind === 'world';
    const guess = spec.kind === 'character' ? estimateHeight(spec.prompt).metres : estimateSize(spec.prompt || spec.picture?.prompt || spec.picture?.name || '').metres;
    const size = spec.size ?? guess;
    const task: Task = {
      id: ++this.serial,
      spec,
      label: nameFrom(spec),
      spot: world ? null : spot,
      size,
      phase: sent.job.status === 'queued' ? 'queued' : 'running',
      progress: sent.job.progress,
      note: '',
      chip: null,
      jobId: sent.job.id,
      detached: false,
      cancelled: false,
      abort: new AbortController(),
      stopFollow: null,
    };
    this.tasks.set(task.id, task);
    task.chip = this.chips.add(spec.kind, task.spot, spec.kind === 'world' ? 0 : size, () => this.cancel(task));
    this.paint(task);
    try {
      await this.drive(task, sent.job);
    } catch (err) {
      if (task.cancelled || err instanceof Stop) {
        task.phase = 'cancelled';
      } else {
        task.phase = 'failed';
        const why = err instanceof Error && err.message ? err.message : t('The result could not be used.');
        toast(`${task.label}: ${why}`, 'error', { key: `scene-make-${task.id}` });
      }
    } finally {
      this.tasks.delete(task.id);
      task.chip?.remove();
      task.chip = null;
    }
  }

  private paint(task: Task): void {
    task.chip?.set({ name: task.label, state: task.note || t(TEXT[task.phase]), progress: task.phase === 'running' ? task.progress : null, failed: task.phase === 'failed' });
  }

  private phase(task: Task, phase: Phase, note = ''): void {
    task.phase = phase;
    task.note = note;
    task.progress = null;
    this.paint(task);
  }

  cancel(task: Task): void {
    if (task.cancelled) return;
    task.cancelled = true;
    task.abort.abort();
    task.stopFollow?.();
    if (task.jobId) void jobs.cancel(task.jobId).catch(() => undefined);
  }

  cancelAll(): void {
    for (const task of this.tasks.values()) this.cancel(task);
  }

  private follow(task: Task, job: Job): Promise<Job> {
    task.jobId = job.id;
    return new Promise<Job>((resolve, reject) => {
      let timer = 0;
      const finish = (): void => {
        off();
        window.clearInterval(timer);
        task.stopFollow = null;
      };
      const apply = (j: Job): void => {
        if (j.id !== job.id || task.cancelled) return;
        if (j.status === 'queued' || j.status === 'running') {
          if (task.phase === 'queued' || task.phase === 'running') {
            task.phase = j.status;
            task.progress = j.progress;
            this.paint(task);
          }
          return;
        }
        finish();
        if (j.status === 'succeeded') resolve(j);
        else reject(new Error(j.error?.message || t(j.status === 'cancelled' ? 'The job was cancelled.' : 'The job did not finish.')));
      };
      const off = jobs.on('change', apply);
      task.stopFollow = () => {
        finish();
        reject(new Stop());
      };
      timer = window.setInterval(() => {
        void getJob(job.id).then(apply, () => undefined);
      }, POLL_MS);
      const have = jobs.get(job.id);
      if (have) apply(have);
    });
  }

  private async drive(task: Task, job: Job): Promise<void> {
    const done = await this.follow(task, job);
    const results = await resultsOf(done);
    const { kind } = task.spec;
    if (kind === 'world') return this.finishWorld(task, results);
    const candidates = await glbCandidates(results);
    if (!candidates.length) throw new Error(t('The provider did not send back a 3D model.'));
    if (kind === 'object') return this.finishObject(task, candidates);
    const remote = done.payload.remote as { fellBack?: boolean } | undefined;
    return this.finishCharacter(task, candidates, remote?.fellBack === true);
  }

  private done(task: Task, media: Media, text: string): void {
    void ensureCover(media).catch(() => undefined);
    const keep = task.label;
    if (task.detached) toast(`${keep}: ${t('ready in the library')}`, 'success', { key: `scene-make-${task.id}` });
    else toast(`${keep}: ${text}`, 'success', { key: `scene-make-${task.id}` });
  }

  private async finishWorld(task: Task, results: readonly MetaMedia[]): Promise<void> {
    const world = results.find((m) => m.kind === 'splat');
    if (!world) throw new Error(t('The provider did not send back a world.'));
    void ensureCover(world).catch(() => undefined);
    if (task.detached) return this.done(task, world, '');
    this.phase(task, 'placing');
    const ok = await setEnvironment(this.ctx, world);
    if (ok) this.done(task, world, t('is now the environment'));
  }

  private async finishObject(task: Task, list: readonly MetaMedia[]): Promise<void> {
    const media = isStaticFirst(list) as MetaMedia;
    await patchMediaMeta(media.id, { role: 'object' }).catch(() => undefined);
    void ensureCover(media).catch(() => undefined);
    if (task.detached || !task.spot) return this.done(task, media, '');
    this.phase(task, 'placing');
    const guess = estimateSize(task.spec.prompt || media.prompt || task.spec.picture?.name || '');
    const target = task.spec.size ?? guess.metres;
    const landed = await landModel(this.ctx, media, { spot: task.spot, target, by: 'longest', role: 'object', name: task.label, signal: task.abort.signal });
    if (!landed) throw new Error(t('The model is empty.'));
    const hand = task.spec.hand;
    if (hand && this.ctx.store.object(hand.of) && (await holdInHand(this.ctx, landed.id, hand.of, hand.side))) {
      this.done(task, media, t(hand.side === 'right' ? 'placed in the right hand' : 'placed in the left hand'));
      return;
    }
    this.done(task, media, `${t('placed, about')} ${target < 10 ? target.toFixed(2) : target.toFixed(1)} m`);
  }

  private async finishCharacter(task: Task, list: readonly MetaMedia[], fellBack: boolean): Promise<void> {
    let pick = list[0];
    let loaded = await loadGlb(pick, task.abort.signal);
    for (const other of list.slice(1)) {
      if (loaded.skinned.length) break;
      const next = await loadGlb(other, task.abort.signal);
      if (next.skinned.length) {
        pick = other;
        loaded = next;
      }
    }
    const height = task.spec.size ?? estimateHeight(task.spec.prompt).metres;
    const rigged = loaded.skinned.length > 0;
    if (fellBack && !rigged) toast(`${task.label}: ${t("The provider's rig was missing, so the textured model is kept and a skeleton is fitted here.")}`, 'warning', { key: `scene-make-rig-${task.id}` });
    const method = task.spec.rig === 'provider' && !fellBack ? this.rigModel() : null;
    let source: MetaMedia = pick;
    let current = loaded;
    if (!rigged && method && !task.cancelled) {
      const next = await this.provider(task, method, pick, height);
      if (next) {
        source = next.media;
        current = next.loaded;
      }
    }
    this.phase(task, 'fitting', current.skinned.length ? t('Checking the skeleton') : t('Fitting a skeleton'));
    const label = task.label.replace(/[^\w\- ]+/g, '').trim() || 'character';
    const plan = await readyCharacter(source, current, height, label, false);
    if (plan.kind === 'failed') throw new Error(t(plan.reason));
    const media = plan.media as MetaMedia;
    await patchMediaMeta(media.id, { role: 'character' }).catch(() => undefined);
    if (task.spec.picture && !task.spec.fromFrame) await setReference(media, task.spec.picture.id).catch(() => undefined);
    void ensureCover(media).catch(() => undefined);
    if (task.detached || !task.spot) return this.done(task, media, '');
    this.phase(task, 'placing');
    const landed = await landModel(this.ctx, media, { spot: task.spot, target: height, by: 'height', role: 'character', name: task.label, signal: task.abort.signal });
    if (!landed) throw new Error(t('The model is empty.'));
    const how = plan.kind === 'fitted' ? t('skeleton fitted on this computer') : t('rigged');
    this.done(task, media, `${how}, ${height.toFixed(2)} m`);
  }

  private rigModel(): WindowModel | null {
    const list = models.list('rig').filter((m) => m.available && models.configured(m.provider));
    return list[0] ?? null;
  }

  private async provider(task: Task, model: WindowModel, mesh: MetaMedia, height: number): Promise<{ media: MetaMedia; loaded: Awaited<ReturnType<typeof loadGlb>> } | null> {
    this.phase(task, 'rigging');
    const media: Record<string, string | string[]> = model.inputs.sourceMesh ? { sourceMesh: mesh.id } : {};
    const sent = await submit(model, 'rig', '', media, optionsFor(model, { heightMeters: height }));
    if (!sent) return null;
    try {
      const done = await this.follow(task, sent.job);
      this.phase(task, 'rigging');
      const found = await glbCandidates(await resultsOf(done));
      for (const m of found) {
        const loaded = await loadGlb(m, task.abort.signal);
        if (loaded.skinned.length) return { media: m, loaded };
      }
    } catch (err) {
      if (task.cancelled || err instanceof Stop) throw err;
      toast(`${task.label}: ${t('The rigging model could not rig this mesh, so a skeleton is fitted here instead.')}`, 'warning', { key: `scene-make-rig-${task.id}` });
    }
    return null;
  }
}

export function prepareFirst(spec: MakeSpec, model: WindowModel): { prompt: string; media: Record<string, string | string[]>; page: string; options: Record<string, unknown> } {
  const picture = spec.picture && acceptsPicture(model) ? spec.picture.id : null;
  const extra: Record<string, unknown> = {};
  if (spec.kind === 'character') {
    extra.heightMeters = spec.size ?? estimateHeight(spec.prompt).metres;
    extra.pose = 't-pose';
    extra.symmetry = 'auto';
  }
  let text = spec.prompt;
  if (spec.kind === 'character' && PAGE_FOR.character !== model.pages[0] && text.trim()) text = `${text.trim()}, ${CHARACTER_STYLE}`;
  return {
    prompt: clipPrompt(model, text),
    media: picturesFor(model, picture),
    page: model.pages.includes(PAGE_FOR[spec.kind]) ? PAGE_FOR[spec.kind] : (model.pages[0] ?? PAGE_FOR[spec.kind]),
    options: optionsFor(model, extra),
  };
}

export { modelsFor };
