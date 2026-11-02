import { hooks } from '../../app';
import { isActive, jobs } from '../../engine/jobs';
import { models } from '../../engine/models';
import { ApiError, generate, getMedia, planRequest, type GenerateRequest, type Job, type Media, type MediaKind, type Plan, type WindowModel } from '../../io/api';
import { CostView } from '../create/cost-view';
import { COSTLY_USD, PROVIDER_NAME } from '../create/defs';
import { confirmAction } from '../dialogs';
import { el, escapeHtml, patchList, pendingClass, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t } from '../i18n';
import { importMediaFiles } from '../importer';
import { openLibraryPicker } from '../library/library-modal';
import { loadPrefs } from '../prefs';
import { ModelPicker } from '../prompt/model-picker';
import { PickPop } from '../prompt/pick-pop';
import { toast } from '../toasts';
import '../../styles/tools.css';

export type HintKind = 'info' | 'warning' | 'error';
export type HistoryPlace = 'right' | 'bottom' | 'none';

const NOUN: Record<string, { one: string; upload: string; pick: string; a?: string; change?: string; changeTitle?: string }> = {
  image: { one: 'image', a: 'an', upload: 'Upload image', pick: 'Choose from library' },
  either: { one: 'image or video', a: 'an', upload: 'Upload image or video', pick: 'Choose from library', change: 'Change source', changeTitle: 'Choose a different picture or video' },
  video: { one: 'video', upload: 'Upload video', pick: 'Choose from library' },
  audio: { one: 'audio file', a: 'an', upload: 'Upload audio', pick: 'Choose from library' },
};

const EXT: Record<string, RegExp> = {
  image: /\.(png|jpe?g|webp|gif|bmp|avif|tiff?|heic|heif)$/i,
  video: /\.(mp4|mov|m4v|webm|mkv|avi)$/i,
  audio: /\.(mp3|wav|m4a|flac|ogg|aac)$/i,
};

export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function fileMatches(file: File, kinds: readonly MediaKind[]): boolean {
  return kinds.some((k) => (file.type ? file.type.startsWith(`${k}/`) : (EXT[k]?.test(file.name) ?? false)));
}

export interface ToolButtonSpec { label: string; icon?: string; primary?: boolean; title?: string; run?(): void }

export function toolButton(spec: ToolButtonSpec): HTMLButtonElement {
  const b = el<HTMLButtonElement>(
    `<button class="cv-btn fc-tool-btn${spec.primary ? ' cv-btn-primary' : ''}" type="button">${spec.icon ? icon(spec.icon, 14) : ''}<span data-en="${escapeHtml(spec.label)}">${escapeHtml(t(spec.label))}</span></button>`,
  );
  if (spec.title) {
    b.dataset.enTitle = spec.title;
    setTitle(b, t(spec.title));
  }
  if (spec.run) b.addEventListener('click', () => spec.run?.());
  return b;
}

export interface StripItem { id: string; thumb: string | null; label: string; busy?: boolean; removable?: boolean }

export interface StripOptions { vertical: boolean; size: number; label: string; add?: boolean; clear?: boolean }

export class HistoryStrip {
  readonly el: HTMLElement;
  onPick: (id: string) => void = () => undefined;
  onRemove: (id: string) => void = () => undefined;
  onAdd: (anchor: HTMLElement) => void = () => undefined;
  onClear: () => void = () => undefined;

  private readonly list: HTMLElement;
  private readonly add: HTMLButtonElement;
  private readonly wipe: HTMLButtonElement;
  private readonly clearable: boolean;
  private active: string | null = null;

