import { models } from '../../../engine/models';
import { jobs as jobStore } from '../../../engine/jobs';
import { getMedia, type GenerateRequest, type Media, type Plan, type PlanError, planRequest, type WindowModel } from '../../../io/api';
import type { PromptEntry } from '../../../io/api-characters';
import { CostView } from '../../create/cost-view';
import { PLAN_DELAY_MS, PROVIDER_NAME } from '../../create/defs';
import { delayedIndicator, el, q, setAttr, setClass, setHidden, setText, setTitle } from '../../dom';
import { optionLabel } from '../../../engine/labels';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLightbox } from '../../lightbox/lightbox';
import { saveMedia } from '../../save-media';
import { toast } from '../../toasts';
import { OptionsBar } from '../../prompt/options-bar';
import { PromptBox, type HintKind, type Mention } from '../../prompt/prompt-box';
import { ReferenceDeck } from '../../prompt/reference-deck';
import type { SceneContext } from '../context';
import { CameraPick } from './camera-pick';
import { Dock } from './dock';
import { importFrame } from './frame';
import { chooseModel, deckLimits, fitAspect, frameCounts, frameModels, frameSlot } from './frame-models';
import { SceneHistory } from './history';
import type { Memory, Snapshot } from './memory';
import { ModelPick } from './model-pick';
import { baseRequest, needKey, submitFrame } from './run';
import { readSaved, writeSaved } from './saved';
import '../../../styles/scene-generate.css';

const shapeOf = (m: WindowModel): string => JSON.stringify([m.id, m.provider, m.prompt, m.inputs, m.routes, m.options]);

const sum = (value: Record<string, string | string[]>): number => Object.values(value).reduce((n, v) => n + (Array.isArray(v) ? v.length : v ? 1 : 0), 0);

let serial = 0;

const SHELL = (id: string): string =>
  `<section class="fc-gen" id="${id}" role="region" aria-label="${t('Generate from scene')}" data-en-aria="Generate from scene" hidden>` +
  `<header class="fc-gen-head"><span class="fc-gen-mark">${icon('image', 16)}</span><h3 class="fc-gen-title" data-en="Generate from scene">${t('Generate from scene')}</h3>` +
  `<button class="cv-icon-btn fc-gen-close" type="button" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 16)}</button></header>` +
  `<div class="fc-gen-body"><div class="fc-gen-modes" role="tablist" aria-label="${t('Generate mode')}" data-en-aria="Generate mode">` +
  `<button class="fc-gen-mode" type="button" role="tab" data-mode="manual" aria-selected="true"><span data-en="Manual">${t('Manual')}</span></button>` +
  `<button class="fc-gen-mode" type="button" role="tab" data-mode="prompted" aria-selected="false" tabindex="-1"><span data-en="Prompted">${t('Prompted')}</span></button></div>` +
  `<p class="fc-gen-lead" data-en="The active camera's frame is sent with your prompt.">${t("The active camera's frame is sent with your prompt.")}</p>` +
  `<div class="fc-gen-frame"><span class="fc-gen-cam-slot"></span>` +
  `<button class="fc-pill fc-gen-icon fc-gen-grid" type="button" aria-pressed="false">${icon('gridFloor', 16)}</button>` +
  `<span class="fc-gen-gap"></span>` +
  `<button class="fc-pill fc-gen-icon fc-gen-dl" type="button" data-en-title="Download frame" title="${t('Download frame')}" aria-label="${t('Download frame')}">${icon('download', 16)}</button>` +
  `<button class="fc-pill fc-gen-icon fc-gen-save" type="button" data-en-title="Save frame to library" title="${t('Save frame to library')}" aria-label="${t('Save frame to library')}">${icon('library', 16)}</button></div>` +
  `<div class="fc-gen-box"></div>` +
  `<div class="fc-gen-foot"><span class="fc-gen-quick"></span><button class="cv-btn fc-gen-again" type="button" aria-disabled="true">${icon('refresh', 14)}<span data-en="Update">${t('Update')}</span></button>` +
  `<span class="fc-gen-foot-note" data-en="Uses the last prompt and settings on a new frame.">${t('Uses the last prompt and settings on a new frame.')}</span></div></div></section>`;

