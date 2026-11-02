import { acceptsInput, inputLimits, models } from '../../../engine/models';
import type { GenerateRequest, Job, Media, Plan, WindowModel } from '../../../io/api';
import { el, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { icon } from '../../icons';
import { onLanguage, relabel, t } from '../../i18n';
import { ModelPicker } from '../../prompt/model-picker';
import { OptionsBar } from '../../prompt/options-bar';
import { PickPop } from '../../prompt/pick-pop';
import { PlanLoop, RunBar, runGenerate, runHint, uuid } from '../tool-shell';
import { MAX_SOURCE_SEC, MediaSlot } from './slot';
import { settings, type VfxEntry } from './store';

export const PAGE = 'background-change';
const REF_KEYS = ['referenceImages', 'sourceImage', 'startFrame'] as const;
const PROMPT_MAX = 2000;

export function refKey(model: WindowModel): (typeof REF_KEYS)[number] | null {
  return REF_KEYS.find((k) => acceptsInput(model, k)) ?? null;
}

export function usable(model: WindowModel): boolean {
  return acceptsInput(model, 'sourceVideo') && refKey(model) !== null;
}

const TOKEN_FORM = /^(?:kling-|happy-horse-)/;

export function composePrompt(model: WindowModel, typed: string): string {
  if (model.prompt.field === null || model.prompt.field === undefined) return '';
  const own = typed.trim();
  let base: string;
  if (TOKEN_FORM.test(model.id)) {
    const video = model.id.startsWith('happy-horse-') ? '' : ' of @Video1';
    base = `Replace the background${video} with the scene in @Image1. Keep the people and objects in the foreground, and their motion, unchanged.`;
  } else base = 'Replace the background with the scene in the reference image. Keep the foreground and its motion unchanged.';
  const text = own ? `${base} ${own}` : base;
  const max = model.prompt.maxChars;
  return max ? text.slice(0, max) : text;
}

function ceilCent(usd: number): number {
  return Math.ceil(Math.round(usd * 1e6) / 1e4) / 100;
}

function rateFor(model: WindowModel, options: Record<string, unknown>): number | null {
  const hit = model.price.by?.find((r) => Object.entries(r.when).every(([k, v]) => String(options[k]) === String(v)));
  return hit ? hit.usd : model.price.usd;
}

export function scaleCost(plan: Plan | null, model: WindowModel | null, seconds: number | null, options: Record<string, unknown> = {}): Plan | null {
  if (!plan || !model || seconds === null || seconds <= 0 || plan.cost.usd === null) return plan;
  const unit = model.price.unit;
  if (unit !== 'second' && unit !== 'video') return plan;
  const tier = (model.price.lengthTiers ?? []).filter((x) => seconds > x.overSec).sort((a, b) => b.overSec - a.overSec)[0];
  const factor = tier ? tier.factor : 1;
  const n = Math.round(seconds * 10) / 10;
  let usd: number;
  let basis: string;
  if (unit === 'second') {
    const rate = rateFor(model, options);
    if (rate === null) return plan;
    usd = ceilCent(rate * seconds * factor);
    basis = `${plan.cost.basis}; scaled to a ${n} s clip${factor > 1 ? ', billed at ' + factor + ' times the length' : ''}`;
  } else {
    if (!tier) return plan;
    usd = ceilCent(plan.cost.usd * factor);
    basis = `${plan.cost.basis}; a source over ${tier.overSec} s costs ${factor} times as much (${n} s clip)`;
  }
  return { ...plan, cost: { ...plan.cost, usd, perJob: usd, exact: false, basis } };
}

export interface Submitted {
  entry: VfxEntry;
  job: Job;
}

export class PromptBox {
  readonly el: HTMLElement;
  onSubmitted: (s: Submitted) => void = () => undefined;

  private readonly source: MediaSlot;
  private readonly reference: MediaSlot;
  private readonly picker: ModelPicker;
  private readonly options: OptionsBar;
  private readonly runBar = new RunBar('Generate');
  private readonly loop: PlanLoop;
  private readonly promptBtn: HTMLButtonElement;
  private readonly promptDot: HTMLElement;
  private readonly area: HTMLTextAreaElement;
  private readonly pop: PickPop;
  private readonly saved: Record<string, Record<string, unknown>> = settings.options();
  private prompt = settings.prompt();
  private sending = false;
  private currentId = '';
  private restored = false;
  private readonly wanted = settings.model();

  constructor() {
    this.el = el(
      `<div class="fc-vfx-box" role="group" data-en-title="Prompt box">` +
        `<div class="fc-vfx-box-slots"></div>` +
        `<div class="fc-vfx-box-main"><div class="fc-vfx-box-row">` +
        `<button class="fc-pill fc-vfx-prompt-pill" type="button" aria-haspopup="dialog" aria-expanded="false" data-en-title="Describe the new look (optional)">${icon('pencil', 14)}<span class="fc-vfx-prompt-lab" data-en="Prompt">Prompt</span><span class="fc-vfx-dot" hidden></span></button>` +
        `<span class="fc-vfx-box-pick"></span><span class="fc-vfx-box-opts"></span></div>` +
        `<p class="fc-vfx-limits"></p></div>` +
        `<div class="fc-vfx-box-run"></div></div>`,
    );
    this.source = new MediaSlot({ name: 'source', kind: 'video', label: 'Source video', hint: `Up to ${MAX_SOURCE_SEC} s, MP4`, glyph: 'video' });
    this.reference = new MediaSlot({ name: 'reference', kind: 'image', label: 'Reference image', hint: 'The new background', glyph: 'image' });
    q(this.el, '.fc-vfx-box-slots').append(this.source.el, this.reference.el);
    this.promptBtn = q(this.el, '.fc-vfx-prompt-pill');
    this.promptDot = q(this.el, '.fc-vfx-dot');

    this.picker = new ModelPicker({ page: PAGE, onChange: () => undefined });
    q(this.el, '.fc-vfx-box-pick').append(this.picker.el);
    this.options = new OptionsBar({
      onChange: (values) => {
        const m = this.model();
        if (m) {
          this.saved[m.id] = values;
          settings.setOptions(this.saved);
        }
        this.loop.schedule();
      },
    });
    q(this.el, '.fc-vfx-box-opts').append(this.options.el);
    q(this.el, '.fc-vfx-box-run').append(this.runBar.el);

    this.pop = new PickPop({ anchor: this.promptBtn, label: 'Prompt', className: 'fc-vfx-prompt-pop', prefer: 'up' });
    this.pop.el.innerHTML =
      `<textarea class="fc-vfx-area" rows="4" maxlength="${PROMPT_MAX}" spellcheck="true" data-en-ph="Describe how the scene should look (optional)"></textarea>` +
      `<p class="fc-vfx-area-hint" data-en="Enter generates. Shift+Enter starts a new line.">Enter generates. Shift+Enter starts a new line.</p>`;
    this.area = q(this.pop.el, '.fc-vfx-area');
    this.area.value = this.prompt;

    this.loop = new PlanLoop(
      () => this.request(),
      () => this.paintRun(),
    );
    this.wire();
    relabel(this.el);
    onLanguage(() => {
      relabel(this.el);
      relabel(this.pop.el);
      this.paintRun();
    });
    models.on('change', () => this.useModel());
    models.on('selected', (page) => {
      if (page === PAGE) this.useModel();
    });
    void models.load().then(() => this.restoreModel());
    this.paintPrompt();
    this.useModel();
  }

  private restoreModel(): void {
    const wanted = this.wanted;
    this.restored = true;
    const m = wanted ? models.get(wanted) : undefined;
    if (m && m.pages.includes(PAGE)) models.select(PAGE, m.id);
    else {
      const fit = models.list(PAGE).find((x) => usable(x) && x.available) ?? models.list(PAGE).find(usable);
      if (fit && !usable(models.selected(PAGE) ?? fit)) models.select(PAGE, fit.id);
    }
    this.useModel();
  }

  model(): WindowModel | null {
    return models.selected(PAGE);
  }

  private wire(): void {
    this.source.onChange = () => this.changed();
    this.reference.onChange = () => this.changed();
    this.runBar.onRun = () => void this.submit();
    this.promptBtn.addEventListener('click', () => this.pop.toggle(() => this.area));
    this.area.addEventListener('input', () => {
      this.prompt = this.area.value;
      settings.setPrompt(this.prompt);
      this.paintPrompt();
      this.loop.schedule();
    });
    this.area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        this.pop.close(true);
        if (!this.runBar.button.disabled) void this.submit();
      }
    });
  }

  private changed(): void {
    this.paintRun();
    this.loop.schedule();
  }

  async load(sourceId: string, referenceId: string, prompt: string, modelId: string, options: Record<string, unknown>): Promise<void> {
    const m = modelId ? models.get(modelId) : undefined;
    if (m && m.pages.includes(PAGE) && usable(m)) {
      this.saved[m.id] = { ...(this.saved[m.id] ?? {}), ...options };
      settings.setOptions(this.saved);
      models.select(PAGE, m.id);
      this.useModel();
    }
    this.setPrompt(prompt);
    this.source.clear();
    this.reference.clear();
    await Promise.all([sourceId ? this.source.setById(sourceId) : false, referenceId ? this.reference.setById(referenceId) : false]);
  }

  setSource(m: Media): boolean {
    return this.source.setMedia(m);
  }

  setReference(m: Media): boolean {
    return this.reference.setMedia(m);
  }

  setPrompt(text: string): void {
    this.prompt = text;
    this.area.value = text;
    settings.setPrompt(text);
    this.paintPrompt();
    this.loop.schedule();
  }

  private paintPrompt(): void {
    setHidden(this.promptDot, this.prompt.trim() === '');
    setAttr(this.promptBtn, 'aria-label', t('Prompt'));
  }

  private useModel(): void {
    const m = this.model();
    if (!m) {
      this.paintRun();
      return;
    }
    if (m.id !== this.currentId) {
      this.currentId = m.id;
      if (this.restored) settings.setModel(m.id);
      const saved = this.saved[m.id] ?? {};
      const seed = { ...saved };
      const res = m.options.find((o) => o.key === 'resolution');
      if (res && seed.resolution === undefined && res.values?.some((v) => String(v) === '720p')) seed.resolution = '720p';
      this.options.setModel(m, seed);
      this.saved[m.id] = this.options.values();
      settings.setOptions(this.saved);
    }
    setHidden(this.promptBtn, m.prompt.field === null);
    this.area.maxLength = m.prompt.maxChars ?? PROMPT_MAX;
    setClass(this.promptBtn, 'is-need', m.prompt.required);
    this.paintLimits(m);
    this.paintRun();
    this.loop.schedule();
  }

  private paintLimits(m: WindowModel): void {
    const lim = inputLimits(m, 'sourceVideo');
    const sec = lim?.maxSec ? Math.min(lim.maxSec, MAX_SOURCE_SEC) : MAX_SOURCE_SEC;
    let note = lim?.minSec ? t('Source video: MP4, {min} to {n} s.').replace('{min}', String(lim.minSec)) : t('Source video: MP4, up to {n} s.');
    note = note.replace('{n}', String(sec));
    if (lim?.minSidePx) note += ' ' + t('At least {px} px on the short side.').replace('{px}', String(lim.minSidePx));
    setText(q(this.el, '.fc-vfx-limits'), note);
  }

  private request(): GenerateRequest | null {
    const m = this.model();
    const src = this.source.value;
    const ref = this.reference.value;
    if (!m || !src || !ref || !usable(m)) return null;
    const key = refKey(m);
    if (!key) return null;
    const media: Record<string, string | string[]> = { sourceVideo: src.id };
    media[key] = key === 'referenceImages' ? [ref.id] : ref.id;
    return {
      model: m.id,
      page: PAGE,
      prompt: composePrompt(m, this.prompt),
      options: this.options.values(),
      media,
      strategy: null,
      subscriberId: `tool:${PAGE}`,
    };
  }

  private tooSmall(m: WindowModel | null, src: Media | null): string | null {
    const lim = m ? inputLimits(m, 'sourceVideo') : null;
    if (!m || !lim || !src) return null;
    if (lim.minSec && src.durationSec !== null && src.durationSec < lim.minSec) {
      return t('Source too short: needs {n} s, this is {d} s.').replace('{n}', String(lim.minSec)).replace('{d}', String(Math.round(src.durationSec * 10) / 10));
    }
    if (lim.minSidePx && src.width !== null && src.height !== null && Math.min(src.width, src.height) < lim.minSidePx) {
      return t('Source too small: needs {n} px a side, this is {w} x {h}.').replace('{n}', String(lim.minSidePx)).replace('{w}', String(src.width)).replace('{h}', String(src.height));
    }
    return null;
  }

  private gate(): string | null {
    const m = this.model();
    if (m && !usable(m)) return t('This model does not take a source video and a reference image.');
    if (this.source.busy || this.reference.busy) return t('Wait for the upload to finish.');
    if (!this.source.value && !this.reference.value) return t('Add a source video and a reference image.');
    if (!this.source.value) return t('Add a source video.');
    if (!this.reference.value) return t('Add a reference image.');
    return this.tooSmall(m, this.source.value);
  }

  private paintRun(): void {
    const model = this.model();
    const gate = this.gate();
    let h = runHint(model, this.loop.plan, this.loop.error);
    if (!h.blocked && gate) h = { blocked: gate, hint: gate, hintKind: 'info' };
    this.runBar.paint({ model, plan: scaleCost(this.loop.plan, model, this.source.value?.durationSec ?? null, this.options.values()), blocked: h.blocked, hint: h.hint, hintKind: h.hintKind, busy: this.sending });
    setClass(this.el, 'is-ready', h.blocked === null && !this.sending);
  }

  private async submit(): Promise<void> {
    if (this.sending) return;
    const model = this.model();
    const req = this.request();
    const src = this.source.value;
    const ref = this.reference.value;
    if (!model || !req || !src || !ref || this.gate()) return;
    this.sending = true;
    this.paintRun();
    try {
      const created = await runGenerate(model, req, scaleCost(this.loop.matching(req), model, src.durationSec, this.options.values()));
      const job = created?.[0];
      if (!job) return;
      const res = req.options?.resolution;
      const entry: VfxEntry = {
        id: uuid(),
        jobId: job.id,
        status: 'pending',
        sourceId: src.id,
        referenceId: ref.id,
        maskId: null,
        prompt: model.prompt.field === null ? '' : this.prompt.trim(),
        model: model.id,
        modelLabel: model.label,
        resolution: res === undefined ? null : String(res),
        options: req.options ?? {},
        createdAt: Date.now(),
        resultId: null,
        error: null,
      };
      this.onSubmitted({ entry, job });
    } finally {
      this.sending = false;
      this.paintRun();
    }
  }
}
