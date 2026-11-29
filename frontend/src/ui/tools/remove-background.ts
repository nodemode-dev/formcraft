import { registerIntake } from '../../engine/handoff';
import { models } from '../../engine/models';
import { mediaFileUrl, mediaThumbUrl, type GenerateRequest, type Media, type WindowModel } from '../../io/api';
import { el, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText, swapMedia } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { CostChip, PlanLoop, ToolShell, runGenerate, toolButton, trackJob, uuid, type StripItem } from './tool-shell';

const PAGE = 'remove-background';
const PENDING = 'pending';
const WIPE_MS = 800;
const WIPE_EASE = 'cubic-bezier(0.215, 0.61, 0.355, 1)';
const THUMB = 128;

type Mode = 'idle' | 'busy' | 'wipe' | 'done' | 'error' | 'compare';
type NoteKind = 'ok' | 'info' | 'warning' | 'error';

interface Run { id: string; original: Media; result: Media }

const still = (): boolean => document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

class RemoveBackgroundPage {
  private readonly shell: ToolShell;
  private readonly loop: PlanLoop;
  private readonly chip = new CostChip();
  private readonly stage: HTMLElement;
  private readonly orig: HTMLImageElement;
  private readonly cut: HTMLImageElement;
  private readonly bar: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly note: HTMLElement;
  private readonly retry: HTMLButtonElement;
  private readonly compare: HTMLButtonElement;
  private readonly download: HTMLButtonElement;
  private readonly again: HTMLButtonElement;

  private runs: Run[] = [];
  private active: string | null = null;
  private original: Media | null = null;
  private busy = false;
  private mode: Mode = 'idle';
  private holding = false;
  private noteState: { text: string; kind: NoteKind; retry: boolean } | null = null;
  private motion: Animation[] = [];
  private seq = 0;

  constructor() {
    this.shell = new ToolShell({
      id: 'remove-background',
      title: 'Remove background',
      description: 'Cut the subject out of a picture. The result keeps a transparent background and is saved to your library.',
      icon: 'removeBackground',
      page: PAGE,
      history: 'bottom',
      tile: 56,
      change: false,
      add: true,
      onSource: (m) => void this.process(m),
      onModel: () => this.modelChanged(),
    });
    this.loop = new PlanLoop(
      () => this.request(),
      () => this.paint(),
    );

    this.stage = el(
      `<div class="fc-bg-stage" data-mode="idle"><span class="fc-bg-checker fc-checker"></span><img class="fc-bg-cut" alt="" draggable="false"><img class="fc-bg-orig" alt="" draggable="false">` +
        `<span class="fc-bg-edge" hidden></span><div class="fc-bg-veil" role="status" hidden>${icon('loading', 28)}<span class="fc-bg-veil-t" data-en="Removing the background">${t('Removing the background')}</span></div></div>`,
    );
    this.cut = q(this.stage, '.fc-bg-cut');
    this.orig = q(this.stage, '.fc-bg-orig');
    this.bar = q(this.stage, '.fc-bg-edge');
    this.veil = q(this.stage, '.fc-bg-veil');
    this.shell.work.append(this.stage);

    const row = el(`<div class="fc-rmbg-bar"><p class="fc-rmbg-note" data-kind="info" role="status"></p><button class="cv-btn fc-rmbg-retry" type="button" data-en="Try again" hidden>${t('Try again')}</button></div>`);
    this.note = q(row, '.fc-rmbg-note');
    this.retry = q(row, '.fc-rmbg-retry');
    row.append(this.chip.el);
    this.shell.dock.append(row);

    this.compare = toolButton({ label: 'Hold to compare', icon: 'eye', title: 'Hold to see the original' });
    const face = q(this.compare, 'span[data-en]');
    face.className = 'fc-cmp-lab';
    face.removeAttribute('data-en');
    face.innerHTML = `<span data-en="Hold to compare">${t('Hold to compare')}</span><span data-en="Showing original">${t('Showing original')}</span>`;
    this.download = toolButton({ label: 'Download', icon: 'download', title: 'Save the selected cut-out', run: () => void this.save() });
    this.again = toolButton({ label: 'Run again', icon: 'refresh', title: 'Run the selected picture again with the chosen model', run: () => void this.rerun() });
    this.shell.actions.append(this.compare, this.download, this.again);

    this.wireCompare();
    this.retry.addEventListener('click', () => {
      if (this.original) void this.process(this.original);
    });
    this.shell.strip.onPick = (id) => this.select(id);
    models.on('change', () => this.modelChanged());
    onLanguage(() => {
      relabel(this.shell.el);
      this.paint();
    });
    this.paint();
  }

