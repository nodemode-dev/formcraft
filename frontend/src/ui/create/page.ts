import { hooks } from '../../app';
import { makeVideo, recreate } from '../../engine/handoff';
import { jobs } from '../../engine/jobs';
import { optionLabel } from '../../engine/labels';
import { models } from '../../engine/models';
import { promptStore, type CreatePageId, type InputMode, type MediaValue, type StateKey } from '../../engine/prompt-store';
import { studios } from '../../engine/studios';
import { ApiError, generate, getJob, getMedia, planRequest, type GenerateRequest, type Job, type Media, type Plan, type PlanError, type WindowModel } from '../../io/api';
import { confirmAndDelete } from '../delete-media';
import { confirmAction } from '../dialogs';
import { el, escapeHtml, q, setClass, setStyleVar } from '../dom';
import { icon } from '../icons';
import { onLanguage, t } from '../i18n';
import { openLightbox } from '../lightbox/lightbox';
import { loadPrefs, onPrefs } from '../prefs';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { Feed, type FeedAction, type FeedItem } from '../feed/feed';
import { ModelPicker } from '../prompt/model-picker';
import { OptionsBar } from '../prompt/options-bar';
import { PromptBox, type HintKind, type Mention } from '../prompt/prompt-box';
import { ReferenceDeck, type DeckMode } from '../prompt/reference-deck';
import { CostView } from './cost-view';
import { COSTLY_USD, DEFS, PLAN_DELAY_MS, PROVIDER_NAME, type PageDef } from './defs';
import { DockTools } from './dock-tools';
import { ModeSwitch } from './mode-switch';
import { PageSwitcher } from './page-switcher';

const ALL_KEYS: ReadonlySet<StateKey> = new Set<StateKey>(['text', 'modelId', 'options', 'media', 'mode']);
const BOX_GAP = 16;
const FEED_AIR = 24;
const REPLAY_MS = 400;
const SETTLE_MS = 1500;
const MENTION_KEYS: Record<string, readonly string[]> = {
  Image: ['referenceImages', 'sourceImage'],
  Video: ['referenceVideos'],
  Audio: ['referenceAudios', 'sourceAudio'],
};

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const shapeOf = (m: WindowModel): string => JSON.stringify([m.id, m.provider, m.prompt, m.inputs, m.routes, m.options]);

function counts(media: MediaValue): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(media)) out[k] = Array.isArray(v) ? v.length : v ? 1 : 0;
  return out;
}

function shell(def: PageDef): string {
  const title = escapeHtml(def.title);
  const sub = escapeHtml(def.subtitle);
  return (
    `<div class="fc-cr is-settling" data-page="${def.id}">` +
    `<div class="fc-cr-head"><span class="fc-cr-mark">${icon(def.icon, 22)}</span>` +
    `<h2 class="fc-cr-title" data-en="${title}">${escapeHtml(t(def.title))}</h2>` +
    `<p class="fc-cr-sub" data-en="${sub}">${escapeHtml(t(def.subtitle))}</p></div>` +
    `<div class="fc-cr-feed"></div>` +
    `<div class="fc-cr-fade" aria-hidden="true"></div>` +
    `<div class="fc-cr-box"></div>` +
    `</div>`
  );
}

export class CreatePage {
  readonly root: HTMLElement;

  private readonly page: CreatePageId;
  private readonly def: PageDef;
  private readonly feed: Feed;
  private readonly box: PromptBox;
  private readonly picker: ModelPicker;
  private readonly bar: OptionsBar;
  private readonly deck: ReferenceDeck;
  private readonly seg: ModeSwitch | null;
  private readonly dock: HTMLElement;
  private readonly cost = new CostView();

  private model: WindowModel | null = null;
  private shape = '';
  private mode: InputMode = 'keyframe';
  private options: Record<string, unknown> = {};
  private countTouched = false;
  private blankOk = false;
  private plan: Plan | null = null;
  private planSig = '';
  private planError = '';
  private planSeq = 0;
  private planTimer = 0;
  private planCtl: AbortController | null = null;
  private stale = true;
  private applying = false;
  private focusPending = false;
  private deferred = new Set<StateKey>();
  private pending: { sig: string; id: string } | null = null;