  constructor(opts: StripOptions) {
    this.el = el(
      `<div class="fc-ts ${opts.vertical ? 'is-v' : 'is-h'}" style="--fc-tile:${opts.size}px">` +
        `<button class="fc-ts-add" type="button" data-en-title="Add an image" hidden>${icon('plus', 18)}</button>` +
        `<div class="fc-ts-list" role="listbox" aria-orientation="${opts.vertical ? 'vertical' : 'horizontal'}"></div>` +
        `<button class="fc-ts-clear" type="button" data-en-title="Clear results" hidden>${icon('trash', 14)}</button></div>`,
    );
    this.list = q(this.el, '.fc-ts-list');
    this.add = q(this.el, '.fc-ts-add');
    this.wipe = q(this.el, '.fc-ts-clear');
    setAttr(this.list, 'aria-label', t(opts.label));
    setHidden(this.add, !opts.add);
    this.add.addEventListener('click', () => this.onAdd(this.add));
    this.wipe.addEventListener('click', () => this.onClear());
    this.clearable = opts.clear === true;
    relabel(this.el);
    onLanguage(() => relabel(this.el));
    this.list.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const tile = target?.closest<HTMLElement>('.fc-ts-tile');
      if (!tile?.dataset.key) return;
      if (target?.closest('.fc-ts-x')) this.onRemove(tile.dataset.key);
      else this.onPick(tile.dataset.key);
    });
    this.list.addEventListener('keydown', (e) => {
      const tile = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-ts-tile') : null;
      if (!tile?.dataset.key) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.onPick(tile.dataset.key);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (tile.querySelector('.fc-ts-x:not([hidden])')) {
          e.preventDefault();
          this.onRemove(tile.dataset.key);
        }
      }
    });
  }

  get activeId(): string | null {
    return this.active;
  }

  setAddEnabled(on: boolean): void {
    setDisabled(this.add, !on);
  }

  set(items: readonly StripItem[], active: string | null): void {
    this.active = active;
    patchList(this.list, items, {
      key: (i) => i.id,
      create: (i) => {
        const node = el(
          `<div class="fc-ts-tile" role="option" tabindex="0"><img class="fc-ts-img" alt="" decoding="async" draggable="false" hidden>` +
            `<span class="fc-ts-spin" hidden>${icon('loading', 18)}</span>` +
            `<button class="fc-ts-x" type="button" tabindex="-1" data-en-title="Remove from history" hidden>${icon('close', 12)}</button></div>`,
        );
        const img = q<HTMLImageElement>(node, '.fc-ts-img');
        img.addEventListener('load', () => node.classList.add('is-loaded'));
        img.addEventListener('error', () => node.classList.add('is-broken'));
        relabel(node);
        this.paint(node, i);
        return node;
      },
      update: (node, i) => this.paint(node, i),
    });
    setHidden(this.wipe, !this.clearable || !items.some((i) => i.removable));
  }

  private paint(node: HTMLElement, i: StripItem): void {
    const img = q<HTMLImageElement>(node, '.fc-ts-img');
    const spin = q(node, '.fc-ts-spin');
    const x = q(node, '.fc-ts-x');
    const on = i.id === this.active;
    setClass(node, 'is-active', on);
    setClass(node, 'is-busy', i.busy === true);
    setAttr(node, 'aria-selected', String(on));
    setAttr(node, 'aria-label', i.label);
    setTitle(node, i.label);
    if (i.thumb && img.getAttribute('src') !== i.thumb) {
      node.classList.remove('is-loaded', 'is-broken');
      img.src = i.thumb;
    }
    setHidden(img, !i.thumb);
    setHidden(spin, i.busy !== true);
    setHidden(x, i.removable !== true);
  }
}

function money(n: number): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

export interface RunPaint { model: WindowModel | null; plan: Plan | null; blocked: string | null; hint: string | null; hintKind: HintKind; busy: boolean }

export function runHint(model: WindowModel | null, plan: Plan | null, planError: string, extra: { blocked?: string | null } = {}): Pick<RunPaint, 'blocked' | 'hint' | 'hintKind'> {
  if (extra.blocked) return { blocked: extra.blocked, hint: extra.blocked, hintKind: 'info' };
  if (!model) return { blocked: models.failed ? t('The model list could not be loaded.') : t('The models are still loading.'), hint: models.failed ? t('The model list could not be loaded. Use the model picker to try again.') : null, hintKind: 'warning' };
  const errors = plan ? plan.errors : [];
  if (errors.length) {
    const text = errors.length > 1 ? `${errors[0].message} ${t('(+{n} more)').replace('{n}', String(errors.length - 1))}` : errors[0].message;
    return { blocked: errors[0].message, hint: text, hintKind: 'warning' };
  }
  if (!models.configured(model.provider)) {
    return { blocked: null, hint: t('Add your {provider} key in Preferences, Connections to use this model.').replace('{provider}', PROVIDER_NAME[model.provider]), hintKind: 'warning' };
  }
  if (plan && plan.warnings.length) return { blocked: null, hint: plan.warnings.join(' '), hintKind: 'info' };
  if (planError) return { blocked: null, hint: planError, hintKind: 'error' };
  return { blocked: null, hint: null, hintKind: 'info' };
}