export class GeneratePanel {
  readonly el: HTMLElement;

  private readonly box: PromptBox;
  private readonly picker: ModelPick;
  private readonly bar: OptionsBar;
  private readonly deck: ReferenceDeck;
  private readonly cam: CameraPick;
  private readonly dock: Dock;
  private readonly cost = new CostView();
  private readonly note = el('<p class="fc-cr-note fc-gen-deck-note" hidden></p>');
  private readonly gridBtn: HTMLButtonElement;
  private readonly dlBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly againBtn: HTMLButtonElement;
  private readonly modes: HTMLElement;
  private readonly timelineBtn: HTMLButtonElement;
  private readonly footNote: HTMLElement;

  private mode: 'manual' | 'prompted' = 'manual';
  private model: WindowModel | null = null;
  private shape = '';
  private options: Record<string, unknown> = {};
  private aspectTouched = false;
  private countTouched = false;
  private blankOk = false;
  private plan: Plan | null = null;
  private planError = '';
  private planSeq = 0;
  private planTimer = 0;
  private planCtl: AbortController | null = null;
  private busy = false;
  private framing = false;
  private local = false;
  private isOpen = false;

  constructor(private readonly ctx: SceneContext, private readonly memory: Memory) {
    const saved = readSaved();
    this.el = el(SHELL(`fc-gen-${++serial}`));
    this.gridBtn = q<HTMLButtonElement>(this.el, '.fc-gen-grid');
    this.dlBtn = q<HTMLButtonElement>(this.el, '.fc-gen-dl');
    this.saveBtn = q<HTMLButtonElement>(this.el, '.fc-gen-save');
    this.againBtn = q<HTMLButtonElement>(this.el, '.fc-gen-again');
    this.modes = q(this.el, '.fc-gen-modes');
    this.footNote = q(this.el, '.fc-gen-foot-note');
    this.timelineBtn = el<HTMLButtonElement>(`<button class="fc-pill fc-gen-icon fc-gen-tl" type="button">${icon('timer', 16)}</button>`);
    this.mode = saved.mode;

    this.deck = new ReferenceDeck({ mode: 'images', onChange: () => this.onDeck() });
    this.box = new PromptBox({
      page: 'scene',
      placeholder: t('Describe how the scene should look'),
      onSubmit: () => void this.run('generate'),
      onClear: () => this.onClear(),
      onFiles: (files) => void this.deck.addFiles(files),
      accepts: (kinds) => this.deck.accepts(kinds),
      onCostClick: (anchor) => this.cost.toggle(anchor, this.model, this.plan),
      onPreviewMention: (m) => void this.previewMention(m),
    });
    this.picker = new ModelPick({ modelId: saved.modelId, onChange: (m) => this.onModel(m) });
    this.bar = new OptionsBar({ onChange: (values) => this.onOptions(values) });
    this.cam = new CameraPick(ctx);
    this.options = { ...saved.options };
    this.countTouched = 'count' in saved.options;

    q(this.el, '.fc-gen-cam-slot').replaceWith(this.cam.el);
    this.box.toolbar.append(this.picker.el, new SceneHistory({ onPick: (entry) => this.fromHistory(entry) }).el, this.bar.el);
    q(this.el, '.fc-gen-quick').append(this.timelineBtn, new SceneHistory({ onPick: (entry) => this.fromHistory(entry) }).el);
    this.box.deckSlot.append(this.deck.el, this.note);
    q(this.el, '.fc-gen-box').append(this.box.el);
    this.dock = new Dock(ctx, this.el);

    this.wire();
    this.box.setText(ctx.store.doc.prompt);
    this.sync();
    this.paintGrid();
    this.paintMode();
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(on: boolean): void {
    if (on === this.isOpen) return;
    this.isOpen = on;
    if (on) {
      this.dock.enable();
      setHidden(this.el, false);
      this.schedulePlan(true);
    } else {
      setHidden(this.el, true);
      this.dock.disable();
    }
  }

  focus(): void {
    this.box.focus();
  }

  private wire(): void {
    const { store, editor } = this.ctx;
    q(this.el, '.fc-gen-close').addEventListener('click', () => this.el.dispatchEvent(new CustomEvent('fc-gen-close')));
    this.gridBtn.addEventListener('click', () => editor.toggleGrid());
    this.dlBtn.addEventListener('click', () => void this.frame('download'));
    this.saveBtn.addEventListener('click', () => void this.frame('save'));
    this.againBtn.addEventListener('click', () => {
      if (this.againBtn.getAttribute('aria-disabled') !== 'true') void this.run(this.mode === 'prompted' ? 'generate' : 'again');
    });
    this.timelineBtn.addEventListener('click', () => {
      editor.setTimelineOpen(true);
    });
    this.modes.addEventListener('click', (e) => {
      const tab = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-mode]') : null;
      if (tab) this.setMode(tab.dataset.mode === 'prompted' ? 'prompted' : 'manual');
    });
    this.modes.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const next = e.key === 'ArrowLeft' || e.key === 'Home' ? 'manual' : 'prompted';
      this.setMode(next);
      q<HTMLButtonElement>(this.modes, `[data-mode="${next}"]`).focus();
    });
    editor.on('panels', () => this.paintTimeline());
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      this.el.dispatchEvent(new CustomEvent('fc-gen-close'));
    });
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart'] as const) {
      this.el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    this.box.on('input', (text) => {
      this.local = true;
      store.setPrompt(text);
      this.local = false;
      this.paintState();
      this.paintAgain();
      this.schedulePlan();
    });
    editor.on('grid', () => this.paintGrid());
    store.on('env', (keys) => {
      if (keys.includes('aspect')) this.refitAspect();
      if (keys.includes('prompt') && !this.local) this.pullPrompt();
    });
    store.on('reset', () => {
      this.pullPrompt();
      this.deck.clear();
      this.afterDeck();
      this.refitAspect();
      this.paintAgain();
    });
    this.memory.events.on('change', () => this.paintAgain());
    models.on('change', () => this.sync());
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Generate from scene'));
      setAttr(this.modes, 'aria-label', t('Generate mode'));
      this.paintGrid();
      this.paintNote();
      this.paintMode();
    });
  }

  private setMode(next: 'manual' | 'prompted'): void {
    if (next === this.mode) return;
    this.mode = next;
    writeSaved({ mode: next });
    this.paintMode();
  }

  private paintMode(): void {
    const prompted = this.mode === 'prompted';
    if (this.el.dataset.mode !== this.mode) this.el.dataset.mode = this.mode;
    for (const tab of Array.from(this.modes.querySelectorAll<HTMLButtonElement>('[data-mode]'))) {
      const on = tab.dataset.mode === this.mode;
      setAttr(tab, 'aria-selected', String(on));
      setAttr(tab, 'tabindex', on ? '0' : '-1');
      setClass(tab, 'is-on', on);
    }
    const english = prompted ? 'Sends this prompt with a new frame of the scene.' : 'Uses the last prompt and settings on a new frame.';
    this.footNote.dataset.en = english;
    setText(this.footNote, t(english));
    this.paintTimeline();
    this.paintAgain();
  }

  private paintTimeline(): void {
    setHidden(this.timelineBtn, this.ctx.editor.timelineOpen);
    setTitle(this.timelineBtn, t('Open the timeline'));
    setAttr(this.timelineBtn, 'aria-label', t('Open the timeline'));
  }

  private pullPrompt(): void {
    const next = this.ctx.store.doc.prompt;
    if (next !== this.box.text) this.box.setText(next);
    this.paintState();
    this.schedulePlan();
  }

  private paintGrid(): void {
    const on = this.ctx.editor.grid;
    setAttr(this.gridBtn, 'aria-pressed', String(on));
    setClass(this.gridBtn, 'is-on', on);
    const label = on ? t('Grid: on') : t('Grid: off');
    setTitle(this.gridBtn, label);
    setAttr(this.gridBtn, 'aria-label', label);
  }

  private paintAgain(): void {
    const prompted = this.mode === 'prompted';
    const written = this.box.text.trim() !== '' || this.blankOk;
    const ready = !this.busy && (prompted ? written : !!this.memory.entry.last);
    setAttr(this.againBtn, 'aria-disabled', ready ? 'false' : 'true');
    setClass(this.againBtn, 'is-disabled', !ready);
    const why = prompted ? t('Write a prompt first') : t('Nothing to run again yet');
    const what = prompted ? t('Send this prompt with a new frame of the scene') : t('Run the last request again on a new frame of the scene');
    setTitle(this.againBtn, ready ? what : why);
    setClass(this.dlBtn, 'is-disabled', this.framing);
    setClass(this.saveBtn, 'is-disabled', this.framing);
    setAttr(this.dlBtn, 'aria-disabled', this.framing ? 'true' : 'false');
    setAttr(this.saveBtn, 'aria-disabled', this.framing ? 'true' : 'false');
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
    this.schedulePlan();
  }

  private onModel(model: WindowModel): void {
    writeSaved({ modelId: model.id });
    this.configure(model);
  }

  private configure(model: WindowModel | null): void {
    this.model = model;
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
      const fit = fitAspect(model, this.ctx.store.doc.aspect);
      if (fit) base.aspectRatio = fit;
    }
    return base;
  }

  private refitAspect(): void {
    this.aspectTouched = false;
    if (this.model) this.takeOptions(this.baseOptions(this.model));
  }

  private takeOptions(values: Record<string, unknown>): void {
    const model = this.model;
    if (!model) return;
    this.bar.setModel(model, values);
    this.options = this.bar.values();
    writeSaved({ modelId: model.id, options: this.options });
    this.afterDeck();
    this.schedulePlan();
  }

  private onOptions(values: Record<string, unknown>): void {
    if (values.aspectRatio !== this.options.aspectRatio) this.aspectTouched = true;
    if (values.count !== this.options.count) this.countTouched = true;
    this.options = values;
    writeSaved({ options: values });
    this.paintState();
    this.schedulePlan();
  }

  private onDeck(): void {
    this.afterDeck();
    this.schedulePlan();
  }

  private onClear(): void {
    this.deck.clear();
    this.afterDeck();
    this.schedulePlan();
  }

  private afterDeck(): void {
    const value = this.deck.value();
    this.box.setMentions(this.deck.mentions());
    this.box.setReferenceCount(sum(value));
    this.blankOk = this.model ? models.promptNeed(this.model, frameCounts(this.model, value)) !== 'required' : false;
    this.box.setBlankOk(this.blankOk);
    this.paintState();
    this.paintAgain();
  }

  private paintNote(): void {
    const m = this.model;
    const slot = m ? frameSlot(m) : null;
    const only = !!m && slot === 'referenceImages' && Object.keys(deckLimits(m)).every((k) => k !== 'referenceImages');
    const text = only ? t('This model takes one picture, the scene frame, so references are off.') : '';
    setText(this.note, text);
    setHidden(this.note, !text);
  }

  private snapshot(model: WindowModel): Snapshot {
    return { modelId: model.id, prompt: this.box.text, options: this.bar.values(), refs: this.deck.value() };
  }

  private request(): GenerateRequest | null {
    return this.model ? baseRequest(this.model, this.snapshot(this.model)) : null;
  }

  private schedulePlan(now = false): void {
    window.clearTimeout(this.planTimer);
    this.planSeq++;
    if (!this.model || !this.isOpen) return;
    this.planTimer = window.setTimeout(() => void this.runPlan(), now ? 0 : PLAN_DELAY_MS);
  }

  private async runPlan(): Promise<void> {
    const req = this.request();
    if (!req || !this.model) return;
    this.planCtl?.abort();
    const ctl = new AbortController();
    this.planCtl = ctl;
    const seq = ++this.planSeq;
    try {
      const plan = await planRequest(req, { signal: ctl.signal });
      if (seq !== this.planSeq) return;
      this.plan = plan;
      this.planError = '';
    } catch (err) {
      if (seq !== this.planSeq || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.plan = null;
      this.planError = err instanceof Error && err.message ? err.message : t('The cost could not be estimated.');
    }
    this.box.setCost(this.plan ? this.plan.cost : null);
    this.cost.update(this.model, this.plan);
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
        !(e.field === 'prompt' && e.code === 'required' && blank && !this.blankOk),
    );
  }

  private paintState(): void {
    const model = this.model;
    if (!model) {
      const failed = models.failed;
      const none = models.ready && frameModels().length === 0;
      const why = failed ? t('The model list could not be loaded.') : none ? t('No image model takes a picture to work from.') : t('The models are still loading.');
      this.box.setCanSubmit(false, why);
      this.box.setHint(failed || none ? why : null, 'warning');
      return;
    }
    const missing = this.bar.missing();
    const errors = this.blocking(this.plan ? this.plan.errors : []);
    let text: string | null = null;
    let kind: HintKind = 'info';
    let gate: string | null = null;
    if (this.deck.uploading) {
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
    } else if (this.plan && this.plan.warnings.length) {
      text = this.plan.warnings.join(' ');
    } else if (this.planError) {
      text = this.planError;
      kind = 'error';
    }
    this.box.setHint(text, kind);
    this.box.setCanSubmit(gate === null, gate ?? undefined);
  }

  private setBusy(on: boolean): void {
    this.busy = on;
    this.box.setBusy(on);
    this.paintAgain();
  }

  private async run(kind: 'generate' | 'again'): Promise<void> {
    if (this.busy) return;
    let model = this.model;
    let snap: Snapshot;
    if (kind === 'again') {
      const last = this.memory.entry.last;
      if (!last) return;
      const wanted = models.get(last.modelId);
      if (!wanted || frameSlot(wanted) === null) {
        toast(t('The model used last time is no longer offered.'), 'info', { key: 'scene-gen-gone' });
        return;
      }
      model = wanted;
      snap = { ...last, options: models.reconcile(wanted, last.options) };
    } else {
      if (!model) {
        toast(t('The models are still loading.'), 'info', { key: 'scene-gen-models' });
        return;
      }
      if (!models.configured(model.provider)) {
        needKey(model);
        return;
      }
      const missing = this.bar.missing();
      if (missing.length) {
        this.bar.reveal();
        toast(t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', ')), 'warning', { key: 'scene-gen-missing' });
        return;
      }
      if (this.deck.uploading) {
        toast(t('Wait for the references to finish uploading.'), 'info', { key: 'scene-gen-uploading' });
        return;
      }
      snap = this.snapshot(model);
    }
    const off = kind === 'again' ? delayedIndicator(() => setClass(this.againBtn, 'is-pending', true), () => setClass(this.againBtn, 'is-pending', false)) : () => undefined;
    this.setBusy(true);
    try {
      const out = await submitFrame(this.ctx, model, snap);
      if (!out) return;
      this.memory.begin(out.jobs, snap);
      window.setTimeout(() => {
        if (out.jobs.some((j) => !jobStore.get(j.id))) void jobStore.resync();
      }, 400);
    } finally {
      off();
      this.setBusy(false);
    }
  }

  private async frame(kind: 'download' | 'save'): Promise<void> {
    if (this.framing) return;
    this.framing = true;
    this.paintAgain();
    try {
      const media = await importFrame(this.ctx, kind === 'download');
      if (kind === 'download') {
        await saveMedia([media.id]);
      } else {
        toast(t('Frame saved to your library.'), 'success', {
          key: 'scene-frame-saved',
          actions: [{ label: t('Open'), run: () => openLightbox([media], 0, { actions: ['download', 'delete'], onAction: () => undefined }) }],
        });
      }
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The scene frame could not be captured.'), 'error', { key: 'scene-gen-frame' });
    } finally {
      this.framing = false;
      this.paintAgain();
    }
  }

  private fromHistory(entry: PromptEntry): void {
    const wanted = entry.model ? models.get(entry.model) : undefined;
    const usable = !!wanted && frameSlot(wanted) !== null;
    this.options = { ...entry.options };
    this.aspectTouched = 'aspectRatio' in entry.options;
    this.countTouched = 'count' in entry.options;
    this.local = true;
    this.ctx.store.setPrompt(entry.prompt);
    this.local = false;
    this.box.setText(entry.prompt);
    if (usable && wanted) {
      this.picker.set(wanted.id);
      writeSaved({ modelId: wanted.id });
      this.configure(wanted);
    } else {
      if (entry.model) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'scene-gen-model-gone' });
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
      toast(t('That file could not be opened.'), 'error', { key: 'scene-gen-preview' });
    }
  }
}
