import '../../styles/feed.css';
import { Emitter } from '../../engine/emitter';
import { isActive, jobs } from '../../engine/jobs';
import { ApiError, generate, getJob, getMedia, listJobs, listMedia, mediaThumbUrl, type GenerateRequest, type Job, type Media, type MediaKind } from '../../io/api';
import { onConnection, onLibrary, type LibraryEvent } from '../../io/events';
import { confirmAndDelete } from '../delete-media';
import { delayedIndicator, el, q, setAttr, setClass, setHidden, setStyleVar, setText } from '../dom';
import { onLanguage, relabel, t, tn } from '../i18n';
import { icon } from '../icons';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { Card, THUMB_W, type CardView } from './card';
import {
  ago,
  expectedSec,
  failureLabel,
  failureMessage,
  canFetch,
  FAILED_SHOWN_MS,
  jobCost,
  jobLabel,
  jobProgress,
  needsKey,
  jobPrompt,
  jobRatio,
  mediaRatio,
  providerName,
  queuePosition,
  referenceId,
  requestOf,
  sendingText,
  slotCount,
  span,
  stageOf,
  usually,
  type CardState,
} from './model';
import { feedPrefs, lastViewed, onFeedPrefs, rememberViewed, setFeedAutoplay, setFeedView } from './prefs';
import { addListToBoard, affordable, openResultMenu,primaryActions, recreateFrom, runResultAction, tagMedia, type ResultAction } from './result-actions';

export type FeedAction = ResultAction | 'open' | 'cancel' | 'dismiss' | 'retry' | 'fetch' | 'more' | 'add-key';
export interface FeedItem { job?: Job; media?: Media }
export interface FeedOptions {
  page: string;
  jobKind: string;
  mediaKind: MediaKind;
  onAction(action: FeedAction, item: FeedItem): void;
}

interface Slot {
  key: string;
  card: Card;
  state: CardState;
  jobId: string | null;
  index: number;
  total: number;
  media: Media | null;
  ratio: number;
  sort: number;
  col: number;
}

interface Held {
  key: string;
  sort: number;
  jobId?: string;
  media?: Media;
  parked?: boolean;
}

type Spot = 'bottom' | Slot;
type Where = 'top' | Spot;

const PAGE = 40;
const LIST_MAX = 500;
const GATE_MS = 1200;
const MIN_COL_W = 280;
const MIN_COLS = 2;
const MAX_COLS = 6;
const TICK_MS = 1000;
const WHEN_EVERY = 30;
const RATIO_TOL = 0.06;
const FLUSH_MS = 120;
const FLUSH_MAX = 40;
const LABEL_JOBS = 4;
const POSTER_PUMP_MS = 5000;
const GLIDE_MS = 220;
const FADE_MS = 180;
const GLIDE_CAP = 600;
const APPEAR_MS = 2500;
const GLIDE_SLACK_MS = 80;
const LONG_RUN = 1.5;
const LONG_RUN_SLACK_SEC = 20;

const posterDelay = (age: number): number | null => (age < 120000 ? 5000 : age < 600000 ? 15000 : age < 3600000 ? 60000 : null);

const stillMotion = (): boolean =>
  document.body.classList.contains('animations-disabled') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

let easing = '';

function ease(): string {
  if (!easing) easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-glass').trim() || 'ease';
  return easing;
}

const onScreen = (r: DOMRect): boolean => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;

const stamp = (iso: string): number => Date.parse(iso) || 0;

let primed: Promise<void> | null = null;
const primeJobs = (): Promise<void> => (primed ??= jobs.resync().catch(() => undefined));

type Born = Pick<Job, 'createdAt' | 'results'>;

const known = new Map<string, Born>();
let learned: Promise<void> | null = null;
const learnJobs = (): Promise<void> =>
  (learned ??= listJobs(true)
    .then((r) => {
      for (const j of r.jobs) known.set(j.id, { createdAt: j.createdAt, results: j.results });
    })
    .catch(() => {
      learned = null;
    }));

const SHELL =
  `<div class="fc-feed" data-view="grid" tabindex="-1">` +
  `<div class="fc-top"><div class="fc-top-row">` +
  `<button class="fc-newbtn" type="button" data-tool="new" aria-live="polite" hidden>${icon('plus', 14)}<span class="fc-newtext"></span></button>` +
  `<div class="fc-tools" role="group" hidden>` +
  `<button class="fc-tool" type="button" data-tool="autoplay" data-en-title="Play videos on hover" title="Play videos on hover" aria-label="Play videos on hover">${icon('play', 15)}</button>` +
  `<button class="fc-tool" type="button" data-tool="grid" data-en-title="Grid" title="Grid" aria-label="Grid">${icon('viewGrid', 15)}</button>` +
  `<button class="fc-tool" type="button" data-tool="list" data-en-title="List" title="List" aria-label="List">${icon('viewList', 15)}</button>` +
  `<button class="fc-tool" type="button" data-tool="select" data-en-title="Select" title="Select" aria-label="Select">${icon('check', 15)}</button>` +
  `</div>` +
  `</div></div>` +
  `<div class="fc-body">` +
  `<div class="fc-grid" role="list"></div>` +
  `<div class="fc-flat" role="list" hidden></div>` +
  `<div class="fc-end">` +
  `<span class="fc-end-load" hidden>${icon('loading', 16)}<span data-en="Loading more">Loading more</span></span>` +
  `<span class="fc-end-fail" hidden><span class="fc-end-msg"></span><button class="fc-btn fc-end-retry" type="button" data-en="Try again">Try again</button></span>` +
  `</div>` +
  `</div>` +
  `<div class="fc-selwrap">` +
  `<div class="fc-selbar" hidden>` +
  `<span class="fc-selcount" role="status" aria-live="polite"></span>` +
  `<button class="fc-tbtn" type="button" data-tool="download">${icon('download', 14)}<span data-en="Download">Download</span></button>` +
  `<button class="fc-tbtn" type="button" data-tool="board">${icon('board', 14)}<span data-en="Add to board">Add to board</span></button>` +
  `<button class="fc-tbtn" type="button" data-tool="tag">${icon('tag', 14)}<span data-en="Tag">Tag</span></button>` +
  `<button class="fc-tbtn is-danger" type="button" data-tool="delete">${icon('trash', 14)}<span data-en="Delete">Delete</span></button>` +
  `<button class="fc-tbtn" type="button" data-tool="done"><span data-en="Done">Done</span></button>` +
  `</div>` +
  `</div>` +
  `</div>`;