  get el(): HTMLElement {
    return this.shell.el;
  }

  take(media: Media): boolean {
    if (this.busy) {
      toast(t('A cut-out is still running. Try again when it finishes.'), 'info', { key: 'rb-busy' });
      return false;
    }
    this.ratio(media);
    this.orig.src = mediaFileUrl(media.id);
    this.shell.setSource(media);
    void this.process(media);
    return true;
  }

  private current(): Run | null {
    return this.runs.find((r) => r.id === this.active) ?? null;
  }

  private target(): Media | null {
    return this.busy ? this.original : (this.current()?.original ?? this.original);
  }

  private request(): GenerateRequest | null {
    const model = this.shell.model();
    const src = this.target();
    if (!model || !src) return null;
    return { model: model.id, page: PAGE, prompt: '', media: { sourceImage: src.id }, subscriberId: 'tool:remove-background' };
  }

  private modelChanged(): void {
    this.loop.schedule();
    this.paint();
  }

  private ratio(m: Media): void {
    setStyleVar(this.stage, '--ar', String(m.width && m.height ? m.width / m.height : 4 / 3));
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.stage.dataset.mode = mode;
    setHidden(this.veil, mode !== 'busy');
    if (mode !== 'wipe') setHidden(this.bar, true);
  }

  private async show(original: Media, result: Media | null): Promise<boolean> {
    const seq = ++this.seq;
    this.ratio(original);
    try {
      await Promise.all([swapMedia(this.orig, mediaFileUrl(original.id)), result ? swapMedia(this.cut, mediaFileUrl(result.id)) : Promise.resolve()]);
    } catch {
      return false;
    }
    return seq === this.seq;
  }

  private stopMotion(): void {
    for (const a of this.motion) a.cancel();
    this.motion = [];
  }

  private async process(original: Media): Promise<void> {
    if (this.busy) return;
    const model = this.shell.model();
    this.stopMotion();
    this.busy = true;
    this.original = original;
    this.active = null;
    this.noteState = null;
    this.setMode('busy');
    this.ratio(original);
    void this.show(original, null);
    this.loop.schedule();
    this.paint();
    if (!model) {
      this.fail(original, t('The models are still loading.'));
      return;
    }
    const req = this.request();
    if (!req) return;
    const created = await runGenerate(model, req, this.loop.matching(req), (message) => this.fail(original, message));
    if (!created) {
      if (this.busy && this.original === original) this.fail(original, '');
      return;
    }
    const job = created[0];
    if (!job) {
      this.fail(original, t('The provider returned no file.'));
      return;
    }
    trackJob(job, {
      done: (_j, media) => void this.landed(original, media),
      fail: (_j, message) => this.fail(original, message),
    });
  }

  private async landed(original: Media, media: Media[]): Promise<void> {
    const result = media.find((m) => m.kind === 'image');
    if (!result) {
      this.fail(original, t('The provider returned no image.'));
      return;
    }
    const run: Run = this.runs.find((r) => r.result.id === result.id) ?? { id: uuid(), original, result };
    if (!this.runs.includes(run)) this.runs.push(run);
    this.busy = false;
    this.active = run.id;
    this.noteState = { text: t('Saved to your library as {name}.').replace('{name}', result.name), kind: 'ok', retry: false };
    const ready = await this.show(original, result);
    if (this.active !== run.id) return;
    this.paint();
    if (ready && !still() && this.shell.el.getClientRects().length > 0) this.wipe();
    else this.setMode('done');
    this.paint();
  }

  private fail(original: Media, message: string): void {
    if (!this.busy || this.original !== original) return;
    this.busy = false;
    this.stopMotion();
    this.setMode('error');
    this.noteState = { text: message ? t('The background could not be removed. {message}').replace('{message}', message) : t('The background was not removed.'), kind: 'error', retry: true };
    this.paint();
  }

