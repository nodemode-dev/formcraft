import { hooks } from '../../app';
import { characters, mentionLabel } from '../../engine/characters';
import { makeVideo, recreate } from '../../engine/handoff';
import { jobs } from '../../engine/jobs';
import { optionLabel } from '../../engine/labels';
import { models } from '../../engine/models';
import { promptStore, type CreatePageId, type InputMode, type MediaValue, type StateKey } from '../../engine/prompt-store';
import { studios } from '../../engine/studios';
import { ApiError, generate, getJob, getMedia, mediaFileUrl, planRequest, type GenerateRequest, type Job, type Media, type Plan, type PlanError, type WindowModel } from '../../io/api';
import { characterAvatarUrl, listPrompts } from '../../io/api-characters';
import { confirmAndDelete } from '../delete-media';
import { el, escapeHtml, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle } from '../dom';
import { icon } from '../icons';
import { onLanguage, t } from '../i18n';
import { openCharacters } from '../library/characters';
import { openLightbox } from '../lightbox/lightbox';
import { inDesktop, invokeHost, loadPrefs, onPrefs } from '../prefs';
import { saveMedia } from '../save-media';
import { openKeySheet } from '../prompt/key-sheet';
import { toast } from '../toasts';
import { Feed, type FeedAction, type FeedItem } from '../feed/feed';
import { mentioned } from '../prompt/editor';
import { PromptHistory } from '../prompt/history';
import { ModelPicker } from '../prompt/model-picker';
import { OptionsBar } from '../prompt/options-bar';
import { PromptBox, type HintKind, type Mention } from '../prompt/prompt-box';
import { ReferenceDeck, type DeckMode } from '../prompt/reference-deck';
import { CostView } from './cost-view';
import { confirmSpend, spendAsks } from './cost-confirm';
import { DEFS, PLAN_DELAY_MS, PROVIDER_NAME, type PageDef } from './defs';
import { DockTools } from './dock-tools';
import { coverJob, sweepCovers } from './covers';
import { ModeSwitch } from './mode-switch';
import { PageSwitcher } from './page-switcher';
import { SceneNote } from './scene-note';
import { block, deckInputs, deckNote, toDeck, toRequest } from './solids';

const ALL_KEYS: ReadonlySet<StateKey> = new Set<StateKey>(['text', 'modelId', 'options', 'media', 'mode']);
const BOX_GAP = 16;
const FEED_AIR = 24;
const REPLAY_MS = 400;
const SETTLE_MS = 1500;
const SPEND_KEY = 'formcraft.create.spendNoted';
const KEY_URL: Record<string, string> = { fal: 'https://fal.ai/dashboard/keys', worldlabs: 'https://platform.worldlabs.ai/api-keys' };
const MENTION_KEYS: Record<string, readonly string[]> = {
  Image: ['referenceImages', 'sourceImage'],
  Video: ['referenceVideos'],
  Audio: ['referenceAudios', 'sourceAudio'],
};

function spendNoted(): boolean {
  try {
    return localStorage.getItem(SPEND_KEY) === '1';
  } catch {
    return true;
  }
}

