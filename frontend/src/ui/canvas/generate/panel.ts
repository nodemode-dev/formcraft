import { models } from '../../../engine/models';
import { optionLabel } from '../../../engine/labels';
import type { AspectId } from '../../../engine/scene/types';
import { jobs as jobStore } from '../../../engine/jobs';
import type { Media, PlanError, WindowModel } from '../../../io/api';
import { getMedia } from '../../../io/api';
import type { PromptEntry } from '../../../io/api-characters';
import { CostView } from '../../create/cost-view';
import { PROVIDER_NAME } from '../../create/defs';
import { el, q, setAttr, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLightbox } from '../../lightbox/lightbox';
import { OptionsBar } from '../../prompt/options-bar';
import { PromptBox, type HintKind, type Mention } from '../../prompt/prompt-box';
import { ReferenceDeck } from '../../prompt/reference-deck';
import { chooseModel, deckLimits, fitAspect, frameCounts, frameModels, frameSlot } from '../../scene/generate/frame-models';
import { SceneHistory } from '../../scene/generate/history';
import { ModelPick } from '../../scene/generate/model-pick';
import { PlanLoop, runGenerate } from '../../tools/tool-shell';
import { reason } from '../base/util';
import type { CanvasContext } from '../context';
import { inpaintCapable, prepare, requestFor, type Refs } from './paths';
import { readSaved, writeSaved } from './saved';
import '../../../styles/picker.css';
import '../../../styles/scene-generate.css';

const sum = (value: Refs): number => Object.values(value).reduce((n, v) => n + (Array.isArray(v) ? v.length : v ? 1 : 0), 0);
const shapeOf = (m: WindowModel): string => JSON.stringify([m.id, m.provider, m.prompt, m.inputs, m.routes, m.options]);

export class CanvasGenerate {
  readonly el: HTMLElement;

  private readonly box: PromptBox;
  private readonly picker: ModelPick;
  private readonly bar: OptionsBar;
  private readonly deck: ReferenceDeck;
  private readonly cost = new CostView();
  private readonly loop: PlanLoop;
  private readonly note = el('<p class="fc-cg-note" hidden></p>');
  private model: WindowModel | null = null;
  private shape = '';
  private options: Record<string, unknown> = {};
  private aspectTouched = false;
  private countTouched = false;
  private blankOk = false;
  private busy = false;