export class CostChip {
  readonly el: HTMLButtonElement;

  private readonly view = new CostView();
  private model: WindowModel | null = null;
  private plan: Plan | null = null;

  constructor() {
    this.el = el<HTMLButtonElement>(`<button class="fc-rb-cost" type="button" aria-haspopup="dialog" data-en-title="Cost estimate"></button>`);
    relabel(this.el);
    onLanguage(() => {
      relabel(this.el);
      this.text();
    });
    this.el.addEventListener('click', () => this.view.toggle(this.el, this.model, this.plan));
  }

  paint(model: WindowModel | null, plan: Plan | null): void {
    this.model = model;
    this.plan = plan;
    this.text();
    this.view.update(model, plan);
  }

  private text(): void {
    const cost = this.plan?.cost ?? null;
    let text = '';
    if (cost) text = cost.usd === null || cost.usd === undefined ? t('price not published') : cost.usd <= 0 ? t('free') : t('est. {price}').replace('{price}', money(cost.usd));
    setText(this.el, text);
  }
}

export class RunBar {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  onRun: () => void = () => undefined;

  private readonly chip = new CostChip();
  private readonly hint: HTMLElement;
  private busy = false;
  private stop: (() => void) | null = null;
  private lastBusy = false;

  constructor(label = 'Generate') {
    this.el = el(
      `<div class="fc-rb">` +
        `<button class="cv-btn cv-btn-primary fc-rb-go" type="button"><span class="fc-rb-lab" data-en="${escapeHtml(label)}">${escapeHtml(t(label))}</span><span class="fc-rb-spin">${icon('loading', 16)}</span></button>` +
        `<p class="fc-rb-hint" data-kind="info" role="status"></p></div>`,
    );
    this.el.prepend(this.chip.el);
    this.button = q(this.el, '.fc-rb-go');
    this.hint = q(this.el, '.fc-rb-hint');
    relabel(this.el);
    onLanguage(() => relabel(this.el));
    this.button.addEventListener('click', () => {
      if (!this.busy) this.onRun();
    });
  }

  setLabel(label: string): void {
    const lab = q(this.el, '.fc-rb-lab');
    lab.dataset.en = label;
    setText(lab, t(label));
  }

  paint(s: RunPaint): void {
    this.busy = s.busy;
    this.chip.paint(s.model, s.plan);
    setDisabled(this.button, s.blocked !== null || s.busy);
    setAttr(this.button, 'aria-busy', s.busy ? 'true' : null);
    setTitle(this.button, s.blocked ?? '');
    setText(this.hint, s.hint ?? '');
    setTitle(this.hint, s.hint ?? '');
    this.hint.dataset.kind = s.hintKind;
    if (s.busy && !this.lastBusy) this.stop = pendingClass(this.button, 'is-pending');
    if (!s.busy && this.lastBusy) {
      this.stop?.();
      this.stop = null;
    }
    this.lastBusy = s.busy;
  }
}

export class PlanLoop {
  plan: Plan | null = null;
  error = '';

  private sig = '';
  private seq = 0;
  private timer = 0;
  private ctl: AbortController | null = null;

  constructor(
    private readonly build: () => GenerateRequest | null,
    private readonly apply: () => void,
    private readonly delay = 250,
  ) {}

  schedule(): void {
    window.clearTimeout(this.timer);
    this.ctl?.abort();
    this.ctl = null;
    const req = this.build();
    if (!req) {
      this.seq++;
      this.plan = null;
      this.error = '';
      this.sig = '';
      this.apply();
      return;
    }
    this.timer = window.setTimeout(() => void this.run(req), this.delay);
  }

  matching(req: GenerateRequest): Plan | null {
    return this.plan && this.sig === JSON.stringify(req) ? this.plan : null;
  }

