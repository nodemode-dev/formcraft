import '../styles/status.css';
import '../styles/characters.css';
import { isActive, jobs } from '../engine/jobs';
import type { Job, JobStatus } from '../io/api';
import { anyDialogOpen } from './dialogs';
import { el, patchList, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle } from './dom';
import { jobPrompt } from './feed/model';
import { onLanguage, relabel, t, tn } from './i18n';
import { icon } from './icons';
import { toast } from './toasts';

const STATE_WORD: Record<JobStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
  timed_out: 'Timed out',
};

const MARK: Record<JobStatus, string> = {
  queued: 'history',
  running: 'loading',
  succeeded: 'check',
  failed: 'error',
  cancelled: 'stop',
  timed_out: 'warning',
};

const STATUSES = Object.keys(MARK) as JobStatus[];

const FOCUSABLE = 'button:not(:disabled)';

export interface Tally {
  running: number;
  queued: number;
  failed: number;
  finished: number;
  total: number;
  value: number | null;
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

export function tally(list: readonly Job[]): Tally {
  let running = 0;
  let queued = 0;
  let failed = 0;
  let finished = 0;
  let known = 0;
  let sum = 0;
  for (const j of list) {
    if (j.status === 'running') {
      running++;
      if (typeof j.progress === 'number' && Number.isFinite(j.progress)) {
        known++;
        sum += clamp(j.progress);
      }
    } else if (j.status === 'queued') {
      queued++;
    } else {
      finished++;
      if (j.status === 'failed' || j.status === 'timed_out') failed++;
    }
  }
  return { running, queued, failed, finished, total: list.length, value: running > 0 && known === running ? sum / running : null };
}

function span(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return t('{n} s').replace('{n}', String(s));
  const m = Math.floor(s / 60);
  if (m < 60) return t('{m} m {s} s').replace('{m}', String(m)).replace('{s}', String(s % 60).padStart(2, '0'));
  return t('{h} h {m} m').replace('{h}', String(Math.floor(m / 60))).replace('{m}', String(m % 60).padStart(2, '0'));
}

function clock(job: Job, now: number): string {
  const from = Date.parse((job.status === 'queued' ? job.createdAt : job.startedAt) ?? job.createdAt);
  const to = isActive(job) ? now : Date.parse(job.finishedAt ?? job.updatedAt);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return '';
  return span(Math.max(0, to - from));
}

interface Parts {
  row: HTMLElement;
  glyphs: Record<JobStatus, HTMLElement>;
  name: HTMLElement;
  time: HTMLElement;
  prompt: HTMLElement;
  state: HTMLElement;
  bar: HTMLElement;
  pct: HTMLElement;
  err: HTMLElement;
  act: HTMLButtonElement;
}

const SHELL =
  '<div class="cv-jobs" role="dialog" aria-label="Jobs" tabindex="-1" hidden>' +
  '<div class="cv-jobs-head"><span class="cv-jobs-title" data-en="Jobs">Jobs</span><span class="cv-jobs-count"></span>' +
  `<button class="cv-icon-btn cv-jobs-close" type="button" data-en-title="Close" title="Close" aria-label="Close">${icon('close', 16)}</button></div>` +
  '<div class="cv-jobs-body"><ul class="cv-jobs-list"></ul>' +
  '<p class="cv-jobs-empty" data-en="No jobs yet. Anything you generate or import shows up here."></p></div>' +
  '<div class="cv-jobs-foot"><span class="cv-jobs-note" aria-live="polite"></span>' +
  '<button class="cv-btn cv-jobs-clear" type="button" data-en="Dismiss finished">Dismiss finished</button></div></div>';

const GLYPHS = STATUSES.map((s) => `<span class="cv-jobs-glyph" data-mark="${s}" hidden>${icon(MARK[s], 16)}</span>`).join('');

const ROW =
  `<li class="cv-jobs-row"><span class="cv-jobs-mark">${GLYPHS}</span><div class="cv-jobs-main">` +
  '<div class="cv-jobs-line"><span class="cv-jobs-name"></span><span class="cv-jobs-time"></span></div>' +
  '<p class="cv-jobs-prompt" hidden></p>' +
  '<div class="cv-jobs-sub"><span class="cv-jobs-state"></span>' +
  '<span class="cv-bar cv-jobs-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" hidden><i></i><b></b></span>' +
  '<span class="cv-jobs-pct"></span></div><p class="cv-jobs-err"></p></div>' +
  '<button class="cv-btn cv-jobs-act" type="button"></button></li>';

export class JobsList {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly count: HTMLElement;
  private readonly note: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly close: HTMLButtonElement;
  private readonly rows = new Map<string, Parts>();
  private readonly pending = new Set<string>();
  private clearing = false;
  private offline = false;
  private frame = 0;
  private placing = 0;
  private ticker = 0;