  constructor(private readonly ctx: CanvasContext) {
    const saved = readSaved();
    this.el = el(`<section class="fc-cg-gen" role="region" aria-label="${t('Generate on the canvas')}" data-en-aria="Generate on the canvas"><div class="fc-cg-gen-box"></div></section>`);
    this.deck = new ReferenceDeck({ mode: 'images', onChange: () => this.onDeck() });
    this.box = new PromptBox({
      page: 'canvas',
      placeholder: t('Describe the change you want'),
      onSubmit: () => void this.run(),
      onClear: () => this.onClear(),
      onFiles: (files) => void this.deck.addFiles(files),
      accepts: (kinds) => this.deck.accepts(kinds),
      onCostClick: (anchor) => this.cost.toggle(anchor, this.model, this.loop.plan),
      onPreviewMention: (m) => void this.previewMention(m),
    });
    this.picker = new ModelPick({ modelId: saved.modelId, onChange: (m) => this.onModel(m) });
    this.bar = new OptionsBar({ onChange: (values) => this.onOptions(values) });
    this.loop = new PlanLoop(
      () => this.request(),
      () => this.afterPlan(),
    );
    this.options = { ...saved.options };
    this.countTouched = 'count' in saved.options;
    const fit = el<HTMLButtonElement>(`<button class="fc-pill fc-gen-icon fc-cg-fit" type="button" data-en-title="Fit the canvas to the view" title="${t('Fit the canvas to the view')}" aria-label="${t('Fit the canvas to the view')}">${icon('fit', 16)}</button>`);
    fit.addEventListener('click', () => ctx.stage.fit());
    this.box.toolbar.append(this.picker.el, new SceneHistory({ onPick: (entry) => this.fromHistory(entry) }).el, this.bar.el, fit);
    this.box.deckSlot.append(this.deck.el, this.note);
    q(this.el, '.fc-cg-gen-box').append(this.box.el);

    ctx.maskCapable = () => inpaintCapable(this.model);
    ctx.store.on('base', () => this.onBase());
    ctx.store.on('reset', () => this.onBase());
    this.paintShown();
    ctx.store.on('scene', () => this.paintState());
    models.on('change', () => this.sync());
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Generate on the canvas'));
      this.paintNote();
      this.paintState();
    });
    this.sync();
    this.paintState();
  }

  focus(): void {
    this.box.focus();
  }

  get current(): WindowModel | null {
    return this.model;
  }

  private paintShown(): void {
    setHidden(this.el, this.ctx.store.base === null);
  }

  private onBase(): void {
    this.paintShown();
    this.aspectTouched = false;
    if (this.model) this.takeOptions(this.baseOptions(this.model));
    this.paintState();
  }

  private sync(): void {
    const next = this.picker.current();
    this.picker.refresh();
    if (!next) {
      if (this.model) this.configure(null);
      else this.paintState();
      return;
    }
    if (!this.model || next.id !== this.model.id || shapeOf(next) !== this.shape) this.configure(next);
    else this.model = next;
    this.paintState();
    this.loop.schedule();
  }

  private onModel(model: WindowModel): void {
    writeSaved({ modelId: model.id });
    this.configure(model);
  }

  private configure(model: WindowModel | null): void {
    this.model = model;
    this.ctx.capabilityChanged();
    if (!model) {
      this.shape = '';
      this.paintState();
      return;
    }
    this.shape = shapeOf(model);
    this.deck.setProvider(PROVIDER_NAME[model.provider]);
    this.deck.setMode('images');
    this.deck.setLimits(deckLimits(model));
    this.paintNote();
    this.box.setLimit(model.prompt.maxChars ?? null);
    this.takeOptions(this.baseOptions(model));
  }

  private baseOptions(model: WindowModel): Record<string, unknown> {
    const base = { ...this.options };
    if (!this.countTouched && model.options.some((o) => o.key === 'count')) base.count = 1;
    if (!this.aspectTouched) {
      const { width, height } = this.ctx.store.size;
      const fit = fitAspect(model, `${width}:${height}` as AspectId);
      if (fit) base.aspectRatio = fit;
    }
    return base;
  }

  private takeOptions(values: Record<string, unknown>): void {
    const model = this.model;
    if (!model) return;
    this.bar.setModel(model, values);
    this.options = this.bar.values();
    writeSaved({ modelId: model.id, options: this.options });
    this.afterDeck();
    this.loop.schedule();
  }

  private onOptions(values: Record<string, unknown>): void {
    if (values.aspectRatio !== this.options.aspectRatio) this.aspectTouched = true;
    if (values.count !== this.options.count) this.countTouched = true;
    this.options = values;
    writeSaved({ options: values });
    this.paintState();
    this.loop.schedule();
  }

  private onDeck(): void {
    this.afterDeck();
    this.loop.schedule();
  }

  private onClear(): void {
    this.deck.clear();
    this.afterDeck();
    this.loop.schedule();
  }

  private afterDeck(): void {
    const value = this.deck.value();
    this.box.setMentions(this.deck.mentions());
    this.box.setReferenceCount(sum(value));
    this.blankOk = this.model ? models.promptNeed(this.model, frameCounts(this.model, value)) !== 'required' : false;
    this.box.setBlankOk(this.blankOk);
    this.paintState();
  }

  private paintNote(): void {
    const m = this.model;
    const only = !!m && frameSlot(m) === 'referenceImages' && Object.keys(deckLimits(m)).every((k) => k !== 'referenceImages');
    const text = only ? t('This model takes one picture, the canvas, so references are off.') : '';
    setText(this.note, text);
    setHidden(this.note, !text);
  }

  private request() {
    return this.model ? requestFor(this.model, this.box.text, this.bar.values(), this.deck.value()) : null;
  }

  private afterPlan(): void {
    this.box.setCost(this.loop.plan ? this.loop.plan.cost : null);
    this.cost.update(this.model, this.loop.plan);
    this.paintState();
  }

  private blocking(errors: PlanError[]): PlanError[] {
    const m = this.model;
    if (!m) return errors;
    const slot = frameSlot(m);
    const missing = this.bar.missing();
    const blank = this.box.text.trim() === '';
    return errors.filter(
      (e) =>
        !(e.field !== null && missing.includes(e.field)) &&
        !(e.field === slot && (e.code === 'required' || e.code === 'too_few')) &&
        !(e.field === 'mask') &&
        !(e.field === 'prompt' && e.code === 'required' && blank && !this.blankOk),
    );
  }

  private paintState(): void {
    const model = this.model;
    if (!model) {
      const none = models.ready && frameModels().length === 0;
      const why = models.failed ? t('The model list could not be loaded.') : none ? t('No image model takes a picture to work from.') : t('The models are still loading.');
      this.box.setCanSubmit(false, why);
      this.box.setHint(models.failed || none ? why : null, 'warning');
      return;
    }
    const missing = this.bar.missing();
    const plan = this.loop.plan;
    const errors = this.blocking(plan ? plan.errors : []);
    let text: string | null = null;
    let kind: HintKind = 'info';
    let gate: string | null = null;
    const hasMask = this.ctx.store.mask.length > 0;
    if (!this.ctx.store.base) {
      gate = t('Choose a picture or a blank canvas first.');
    } else if (this.deck.uploading) {
      text = t('Uploading references');
      gate = t('Wait for the references to finish uploading.');
    } else if (errors.length) {
      text = errors.length > 1 ? `${errors[0].message} ${t('(+{n} more)').replace('{n}', String(errors.length - 1))}` : errors[0].message;
      kind = 'warning';
      gate = errors[0].message;
    } else if (!models.configured(model.provider)) {
      text = t('Add your {provider} key in Preferences, Connections to generate with this model.').replace('{provider}', PROVIDER_NAME[model.provider]);
      kind = 'warning';
    } else if (missing.length) {
      text = t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', '));
      kind = 'warning';
    } else if (hasMask && !inpaintCapable(model)) {
      text = t('This model does not take a mask, so your mask is not used.');
      kind = 'warning';
    } else if (hasMask && Object.values(this.deck.value()).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))) {
      text = t('With a mask, only the picture and the mask are sent. References are not used.');
    } else if (plan && plan.warnings.length) {
      text = plan.warnings.join(' ');
    } else if (this.loop.error) {
      text = this.loop.error;
      kind = 'error';
    }
    this.box.setHint(text, kind);
    this.box.setCanSubmit(gate === null, gate ?? undefined);
  }

  private setBusy(on: boolean): void {
    this.busy = on;
    this.box.setBusy(on);
  }

  private async run(): Promise<void> {
    const { ctx } = this;
    if (this.busy) return;
    const model = this.model;
    if (!model || !ctx.store.base) return;
    const missing = this.bar.missing();
    if (missing.length) {
      this.bar.reveal();
      ctx.toast(t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', ')), 'warning', { key: 'canvas-gen-missing' });
      return;
    }
    if (this.deck.uploading) {
      ctx.toast(t('Wait for the references to finish uploading.'), 'info', { key: 'canvas-gen-uploading' });
      return;
    }
    this.setBusy(true);
    try {
      const prompt = this.box.text;
      const options = this.bar.values();
      let prepared;
      try {
        prepared = await prepare(ctx, model, this.deck.value());
      } catch (err) {
        ctx.toast(reason(err, t('The canvas could not be prepared.')), 'error', { key: 'canvas-gen-prepare' });
        return;
      }
      if (!prepared) return;
      const req = requestFor(model, prompt, options, prepared.media);
      const created = await runGenerate(model, req, null);
      if (!created) return;
      const asked = Math.max(1, Math.round(Number(options.count) || 1));
      const each = Math.max(1, Math.round(asked / Math.max(1, created.length)));
      for (const job of created) ctx.store.addPending(job.id, each, prompt);
      window.setTimeout(() => {
        if (created.some((j) => !jobStore.get(j.id))) void jobStore.resync();
      }, 400);
    } finally {
      this.setBusy(false);
    }
  }

  private fromHistory(entry: PromptEntry): void {
    const wanted = entry.model ? models.get(entry.model) : undefined;
    const usable = !!wanted && frameSlot(wanted) !== null;
    this.options = { ...entry.options };
    this.aspectTouched = 'aspectRatio' in entry.options;
    this.countTouched = 'count' in entry.options;
    this.box.setText(entry.prompt);
    if (usable && wanted) {
      this.picker.set(wanted.id);
      writeSaved({ modelId: wanted.id });
      this.configure(wanted);
    } else {
      if (entry.model) this.ctx.toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'canvas-gen-model-gone' });
      const keep = chooseModel(this.model?.id ?? '');
      if (keep) this.configure(keep);
    }
    this.box.focus();
  }

  private async previewMention(m: Mention): Promise<void> {
    const hit = /^Image(\d+)$/.exec(m.label);
    if (!hit) return;
    const raw = this.deck.value().referenceImages;
    const ids = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const at = Number(hit[1]) - 1;
    if (!ids[at]) return;
    try {
      const list: Media[] = await Promise.all(ids.map((id) => getMedia(id)));
      openLightbox(list, at, { actions: [], onAction: () => undefined });
    } catch {
      this.ctx.toast(t('That file could not be opened.'), 'error', { key: 'canvas-gen-preview' });
    }
  }
}

export function mountGenerate(ctx: CanvasContext): CanvasGenerate {
  const gen = new CanvasGenerate(ctx);
  ctx.slots.bottom.append(gen.el);
  return gen;
}