export class Feed {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly flat: HTMLElement;
  private readonly cols: HTMLElement[] = [];
  private readonly selbar: HTMLElement;
  private readonly selcount: HTMLElement;
  private readonly newbtn: HTMLButtonElement;
  private readonly newtext: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly endLoad: HTMLElement;
  private readonly endFail: HTMLElement;
  private readonly endMsg: HTMLElement;
  private readonly emitter = new Emitter<{ content: [boolean] }>();
  private readonly slots = new Map<string, Slot>();
  private readonly byJob = new Map<string, Slot[]>();
  private readonly gliding = new Map<Element, Animation>();
  private glideUntil = 0;
  private parkTimer = 0;
  private readonly byMedia = new Map<string, Slot>();
  private readonly slotOf = new WeakMap<Element, Slot>();
  private readonly cardOf = new WeakMap<Element, Card>();
  private readonly held = new Map<string, Held>();
  private readonly gone = new Set<string>();
  private readonly early = new Set<string>();
  private readonly paged = new Set<string>();
  private readonly settling = new Set<string>();
  private readonly cancelling = new Set<string>();
  private readonly retrying = new Set<string>();
  private readonly labels = new Map<string, string>();
  private readonly asking = new Set<string>();
  private readonly askQueue: string[] = [];
  private readonly posters = new Map<Card, { since: number; due: number; tries: number }>();
  private readonly selected = new Set<string>();
  private readonly addedIds = new Set<string>();
  private readonly changedIds = new Set<string>();
  private order: Slot[] = [];
  private columns: Slot[][] = [];
  private heights: number[] = [];
  private ncols = 0;
  private gap = 8;
  private gapUnit = 0.04;
  private shown = false;
  private ready = false;
  private composed = false;
  private loading = false;
  private more = true;
  private served = 0;
  private failedLoad = '';
  private content = false;
  private selecting = false;
  private anchor = '';
  private viewed: string;
  private hot: Card | null = null;
  private ticks = 0;
  private asks = 0;
  private flushTimer = 0;
  private posterTimer = 0;
  private gateTimer = 0;
  private stopLoading: (() => void) | null = null;
  private readonly watch: IntersectionObserver | null;
  private readonly endWatch: IntersectionObserver | null;

  constructor(private readonly opts: FeedOptions) {
    this.el = el(SHELL);
    this.body = q(this.el, '.fc-body');
    this.grid = q(this.el, '.fc-grid');
    this.flat = q(this.el, '.fc-flat');
    this.selbar = q(this.el, '.fc-selbar');
    this.selcount = q(this.el, '.fc-selcount');
    this.newbtn = q<HTMLButtonElement>(this.el, '.fc-newbtn');
    this.newtext = q(this.el, '.fc-newtext');
    this.tools = q(this.el, '.fc-tools');
    this.endLoad = q(this.el, '.fc-end-load');
    this.endFail = q(this.el, '.fc-end-fail');
    this.endMsg = q(this.el, '.fc-end-msg');
    this.viewed = lastViewed(opts.page);
    setAttr(this.el, 'data-page', opts.page);
    setAttr(this.el, 'role', 'region');
    setAttr(this.el, 'aria-label', t('Generated items'));
    for (let i = 0; i < MAX_COLS; i++) {
      const col = el('<div class="fc-col" role="presentation" hidden></div>');
      this.cols.push(col);
      this.grid.append(col);
    }
    setHidden(q(this.tools, '[data-tool="autoplay"]'), opts.mediaKind !== 'video');
    relabel(this.el);

    this.watch =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((hits) => this.onNear(hits), { root: this.el, rootMargin: '400px 0px' })
        : null;
    this.endWatch =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((hits) => this.onEnd(hits), { root: this.el, rootMargin: '0px 0px 400px 0px' })
        : null;
    this.endWatch?.observe(q(this.el, '.fc-end'));
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.measure()).observe(this.body);

    this.el.addEventListener('click', (ev) => this.onClick(ev));
    this.el.addEventListener('keydown', (ev) => this.onKey(ev));
    this.el.addEventListener('contextmenu', (ev) => this.onContext(ev));
    this.el.addEventListener('pointerover', (ev) => this.onOver(ev));
    this.el.addEventListener('pointerleave', () => this.cool());
    this.el.addEventListener(
      'scroll',
      () => {
        this.cool();
        if (this.visibleHeld() && this.el.scrollTop <= 1 && !stillMotion()) this.release();
      },
      { passive: true },
    );
    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.setInterval(() => this.tick(), TICK_MS);

    jobs.on('change', (job) => this.onJob(job));
    jobs.on('sync', () => this.onSync());
    onLibrary((e) => this.onLibraryEvent(e));
    onFeedPrefs(() => this.onPrefs());
    let lost = false;
    onConnection((s) => {
      if (s === 'retrying') lost = true;
      else if (s === 'open' && lost) {
        lost = false;
        void this.reloadHead();
      }
    }, false);
    onLanguage(() => {
      relabel(this.el);
      for (const s of this.order) {
        s.card.relabel();
        this.paint(s);
      }
      this.paintChrome();
    });