  constructor(page: CreatePageId) {
    this.page = page;
    this.def = DEFS[page];
    this.mode = promptStore.get(page).mode;
    this.root = el(shell(this.def));

    this.feed = new Feed({ page, jobKind: this.def.jobKind, mediaKind: this.def.mediaKind, onAction: (a, i) => this.onFeedAction(a, i) });
    q(this.root, '.fc-cr-feed').append(this.feed.el);

    this.deck = new ReferenceDeck({ mode: this.deckMode(), onChange: () => this.onDeck() });
    this.box = new PromptBox({
      page,
      placeholder: this.def.placeholder,
      onSubmit: () => void this.submit(),
      onClear: () => this.onClear(),
      onFiles: (files) => void this.deck.addFiles(files),
      accepts: (kinds) => this.deck.accepts(kinds),
      onCostClick: (anchor) => this.cost.toggle(anchor, this.model, this.plan),
      onPreviewMention: (m) => void this.previewMention(m),
    });
    this.picker = new ModelPicker({ page, onChange: () => undefined });
    this.bar = new OptionsBar({ onChange: (values) => this.onOptions(values) });
    this.seg = page === 'video' ? new ModeSwitch((mode) => this.pickMode(mode)) : null;

    this.box.toolbar.append(this.picker.el);
    if (this.seg) this.box.toolbar.append(this.seg.el);
    this.box.toolbar.append(this.bar.el);
    this.box.deckSlot.append(this.deck.el);
    this.dock = q(this.root, '.fc-cr-box');
    const row = el('<div class="fc-cr-row"></div>');
    row.append(new PageSwitcher().el, new DockTools(page).el);
    this.dock.append(this.box.el, row);

    this.wire();
    this.applyStore(ALL_KEYS, false);
  }

  attach(): void {
    this.clearance();
    if (this.active()) this.onShow();
    window.setTimeout(() => this.settle(), SETTLE_MS);
    if (models.ready || models.failed) this.settle();
  }

  private settle(): void {
    if (!this.root.classList.contains('is-settling')) return;
    this.clearance();
    setClass(this.root, 'is-settling', false);
  }

  focus(): void {
    this.box.focus();
  }

