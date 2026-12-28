import '../styles/jobs-popover.css';
import { commands } from '../engine/commands';
import { isActive, jobs } from '../engine/jobs';
import { isLocalJob, localJobs } from '../engine/local-jobs';
import { shortcuts } from '../engine/shortcuts';
import { mediaThumbUrl, type Job } from '../io/api';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setTitle } from './dom';
import { canFetch, jobCost, jobPrompt }from './feed/model';
import { onLanguage, t, tn } from './i18n';
import { icon } from './icons';
import { registerMissing } from './menus';
import { placeFloating } from './position';
import { toast } from './toasts';

export const JOBS_POPOVER_ID = 'jobs-popover';
const TITLE_MAX = 64;
const THUMB_W = 96;

type Group = 'running' | 'waiting' | 'done' | 'failed';
const GROUPS: ReadonlyArray<readonly [Group, string]> = [['running', 'Running'], ['waiting', 'Waiting'], ['done', 'Done'], ['failed', 'Failed']];
const groupOf = (j: Job): Group => (j.status === 'running' ? 'running' : j.status === 'queued' ? 'waiting' : j.status === 'failed' || j.status === 'timed_out' ? 'failed' : 'done');
type Act = 'cancel' | 'retry' | 'edit' | 'open' | 'recreate';
type Entry = { key: string; job: Job } | { key: string; group: Group; label: string; n: number };

function kindIcon(kind: string): string {
  if (kind === 'gen.image' || kind === 'image') return 'image';
  if (kind === 'gen.video' || kind === 'render' || kind === 'edit.export') return 'video';
  if (kind === 'gen.audio') return 'audio';
  if (kind === 'gen.mesh' || kind === 'character') return 'cube';
  if (kind === 'gen.splat' || kind.startsWith('world')) return 'globe';
  if (kind === 'scene.record') return 'outRecord';
  if (kind === 'import') return 'upload';
  if (kind === 'download' || kind === 'pack-install') return 'download';
  return 'tools';
}

const request = (j: Job): { model?: unknown; prompt?: unknown } | undefined => j.payload.request as { model?: unknown; prompt?: unknown } | undefined;
const canRetry = (j: Job): boolean => j.kind.startsWith('gen.') && !!request(j)?.model;
const hasPrompt = (j: Job): boolean => j.kind.startsWith('gen.') && typeof request(j)?.prompt === 'string';

function titleOf(j: Job): string {
  const said = j.kind.startsWith('gen.') ? jobPrompt(j).replace(/\s+/g, ' ').trim() : '';
  if (!said) return j.title || j.kind;
  return said.length > TITLE_MAX ? `${said.slice(0, TITLE_MAX - 3).trimEnd()}...` : said;
}

function modelOf(j: Job): string {
  const m = j.model ?? '';
  const tail = m.split('/').filter(Boolean);
  return tail.length > 2 ? tail.slice(-2).join('/') : m;
}

function span(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return t('{n} s').replace('{n}', String(s));
  const m = Math.floor(s / 60);
  if (m < 60) return t('{m} m {s} s').replace('{m}', String(m)).replace('{s}', String(s % 60).padStart(2, '0'));
  return t('{h} h {m} m').replace('{h}', String(Math.floor(m / 60))).replace('{m}', String(m % 60).padStart(2, '0'));
}