function markSpendNoted(): void {
  try {
    localStorage.setItem(SPEND_KEY, '1');
  } catch {
    return;
  }
}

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
    `<p class="fc-cr-sub" data-en="${sub}">${escapeHtml(t(def.subtitle))}</p>` +
    `<button class="fc-demo-link" type="button" data-demo-for="create" data-en="Open the demo">${escapeHtml(t('Open the demo'))}</button>` +
    `<button class="fc-demo-link" type="button" data-tour-for="create" data-en="Take the tour">${escapeHtml(t('Take the tour'))}</button>` +
    `<div class="fc-cr-key" hidden><p class="fc-cr-key-t"></p><div class="fc-cr-key-a">` +
    `<button class="cv-btn cv-btn-primary fc-cr-key-add" type="button" data-en="Add key">${escapeHtml(t('Add key'))}</button>` +
    `<a class="cv-btn fc-cr-key-get" href="${KEY_URL.fal}" target="_blank" rel="noopener noreferrer"></a>` +
    `<button class="cv-btn fc-cr-key-demo" type="button" data-en="Open a demo">${escapeHtml(t('Open a demo'))}</button></div></div></div>` +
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
  private readonly note = el('<p class="fc-cr-note" hidden></p>');
  private readonly chars: HTMLButtonElement | null;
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
  private readonly origin = new Map<string, string>();
  private readonly asked = new Set<string>();
  private switchNote = '';
  private recallAt = 0;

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
      onBlocked: (reason) => this.onBlocked(reason),
      onRecall: () => void this.recall(),
      onAddKey: () => this.askKey(),
    });
    this.picker = new ModelPicker({ page, onChange: () => undefined });
    this.bar = new OptionsBar({ onChange: (values) => this.onOptions(values) });
    this.seg = page === 'video' ? new ModeSwitch((mode) => this.pickMode(mode)) : null;

    this.chars = page === 'image' || page === 'video' ? el<HTMLButtonElement>(`<button class="fc-pill fc-tb-btn" type="button" aria-haspopup="dialog" hidden>${icon('user', 16)}</button>`) : null;
    this.box.toolbar.append(this.picker.el, new PromptHistory({ page }).el);
    if (this.chars) this.box.toolbar.append(this.chars);
    if (this.seg) this.box.toolbar.append(this.seg.el);
    this.box.toolbar.append(this.bar.el);
    this.box.deckSlot.append(this.deck.el, this.note);
    this.dock = q(this.root, '.fc-cr-box');
    const row = el('<div class="fc-cr-row"></div>');
    if (this.def.mediaKind !== 'audio') row.append(new SceneNote().el);
    row.append(new DockTools(page).el);
    this.dock.append(this.box.el, row);
    this.root.prepend(new PageSwitcher().el);
    q(this.root, '.fc-cr-key-add').addEventListener('click', () => this.askKey());
    q(this.root, '.fc-cr-key-demo').addEventListener('click', () => hooks.showHome?.());
    q(this.root, '.fc-cr-key-get').addEventListener('click', (e) => {
      if (!inDesktop()) return;
      e.preventDefault();
      void invokeHost<void>('open_url', { url: (e.currentTarget as HTMLAnchorElement).href }).catch(() => undefined);
    });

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
    if (this.chars) {
      this.chars.addEventListener('click', () => void this.pickCharacters());
      characters.on('change', () => this.onCharacters());
      void characters.load();
    }
    studios.on('active', (id) => {
      if (id === this.page) this.onShow();
    });
    onPrefs((p) => {
      if (this.page !== 'image' || this.countTouched || !this.model) return;
      const count = this.model.options.find((o) => o.key === 'count');
      if (!count) return;
      this.takeOptions({ ...this.options, count: p.defaultImageCount });
    });
    onLanguage(() => {
      this.paintChars();
      this.paintState();
    });
    if (this.def.solid) {
      jobs.on('change', (job) => {
        if (job.kind === this.def.jobKind && job.payload.page === this.page && this.active()) void coverJob(job);
      });
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.clearance()).observe(this.dock);
  }

  private active(): boolean {
    return studios.active === this.page;
  }

  private onShow(): void {
    this.clearance();
    if (this.def.solid) void sweepCovers(this.def.mediaKind);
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
    return this.def.deck ?? (this.mode === 'reference' ? 'omni' : 'keyframes');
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
        const gone = keys.has('options') ? Object.entries(s.options).map(([k, v]) => model?.retired?.[k]?.[String(v)]).find((name) => name) : undefined;
        if (gone) toast(t('{choice} is no longer offered by this model. Your other choices were restored.').replace('{choice}', () => t(gone)), 'info', { key: 'create-choice-gone' });
        if (keys.has('modelId') || keys.has('options') || keys.has('mode') || !this.model) this.configure(model);
        if (keys.has('media')) this.deck.setValue(toDeck(model, s.media));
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
    const prev = this.model;
    const before = { ...this.options };
    this.model = model;
    if (!model) {
      this.shape = '';
      this.paintState();
      return;
    }
    if (prev && prev.id !== model.id && !this.applying) {
      this.switchNote = '';
      this.configureCore(model);
      this.switchNote = this.describeSwitch(prev, model, before);
      this.paintState();
      return;
    }
    this.configureCore(model);
  }

  private describeSwitch(prev: WindowModel, next: WindowModel, before: Record<string, unknown>): string {
    const after = this.options;
    const nextKeys = new Set(next.options.map((o) => o.key));
    const reset: string[] = [];
    const dropped: string[] = [];
    for (const [k, v] of Object.entries(before)) {
      if (!prev.options.some((o) => o.key === k)) continue;
      if (!nextKeys.has(k)) dropped.push(k);
      else if (JSON.stringify(after[k]) !== JSON.stringify(v)) reset.push(k);
    }
    const names = (keys: string[]): string => keys.map((k) => t(optionLabel(k)).toLowerCase()).join(', ');
    const parts: string[] = [];
    if (reset.length) parts.push(t('{options} set to the defaults for this model').replace('{options}', names(reset)));
    if (dropped.length) parts.push(t('{options} not offered here').replace('{options}', names(dropped)));
    const head = t('Switched to {model}.').replace('{model}', next.label);
    const tail = parts.join('; ');
    return tail ? `${head} ${tail.charAt(0).toUpperCase()}${tail.slice(1)}.` : `${head} ${t('Your settings were kept.')}`;
  }

  private configureCore(model: WindowModel): void {
    this.shape = shapeOf(model);
    if (this.seg) {
      const modes = models.inputModes(model);
      const both = modes.keyframe && modes.reference;
      if (!both) this.mode = modes.reference && !modes.keyframe ? 'reference' : 'keyframe';
      this.seg.set(this.mode, both);
    }
    this.deck.setProvider(PROVIDER_NAME[model.provider]);
    this.deck.setMode(this.deckMode());
    this.deck.setLimits(deckInputs(model));
    this.paintNote();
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
    this.switchNote = '';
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
    const value = toRequest(this.model, this.deck.value());
    const total = Object.values(counts(value)).reduce((a, n) => a + n, 0);
    this.box.setMentions(this.def.solid ? [] : [...this.deck.mentions(), ...this.characterMentions()]);
    this.paintChars();
    this.box.setReferenceCount(total);
    this.blankOk = this.model ? models.promptNeed(this.model, counts(value)) !== 'required' : false;
    this.box.setBlankOk(this.blankOk);
    promptStore.patch(this.page, { media: value }, 'ui');
    this.paintState();
  }

  private charsOn(): boolean {
    return this.chars !== null && !this.def.solid && this.deck.referenceRoom() !== null;
  }

  private characterMentions(): Mention[] {
    if (!this.charsOn()) return [];
    const taken = new Set(this.deck.mentions().map((m) => m.label.toLowerCase()));
    const out: Mention[] = [];
    for (const c of characters.usable()) {
      const label = mentionLabel(c.name);
      if (taken.has(label.toLowerCase())) continue;
      taken.add(label.toLowerCase());
      out.push({ label, kind: 'character', thumb: characterAvatarUrl(c.id, c.updatedAt) });
    }
    return out;
  }

  private learnOrigin(imageId: string): void {
    if (this.asked.has(imageId)) return;
    this.asked.add(imageId);
    void (async () => {
      try {
        const res = await fetch(mediaFileUrl(imageId));
        if (!res.ok) return;
        const sum = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
        this.origin.set(imageId, Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32));
        this.onCharacters();
      } catch {
        return;
      }
    })();
  }

  private characterPlan(value: MediaValue): { add: string[]; names: string[]; dropped: string[]; total: number } {
    const plan = { add: [] as string[], names: [] as string[], dropped: [] as string[], total: 0 };
    const slots = this.deck.referenceRoom();
    if (!slots || !this.charsOn()) return plan;
    plan.total = slots.total;
    const raw = value.referenceImages;
    const taken = new Set(Array.isArray(raw) ? raw : raw ? [raw] : []);
    let room = slots.room;
    for (const m of mentioned(this.box.text, this.characterMentions())) {
      const c = characters.byLabel(m.label);
      if (!c) continue;
      const home = this.origin.get(c.imageId);
      if (home === undefined) this.learnOrigin(c.imageId);
      if (taken.has(c.imageId) || (home !== undefined && taken.has(home))) {
        plan.names.push(m.label);
      } else if (room > 0) {
        room--;
        taken.add(c.imageId);
        if (home !== undefined) taken.add(home);
        plan.add.push(c.imageId);
        plan.names.push(m.label);
      } else {
        plan.dropped.push(m.label);
      }
    }
    return plan;
  }

  private withCharacters(value: MediaValue): MediaValue {
    const plan = this.characterPlan(value);
    if (!plan.add.length) return value;
    const raw = value.referenceImages;
    return { ...value, referenceImages: [...(Array.isArray(raw) ? raw : raw ? [raw] : []), ...plan.add] };
  }

  private characterNote(): { text: string; warn: boolean } | null {
    const plan = this.characterPlan(toRequest(this.model, this.deck.value()));
    if (plan.dropped.length) {
      const names = plan.dropped.map((n) => `@${n}`).join(', ');
      return { text: t('No room for {names}. This model takes up to {max} reference images.').replace('{names}', names).replace('{max}', String(plan.total)), warn: true };
    }
    if (!plan.names.length) return null;
    const names = plan.names.map((n) => `@${n}`).join(', ');
    return { text: t(plan.names.length === 1 ? '{names} is sent as a reference image.' : '{names} are sent as reference images.').replace('{names}', names), warn: false };
  }

  private paintChars(): void {
    const btn = this.chars;
    if (!btn) return;
    setHidden(btn, !this.charsOn());
    const label = t('Characters');
    setTitle(btn, label);
    setAttr(btn, 'aria-label', label);
  }

  private onCharacters(): void {
    this.afterDeck();
    this.schedulePlan();
  }

  private async pickCharacters(): Promise<void> {
    const slots = this.deck.referenceRoom();
    const list = await openCharacters({ pick: true, max: slots ? Math.max(1, slots.total) : undefined });
    if (!list.length) return;
    const text = this.box.text;
    const have = new Set(mentioned(text, this.characterMentions()).map((m) => m.label.toLowerCase()));
    const fresh = list.map((c) => mentionLabel(c.name)).filter((label) => label !== '' && !have.has(label.toLowerCase()));
    if (!fresh.length) {
      this.box.focus();
      return;
    }
    const gap = text === '' || /\s$/.test(text) ? '' : ' ';
    promptStore.patch(this.page, { text: `${text}${gap}${fresh.map((l) => `@${l}`).join(' ')} ` }, 'characters');
  }

  private request(): GenerateRequest {
    return {
      model: this.model?.id ?? '',
      page: this.page,
      prompt: this.box.text,
      options: this.bar.values(),
      media: this.withCharacters(toRequest(this.model, this.deck.value())),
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

  private blocked(): string | null {
    return block(this.page, this.model, this.options, toRequest(this.model, this.deck.value()));
  }

  private paintNote(): void {
    const text = deckNote(this.model);
    setText(this.note, text ?? '');
    setHidden(this.note, !text);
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
    const blocked = this.blocked();
    const mention = this.characterNote();
    if (this.deck.uploading) {
      text = t('Uploading references');
      gate = t('Wait for the references to finish uploading.');
    } else if (blocked) {
      text = blocked;
      kind = 'warning';
      gate = blocked;
    } else if (errors.length) {
      text = errors.length > 1 ? `${errors[0].message} ${t('(+{n} more)').replace('{n}', String(errors.length - 1))}` : errors[0].message;
      kind = 'warning';
      gate = errors[0].message;
    } else if (!models.configured(model.provider)) {
      text = t('Add your {provider} key in Preferences, Connections to generate with this model.').replace('{provider}', PROVIDER_NAME[model.provider]);
      kind = 'warning';
      gate = t('Add your {provider} key to generate with {model}.').replace('{provider}', PROVIDER_NAME[model.provider]).replace('{model}', model.label);
    } else if (missing.length) {
      text = t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', '));
      kind = 'warning';
    } else if (mention?.warn) {
      text = mention.text;
      kind = 'warning';
    } else if (this.plan && this.plan.warnings.length) {
      text = this.plan.warnings.join(' ');
    } else if (this.planError) {
      text = this.planError;
      kind = 'error';
    } else if (mention) {
      text = mention.text;
    } else if (this.switchNote) {
      text = this.switchNote;
    } else if (!spendNoted()) {
      text = t('Each run is charged by {provider} to your own key. The estimate beside Generate shows the expected cost.').replace('{provider}', PROVIDER_NAME[model.provider]);
    }
    this.box.setHint(text, kind);
    this.box.setCanSubmit(gate === null, gate ?? undefined);
    this.box.setNeedsKey(models.ready && !models.configured(model.provider));
    this.paintKey(model);
  }

  private paintKey(model: WindowModel | null): void {
    const panel = q(this.root, '.fc-cr-key');
    const show = !!model && models.ready && !models.configured(model.provider);
    setHidden(panel, !show);
    if (!show || !model) return;
    const name = PROVIDER_NAME[model.provider];
    setText(q(panel, '.fc-cr-key-t'), t('A key is a private code from {provider} that lets formcraft run models on your account; you pay {provider} for what you make. Add one to start, or open a demo project that needs no key.').replace(/\{provider\}/g, name));
    const link = q<HTMLAnchorElement>(panel, '.fc-cr-key-get');
    const url = KEY_URL[model.provider] ?? KEY_URL.fal;
    if (link.getAttribute('href') !== url) link.setAttribute('href', url);
    setText(link, t('Get a {provider} key').replace('{provider}', name));
  }

  private onBlocked(reason: string): void {
    const model = this.model;
    if (model && !models.configured(model.provider)) this.askKey();
    else toast(reason, 'info', { key: 'prompt-blocked' });
  }

  private async recall(): Promise<void> {
    const seq = ++this.recallAt;
    try {
      const res = await listPrompts({ page: this.page, limit: 1 });
      const last = res.items[0]?.prompt ?? '';
      if (seq !== this.recallAt || !last || this.box.text !== '') return;
      this.box.setText(last);
      promptStore.patch(this.page, { text: last }, 'ui');
      this.paintState();
      this.schedulePlan();
    } catch {
      return;
    }
  }

  private needKey(model: WindowModel, message?: string): void {
    if (message) toast(message, 'warning', { key: 'create-key' });
    openKeySheet(this.box.el, model.provider, { onSaved: () => void this.submit() });
  }

  /** Opens the key sheet on this page's prompt box; saving it runs the generation that was asked for. */
  private askKey(): void {
    const model = this.model;
    if (!model) return;
    openKeySheet(this.box.el, model.provider, { onSaved: () => void this.submit() });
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
      this.askKey();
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
    const blocked = this.blocked();
    if (blocked) {
      toast(blocked, 'warning', { key: 'create-blocked' });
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
      if (spendAsks(usd)) {
        this.box.setBusy(false);
        if (!(await confirmSpend(usd, plan.cost.basis))) return;
        this.box.setBusy(true);
      }
      const res = await generate({ ...req, clientRequestId: this.requestId(sig) });
      this.pending = null;
      markSpendNoted();
      this.switchNote = '';
      this.afterGenerate(res.jobs, res.warnings, plan);
      this.paintState();
      if (this.active()) this.box.focus();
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
    else if (action === 'add-key') {
      const asked = item.job?.payload.request as Partial<GenerateRequest> | undefined;
      const provider = (typeof asked?.model === 'string' ? models.get(asked.model)?.provider : undefined) ?? this.model?.provider ?? 'fal';
      openKeySheet(this.box.el, provider, { onSaved: () => undefined });
    }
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
    if (m.kind === 'character') {
      const c = characters.byLabel(m.label);
      try {
        if (!c) throw new Error('missing');
        openLightbox([await getMedia(c.imageId)], 0, { actions: [], onAction: () => undefined });
      } catch {
        toast(t('That file could not be opened.'), 'error', { key: 'create-preview' });
      }
      return;
    }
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
      actions: this.def.actions,
      onAction: (action, m) => {
        if (action === 'recreate') void this.recreate(undefined, m);
        else if (action === 'make-video') makeVideo(m.id);
        else if (action === 'download') void saveMedia([m.id]);
        else if (action === 'delete') void confirmAndDelete([m.id]);
      },
    });
  }
}