  private wipe(): void {
    this.stopMotion();
    this.setMode('wipe');
    setHidden(this.bar, false);
    const clip = this.orig.animate([{ clipPath: 'inset(0 0 0 0%)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: WIPE_MS, easing: WIPE_EASE, fill: 'forwards' });
    const reach = this.stage.clientWidth;
    const edge = this.bar.animate([{ transform: 'translateX(0px)' }, { transform: `translateX(${reach}px)` }], { duration: WIPE_MS, easing: WIPE_EASE, fill: 'forwards' });
    this.motion = [clip, edge];
    const token = this.seq;
    clip.finished
      .then(() => {
        if (token !== this.seq || this.mode !== 'wipe') return;
        this.stopMotion();
        this.setMode('done');
        this.paint();
      })
      .catch(() => undefined);
  }

  private select(id: string): void {
    if (this.busy || id === PENDING || id === this.active) return;
    const run = this.runs.find((r) => r.id === id);
    if (!run) return;
    this.stopMotion();
    this.active = run.id;
    this.original = run.original;
    this.noteState = { text: t('Saved to your library as {name}.').replace('{name}', run.result.name), kind: 'ok', retry: false };
    this.setHold(false);
    this.setMode('done');
    void this.show(run.original, run.result).then(() => this.paint());
    this.loop.schedule();
    this.paint();
  }

  private async rerun(): Promise<void> {
    const run = this.current();
    if (run && !this.busy) await this.process(run.original);
  }

  private async save(): Promise<void> {
    const run = this.current();
    if (run && !this.busy) await saveMedia([run.result.id]);
  }

  private wireCompare(): void {
    const b = this.compare;
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || b.disabled) return;
      e.preventDefault();
      this.setHold(true);
    });
    const release = (): void => this.setHold(false);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    document.documentElement.addEventListener('mouseleave', release);
    b.addEventListener('blur', release);
    b.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !b.disabled) {
        e.preventDefault();
        this.setHold(true);
      }
    });
    b.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') this.setHold(false);
    });
  }

  private setHold(on: boolean): void {
    if (on === this.holding) return;
    if (on && (this.mode !== 'done' || !this.current())) return;
    this.holding = on;
    this.setMode(on ? 'compare' : 'done');
    this.paint();
  }

  private items(): StripItem[] {
    const out: StripItem[] = this.runs.map((r) => ({
      id: r.id,
      thumb: mediaThumbUrl(r.result.id, THUMB),
      label: t('Cut-out of {name}').replace('{name}', r.original.name),
    }));
    if (this.busy) out.push({ id: PENDING, thumb: null, label: t('Removing the background'), busy: true });
    return out;
  }

  private paint(): void {
    const run = this.current();
    const done = !this.busy && run !== null;
    const model: WindowModel | null = this.shell.model();
    this.shell.strip.set(this.items(), this.busy ? PENDING : this.active);
    this.shell.strip.setAddEnabled(!this.busy);
    setDisabled(this.compare, !(done && (this.mode === 'done' || this.mode === 'compare')));
    setClass(this.compare, 'is-held', this.holding);
    setAttr(this.compare, 'aria-pressed', String(this.holding));
    setDisabled(this.download, !done);
    const plan = this.loop.plan;
    const blocked = plan && plan.errors.length ? plan.errors[0].message : null;
    setDisabled(this.again, !done || blocked !== null || !model);
    setAttr(this.again, 'title', blocked ?? t('Run the selected picture again with the chosen model'));
    this.chip.paint(model, this.target() ? plan : null);

    let n = this.noteState;
    if (!n && !this.busy && blocked) n = { text: blocked, kind: 'warning', retry: false };
    if (!n && model && !models.configured(model.provider) && this.target()) {
      n = { text: t('Add your {provider} key in Preferences, Connections to use this model.').replace('{provider}', model.provider === 'fal' ? 'fal' : 'World Labs'), kind: 'warning', retry: false };
    }
    if (this.busy) n = { text: t('Working on it. This usually takes a few seconds.'), kind: 'info', retry: false };
    setText(this.note, n?.text ?? '');
    this.note.dataset.kind = n?.kind ?? 'info';
    setHidden(this.retry, !(n?.retry === true));
  }
}

let page: RemoveBackgroundPage | null = null;

export function receiveBackgroundSource(media: Media): boolean {
  return page ? page.take(media) : false;
}

export function mountRemoveBackground(host: HTMLElement): void {
  if (page) return;
  page = new RemoveBackgroundPage();
  host.replaceChildren(page.el);
  registerIntake('remove-background', receiveBackgroundSource);
}