  private async run(req: GenerateRequest): Promise<void> {
    const seq = ++this.seq;
    const ctl = new AbortController();
    this.ctl = ctl;
    try {
      const plan = await planRequest(req, { signal: ctl.signal });
      if (seq !== this.seq) return;
      this.plan = plan;
      this.sig = JSON.stringify(req);
      this.error = '';
    } catch (err) {
      if (seq !== this.seq || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.plan = null;
      this.sig = '';
      this.error = err instanceof ApiError ? err.message : t('The cost could not be estimated.');
    }
    this.apply();
  }
}

export async function runGenerate(model: WindowModel, req: GenerateRequest, known: Plan | null, onError?: (message: string) => void): Promise<Job[] | null> {
  if (!models.configured(model.provider)) {
    const text = t('Add your {provider} key to use {model}.').replace('{provider}', PROVIDER_NAME[model.provider]).replace('{model}', model.label);
    toast(text, 'warning', {
      key: 'tool-key',
      actions: [{ label: t('Open Preferences'), run: () => hooks.openPreferences?.('connections') }],
    });
    void models.refresh();
    onError?.(text);
    return null;
  }
  try {
    const plan = known ?? (await planRequest(req));
    if (plan.errors.length) {
      toast(plan.errors[0].message, 'error', { key: 'tool-plan' });
      onError?.(plan.errors[0].message);
      return null;
    }
    const usd = plan.cost.usd;
    if (loadPrefs().confirmCostly && usd !== null && usd >= COSTLY_USD) {
      const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);
      const ok = await confirmAction(
        'Confirm a costly run',
        `${t('This run is estimated at about {amount}.').replace('{amount}', amount)} ${plan.cost.basis}. ${t('The final charge is set by the provider. You can turn this check off in Preferences, Generation.')}`,
        'Generate',
      );
      if (!ok) return null;
    }
    const res = await generate({ ...req, clientRequestId: uuid() });
    window.setTimeout(() => {
      if (res.jobs.some((j) => !jobs.get(j.id))) void jobs.resync();
    }, 400);
    return res.jobs;
  } catch (err) {
    const api = err instanceof ApiError ? err : null;
    if (api?.code === 'provider_not_configured') void models.refresh();
    const text = api?.message || (err instanceof Error && err.message) || t('The request could not be sent.');
    toast(text, 'error', { key: 'tool-generate' });
    onError?.(text);
    return null;
  }
}

export interface Tracker {
  done(job: Job, media: Media[]): void;
  fail(job: Job, message: string): void;
}

const tracked = new Map<string, Tracker>();
let wired = false;

function failureText(job: Job): string {
  if (job.error?.message) return job.error.message;
  if (job.status === 'cancelled') return t('The run was cancelled.');
  if (job.status === 'timed_out') return t('The run took too long and was stopped.');
  return t('The run did not finish.');
}

function settle(job: Job): void {
  const h = tracked.get(job.id);
  if (!h || isActive(job)) return;
  tracked.delete(job.id);
  if (job.status !== 'succeeded') {
    h.fail(job, failureText(job));
    return;
  }
  if (!job.results.length) {
    h.fail(job, t('The provider returned no file.'));
    return;
  }
  void Promise.all(job.results.map((id) => getMedia(id).catch(() => null))).then((list) => {
    const found = list.filter((m): m is Media => m !== null);
    if (found.length) h.done(job, found);
    else h.fail(job, t('The result could not be read from the library.'));
  });
}

export function trackJob(job: Job, handler: Tracker): void {
  tracked.set(job.id, handler);
  if (!wired) {
    wired = true;
    jobs.on('change', (j) => settle(j));
  }
  settle(jobs.get(job.id) ?? job);
}

export function untrackJob(id: string): void {
  tracked.delete(id);
}

export interface ToolShellOptions {
  id: string;
  title: string;
  description: string;
  icon: string;
  kinds?: MediaKind[];
  noun?: 'either';
  page?: string | null;
  history?: HistoryPlace;
  tile?: number;
  change?: boolean;
  clear?: boolean;
  add?: boolean;
  onSource(media: Media): void;
  onReset?(): void;
  onModel?(model: WindowModel): void;
}

export class ToolShell {
  readonly el: HTMLElement;
  readonly work: HTMLElement;
  readonly dock: HTMLElement;
  readonly actions: HTMLElement;
  readonly picker: ModelPicker | null;
  readonly strip: HistoryStrip;

  private readonly opts: ToolShellOptions;
  private readonly kinds: MediaKind[];
  private readonly page: string | null;
  private readonly head: HTMLElement;
  private readonly card: HTMLElement;
  private readonly body: HTMLElement;
  private readonly file: HTMLInputElement;
  private current: Media | null = null;
  private loading = false;
  private menuPop: PickPop | null = null;
  private menuFor: HTMLElement | null = null;