  private wire(): void {
    this.feed.on('content', (has) => setClass(this.root, 'has-content', has));
    this.box.on('input', (text) => {
      promptStore.patch(this.page, { text }, 'ui');
      this.paintState();
      this.schedulePlan();
    });
    models.on('change', () => this.sync());
    models.on('selected', (page) => {
      if (page === this.page) this.sync();
    });
    promptStore.on('change', (page, keys, source) => {
      if (page === this.page && source !== 'ui') this.applyStore(keys);
    });
    promptStore.on('replan', () => this.schedulePlan());
    studios.on('active', (id) => {
      if (id === this.page) this.onShow();
    });
    onPrefs((p) => {
      if (this.page !== 'image' || this.countTouched || !this.model) return;
      const count = this.model.options.find((o) => o.key === 'count');
      if (!count) return;
      this.takeOptions({ ...this.options, count: p.defaultImageCount });
    });
    onLanguage(() => this.paintState());
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.clearance()).observe(this.dock);
  }

  private active(): boolean {
    return studios.active === this.page;
  }

  private onShow(): void {
    this.clearance();
    if (this.stale) this.schedulePlan(true);
    if (this.focusPending) {
      this.focusPending = false;
      this.box.focus();
    }
  }

  private clearance(): void {
    const h = this.dock.offsetHeight;
    if (!h) return;
    const clear = h + BOX_GAP;
    setStyleVar(this.root, '--fc-cr-clear', `${clear}px`);
    this.feed.setClearance(clear + FEED_AIR);
  }

  private deckMode(): DeckMode {
    if (this.page === 'image') return 'images';
    if (this.page === 'audio') return 'audio';
    return this.mode === 'reference' ? 'omni' : 'keyframes';
  }

  private sync(): void {
    if (this.applying) return;
    const next = models.selected(this.page);
    if (this.deferred.size && next) {
      const keys = this.deferred;
      this.deferred = new Set();
      this.applyStore(keys);
      return;
    }
    if (!next) {
      if (this.model) this.configure(null);
      else this.paintState();
      if (models.failed) this.settle();
      return;
    }
    if (!this.model || next.id !== this.model.id || shapeOf(next) !== this.shape) this.configure(next);
    else this.model = next;
    this.paintState();
    this.schedulePlan();
    this.settle();
  }

  private applyStore(keys: ReadonlySet<StateKey>, focus = true): void {
    const s = promptStore.get(this.page);
    this.applying = true;
    try {
      if (keys.has('options')) {
        this.options = { ...s.options };
        if (Object.keys(s.options).length) this.countTouched = true;
      }
      if (keys.has('mode')) this.mode = s.mode;
      if (keys.has('modelId') && s.modelId && models.ready) {
        const wanted = models.get(s.modelId);
        if (wanted && wanted.pages.includes(this.page)) models.select(this.page, wanted.id);
      }
      const model = models.selected(this.page);
      if (!model && !models.ready) {
        for (const k of keys) if (k !== 'text') this.deferred.add(k);
        if (keys.has('modelId') && !s.modelId) this.deferred.delete('modelId');
        this.configure(null);
      } else {
        if (keys.has('modelId') || keys.has('options') || keys.has('mode') || !this.model) this.configure(model);
        if (keys.has('media')) this.deck.setValue(s.media);
      }
      if (keys.has('text')) this.box.setText(s.text);
    } finally {
      this.applying = false;
    }
    this.afterDeck();
    this.schedulePlan(true);
    if (focus && keys.has('text')) {
      if (this.active()) this.box.focus();
      else this.focusPending = true;
    }
  }

  private configure(model: WindowModel | null): void {
    this.model = model;
    if (!model) {
      this.shape = '';
      this.paintState();
      return;
    }
    this.shape = shapeOf(model);
    if (this.seg) {
      const modes = models.inputModes(model);
      const both = modes.keyframe && modes.reference;
      if (!both) this.mode = modes.reference && !modes.keyframe ? 'reference' : 'keyframe';
      this.seg.set(this.mode, both);
    }
    this.deck.setProvider(PROVIDER_NAME[model.provider]);
    this.deck.setMode(this.deckMode());
    this.deck.setLimits(model.inputs);
    this.box.setLimit(model.prompt.maxChars ?? null);
    this.takeOptions(this.baseOptions(model));
  }

  private baseOptions(model: WindowModel): Record<string, unknown> {
    const base = { ...this.options };
    if (this.page === 'image' && !this.countTouched && model.options.some((o) => o.key === 'count')) base.count = loadPrefs().defaultImageCount;
    return base;
  }

  private takeOptions(values: Record<string, unknown>): void {
    const model = this.model;
    if (!model) return;
    this.bar.setModel(model, values);
    this.options = this.bar.values();
    promptStore.patch(this.page, { modelId: model.id, options: this.options, mode: this.mode }, 'ui');
    this.afterDeck();
    this.schedulePlan();
  }

  private pickMode(mode: InputMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.seg?.set(mode, true);
    this.deck.setMode(this.deckMode());
    promptStore.patch(this.page, { mode }, 'ui');
    this.afterDeck();
    this.schedulePlan();
  }

  private onOptions(values: Record<string, unknown>): void {
    if (values.count !== this.options.count) this.countTouched = true;
    this.options = values;
    promptStore.patch(this.page, { options: values }, 'ui');
    this.paintState();
    this.schedulePlan();
  }

  private onDeck(): void {
    this.afterDeck();
    this.schedulePlan();
  }

  private onClear(): void {
    this.deck.clear();
    promptStore.patch(this.page, { text: '', media: {} }, 'ui');
    this.afterDeck();
    this.schedulePlan();
  }

  private afterDeck(): void {
    const value = this.deck.value();
    const total = Object.values(counts(value)).reduce((a, n) => a + n, 0);
    this.box.setMentions(this.deck.mentions());
    this.box.setReferenceCount(total);
    this.blankOk = this.model ? models.promptNeed(this.model, counts(value)) !== 'required' : false;
    this.box.setBlankOk(this.blankOk);
    promptStore.patch(this.page, { media: value }, 'ui');
    this.paintState();
  }

  private request(): GenerateRequest {
    return {
      model: this.model?.id ?? '',
      page: this.page,
      prompt: this.box.text,
      options: this.bar.values(),
      media: this.deck.value(),
      strategy: null,
      subscriberId: `page:${this.page}`,
    };
  }

  private schedulePlan(now = false): void {
    window.clearTimeout(this.planTimer);
    this.planSeq++;
    this.stale = true;
    if (!this.model || !this.active()) return;
    this.planTimer = window.setTimeout(() => void this.runPlan(), now ? 0 : PLAN_DELAY_MS);
  }

  private async runPlan(): Promise<void> {
    if (!this.model) return;
    const req = this.request();
    const sig = JSON.stringify(req);
    this.planCtl?.abort();
    const ctl = new AbortController();
    this.planCtl = ctl;
    const seq = ++this.planSeq;
    this.stale = false;
    try {
      const plan = await planRequest(req, { signal: ctl.signal });
      if (seq !== this.planSeq) return;
      this.plan = plan;
      this.planSig = sig;
      this.planError = '';
    } catch (err) {
      if (seq !== this.planSeq || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.plan = null;
      this.planSig = '';
      this.planError = err instanceof ApiError ? err.message : t('The cost could not be estimated.');
    }
    this.box.setCost(this.plan ? this.plan.cost : null);
    this.cost.update(this.model, this.plan);
    this.paintState();
  }

  private blocking(errors: PlanError[]): PlanError[] {
    const missing = this.model ? this.bar.missing() : [];
    const blank = this.box.text.trim() === '';
    return errors.filter((e) => !(e.field !== null && missing.includes(e.field)) && !(e.field === 'prompt' && e.code === 'required' && blank && !this.blankOk));
  }

  private paintState(): void {
    const model = this.model;
    if (!model) {
      const failed = models.failed;
      this.box.setCanSubmit(false, failed ? t('The model list could not be loaded.') : t('The models are still loading.'));
      this.box.setHint(failed ? t('The model list could not be loaded. Use the model picker to try again.') : null, 'warning');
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

  private needKey(model: WindowModel, message?: string): void {
    const name = PROVIDER_NAME[model.provider];
    toast(message ?? t('Add your {provider} key to generate with {model}.').replace('{provider}', name).replace('{model}', model.label), 'warning', {
      key: 'create-key',
      actions: [{ label: t('Open Preferences'), run: () => hooks.openPreferences?.('connections') }],
    });
  }

  private requestId(sig: string): string {
    if (this.pending && this.pending.sig === sig) return this.pending.id;
    this.pending = { sig, id: uuid() };
    return this.pending.id;
  }

  private async submit(): Promise<void> {
    const model = this.model;
    if (!model) {
      toast(t('The models are still loading.'), 'info', { key: 'create-models' });
      return;
    }
    if (!models.configured(model.provider)) {
      this.needKey(model);
      return;
    }
    const missing = this.bar.missing();
    if (missing.length) {
      this.bar.reveal();
      toast(t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', ')), 'warning', { key: 'create-missing' });
      return;
    }
    if (this.deck.uploading) {
      toast(t('Wait for the references to finish uploading.'), 'info', { key: 'create-uploading' });
      return;
    }
    this.box.setBusy(true);
    const req = this.request();
    const sig = JSON.stringify(req);
    try {
      const plan = this.plan && this.planSig === sig ? this.plan : await planRequest(req);
      const errors = this.blocking(plan.errors);
      if (errors.length) {
        toast(errors[0].message, 'error', { key: 'create-plan' });
        return;
      }
      const usd = plan.cost.usd;
      if (loadPrefs().confirmCostly && usd !== null && usd >= COSTLY_USD) {
        this.box.setBusy(false);
        const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);
        const ok = await confirmAction(
          'Confirm a costly run',
          `${t('This run is estimated at about {amount}.').replace('{amount}', amount)} ${plan.cost.basis}. ${t('The final charge is set by the provider. You can turn this check off in Preferences, Generation.')}`,
          'Generate',
        );
        if (!ok) return;
        this.box.setBusy(true);
      }
      const res = await generate({ ...req, clientRequestId: this.requestId(sig) });
      this.pending = null;
      this.afterGenerate(res.jobs, res.warnings, plan);
    } catch (err) {
      this.failed(err, model);
    } finally {
      this.box.setBusy(false);
    }
  }

  private afterGenerate(created: Job[], warnings: string[], plan: Plan): void {
    this.feed.scrollToTop();
    window.setTimeout(() => {
      if (created.some((j) => !jobs.get(j.id))) void jobs.resync();
    }, REPLAY_MS);
    const extra = warnings.filter((w) => !plan.warnings.includes(w));
    if (extra.length) toast(extra.join(' '), 'info', { key: 'create-warn' });
  }

  private failed(err: unknown, model: WindowModel): void {
    const api = err instanceof ApiError ? err : null;
    if (api?.code === 'provider_not_configured') {
      this.pending = null;
      this.needKey(model, api.message);
      void models.refresh();
      return;
    }
    if (api && api.status > 0 && api.status < 500) this.pending = null;
    const message = api?.message || (err instanceof Error && err.message) || t('The request could not be sent.');
    toast(message, 'error', { key: 'create-generate' });
    this.schedulePlan(true);
  }

  private onFeedAction(action: FeedAction, item: FeedItem): void {
    if (action === 'open' && item.media) this.open(item.media);
    else if (action === 'recreate') void this.recreate(item.job, item.media);
    else if (action === 'make-video' && item.media && item.media.kind === 'image') makeVideo(item.media.id);
  }

  private async recreate(job?: Job, media?: Media): Promise<void> {
    let source: Job | null | undefined = job;
    if (!source && media?.jobId) source = jobs.get(media.jobId) ?? (await getJob(media.jobId).catch(() => null));
    const request = source && typeof source.payload.request === 'object' && source.payload.request ? (source.payload.request as Partial<GenerateRequest>) : null;
    if (request && typeof request.prompt === 'string') {
      const done = recreate(request, this.page);
      if (!done.modelFound) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'create-model-gone' });
      return;
    }
    if (media?.prompt) {
      recreate({ page: this.page, prompt: media.prompt }, this.page);
      return;
    }
    toast(t('This item has no saved prompt to recreate it from.'), 'error', { key: 'create-no-prompt' });
  }

  private async previewMention(m: Mention): Promise<void> {
    const hit = /^(Image|Video|Audio)(\d+)$/.exec(m.label);
    if (!hit) return;
    if (this.deck.uploading) {
      toast(t('Wait for the references to finish uploading.'), 'info', { key: 'create-uploading' });
      return;
    }
    const value = this.deck.value();
    const key = MENTION_KEYS[hit[1]].find((k) => value[k] !== undefined);
    const raw = key ? value[key] : undefined;
    const ids = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const at = Number(hit[2]) - 1;
    if (!ids[at]) {
      toast(t('That file could not be opened.'), 'error', { key: 'create-preview' });
      return;
    }
    try {
      const list = await Promise.all(ids.map((id) => getMedia(id)));
      openLightbox(list, at, { actions: [], onAction: () => undefined });
    } catch {
      toast(t('That file could not be opened.'), 'error', { key: 'create-preview' });
    }
  }

  private open(media: Media): void {
    const list = this.feed.finished();
    const at = list.findIndex((m) => m.id === media.id);
    const items = at >= 0 ? list : [media, ...list];
    openLightbox(items, Math.max(0, at), {
      actions: ['recreate', 'make-video', 'download', 'delete'],
      onAction: (action, m) => {
        if (action === 'recreate') void this.recreate(undefined, m);
        else if (action === 'make-video') makeVideo(m.id);
        else if (action === 'download') void saveMedia([m.id]);
        else if (action === 'delete') void confirmAndDelete([m.id]);
      },
    });
  }
}