    this.paintChrome();
    this.applyView(false);
    void this.start();
  }

  get hasContent(): boolean {
    return this.content;
  }

  on(event: 'content', fn: (has: boolean) => void): () => void {
    return this.emitter.on(event, fn);
  }

  scrollToTop(): void {
    this.el.scrollTop = 0;
    this.release();
  }

  setClearance(px: number): void {
    setStyleVar(this.el, '--fc-feed-clear', `${Math.max(0, Math.round(px))}px`);
  }

  finished(): Media[] {
    const out: Media[] = [];
    for (const s of this.order) if (s.state === 'media' && s.media) out.push(s.media);
    return out;
  }

  markViewed(id: string): void {
    if (this.viewed === id) return;
    const before = this.byMedia.get(this.viewed);
    this.viewed = id;
    rememberViewed(this.opts.page, id);
    if (before) this.paint(before);
    const now = this.byMedia.get(id);
    if (now) this.paint(now);
  }

  private mine(job: Job): boolean {
    return job.kind === this.opts.jobKind && job.payload.page === this.opts.page;
  }

  private validMedia(m: Media): boolean {
    return m.kind === this.opts.mediaKind && m.source === 'generated';
  }

  private async start(): Promise<void> {
    this.gateTimer = window.setTimeout(() => this.compose([], ''), GATE_MS);
    try {
      const [page] = await Promise.all([listMedia({ kind: this.opts.mediaKind, source: 'generated', offset: 0, limit: PAGE }), primeJobs(), learnJobs()]);
      this.served = page.items.length;
      this.more = this.served < page.total && this.served > 0;
      if (this.composed) this.mergePage(page.items);
      else this.compose(page.items, '');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('The library could not be read.');
      if (this.composed) this.failedLoad = message;
      else this.compose([], message);
    }
  }

  private compose(items: Media[], problem: string): void {
    if (this.composed) return;
    this.composed = true;
    window.clearTimeout(this.gateTimer);
    this.failedLoad = problem;
    const all = jobs.list().filter((j) => this.mine(j));
    const entries: Array<{ sort: number; job?: Job; media?: Media }> = [];
    const now = Date.now();
    for (const job of all) {
      if (isActive(job)) entries.push({ sort: stamp(job.createdAt), job });
      else if ((job.status === 'failed' || job.status === 'timed_out') && now - stamp(job.updatedAt) < FAILED_SHOWN_MS) entries.push({ sort: stamp(job.createdAt), job });
    }
    const seen = new Set<string>();
    for (const m of this.ranked(items)) {
      if (!this.validMedia(m) || this.gone.has(m.id) || seen.has(m.id)) continue;
      seen.add(m.id);
      this.paged.add(m.id);
      entries.push({ sort: this.mediaSort(m), media: m });
    }
    entries.sort((a, b) => b.sort - a.sort);
    const built: Slot[] = [];
    for (const e of entries) built.push(...(e.job ? this.slotsForJob(e.job, all) : e.media ? [this.slotForMedia(e.media)] : []));
    this.order = built;
    for (const s of built) this.attachIndex(s);
    this.ready = true;
    if (this.shown) this.relayout();
    this.placeFlatAll();
    for (const s of built) this.paint(s);
    this.refreshContent();
    this.paintEnd();
    this.retriggerEnd();
    for (const id of this.early) void this.fetchOne(id);
    this.early.clear();
  }

  private jobOf(id: string | null): Born | undefined {
    return id ? (jobs.get(id) ?? known.get(id)) : undefined;
  }

  private mediaSort(m: Media): number {
    return stamp(this.jobOf(m.jobId)?.createdAt ?? m.createdAt);
  }

  private ranked(items: readonly Media[]): Media[] {
    const rank = (m: Media): number => this.jobOf(m.jobId)?.results.indexOf(m.id) ?? -1;
    return [...items].sort((a, b) => this.mediaSort(b) - this.mediaSort(a) || rank(a) - rank(b));
  }

  private mergePage(items: Media[]): void {
    const fresh = this.ranked(items).filter((m) => this.validMedia(m) && !this.byMedia.has(m.id) && !this.gone.has(m.id));
    for (const m of fresh) this.paged.add(m.id);
    const group = fresh.map((m) => this.slotForMedia(m));
    if (!group.length) return;
    this.glide(() => {
      const merged = [...this.order];
      for (const s of group) {
        const at = merged.findIndex((x) => x.sort < s.sort);
        merged.splice(at < 0 ? merged.length : at, 0, s);
      }
      this.order = merged;
      for (const s of group) {
        this.attachIndex(s);
        this.paint(s);
      }
      if (feedPrefs.view === 'list') this.placeFlatAll();
      else if (this.ncols) this.reflow();
    }, group.map((s) => s.card));
    this.refreshContent();
  }

  private appendPage(items: Media[]): void {
    const fresh = this.ranked(items).filter((m) => this.validMedia(m) && !this.byMedia.has(m.id) && !this.gone.has(m.id));
    for (const m of fresh) this.paged.add(m.id);
    this.insert(fresh.map((m) => this.slotForMedia(m)), 'bottom');
  }

  private slotsForJob(job: Job, siblings: readonly Job[]): Slot[] {
    const failed = job.status === 'failed' || job.status === 'timed_out';
    const n = failed ? 1 : slotCount(job, siblings);
    const sort = stamp(job.createdAt);
    const ratio = jobRatio(job, this.opts.mediaKind);
    const out: Slot[] = [];
    for (let i = 0; i < n; i++) out.push(this.makeSlot(`j:${job.id}:${i}`, failed ? 'failed' : 'pending', job.id, i, n, null, ratio, sort));
    return out;
  }

  private slotForMedia(m: Media): Slot {
    return this.makeSlot(`m:${m.id}`, 'media', m.jobId, 0, 1, m, mediaRatio(m), this.mediaSort(m));
  }

  private makeSlot(key: string, state: CardState, jobId: string | null, index: number, total: number, media: Media | null, ratio: number, sort: number): Slot {
    const card = new Card();
    card.onThumb = (c, first) => this.afterThumb(c, first);
    const slot: Slot = { key, card, state, jobId, index, total, media, ratio, sort, col: -1 };
    this.slotOf.set(card.el, slot);
    this.cardOf.set(card.frame, card);
    this.watch?.observe(card.frame);
    return slot;
  }

  private attachIndex(slot: Slot): void {
    this.slots.set(slot.key, slot);
    if (slot.jobId) {
      const list = this.byJob.get(slot.jobId) ?? [];
      if (!list.includes(slot)) list.push(slot);
      list.sort((a, b) => a.index - b.index);
      this.byJob.set(slot.jobId, list);
    }
    if (slot.media) this.byMedia.set(slot.media.id, slot);
  }

  private detachIndex(slot: Slot): void {
    if (this.slots.get(slot.key) === slot) this.slots.delete(slot.key);
    if (slot.jobId) {
      const list = this.byJob.get(slot.jobId);
      if (list) {
        const next = list.filter((s) => s !== slot);
        if (next.length) this.byJob.set(slot.jobId, next);
        else this.byJob.delete(slot.jobId);
      }
    }
    if (slot.media && this.byMedia.get(slot.media.id) === slot) this.byMedia.delete(slot.media.id);
  }

  private labelOf(job: Job): string {
    const provider = providerName(job.provider);
    const label = jobLabel(job);
    return provider && label ? `${label} · ${provider}` : label || provider;
  }

  private status(job: Job, now: number): Pick<CardView, 'stage' | 'clock' | 'percent' | 'bar' | 'progress'> {
    if (this.settling.has(job.id)) return { stage: t('Saving to your library'), clock: '', percent: '', bar: 'indeterminate', progress: 0 };
    const stage = stageOf(job);
    const position = queuePosition(job);
    let text: string;
    if (this.cancelling.has(job.id)) text = t('Cancelling');
    else if (job.status === 'queued' && job.error) text = t('Trying again');
    else if (stage === 'uploading') text = t('Uploading references');
    else if (stage === 'sending') text = sendingText(job);
    else if (stage === 'queued') text = position === null ? t('Waiting in queue') : position === 0 ? t('Next in line') : t('Waiting in queue · {n} ahead').replace('{n}', String(position));
    else if (stage === 'saving') text = t('Saving to your library');
    else if (stage === 'generating') text = t('Generating');
    else text = job.status === 'queued' ? t('Starting') : t('Working');
    const elapsed = Math.max(0, now - stamp(job.createdAt));
    let clock = span(elapsed);
    const expected = expectedSec(job);
    const working = stage === 'generating' || stage === '';
    if (expected && working && job.status === 'running') {
      const late = elapsed / 1000 > Math.max(expected * LONG_RUN, expected + LONG_RUN_SLACK_SEC);
      clock = `${clock} · ${late ? t('taking longer than usual') : usually(expected)}`;
    }
    const progress = jobProgress(job);
    if (progress !== null) return { stage: text, clock, percent: `${Math.round(progress * 100)}%`, bar: 'determinate', progress };
    return { stage: text, clock, percent: '', bar: 'indeterminate', progress: 0 };
  }

  private view(slot: Slot, now = Date.now()): CardView {
    const job = slot.jobId ? jobs.get(slot.jobId) : undefined;
    const m = slot.media;
    const v: CardView = {
      state: slot.state,
      kind: this.opts.mediaKind,
      ratio: slot.ratio,
      chip: '',
      prompt: '',
      model: '',
      when: '',
      whenTitle: '',
      stage: '',
      clock: '',
      percent: '',
      bar: 'none',
      progress: 0,
      details: true,
      canCancel: false,
      cancelling: false,
      reason: '',
      message: '',
      canRetry: false,
      retrying: false,
      canFetch: false,
      canRecreate: false,
      media: m,
      primary: [],
      cost: '',
      canAddKey: false,
      viewed: false,
      selected: false,
      selecting: this.selecting,
      ref: null,
      busy: false,
    };
    if (slot.state === 'media' && m) {
      const ts = stamp(m.createdAt);
      v.kind = m.kind;
      v.prompt = m.prompt ?? '';
      v.model = m.jobId ? (job ? this.labelOf(job) : (this.labels.get(m.jobId) ?? '')) : '';
      v.when = ago(ts, now);
      v.whenTitle = ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
      v.primary = primaryActions(m);
      v.canRecreate = !!(m.jobId || m.prompt);
      v.viewed = m.id === this.viewed;
      v.selected = this.selected.has(m.id);
      return v;
    }
    if (!job) return v;
    v.chip = slot.total > 1 ? `${slot.index + 1} / ${slot.total}` : '';
    v.details = slot.index === 0;
    v.prompt = v.details ? jobPrompt(job) : '';
    v.model = v.details ? this.labelOf(job) : '';
    v.ref = v.details ? referenceId(job) : null;
    if (slot.state === 'failed') {
      v.reason = failureLabel(job);
      v.message = failureMessage(job);
      v.when = ago(stamp(job.finishedAt ?? job.updatedAt), now);
      v.canRetry = Object.keys(requestOf(job)).length > 0;
      v.retrying = this.retrying.has(job.id);
      v.canFetch = canFetch(job);
      v.canRecreate = Object.keys(requestOf(job)).length > 0;
      v.canAddKey = needsKey(job);
      return v;
    }
    Object.assign(v, this.status(job, now));
    v.cost = v.details ? jobCost(job) : '';
    v.when = ago(stamp(job.createdAt), now);
    v.canCancel = v.details && !this.settling.has(job.id);
    v.cancelling = this.cancelling.has(job.id);
    v.busy = this.cancelling.has(job.id);
    return v;
  }

  private paint(slot: Slot): void {
    slot.card.paint(this.view(slot));
  }

  private tick(): void {
    if (document.hidden || !this.shown || !this.ready) return;
    this.ticks++;
    const now = Date.now();
    const whens = this.ticks % WHEN_EVERY === 0;
    for (const s of this.order) {
      if (s.state === 'pending') {
        const job = s.jobId ? jobs.get(s.jobId) : undefined;
        if (!job) continue;
        const st = this.status(job, now);
        s.card.paintClock(st.stage, st.clock, st.percent);
        s.card.paintBar(st);
        if (whens) s.card.paintWhen(ago(stamp(job.createdAt), now));
      } else if (whens && s.media) {
        s.card.paintWhen(ago(stamp(s.media.createdAt), now));
      }
    }
  }

  private canAdmit(items: readonly Held[]): boolean {
    if (this.order.length === 0 || !this.ready) return true;
    if (this.el.scrollTop > 1) return false;
    if (!stillMotion()) return true;
    return items.every((h) => {
      const job = h.jobId ? jobs.get(h.jobId) : undefined;
      return !!job && isActive(job);
    });
  }

  private arrive(item: Held): void {
    if (!this.canAdmit([item]) || this.visibleHeld() > 0) this.hold(item);
    else if (this.busy() || this.held.size > 0) this.park(item);
    else this.admit([item]);
  }

  private busy(): boolean {
    return this.gliding.size > 0 || performance.now() < this.glideUntil;
  }

  private visibleHeld(): number {
    let n = 0;
    for (const h of this.held.values()) if (!h.parked) n++;
    return n;
  }

  private park(item: Held): void {
    this.held.set(item.key, { ...item, parked: true });
    if (this.parkTimer) return;
    this.parkTimer = window.setTimeout(() => this.unpark(), Math.max(0, this.glideUntil - performance.now()) + GLIDE_SLACK_MS);
  }

  private unpark(): void {
    this.parkTimer = 0;
    const items = Array.from(this.held.values()).filter((h) => h.parked);
    if (!items.length) return;
    if (this.busy()) {
      this.parkTimer = window.setTimeout(() => this.unpark(), GLIDE_SLACK_MS);
      return;
    }
    if (this.canAdmit(items)) {
      for (const h of items) this.held.delete(h.key);
      this.admit(items);
      return;
    }
    for (const h of items) h.parked = false;
    this.paintNew();
  }

  private hold(item: Held): void {
    this.held.set(item.key, item);
    this.paintNew();
  }

  private heldCount(): number {
    let n = 0;
    for (const h of this.held.values()) {
      if (h.parked) continue;
      const job = h.jobId ? jobs.get(h.jobId) : undefined;
      n += job && isActive(job) ? slotCount(job, jobs.list().filter((j) => this.mine(j))) : 1;
    }
    return n;
  }

  private paintNew(): void {
    const n = this.heldCount();
    setHidden(this.newbtn, n === 0);
    if (n > 0) setText(this.newtext, tn(n, '{n} new item', '{n} new items'));
  }

  private release(): void {
    if (!this.held.size) return;
    const focused = document.activeElement === this.newbtn;
    const items = Array.from(this.held.values());
    this.held.clear();
    this.paintNew();
    this.admit(items);
    if (focused) this.order[0]?.card.focusAction();
  }

  private admit(items: readonly Held[]): void {
    const siblings = jobs.list().filter((j) => this.mine(j));
    const sorted = [...items].sort((a, b) => a.sort - b.sort);
    const made: Slot[][] = [];
    for (const h of sorted) {
      if (h.media) {
        if (this.byMedia.has(h.media.id) || this.gone.has(h.media.id)) continue;
        made.push([this.slotForMedia(h.media)]);
      } else if (h.jobId) {
        const job = jobs.get(h.jobId);
        if (!job || job.dismissed || this.byJob.has(job.id)) continue;
        made.push(this.slotsForJob(job, siblings));
      }
    }
    for (const group of made) this.insert(group, this.spotFor(group), true);
  }

  private spotFor(group: readonly Slot[]): Where {
    const at = this.order.findIndex((s) => s.sort < group[0].sort);
    if (at === 0 || this.order.length === 0) return 'top';
    return at < 0 ? 'bottom' : this.order[at - 1];
  }

  private insert(group: Slot[], where: Where, exact = false): void {
    if (!group.length) return;
    const fresh = group.map((s) => s.card);
    if (where === 'bottom') {
      this.order.push(...group);
      for (const s of group) {
        this.attachIndex(s);
        this.place(s, 'bottom');
        this.paint(s);
      }
    } else if (where === 'top') {
      this.order.unshift(...group);
      this.glide(() => {
        for (const s of group) {
          this.attachIndex(s);
          this.paint(s);
        }
        this.placeTopGroup(group);
      }, fresh);
    } else {
      const at = this.order.indexOf(where);
      this.order.splice(at < 0 ? this.order.length : at + 1, 0, ...group);
      this.glide(() => {
        let last: Slot = where;
        for (const s of group) {
          this.attachIndex(s);
          this.paint(s);
          this.place(s, last);
          last = s;
        }
        if (exact && this.ncols && feedPrefs.view !== 'list') this.reflow();
      }, fresh);
    }
    this.refreshContent();
  }

  private refreshContent(): void {
    const has = this.order.length > 0;
    setHidden(this.tools, !has);
    if (has === this.content) return;
    this.content = has;
    this.emitter.emit('content', has);
  }

  private glide(mutate: () => void, fresh: readonly Card[] = []): void {
    if (stillMotion() || typeof Element.prototype.animate !== 'function' || !this.shown || this.order.length > GLIDE_CAP) {
      mutate();
      return;
    }
    const before = new Map<Element, DOMRect>();
    for (const s of this.order) if (s.card.el.isConnected) before.set(s.card.el, s.card.el.getBoundingClientRect());
    for (const run of Array.from(this.gliding.values())) run.cancel();
    this.gliding.clear();
    mutate();
    const fresher = new Set<Element>(fresh.map((c) => c.el));
    for (const s of this.order) {
      const node = s.card.el;
      if (!node.isConnected) continue;
      const now = node.getBoundingClientRect();
      if (fresher.has(node)) {
        if (onScreen(now)) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: ease() });
        continue;
      }
      const was = before.get(node);
      if (!was) continue;
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      if (!(onScreen(was) || onScreen(now))) continue;
      const run = node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: ease() });
      this.gliding.set(node, run);
      this.glideUntil = performance.now() + GLIDE_MS + GLIDE_SLACK_MS;
      run.addEventListener('finish', () => {
        if (this.gliding.get(node) === run) this.gliding.delete(node);
      });
    }
  }

  private place(slot: Slot, where: Spot): void {
    if (feedPrefs.view === 'list') {
      if (where === 'bottom') this.flat.append(slot.card.el);
      else where.card.el.after(slot.card.el);
      return;
    }
    if (!this.ncols) return;
    this.placeColumn(slot, where);
  }

  private placeTopGroup(group: readonly Slot[]): void {
    if (feedPrefs.view === 'list') {
      this.flat.prepend(...group.map((s) => s.card.el));
      return;
    }
    if (!this.ncols) return;
    this.reflow();
  }

  private reflow(): void {
    const columns: Slot[][] = Array.from({ length: this.ncols }, () => []);
    const heights: number[] = Array.from({ length: this.ncols }, () => 0);
    for (const s of this.order) {
      let c = 0;
      for (let i = 1; i < this.ncols; i++) if (heights[i] < heights[c]) c = i;
      columns[c].push(s);
      heights[c] += this.hOf(s);
      s.col = c;
    }
    this.columns = columns;
    this.heights = heights;
    const focused = document.activeElement;
    columns.forEach((list, c) => {
      const host = this.cols[c];
      list.forEach((s, at) => {
        const spot = host.children[at] ?? null;
        if (spot !== s.card.el) host.insertBefore(s.card.el, spot);
      });
    });
    if (focused instanceof HTMLElement && focused !== document.activeElement && this.grid.contains(focused)) focused.focus({ preventScroll: true });
  }

  private hOf(slot: Slot): number {
    return 1 / slot.ratio + this.gapUnit;
  }

  private placeColumn(slot: Slot, where: Spot): void {
    let c = 0;
    let at = 0;
    if (where === 'bottom') {
      for (let i = 1; i < this.ncols; i++) if (this.heights[i] < this.heights[c]) c = i;
      at = this.columns[c].length;
    } else {
      c = where.col >= 0 && where.col < this.ncols ? where.col : 0;
      at = this.columns[c].indexOf(where) + 1;
    }
    const column = this.columns[c];
    const next = column[at];
    if (next) this.cols[c].insertBefore(slot.card.el, next.card.el);
    else this.cols[c].append(slot.card.el);
    column.splice(at, 0, slot);
    slot.col = c;
    this.heights[c] += this.hOf(slot);
  }

  private unplace(slot: Slot): void {
    if (slot.col >= 0 && slot.col < this.columns.length) {
      const column = this.columns[slot.col];
      const at = column.indexOf(slot);
      if (at >= 0) {
        column.splice(at, 1);
        this.heights[slot.col] -= this.hOf(slot);
      }
    }
    slot.col = -1;
    slot.card.el.remove();
  }

  private relayout(): void {
    this.columns = Array.from({ length: this.ncols }, () => []);
    this.heights = Array.from({ length: this.ncols }, () => 0);
    setStyleVar(this.grid, '--fc-cols', String(this.ncols));
    this.cols.forEach((c, i) => setHidden(c, i >= this.ncols));
    if (feedPrefs.view !== 'grid') return;
    for (const s of this.order) {
      s.col = -1;
      this.placeColumn(s, 'bottom');
    }
  }

  private placeFlatAll(): void {
    if (feedPrefs.view === 'list') this.flat.replaceChildren(...this.order.map((s) => s.card.el));
  }

  private applyView(scroll: boolean): void {
    const list = feedPrefs.view === 'list';
    setAttr(this.el, 'data-view', feedPrefs.view);
    setHidden(this.grid, list);
    setHidden(this.flat, !list);
    if (list) this.placeFlatAll();
    else if (this.ncols) this.relayout();
    if (scroll) this.el.scrollTop = 0;
  }

  private measure(): void {
    const style = getComputedStyle(this.body);
    const width = this.body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const was = this.shown;
    this.shown = width > 0;
    if (!this.shown) return;
    this.gap = parseFloat(getComputedStyle(this.grid).columnGap) || 8;
    const n = Math.min(MAX_COLS, Math.max(MIN_COLS, Math.floor((width + this.gap) / (MIN_COL_W + this.gap))));
    const colWidth = (width - (n - 1) * this.gap) / n;
    this.gapUnit = colWidth > 0 ? this.gap / colWidth : 0.04;
    if (n !== this.ncols) {
      this.ncols = n;
      if (this.ready) this.relayout();
    } else if (!was && this.ready && feedPrefs.view === 'grid' && this.columns.length !== n) {
      this.relayout();
    }
    if (!was) this.retriggerEnd();
  }

  private onPrefs(): void {
    const view = this.el.dataset.view;
    if (view !== feedPrefs.view) this.applyView(true);
    this.paintChrome();
  }

  private paintChrome(): void {
    for (const b of Array.from(this.el.querySelectorAll<HTMLElement>('.fc-tool'))) {
      const tool = b.dataset.tool;
      const on = tool === 'grid' ? feedPrefs.view === 'grid' : tool === 'list' ? feedPrefs.view === 'list' : tool === 'autoplay' ? feedPrefs.autoplay : tool === 'select' ? this.selecting : false;
      setClass(b, 'is-active', on);
      setAttr(b, 'aria-pressed', String(on));
    }
    setHidden(this.selbar, !this.selecting);
    const n = this.selected.size;
    setText(this.selcount, tn(n, '{n} selected', '{n} selected'));
    for (const b of Array.from(this.selbar.querySelectorAll<HTMLElement>('[data-tool="download"], [data-tool="delete"], [data-tool="board"], [data-tool="tag"]'))) setAttr(b, 'aria-disabled', n === 0 ? 'true' : null);
    setClass(this.el, 'is-selecting', this.selecting);
    this.paintNew();
  }

  private setSelecting(on: boolean): void {
    if (this.selecting === on) return;
    this.selecting = on;
    if (!on) {
      this.selected.clear();
      this.anchor = '';
    }
    for (const s of this.order) if (s.state === 'media') this.paint(s);
    this.paintChrome();
  }

  private pick(slot: Slot, range: boolean): void {
    const m = slot.media;
    if (!m) return;
    if (range && this.anchor && this.anchor !== m.id) {
      const ids = this.order.filter((s) => s.state === 'media' && s.media).map((s) => (s.media as Media).id);
      const from = ids.indexOf(this.anchor);
      const to = ids.indexOf(m.id);
      if (from >= 0 && to >= 0) {
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) this.selected.add(ids[i]);
        for (const s of this.order) if (s.state === 'media') this.paint(s);
        this.paintChrome();
        return;
      }
    }
    if (!this.selected.delete(m.id)) this.selected.add(m.id);
    this.anchor = m.id;
    this.paint(slot);
    this.paintChrome();
  }

  private onClick(ev: MouseEvent): void {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;
    const tool = target.closest<HTMLElement>('[data-tool]');
    if (tool && this.el.contains(tool)) {
      this.onTool(tool.dataset.tool ?? '', tool);
      return;
    }
    if (target.closest('.fc-end-retry')) {
      this.failedLoad = '';
      this.paintEnd();
      void this.loadMore();
      return;
    }
    const cardEl = target.closest<HTMLElement>('.fc-card');
    const slot = cardEl ? this.slotOf.get(cardEl) : undefined;
    if (!cardEl || !slot) return;
    const button = target.closest<HTMLElement>('[data-act]');
    if (button) {
      if (button.getAttribute('aria-disabled') === 'true') return;
      this.perform((button.dataset.act ?? '') as FeedAction, slot);
      return;
    }
    if (target.closest('.fc-open') && slot.state === 'media' && slot.media) {
      if (this.selecting) this.pick(slot, ev.shiftKey);
      else this.perform('open', slot);
    }
  }

  private onTool(tool: string, node: HTMLElement): void {
    if (node.getAttribute('aria-disabled') === 'true') return;
    if (tool === 'grid' || tool === 'list') setFeedView(tool);
    else if (tool === 'autoplay') {
      setFeedAutoplay(!feedPrefs.autoplay);
      if (!feedPrefs.autoplay) this.cool();
    } else if (tool === 'select') this.setSelecting(!this.selecting);
    else if (tool === 'done') this.setSelecting(false);
    else if (tool === 'new') {
      this.scrollToTop();
    } else if (tool === 'download') {
      void saveMedia(Array.from(this.selected)).then(() => this.setSelecting(false));
    } else if (tool === 'delete') {
      void this.deleteMedia(Array.from(this.selected));
    } else if (tool === 'board' || tool === 'tag') {
      const picked = this.order.filter((s) => s.media && this.selected.has(s.media.id)).map((s) => s.media as Media);
      void (tool === 'board' ? addListToBoard(picked) : tagMedia(picked)).then(() => this.setSelecting(false));
    }
  }

  private onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape' && this.selecting && !ev.defaultPrevented && !ev.isComposing) {
      ev.preventDefault();
      this.setSelecting(false);
    }
  }

  private onOver(ev: PointerEvent): void {
    if (ev.pointerType === 'touch' || !feedPrefs.autoplay || this.opts.mediaKind !== 'video' || stillMotion()) return;
    const target = ev.target instanceof Element ? ev.target.closest<HTMLElement>('.fc-card') : null;
    const slot = target ? this.slotOf.get(target) : undefined;
    if (!slot || slot.card === this.hot) return;
    this.cool();
    if (slot.state !== 'media' || this.selecting) return;
    this.hot = slot.card;
    slot.card.startHover();
  }

  private cool(): void {
    if (!this.hot) return;
    this.hot.stopHover();
    this.hot = null;
  }

  private perform(action: FeedAction, slot: Slot): void {
    const job = slot.jobId ? jobs.get(slot.jobId) : undefined;
    const media = slot.media ?? undefined;
    if (action === 'open') {
      if (!media) return;
      this.markViewed(media.id);
      this.opts.onAction('open', { media, job });
    } else if (action === 'recreate') {
      void recreateFrom(media, job);
    } else if (action === 'more') {
      if (media) this.menuFor(slot, null);
    } else if (action === 'add-key') {
      this.opts.onAction('add-key', { media, job });
    } else if (action === 'delete') {
      if (media) void this.deleteMedia([media.id]);
    } else if (action === 'copy-prompt' && !media) {
      const text = job ? jobPrompt(job) : '';
      if (text) void this.copy(text);
    } else if (action === 'cancel') {
      if (job) void this.cancel(job);
    } else if (action === 'dismiss') {
      if (job) void this.dismiss(job);
    } else if (action === 'fetch') {
      if (job) void this.fetchAgain(job);
    } else if (action === 'retry') {
      if (job) void this.retry(job);
    } else if (media) {
      void runResultAction(action, media, job);
    }
  }

  private menuFor(slot: Slot, at: { x: number; y: number } | null): void {
    const media = slot.media;
    if (!media || slot.state !== 'media') return;
    const more = slot.card.el.querySelector<HTMLElement>('[data-act="more"]');
    const r = more && !at ? more.getBoundingClientRect() : null;
    const x = at ? at.x : r ? r.right : 0;
    const y = at ? at.y : r ? r.bottom + 4 : 0;
    const job = slot.jobId ? jobs.get(slot.jobId) : undefined;
    openResultMenu(media, x, y, { job, skip: at ? [] : primaryActions(media), returnTo: more ?? slot.card.el, run: (id) => this.perform(id, slot) });
  }

  private onContext(ev: MouseEvent): void {
    const cardEl = ev.target instanceof Element ? ev.target.closest<HTMLElement>('.fc-card') : null;
    const slot = cardEl ? this.slotOf.get(cardEl) : undefined;
    if (!slot || slot.state !== 'media' || this.selecting) return;
    ev.preventDefault();
    this.menuFor(slot, { x: ev.clientX, y: ev.clientY });
  }

  private async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('Prompt copied.'), 'success', { key: 'feed-copy' });
    } catch {
      toast(t('The prompt could not be copied.'), 'error', { key: 'feed-copy' });
    }
  }

  private async cancel(job: Job): Promise<void> {
    if (this.cancelling.has(job.id)) return;
    this.cancelling.add(job.id);
    this.repaintJob(job.id);
    try {
      await jobs.cancel(job.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: `feed-cancel:${job.id}` });
    } finally {
      this.cancelling.delete(job.id);
      this.repaintJob(job.id);
    }
  }

  private async dismiss(job: Job): Promise<void> {
    try {
      await jobs.dismiss(job.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: `feed-dismiss:${job.id}` });
    }
  }

  private async fetchAgain(job: Job): Promise<void> {
    if (this.retrying.has(job.id)) return;
    this.retrying.add(job.id);
    this.repaintJob(job.id);
    try {
      await jobs.resume(job.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: `feed-retry:${job.id}` });
    } finally {
      this.retrying.delete(job.id);
      this.repaintJob(job.id);
    }
  }

  private async retry(job: Job): Promise<void> {
    const request = requestOf(job) as unknown as GenerateRequest;
    if (!request.model || this.retrying.has(job.id)) return;
    this.retrying.add(job.id);
    this.repaintJob(job.id);
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      if (!(await affordable(request))) return;
      const made = (await generate({ ...request, clientRequestId: id })).jobs;
      this.scrollToTop();
      await this.appeared(made.map((j) => j.id));
      await this.dismiss(job);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The request could not be sent.'), 'error', { key: `feed-retry:${job.id}` });
    } finally {
      this.retrying.delete(job.id);
      this.repaintJob(job.id);
    }
  }

  private appeared(ids: string[]): Promise<void> {
    const waiting = new Set(ids);
    const check = (): void => {
      for (const id of Array.from(waiting)) if (this.byJob.has(id) || this.held.has(`j:${id}`)) waiting.delete(id);
    };
    check();
    if (!waiting.size) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = (): void => {
        window.clearTimeout(timer);
        off();
        resolve();
      };
      const timer = window.setTimeout(finish, APPEAR_MS);
      const off = jobs.on('change', () => {
        check();
        if (!waiting.size) finish();
      });
    });
  }

  private async deleteMedia(ids: string[]): Promise<void> {
    const done = await confirmAndDelete(ids);
    if (done.length) this.dropMedia(done);
  }

  private repaintJob(jobId: string): void {
    for (const s of this.byJob.get(jobId) ?? []) this.paint(s);
  }

  private onJob(job: Job): void {
    if (!this.mine(job)) return;
    if (job.dismissed) {
      this.dropJob(job.id);
      return;
    }
    if (!this.ready) return;
    const own = this.byJob.get(job.id);
    if (own) {
      this.updateTracked(job, own);
      return;
    }
    const heldKey = `j:${job.id}`;
    if (this.held.has(heldKey)) {
      if (job.status === 'cancelled' || job.status === 'succeeded') {
        this.held.delete(heldKey);
        this.paintNew();
        if (job.status === 'succeeded') void this.adoptResults(job);
      } else this.paintNew();
      return;
    }
    if (isActive(job)) this.arrive({ key: heldKey, sort: stamp(job.createdAt), jobId: job.id });
    else if (job.status === 'failed' || job.status === 'timed_out') {
      if (Date.now() - stamp(job.updatedAt) < FAILED_SHOWN_MS) this.arrive({ key: heldKey, sort: stamp(job.createdAt), jobId: job.id });
    } else if (job.status === 'succeeded' && !jobs.syncing && Date.now() - stamp(job.finishedAt ?? job.updatedAt) < 120000) {
      void this.adoptResults(job);
    }
  }

  private onSync(): void {
    if (!this.ready) return;
    for (const job of jobs.list()) if (this.mine(job)) this.onJob(job);
  }

  private updateTracked(job: Job, slots: Slot[]): void {
    if (isActive(job)) {
      for (const s of slots) if (s.state === 'failed') s.state = 'pending';
      this.repaintJob(job.id);
      return;
    }
    const pending = slots.filter((s) => s.state === 'pending');
    if (job.status === 'succeeded') {
      void this.settle(job);
      return;
    }
    const bound = slots.some((s) => s.state === 'media');
    if (!pending.length) {
      this.repaintJob(job.id);
      return;
    }
    if (job.status === 'failed' || job.status === 'timed_out') {
      if (bound || !Object.keys(job.payload).length) {
        this.removeSlots(pending);
        return;
      }
      const first = pending[0];
      first.state = 'failed';
      this.paint(first);
      this.removeSlots(pending.slice(1));
      return;
    }
    this.removeSlots(pending);
  }

  private async settle(job: Job): Promise<void> {
    if (this.settling.has(job.id)) return;
    this.settling.add(job.id);
    this.repaintJob(job.id);
    const found = (await this.resultsOf(job)).filter((m) => m.kind === this.opts.mediaKind && !this.gone.has(m.id));
    this.settling.delete(job.id);
    const slots = this.byJob.get(job.id) ?? [];
    const free = slots.filter((s) => s.state === 'pending');
    const fresh = found.filter((m) => !this.byMedia.has(m.id));
    const take = Math.min(free.length, fresh.length);
    this.glide(() => {
      for (let i = 0; i < take; i++) this.bind(free[i], fresh[i]);
    });
    const rest = free.slice(take);
    if (rest.length) this.removeSlots(rest);
    const extra = fresh.slice(take);
    if (extra.length) {
      const last = (this.byJob.get(job.id) ?? []).slice(-1)[0];
      this.insert(extra.map((m) => this.slotForMedia(m)), last ?? 'top');
    }
    this.repaintJob(job.id);
    this.refreshContent();
  }

  private bind(slot: Slot, media: Media): void {
    this.slots.delete(slot.key);
    slot.key = `m:${media.id}`;
    slot.media = media;
    slot.state = 'media';
    this.slots.set(slot.key, slot);
    this.byMedia.set(media.id, slot);
    const real = mediaRatio(media);
    if (Math.abs(real / slot.ratio - 1) > RATIO_TOL) this.reshape(slot, real);
    this.paint(slot);
  }

  private reshape(slot: Slot, ratio: number): void {
    if (slot.col >= 0 && slot.col < this.heights.length) this.heights[slot.col] += 1 / ratio - 1 / slot.ratio;
    slot.ratio = ratio;
  }

  private async adoptResults(job: Job): Promise<void> {
    for (const m of await this.resultsOf(job)) if (m.kind === this.opts.mediaKind && !this.byMedia.has(m.id)) this.libraryMedia(m);
  }

  private async resultsOf(job: Job): Promise<Media[]> {
    const want = job.results.filter((id) => !this.gone.has(id));
    const have = new Map<string, Media>();
    for (const id of want) {
      const m = this.byMedia.get(id)?.media;
      if (m) have.set(id, m);
    }
    if (want.some((id) => !have.has(id))) {
      const page = await listMedia({ kind: this.opts.mediaKind, source: 'generated', jobId: job.id, limit: Math.min(LIST_MAX, want.length) }).catch(() => null);
      for (const m of page?.items ?? []) have.set(m.id, m);
    }
    return want.flatMap((id) => {
      const m = have.get(id);
      return m ? [m] : [];
    });
  }

  private dropJob(jobId: string): void {
    this.held.delete(`j:${jobId}`);
    this.paintNew();
    const slots = (this.byJob.get(jobId) ?? []).filter((s) => s.state !== 'media');
    if (slots.length) this.removeSlots(slots);
  }

  private dropMedia(ids: string[]): void {
    const slots: Slot[] = [];
    for (const id of ids) {
      this.gone.add(id);
      this.held.delete(`m:${id}`);
      this.selected.delete(id);
      if (this.paged.delete(id)) this.served = Math.max(0, this.served - 1);
      const s = this.byMedia.get(id);
      if (s) slots.push(s);
    }
    this.paintNew();
    this.removeSlots(slots);
    this.paintChrome();
  }

  private removeSlots(slots: Slot[]): void {
    if (!slots.length) return;
    const gone = new Set(slots);
    const focused = slots.find((s) => s.card.el.contains(document.activeElement));
    const neighbour = focused ? this.order[this.order.indexOf(focused) + 1] ?? this.order[this.order.indexOf(focused) - 1] : undefined;
    this.glide(() => {
      for (const s of slots) {
        this.unplace(s);
        this.detachIndex(s);
        this.watch?.unobserve(s.card.frame);
        this.posters.delete(s.card);
        if (this.hot === s.card) this.hot = null;
        s.card.destroy();
      }
      this.order = this.order.filter((s) => !gone.has(s));
    });
    if (neighbour && !gone.has(neighbour)) neighbour.card.focusAction();
    this.refreshContent();
  }

  private onLibraryEvent(e: LibraryEvent): void {
    if (e.op === 'removed') {
      this.dropMedia([e.id]);
      return;
    }
    if (!this.ready) {
      this.early.add(e.id);
      return;
    }
    if (e.op === 'added') {
      this.gone.delete(e.id);
      this.addedIds.add(e.id);
    } else {
      this.changedIds.add(e.id);
    }
    window.clearTimeout(this.flushTimer);
    this.flushTimer = window.setTimeout(() => void this.flush(), FLUSH_MS);
  }

  private async flush(): Promise<void> {
    const ids = Array.from(new Set([...this.addedIds, ...this.changedIds]));
    this.addedIds.clear();
    this.changedIds.clear();
    if (!ids.length || ids.length > FLUSH_MAX) {
      if (ids.length > FLUSH_MAX) await this.reloadHead();
      return;
    }
    await Promise.all(ids.map((id) => this.fetchOne(id)));
  }

  private async fetchOne(id: string): Promise<void> {
    if (this.gone.has(id)) return;
    const m = await getMedia(id).catch((err: unknown) => {
      if (err instanceof ApiError && err.status === 404) this.gone.add(id);
      return null;
    });
    if (m) this.libraryMedia(m);
  }

  private libraryMedia(m: Media): void {
    if (m.kind !== this.opts.mediaKind || this.gone.has(m.id)) return;
    const known = this.byMedia.get(m.id);
    if (known) {
      known.media = m;
      this.paint(known);
      return;
    }
    if (m.jobId) {
      const slots = this.byJob.get(m.jobId);
      const free = slots?.find((s) => s.state === 'pending');
      if (free) {
        this.glide(() => this.bind(free, m));
        return;
      }
      if (slots && slots.length) {
        const last = slots[slots.length - 1];
        this.insert([this.slotForMedia(m)], last);
        return;
      }
      if (this.held.delete(`j:${m.jobId}`)) this.paintNew();
    }
    if (!this.validMedia(m)) return;
    this.arrive({ key: `m:${m.id}`, sort: this.mediaSort(m), media: m });
  }

  private async reloadHead(): Promise<void> {
    try {
      const page = await listMedia({ kind: this.opts.mediaKind, source: 'generated', offset: 0, limit: PAGE });
      for (const m of page.items) if (this.validMedia(m) && !this.byMedia.has(m.id) && !this.gone.has(m.id)) this.libraryMedia(m);
    } catch {
      return;
    }
  }

  private onEnd(hits: IntersectionObserverEntry[]): void {
    if (hits.some((h) => h.isIntersecting)) void this.loadMore();
  }

  private retriggerEnd(): void {
    const end = q(this.el, '.fc-end');
    this.endWatch?.unobserve(end);
    this.endWatch?.observe(end);
  }

  private async loadMore(): Promise<void> {
    if (!this.ready || !this.more || this.loading || this.failedLoad || !this.shown) return;
    this.loading = true;
    this.stopLoading = delayedIndicator(
      () => setHidden(this.endLoad, false),
      () => setHidden(this.endLoad, true),
    );
    try {
      const page = await listMedia({ kind: this.opts.mediaKind, source: 'generated', offset: this.served, limit: PAGE });
      this.served += page.items.length;
      this.more = this.served < page.total && page.items.length > 0;
      this.appendPage(page.items);
    } catch (err) {
      this.failedLoad = err instanceof ApiError ? err.message : t('The library could not be read.');
    } finally {
      this.loading = false;
      this.stopLoading?.();
      this.stopLoading = null;
      this.paintEnd();
      if (this.more && !this.failedLoad) window.requestAnimationFrame(() => this.retriggerEnd());
    }
  }

  private paintEnd(): void {
    setHidden(this.endFail, !this.failedLoad);
    setText(this.endMsg, this.failedLoad);
  }

  private onNear(hits: IntersectionObserverEntry[]): void {
    for (const hit of hits) {
      const card = this.cardOf.get(hit.target);
      if (!card) continue;
      card.setNear(hit.isIntersecting);
      if (hit.isIntersecting) this.wantLabel(card);
    }
  }

  private wantLabel(card: Card): void {
    const id = card.media?.jobId;
    if (!id || this.labels.has(id) || this.asking.has(id) || jobs.get(id)) return;
    this.asking.add(id);
    this.askQueue.push(id);
    this.pumpLabels();
  }

  private pumpLabels(): void {
    while (this.asks < LABEL_JOBS && this.askQueue.length) {
      const id = this.askQueue.shift() as string;
      this.asks++;
      getJob(id)
        .then((job) => this.labels.set(id, this.labelOf(job)))
        .catch(() => this.labels.set(id, ''))
        .finally(() => {
          this.asks--;
          this.asking.delete(id);
          for (const s of this.order) if (s.media?.jobId === id) this.paint(s);
          this.pumpLabels();
        });
    }
  }

  private afterThumb(card: Card, first: boolean): void {
    const m = card.media;
    if (!first || !m || m.kind !== 'video' || this.posters.has(card)) return;
    void this.posterReady(m.id, false).then((ready) => {
      if (ready || card.media?.id !== m.id) return;
      const now = Date.now();
      this.posters.set(card, { since: now, due: now + (posterDelay(0) ?? POSTER_PUMP_MS), tries: 0 });
      this.pumpPosters();
    });
  }

  private async posterReady(id: string, fresh: boolean, bust = 0): Promise<boolean> {
    try {
      const url = bust ? `${mediaThumbUrl(id, THUMB_W)}&r=${bust}` : mediaThumbUrl(id, THUMB_W);
      const res = await fetch(url, { cache: fresh ? 'no-store' : 'default' });
      return res.ok && (res.headers.get('cache-control') ?? '').includes('immutable');
    } catch {
      return false;
    }
  }

  private pumpPosters(): void {
    if (this.posterTimer || !this.posters.size) return;
    this.posterTimer = window.setInterval(() => {
      if (!this.posters.size) {
        window.clearInterval(this.posterTimer);
        this.posterTimer = 0;
        return;
      }
      if (document.hidden) return;
      const now = Date.now();
      for (const [card, state] of Array.from(this.posters)) {
        if (state.due > now) continue;
        const id = card.media?.id;
        if (!id || !card.el.isConnected) {
          this.posters.delete(card);
          continue;
        }
        const wait = posterDelay(now - state.since);
        if (wait === null) {
          this.posters.delete(card);
          continue;
        }
        state.due = now + wait;
        state.tries++;
        void this.posterReady(id, true, state.tries).then((ready) => {
          if (!ready || card.media?.id !== id) return;
          this.posters.delete(card);
          card.reload(`${mediaThumbUrl(id, THUMB_W)}&r=${state.tries}`);
        });
      }
    }, POSTER_PUMP_MS);
  }

  private onVisibility(): void {
    if (document.hidden) {
      this.cool();
      return;
    }
    const now = Date.now();
    for (const state of this.posters.values()) if (state.due > now + 1000) state.due = now + 1000;
  }
}