  constructor(opts: ToolShellOptions) {
    this.opts = opts;
    this.kinds = opts.kinds ?? ['image'];
    this.page = opts.page ?? null;
    const noun = this.noun();
    const place = opts.history ?? 'bottom';
    const title = escapeHtml(opts.title);
    this.el = el(
      `<div class="fc-toolpage" data-tool="${escapeHtml(opts.id)}" data-state="empty" data-history="${place}">` +
        `<header class="fc-tool-head" hidden><div class="fc-tool-id"><span class="fc-tool-mark">${icon(opts.icon, 16)}</span><h2 class="fc-tool-title" data-en="${title}">${title}</h2></div>` +
        `<div class="fc-tool-acts" role="toolbar" data-en-title="${title}"></div><div class="fc-tool-pick"></div></header>` +
        `<section class="fc-tool-empty"><div class="fc-tool-card">` +
        `<span class="fc-tool-card-mark">${icon(opts.icon, 28)}</span>` +
        `<h2 class="fc-tool-card-title" data-en="${title}">${title}</h2>` +
        `<p class="fc-tool-card-note" data-en="${escapeHtml(opts.description)}">${escapeHtml(opts.description)}</p>` +
        `<div class="fc-tool-card-btns"><button class="cv-btn cv-btn-primary" type="button" data-act="upload">${icon('upload', 14)}<span data-en="${noun.upload}">${noun.upload}</span></button>` +
        `<button class="cv-btn" type="button" data-act="library">${icon('library', 14)}<span data-en="${noun.pick}">${noun.pick}</span></button></div>` +
        `<p class="fc-tool-card-hint" data-en="or drop ${noun.a ?? 'a'} ${noun.one} here">or drop ${noun.a ?? 'a'} ${noun.one} here</p>` +
        `<div class="fc-tool-card-pick"></div>` +
        `<div class="fc-tool-card-veil" hidden>${icon('loading', 28)}</div></div></section>` +
        `<section class="fc-tool-body" hidden><div class="fc-tool-main"><div class="fc-tool-work"></div><aside class="fc-tool-side"></aside></div>` +
        `<div class="fc-tool-dock"></div><div class="fc-tool-foot"></div></section>` +
        `<input class="fc-tool-file" type="file" tabindex="-1" aria-hidden="true" hidden></div>`,
    );
    this.head = q(this.el, '.fc-tool-head');
    this.actions = q(this.el, '.fc-tool-acts');
    this.card = q(this.el, '.fc-tool-card');
    this.body = q(this.el, '.fc-tool-body');
    this.work = q(this.el, '.fc-tool-work');
    this.dock = q(this.el, '.fc-tool-dock');
    this.file = q(this.el, '.fc-tool-file');
    this.file.accept = this.kinds.map((k) => `${k}/*`).join(',');
    this.file.multiple = false;

    this.strip = new HistoryStrip({ vertical: place === 'right', size: opts.tile ?? 56, label: 'History', add: opts.add === true, clear: opts.clear === true });
    this.strip.onAdd = (anchor) => this.openSourceMenu(anchor);
    if (place === 'right') q(this.el, '.fc-tool-side').append(this.strip.el);
    else if (place === 'bottom') q(this.el, '.fc-tool-foot').append(this.strip.el);

    if (opts.change !== false) {
      const change = toolButton({ label: noun.change ?? 'Change image', icon: 'refresh', title: noun.changeTitle ?? 'Choose a different picture', run: () => this.reset() });
      change.dataset.act = 'change';
      this.actions.append(change);
    }

    this.picker = this.page
      ? new ModelPicker({ page: this.page, onChange: () => undefined })
      : null;
    if (this.picker) q(this.el, '.fc-tool-card-pick').append(this.picker.el);

    q(this.card, '[data-act="upload"]').addEventListener('click', () => this.chooseFile());
    q(this.card, '[data-act="library"]').addEventListener('click', () => void this.chooseFromLibrary());
    this.file.addEventListener('change', () => {
      const files = Array.from(this.file.files ?? []);
      this.file.value = '';
      if (files.length) void this.loadFiles(files);
    });
    this.wireDrop();
    relabel(this.el);
    onLanguage(() => relabel(this.el));
    if (this.picker) models.on('selected', (page, m) => {
      if (page === this.page) this.opts.onModel?.(m);
    });
  }

  get source(): Media | null {
    return this.current;
  }

  get editing(): boolean {
    return this.current !== null;
  }

  model(): WindowModel | null {
    return this.page ? models.selected(this.page) : null;
  }