  constructor(
    private readonly anchor: HTMLElement,
    private readonly also: readonly HTMLElement[] = [],
    private readonly onToggle: (open: boolean) => void = () => undefined,
  ) {
    this.root = el(SHELL);
    this.list = q(this.root, '.cv-jobs-list');
    this.empty = q(this.root, '.cv-jobs-empty');
    this.count = q(this.root, '.cv-jobs-count');
    this.note = q(this.root, '.cv-jobs-note');
    this.clear = q(this.root, '.cv-jobs-clear');
    this.close = q(this.root, '.cv-jobs-close');
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.root);
    relabel(this.root);
    this.list.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.cv-jobs-act') : null;
      const id = btn?.closest<HTMLElement>('.cv-jobs-row')?.dataset.key;
      if (!btn || !id || btn.getAttribute('aria-disabled') === 'true') return;
      void this.run(btn.dataset.act === 'cancel' ? 'cancel' : 'dismiss', id);
    });
    this.clear.addEventListener('click', () => {
      if (this.clear.getAttribute('aria-disabled') !== 'true') void this.dismissAll();
    });
    this.close.addEventListener('click', () => this.hide(true));
    this.root.addEventListener('keydown', this.onTab);
    jobs.on('change', () => this.queue());
    jobs.on('sync', () => this.queue());
    onLanguage(() => {
      relabel(this.root);
      this.queue();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    if (this.isOpen) this.hide(true);
    else this.show();
  }

  show(): void {
    if (this.isOpen) return;
    relabel(this.root);
    this.root.hidden = false;
    setClass(document.documentElement, 'has-jobs-open', true);
    this.place();
    this.sync();
    document.addEventListener('pointerdown', this.onOutside, true);
    document.addEventListener('keydown', this.onEscape, true);
    window.addEventListener('resize', this.onResize);
    this.ticker = window.setInterval(this.tick, 1000);
    this.root.focus({ preventScroll: true });
    this.onToggle(true);
  }

  hide(restore = false): void {
    if (!this.isOpen) return;
    const inside = this.root.contains(document.activeElement);
    this.root.hidden = true;
    setClass(document.documentElement, 'has-jobs-open', false);
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('keydown', this.onEscape, true);
    window.removeEventListener('resize', this.onResize);
    window.clearInterval(this.ticker);
    this.ticker = 0;
    this.onToggle(false);
    if (restore && inside && this.anchor.isConnected) this.anchor.focus({ preventScroll: true });
  }

  setOffline(offline: boolean): void {
    if (this.offline === offline) return;
    this.offline = offline;
    this.queue();
  }

  private place(): void {
    const r = this.anchor.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    setStyleVar(this.root, 'right', `${Math.max(8, Math.round(window.innerWidth - r.right))}px`);
    setStyleVar(this.root, 'bottom', `${Math.max(8, Math.round(window.innerHeight - r.top + 6))}px`);
  }

  private readonly onResize = (): void => {
    if (this.placing) return;
    this.placing = requestAnimationFrame(() => {
      this.placing = 0;
      if (this.isOpen) this.place();
    });
  };

  private readonly onOutside = (e: PointerEvent): void => {
    const target = e.target;
    if (!(target instanceof Node)) return;
    if (this.root.contains(target) || this.anchor.contains(target) || this.also.some((n) => n.contains(target))) return;
    this.hide(false);
  };

  private readonly onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const at = document.activeElement;
    const inside = !!at && this.root.contains(at);
    const free = !at || at === document.body || this.anchor.contains(at);
    if (!inside && (!free || anyDialogOpen())) return;
    e.preventDefault();
    e.stopPropagation();
    this.hide(true);
  };

  private readonly onTab = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab') return;
    const stops = Array.from(this.root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => !n.hidden && n.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === this.root)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  private readonly tick = (): void => {
    if (document.hidden) return;
    const now = Date.now();
    for (const [id, p] of this.rows) {
      const job = jobs.get(id);
      if (job && isActive(job)) setText(p.time, clock(job, now));
    }
  };

  private queue(): void {
    if (!this.isOpen || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.sync();
    });
  }

  private async run(kind: 'cancel' | 'dismiss', id: string): Promise<void> {
    if (this.pending.has(id)) return;
    this.pending.add(id);
    this.repaint(id);
    try {
      if (kind === 'cancel') await jobs.cancel(id);
      else await jobs.dismiss(id);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: `jobs:${kind}:${id}` });
    } finally {
      this.pending.delete(id);
      this.repaint(id);
    }
  }

  private async dismissAll(): Promise<void> {
    if (this.clearing) return;
    this.clearing = true;
    this.sync();
    try {
      await jobs.dismissFinished();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: 'jobs:dismiss-finished' });
    } finally {
      this.clearing = false;
      this.sync();
    }
  }

  private repaint(id: string): void {
    const parts = this.rows.get(id);
    const job = jobs.get(id);
    if (parts && job && this.isOpen) this.paint(parts, job);
  }

  private sync(): void {
    if (!this.isOpen) return;
    const all = jobs.list();
    const at = document.activeElement;
    const held = at instanceof Element ? at.closest<HTMLElement>('.cv-jobs-row') : null;
    const near = held && this.list.contains(held)
      ? [held.nextElementSibling, held.previousElementSibling].map((n) => (n as HTMLElement | null)?.dataset.key ?? '')
      : null;
    const keep = new Set(all.map((j) => j.id));
    for (const [id, p] of this.rows) {
      if (keep.has(id)) continue;
      p.row.remove();
      this.rows.delete(id);
      this.pending.delete(id);
    }
    patchList<Job>(this.list, all, {
      key: (j) => j.id,
      create: (j) => this.build(j),
      update: (_node, j) => {
        const parts = this.rows.get(j.id);
        if (parts) this.paint(parts, j);
      },
    });
    const sum = tally(all);
    setHidden(this.empty, all.length > 0);
    setText(this.count, all.length ? (all.length > 99 ? '99+' : String(all.length)) : '');
    setClass(this.count, 'has-count', all.length > 0);
    setAttr(this.count, 'aria-label', all.length ? tn(all.length, '{n} job', '{n} jobs') : null);
    setText(this.note, this.offline ? t('The engine is offline. This list refreshes when it returns.') : '');
    setAttr(this.clear, 'aria-disabled', sum.finished === 0 || this.clearing || this.offline ? 'true' : null);
    if (held && near && !held.isConnected) this.refocus(near);
  }

  private refocus(near: string[]): void {
    for (const key of near) {
      const act = key ? this.rows.get(key)?.act : undefined;
      if (act) {
        act.focus();
        return;
      }
    }
    if (this.clear.getAttribute('aria-disabled') !== 'true') this.clear.focus();
    else this.close.focus();
  }

  private build(job: Job): HTMLElement {
    const row = el(ROW);
    const glyphs = {} as Record<JobStatus, HTMLElement>;
    for (const s of STATUSES) glyphs[s] = q(row, `.cv-jobs-glyph[data-mark="${s}"]`);
    const parts: Parts = {
      row,
      glyphs,
      name: q(row, '.cv-jobs-name'),
      time: q(row, '.cv-jobs-time'),
      prompt: q(row, '.cv-jobs-prompt'),
      state: q(row, '.cv-jobs-state'),
      bar: q(row, '.cv-jobs-bar'),
      pct: q(row, '.cv-jobs-pct'),
      err: q(row, '.cv-jobs-err'),
      act: q<HTMLButtonElement>(row, '.cv-jobs-act'),
    };
    this.rows.set(job.id, parts);
    this.paint(parts, job);
    return row;
  }

  private paint(p: Parts, job: Job): void {
    const status = job.status;
    const active = isActive(job);
    const title = job.title || job.kind;
    setAttr(p.row, 'data-status', status);
    for (const s of STATUSES) setHidden(p.glyphs[s], s !== status);
    setText(p.name, title);
    setTitle(p.name, title);
    setText(p.time, clock(job, Date.now()));
    const said = job.kind.startsWith('gen.') ? jobPrompt(job) : '';
    setText(p.prompt, said);
    setTitle(p.prompt, said);
    setHidden(p.prompt, said === '');
    setText(p.state, t(STATE_WORD[status]));

    const live = status === 'running' ? job.progress : status === 'succeeded' ? 1 : null;
    const real = typeof live === 'number' && Number.isFinite(live);
    setHidden(p.bar, !(status === 'running' || status === 'succeeded'));
    setClass(p.bar, 'is-indeterminate', status === 'running' && !real);
    setAttr(p.bar, 'aria-label', title);
    if (real) {
      const v = clamp(live);
      const pct = Math.round(v * 100);
      setStyleVar(p.bar, '--p', String(Math.round(v * 1000) / 1000));
      setAttr(p.bar, 'aria-valuenow', String(pct));
      setText(p.pct, `${pct}%`);
    } else {
      setStyleVar(p.bar, '--p', '0');
      setAttr(p.bar, 'aria-valuenow', null);
      setText(p.pct, '');
    }

    const raw = job.error ? job.error.message || job.error.category : '';
    const message = raw && status === 'queued' ? t('Will retry after: {message}').replace('{message}', raw) : raw;
    setText(p.err, message);
    setTitle(p.err, message);

    const busy = this.pending.has(job.id);
    setText(p.act, active ? t(busy ? 'Cancelling' : 'Cancel') : t('Dismiss'));
    setAttr(p.act, 'data-act', active ? 'cancel' : 'dismiss');
    setAttr(p.act, 'aria-label', `${active ? t('Cancel') : t('Dismiss')}: ${title}`);
    setAttr(p.act, 'aria-disabled', busy || this.offline ? 'true' : null);
  }
}