function timeOf(j: Job, now: number): string {
  if (isActive(j)) {
    const from = Date.parse((j.status === 'queued' ? j.createdAt : j.startedAt) ?? j.createdAt);
    return Number.isFinite(from) ? span(Math.max(0, now - from)) : '';
  }
  const at = Date.parse(j.finishedAt ?? j.updatedAt);
  if (!Number.isFinite(at)) return '';
  const d = new Date(at);
  const same = new Date(now).toDateString() === d.toDateString();
  return same ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function actsOf(j: Job): Act[] {
  const g = groupOf(j);
  if (g === 'running' || g === 'waiting') return ['cancel'];
  if (g === 'failed') return [...(canRetry(j) ? (['retry'] as Act[]) : []), ...(hasPrompt(j) ? (['edit'] as Act[]) : [])];
  return [...(j.results.length ? (['open'] as Act[]) : []), ...(hasPrompt(j) ? (['recreate'] as Act[]) : [])];
}

const ACT_WORD: Record<Act, string> = { cancel: 'Cancel', retry: 'Retry', edit: 'Edit prompt', open: 'Open result', recreate: 'Recreate' };
const ACTS: Act[] = ['cancel', 'retry', 'edit', 'open', 'recreate'];

interface Parts {
  row: HTMLElement;
  img: HTMLImageElement;
  glyph: HTMLElement;
  glyphName: string;
  title: HTMLElement;
  time: HTMLElement;
  meta: HTMLElement;
  bar: HTMLElement;
  acts: Record<Act, HTMLButtonElement>;
}

const ROW =
  '<li class="cv-jp-row" tabindex="-1"><span class="cv-jp-thumb"><img alt="" draggable="false" hidden><span class="cv-jp-glyph"></span></span>' +
  '<div class="cv-jp-main"><div class="cv-jp-line"><span class="cv-jp-title"></span><span class="cv-jp-time"></span></div>' +
  '<div class="cv-jp-meta"></div><span class="cv-jp-bar" hidden><i></i></span>' +
  `<div class="cv-jp-acts">${ACTS.map((a) => `<button class="cv-jp-act" type="button" data-act="${a}" tabindex="-1" hidden></button>`).join('')}</div></div></li>`;
const HEAD = '<li class="cv-jp-group" role="presentation"><span class="cv-jp-gname"></span><span class="cv-jp-gcount"></span></li>';

const SHELL =
  '<div class="cv-jp-pop" role="dialog" hidden><div class="cv-jp-head"><span class="cv-jp-heading"></span></div>' +
  '<ul class="cv-jp-list" role="list"></ul><p class="cv-jp-empty" hidden></p>' +
  '<div class="cv-jp-foot"><button class="cv-jp-foot-btn" type="button" data-foot="clear"></button><button class="cv-jp-foot-btn" type="button" data-foot="full"></button></div></div>';

/** The Jobs button in the title bar and its popover: engine jobs and window-side work (Scene Record, Edit export)
 *  grouped as in the full jobs list. Rows are patched in place; the list is never rebuilt. */
export class JobsPopover {
  private readonly pop: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly full: HTMLButtonElement;
  private readonly heading: HTMLElement;
  private readonly badge: HTMLElement;
  private readonly rows = new Map<string, Parts>();
  private readonly pending = new Set<string>();
  private order: string[] = [];
  private picked = '';
  private frame = 0;
  private ticker = 0;
  private back: HTMLElement | null = null;

  constructor(private readonly button: HTMLButtonElement) {
    this.badge = q(button, '.cv-tt-badge');
    this.pop = el(SHELL);
    this.list = q(this.pop, '.cv-jp-list');
    this.empty = q(this.pop, '.cv-jp-empty');
    this.heading = q(this.pop, '.cv-jp-heading');
    this.clear = q<HTMLButtonElement>(this.pop, '[data-foot="clear"]');
    this.full = q<HTMLButtonElement>(this.pop, '[data-foot="full"]');
    (document.getElementById('overlay-root') ?? document.body).append(this.pop);

    button.addEventListener('click', () => this.toggle());
    this.list.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const row = target?.closest<HTMLElement>('.cv-jp-row');
      const key = row?.dataset.key;
      if (!row || !key) return;
      const btn = target?.closest<HTMLButtonElement>('.cv-jp-act');
      if (btn) void this.act(key, btn.dataset.act as Act);
      else this.pick(key, true);
    });
    this.list.addEventListener('dblclick', (e) => {
      const key = (e.target instanceof Element ? e.target.closest<HTMLElement>('.cv-jp-row') : null)?.dataset.key;
      if (key) this.enter(key);
    });
    this.clear.addEventListener('click', () => void this.clearFinished());
    this.full.addEventListener('click', () => {
      this.close(false);
      void commands.run('jobs-toggle');
    });
    this.pop.addEventListener('keydown', (e) => this.key(e));
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.isOpen) return;
        const target = e.target as Node;
        if (!this.pop.contains(target) && !this.button.contains(target)) this.close(false);
      },
      true,
    );
    window.addEventListener('resize', () => this.isOpen && this.place());
    document.addEventListener('keydown', (e) => {
      const at = document.activeElement;
      if (e.key !== 'Escape' || !this.isOpen || e.defaultPrevented || (at && at !== document.body && !this.button.contains(at))) return;
      e.preventDefault();
      this.close();
    });

    registerMissing([{ id: JOBS_POPOVER_ID, label: 'Show Jobs', group: 'Window', keys: ['Mod+Alt+KeyJ'], checked: () => this.isOpen, run: () => this.toggle() }]);

    const again = (): void => this.queue();
    jobs.on('change', again);
    jobs.on('sync', again);
    localJobs.on(again);
    shortcuts.on('change', again);
    onLanguage(again);
    this.refresh();
  }

  get isOpen(): boolean {
    return !this.pop.hidden;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    if (this.isOpen) return;
    const from = document.activeElement;
    this.back = from instanceof HTMLElement && from !== document.body ? from : this.button;
    this.pop.style.visibility = 'hidden';
    setHidden(this.pop, false);
    this.refresh();
    this.place();
    this.pop.style.visibility = '';
    setAttr(this.button, 'aria-expanded', 'true');
    this.ticker = window.setInterval(this.tick, 1000);
    const first = this.order[0];
    if (first) this.pick(this.picked && this.rows.has(this.picked) ? this.picked : first, true);
    else this.full.focus();
  }

  close(restore = true): void {
    if (!this.isOpen) return;
    setHidden(this.pop, true);
    setAttr(this.button, 'aria-expanded', 'false');
    window.clearInterval(this.ticker);
    this.ticker = 0;
    const back = this.back?.isConnected && this.back.offsetParent !== null ? this.back : this.button;
    this.back = null;
    if (restore) back.focus();
  }

  private place(): void {
    const r = this.button.getBoundingClientRect();
    placeFloating(this.pop, { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, { side: 'bottom', align: 'end', gap: 4 });
  }

  private all(): Job[] {
    const list = [...jobs.list(), ...localJobs.list()];
    return list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  }

  private queue(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.refresh();
    });
  }

  private readonly tick = (): void => {
    if (document.hidden) return;
    const now = Date.now();
    for (const [key, p] of this.rows) {
      const job = this.find(key);
      if (job && isActive(job)) setText(p.time, timeOf(job, now));
    }
  };

  private find(key: string): Job | undefined {
    return isLocalJob(key) ? localJobs.get(key) : jobs.get(key);
  }

  private refresh(): void {
    const all = this.all();
    let running = 0;
    let waiting = 0;
    let finished = 0;
    for (const j of all) {
      if (j.status === 'running') running++;
      else if (j.status === 'queued') waiting++;
      else finished++;
    }
    const busy = running + waiting;
    setClass(this.button, 'is-running', running > 0);
    setHidden(this.badge, busy === 0);
    setText(this.badge, busy > 9 ? '9+' : String(busy));
    const keys = shortcuts.label(JOBS_POPOVER_ID);
    const notes = [running ? tn(running, '{n} running', '{n} running') : '', waiting ? tn(waiting, '{n} waiting', '{n} waiting') : ''].filter(Boolean);
    const label = `${t('Jobs')}${keys ? ` (${keys})` : ''}${notes.length ? `: ${notes.join(', ')}` : ''}`;
    setTitle(this.button, label);
    setAttr(this.button, 'aria-label', label);
    setAttr(this.pop, 'aria-label', t('Jobs'));
    setText(this.heading, t('Jobs'));
    setText(this.empty, t('No jobs yet. Anything you generate or import shows up here.'));
    setText(this.clear, t('Clear finished'));
    setText(this.full, t('Open full list'));
    setAttr(this.clear, 'aria-disabled', finished === 0 ? 'true' : null);
    if (!this.isOpen) return;

    for (const [key] of this.rows) if (!all.some((j) => j.id === key)) this.drop(key);
    const entries: Entry[] = [];
    for (const [g, name] of GROUPS) {
      const part = all.filter((j) => groupOf(j) === g);
      if (!part.length) continue;
      entries.push({ key: `g:${g}`, group: g, label: name, n: part.length });
      for (const j of part) entries.push({ key: j.id, job: j });
    }
    const hadFocus = this.pop.contains(document.activeElement);
    patchList<Entry>(this.list, entries, {
      key: (e) => e.key,
      create: (e) => ('job' in e ? this.build(e.job) : this.head(el(HEAD), e)),
      update: (node, e) => {
        if (!('job' in e)) this.head(node, e);
        else {
          const p = this.rows.get(e.job.id);
          if (p) this.paint(p, e.job);
        }
      },
    });
    const old = this.order;
    this.order = entries.filter((e): e is { key: string; job: Job } => 'job' in e).map((e) => e.key);
    setHidden(this.empty, all.length > 0);
    if (this.picked && !this.rows.has(this.picked)) {
      const at = old.indexOf(this.picked);
      const next = old.slice(at + 1).find((k) => this.rows.has(k)) ?? old.slice(0, Math.max(0, at)).reverse().find((k) => this.rows.has(k)) ?? this.order[0] ?? '';
      this.picked = '';
      if (next) this.pick(next, hadFocus);
      else if (hadFocus) this.full.focus();
    }
    const at = document.activeElement;
    if (hadFocus && at instanceof HTMLElement && at.hidden) this.rows.get(this.picked)?.row.focus({ preventScroll: true });
    if (old.length !== this.order.length) this.place();
  }

  private drop(key: string): void {
    this.rows.delete(key);
    this.pending.delete(key);
  }

  private head(node: HTMLElement, e: { group: Group; label: string; n: number }): HTMLElement {
    setAttr(node, 'data-group', e.group);
    setText(q(node, '.cv-jp-gname'), t(e.label));
    setText(q(node, '.cv-jp-gcount'), String(e.n));
    return node;
  }

  private build(job: Job): HTMLElement {
    const row = el(ROW);
    const acts = {} as Record<Act, HTMLButtonElement>;
    for (const a of ACTS) acts[a] = q<HTMLButtonElement>(row, `[data-act="${a}"]`);
    const img = q<HTMLImageElement>(row, 'img');
    const p: Parts = { row, img, glyph: q(row, '.cv-jp-glyph'), glyphName: '', title: q(row, '.cv-jp-title'), time: q(row, '.cv-jp-time'), meta: q(row, '.cv-jp-meta'), bar: q(row, '.cv-jp-bar'), acts };
    img.addEventListener('load', () => {
      setHidden(img, false);
      setHidden(p.glyph, true);
    });
    img.addEventListener('error', () => {
      setHidden(img, true);
      setHidden(p.glyph, false);
    });
    this.rows.set(job.id, p);
    this.paint(p, job);
    return row;
  }

  private paint(p: Parts, job: Job): void {
    const g = groupOf(job);
    setAttr(p.row, 'data-group', g);
    setAttr(p.row, 'data-status', job.status);
    setClass(p.row, 'is-picked', this.picked === job.id);
    const glyph = g === 'running' ? 'loading' : kindIcon(job.kind);
    if (p.glyphName !== glyph) {
      p.glyphName = glyph;
      p.glyph.innerHTML = icon(glyph, 16);
    }
    const thumb = g === 'done' && job.results[0] && !isLocalJob(job.id) && job.kind !== 'download' ? mediaThumbUrl(job.results[0], THUMB_W) : '';
    if (!thumb) {
      setHidden(p.img, true);
      setHidden(p.glyph, false);
      if (p.img.getAttribute('src')) p.img.removeAttribute('src');
    } else if (p.img.getAttribute('src') !== thumb) {
      p.img.src = thumb;
    }
    const title = titleOf(job);
    setText(p.title, title);
    setTitle(p.title, fullTitle(job));
    setText(p.time, timeOf(job, Date.now()));
    const model = modelOf(job);
    const cost = jobCost(job);
    const err = g === 'failed' ? job.error?.message || t(job.status === 'timed_out' ? 'Timed out' : 'Failed') : job.status === 'cancelled' ? t('Cancelled') : '';
    const meta = [model, cost, err].filter(Boolean).join('  ·  ');
    setText(p.meta, meta);
    setTitle(p.meta, meta);
    const live = job.status === 'running' && typeof job.progress === 'number' && Number.isFinite(job.progress) ? Math.min(1, Math.max(0, job.progress)) : null;
    setHidden(p.bar, job.status !== 'running');
    setClass(p.bar, 'is-indeterminate', job.status === 'running' && live === null);
    p.bar.style.setProperty('--p', String(live ?? 0));
    const want = actsOf(job);
    const busy = this.pending.has(job.id);
    for (const a of ACTS) {
      const btn = p.acts[a];
      const on = want.includes(a);
      setHidden(btn, !on);
      if (!on) continue;
      const name = a === 'retry' && canFetch(job) ? 'Fetch again' : ACT_WORD[a];
      const word = a === 'cancel' && busy ? t('Cancelling') : t(name);
      setText(btn, word);
      setAttr(btn, 'aria-label', `${t(name)}: ${title}`);
      setAttr(btn, 'aria-disabled', busy ? 'true' : null);
    }
    setAttr(p.row, 'aria-label', `${title}, ${t(GROUPS.find((x) => x[0] === g)?.[1] ?? '')}${meta ? `, ${meta}` : ''}`);
  }

  private pick(key: string, focus: boolean): void {
    if (this.picked !== key) {
      const was = this.rows.get(this.picked);
      if (was) setClass(was.row, 'is-picked', false);
      this.picked = key;
    }
    const p = this.rows.get(key);
    if (!p) return;
    setClass(p.row, 'is-picked', true);
    for (const r of this.rows.values()) for (const b of Object.values(r.acts)) setAttr(b, 'tabindex', r === p ? '0' : '-1');
    if (focus) {
      p.row.focus({ preventScroll: true });
      p.row.scrollIntoView({ block: 'nearest' });
    }
  }

  private enter(key: string): void {
    const job = this.find(key);
    if (!job) return;
    const acts = actsOf(job);
    if (acts.includes('open')) void this.act(key, 'open');
    else if (acts.includes('edit')) void this.act(key, 'edit');
    else {
      this.close(false);
      void commands.run('jobs-toggle');
    }
  }

  private key(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    const onRow = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('cv-jp-row');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = this.order.length;
      if (!n) return;
      const at = this.order.indexOf(this.picked);
      const next = at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      this.pick(this.order[next], true);
    } else if (e.key === 'Home' || e.key === 'End') {
      if (!this.order.length) return;
      e.preventDefault();
      this.pick(this.order[e.key === 'Home' ? 0 : this.order.length - 1], true);
    } else if (e.key === 'Enter' && onRow && this.picked) {
      e.preventDefault();
      this.enter(this.picked);
    } else if (e.key === 'Delete' && onRow && this.picked) {
      const job = this.find(this.picked);
      if (job && isActive(job)) {
        e.preventDefault();
        void this.act(this.picked, 'cancel');
      }
    }
  }

  private async act(key: string, a: Act): Promise<void> {
    const job = this.find(key);
    if (!job || this.pending.has(key)) return;
    if (a === 'cancel') {
      if (isLocalJob(key)) {
        localJobs.cancel(key);
        return;
      }
      this.pending.add(key);
      this.repaint(key);
      try {
        await jobs.cancel(key);
      } catch (err) {
        toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: `jobs:cancel:${key}` });
      } finally {
        this.pending.delete(key);
        this.repaint(key);
      }
      return;
    }
    if (a === 'retry') {
      this.pending.add(key);
      this.repaint(key);
      const { retryJob } = await import('./feed/result-actions');
      await retryJob(job);
      this.pending.delete(key);
      this.repaint(key);
      return;
    }
    if (a === 'edit' || a === 'recreate') {
      this.close(false);
      const { recreateFrom } = await import('./feed/result-actions');
      await recreateFrom(undefined, job);
      return;
    }
    if (a === 'open') await this.openResult(job);
  }

  private repaint(key: string): void {
    const p = this.rows.get(key);
    const job = this.find(key);
    if (p && job) this.paint(p, job);
    const at = document.activeElement;
    if (p && this.isOpen && this.picked === key && (!at || at === document.body || (at instanceof HTMLElement && at.hidden))) p.row.focus({ preventScroll: true });
  }

  private async openResult(job: Job): Promise<void> {
    if (!job.results.length) return;
    try {
      const [{ getMedia }, { openLightbox }, { confirmAndDelete }] = await Promise.all([import('../io/api'), import('./lightbox/lightbox'), import('./delete-media')]);
      const list = await Promise.all(job.results.map((r) => getMedia(r)));
      this.close(false);
      openLightbox(list, 0, { actions: ['delete'], onAction: (act, m) => void (act === 'delete' && confirmAndDelete([m.id])) });
    } catch {
      toast(t('That file could not be opened.'), 'error', { key: `jobs:open:${job.id}` });
    }
  }

  private async clearFinished(): Promise<void> {
    if (this.clear.getAttribute('aria-disabled') === 'true') return;
    localJobs.dismissFinished();
    try {
      await jobs.dismissFinished();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('The engine could not do that.'), 'error', { key: 'jobs:dismiss-finished' });
    }
  }
}

function fullTitle(job: Job): string {
  return (job.kind.startsWith('gen.') ? jobPrompt(job) : '') || job.title || job.kind;
}