  setSource(media: Media | null): void {
    this.current = media;
    const editing = media !== null;
    this.el.dataset.state = editing ? 'editor' : 'empty';
    setHidden(this.head, !editing);
    setHidden(this.body, !editing);
    setHidden(q(this.el, '.fc-tool-empty'), editing);
    if (this.picker) q(this.el, editing ? '.fc-tool-pick' : '.fc-tool-card-pick').append(this.picker.el);
  }

  reset(): void {
    this.setSource(null);
    this.opts.onReset?.();
  }

  chooseFile(): void {
    if (this.loading) return;
    this.file.click();
  }

  private noun(): (typeof NOUN)[string] {
    return NOUN[this.opts.noun ?? this.kinds[0]] ?? NOUN.image;
  }

  async chooseFromLibrary(): Promise<void> {
    if (this.loading) return;
    const noun = this.noun();
    const picked = await openLibraryPicker({ kinds: this.kinds, max: 1, title: t(noun.pick) });
    const hit = picked.find((m) => this.kinds.includes(m.kind));
    if (hit) this.adopt(hit);
  }

  async loadFiles(files: File[]): Promise<void> {
    if (this.loading) return;
    const noun = this.noun();
    const usable = files.filter((f) => fileMatches(f, this.kinds));
    if (!usable.length) {
      toast(t('That file is not {kind}.').replace('{kind}', t(`an ${noun.one}`)), 'error', { key: 'tool-kind' });
      return;
    }
    this.setLoading(true);
    const stop = pendingClass(this.card, 'is-pending', { delay: 0, min: 250 });
    try {
      const items = await importMediaFiles([usable[0]]);
      const hit = items.find((m) => this.kinds.includes(m.kind));
      if (hit) this.adopt(hit);
    } finally {
      stop();
      this.setLoading(false);
    }
  }

  openSourceMenu(anchor: HTMLElement): void {
    const noun = this.noun();
    if (!this.menuPop || this.menuFor !== anchor) {
      this.menuPop?.close();
      this.menuFor = anchor;
      this.menuPop = new PickPop({ anchor, label: noun.upload, className: 'fc-tool-menu-pop', prefer: 'up' });
      this.menuPop.el.innerHTML =
        `<div class="fc-tool-menu"><button type="button" data-act="upload">${icon('upload', 14)}<span data-en="${noun.upload}">${noun.upload}</span></button>` +
        `<button type="button" data-act="library">${icon('library', 14)}<span data-en="${noun.pick}">${noun.pick}</span></button></div>`;
      const pop = this.menuPop;
      pop.el.addEventListener('click', (e) => {
        const act = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]')?.dataset.act : undefined;
        if (!act) return;
        pop.close(true);
        if (act === 'upload') this.chooseFile();
        else void this.chooseFromLibrary();
      });
    }
    this.menuPop.toggle(() => this.menuPop?.el.querySelector<HTMLElement>('button') ?? null);
  }

  private adopt(media: Media): void {
    this.setSource(media);
    this.opts.onSource(media);
  }

  private setLoading(on: boolean): void {
    this.loading = on;
    setHidden(q(this.card, '.fc-tool-card-veil'), !on);
    for (const b of Array.from(this.card.querySelectorAll<HTMLButtonElement>('button'))) setDisabled(b, on);
    const pill = this.picker?.el;
    if (pill instanceof HTMLButtonElement) setDisabled(pill, on);
  }

  private wireDrop(): void {
    const zone = q(this.el, '.fc-tool-empty');
    const has = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    let depth = 0;
    const live = (): boolean => this.current === null;
    this.el.addEventListener('dragenter', (e) => {
      if (!has(e) || !live()) return;
      e.preventDefault();
      e.stopPropagation();
      depth++;
      setClass(this.card, 'is-over', true);
    });
    this.el.addEventListener('dragover', (e) => {
      if (!has(e) || !live()) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    this.el.addEventListener('dragleave', (e) => {
      if (!has(e) || !live()) return;
      e.stopPropagation();
      depth = Math.max(0, depth - 1);
      if (depth === 0) setClass(this.card, 'is-over', false);
    });
    this.el.addEventListener('drop', (e) => {
      if (!has(e) || !live()) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      setClass(this.card, 'is-over', false);
      void this.loadFiles(Array.from(e.dataTransfer?.files ?? []));
    });
    zone.addEventListener('dragend', () => setClass(this.card, 'is-over', false));
  }
}
