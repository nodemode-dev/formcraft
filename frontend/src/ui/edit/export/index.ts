import '../../../styles/edit-export.css';
import { frameCount, frameStart, formatTimecode } from '../../../engine/edit/time';
import type { EditStore } from '../../../engine/edit/store';
import { ApiError, deleteMedia, downloadMedia, getSettings, importMediaFiles, mediaFileUrl, type Media } from '../../../io/api';
import type { EditFormat, EditQuality } from '../../../io/api-edit';
import { bridge } from '../../android';
import { androidBlob, androidMedia } from '../../android-save';
import { Dialog } from '../../dialogs';
import { el, escapeHtml, q, setAttr, setDisabled, setHidden, setHtml, setText, setTitle } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { inDesktop } from '../../prefs';
import { browserSave } from '../../output-files';
import { announceOutput } from '../../projects/outputs';
import { pickSavePath } from '../../save-media';
import { toast } from '../../toasts';
import { appState, handoffLabel, sendToApp, type FamilyApp, FAMILY_APPS } from '../handoff';
import { localJobs } from '../../../engine/local-jobs';
import { encoderOffered, readRenderingPrefs, sendToFormEncoder } from '../../rendering';
import { createAudioFeed, hasSound } from './audio';
import { mountLock, type ExportLock } from './lock';
import { exportFileName } from './names';
import { engineLimits, probeFormats, type Choice, type Support } from './probe';
import { runExport } from './run';
import { Cancelled, isCancel, type ExportPlan, type ExportSettings, type Finished, type Progress } from './types';
import type { EditShell } from '../skeleton';

const KEY = 'formcraft.edit.export';
const NAME_MAX = 120;
const QUALITIES: readonly [EditQuality, string][] = [
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['veryhigh', 'Very high'],
];
const FORMATS: readonly [EditFormat, string, string][] = [
  ['mp4', 'MP4', 'H.264 video, widely supported'],
  ['webm', 'WebM', 'VP9 video, for the web'],
];

type View = 'form' | 'run' | 'done' | 'failed';
type Mark = 'ok' | 'bad' | 'skip';

interface Row {
  mark: Mark;
  text: string;
}

const DEFAULTS: ExportSettings = { format: 'mp4', quality: 'high', audio: true, disk: true, library: true };

function readSettings(): ExportSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ExportSettings> | null;
    if (!raw || typeof raw !== 'object') {
      const chosen = readRenderingPrefs();
      return { ...DEFAULTS, format: chosen.format, quality: chosen.quality };
    }
    return {
      format: raw.format === 'webm' ? 'webm' : 'mp4',
      quality: QUALITIES.some(([id]) => id === raw.quality) ? (raw.quality as EditQuality) : 'high',
      audio: raw.audio !== false,
      disk: raw.disk !== false,
      library: raw.library !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(s: ExportSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    return;
  }
}

const even = (n: number): number => Math.max(2, Math.floor(n / 2) * 2);

export interface ExportDeps {
  store: () => EditStore;
  shell: EditShell;
  projectName: () => string;
  beforeStart(): void;
  afterEnd(): void;
}

export interface ExportOutcome {
  ok: boolean;
  message: string;
  rows: string[];
  mediaId: string | null;
  plan: { format: string; width: number; height: number; frames: number } | null;
}

export interface ExportApi {
  open(): void;
  cancel(): void;
  runWith(over: Partial<ExportSettings>): Promise<ExportOutcome>;
  readonly running: boolean;
}

class ExportPanel extends Dialog implements ExportApi {
  private readonly formView = el('<div class="fc-ex-form"></div>');
  private readonly runView = el('<div class="fc-ex-run" hidden></div>');
  private readonly doneView = el('<div class="fc-ex-done" hidden></div>');
  private readonly summary = el('<p class="cv-note fc-ex-summary"></p>');
  private readonly formatBtns = new Map<EditFormat, HTMLButtonElement>();
  private readonly formatNote = el('<p class="fc-ex-note" role="status"></p>');
  private readonly quality = el<HTMLSelectElement>('<select class="cv-input"></select>');
  private readonly audio = el<HTMLInputElement>('<input type="checkbox">');
  private readonly disk = el<HTMLInputElement>('<input type="checkbox">');
  private readonly library = el<HTMLInputElement>('<input type="checkbox">');
  private readonly audioRow: HTMLElement;
  private readonly destError = el('<p class="fc-ex-error" role="alert" hidden></p>');
  private readonly fileName = el('<p class="fc-ex-file"></p>');
  private readonly fill = el('<span class="fc-ed-bar-fill"></span>');
  private readonly percent = el('<p class="fc-ex-percent"></p>');
  private readonly step = el('<p class="cv-note"></p>');
  private readonly doneHead = el('<h3 class="fc-ex-head"></h3>');
  private readonly doneNote = el('<p class="cv-note fc-ex-detail"></p>');
  private readonly rows = el('<ul class="fc-ex-rows"></ul>');
  private readonly rowNodes: HTMLElement[] = [];
  private readonly handoffRow = el('<div class="fc-ex-handoff" hidden></div>');
  private readonly cancelBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly lock: ExportLock;
  private settings = readSettings();
  private support: Support | null = null;
  private probing = false;
  private view: View = 'form';
  private controller: AbortController | null = null;
  private failure = '';
  private resultMedia: Media | null = null;
  private outcome: ExportOutcome | null = null;

  constructor(private readonly deps: ExportDeps) {
    super('Export', 460);
    this.lock = mountLock(deps.shell, () => this.cancel());

    this.formView.append(this.summary);
    const formats = el('<div class="fc-ex-formats" role="radiogroup"></div>');
    for (const [id, label, hint] of FORMATS) {
      const b = el<HTMLButtonElement>(
        `<button type="button" class="fc-ex-format" role="radio" aria-checked="false" data-format="${id}"><strong>${escapeHtml(label)}</strong><span data-en="${escapeHtml(hint)}">${escapeHtml(t(hint))}</span></button>`,
      );
      this.formatBtns.set(id, b);
      formats.append(b);
    }
    this.formView.append(this.fieldRow('Format', formats), this.formatNote);
    for (const [id, label] of QUALITIES) {
      const o = document.createElement('option');
      o.value = id;
      o.dataset.en = label;
      o.textContent = t(label);
      this.quality.append(o);
    }
    this.formView.append(this.fieldRow('Quality', this.quality));
    this.audioRow = this.fieldRow('Include audio', this.audio, true);
    this.formView.append(this.audioRow);
    this.formView.append(this.fieldRow('Save to disk', this.disk, true), this.fieldRow('Add to the library', this.library, true), this.destError, this.fileName);

    const bar = el('<div class="fc-ed-bar"></div>');
    bar.append(this.fill);
    this.runView.append(bar, this.percent, this.step);
    this.doneView.append(this.doneHead, this.doneNote, this.rows, this.handoffRow);
    this.body.append(this.formView, this.runView, this.doneView);

    this.closeBtn = this.button('Close', 'ghost', () => this.close());
    this.cancelBtn = this.button('Cancel', 'ghost', () => (this.view === 'run' ? this.cancel() : this.close()));
    this.copyBtn = this.button('Copy', 'ghost', () => void this.copyFailure());
    this.retryBtn = this.button('Retry', 'primary', () => void this.start());
    this.startBtn = this.button('Export', 'primary', () => void this.start());
    this.onClose = () => {
      if (this.view === 'run') this.cancel();
    };

    for (const [id, b] of this.formatBtns) {
      b.addEventListener('click', () => {
        if (b.disabled) return;
        this.settings.format = id;
        this.persist();
        this.paint();
      });
    }
    this.quality.addEventListener('change', () => {
      this.settings.quality = this.quality.value as EditQuality;
      this.persist();
    });
    for (const [box, key] of [
      [this.audio, 'audio'],
      [this.disk, 'disk'],
      [this.library, 'library'],
    ] as const) {
      box.addEventListener('change', () => {
        this.settings[key] = box.checked;
        this.persist();
        this.paint();
      });
    }
    this.paintView();
  }

  get running(): boolean {
    return this.controller !== null;
  }

  private fieldRow(label: string, control: HTMLElement, check = false): HTMLElement {
    const row = el(`<label class="cv-field${check ? ' cv-check' : ''}"><span data-en="${escapeHtml(label)}">${escapeHtml(t(label))}</span></label>`);
    row.append(control);
    return row;
  }

  private persist(): void {
    saveSettings(this.settings);
  }

  private dims(): { width: number; height: number } {
    const c = this.deps.store().doc.canvas;
    return { width: even(c.width), height: even(c.height) };
  }

  private current(): Choice | null {
    if (!this.support) return null;
    const side = this.support[this.settings.format];
    return this.settings.audio && this.canAudio() ? side.withAudio : side.videoOnly;
  }

  private canAudio(): boolean {
    return hasSound(this.deps.store().scene);
  }

  private paint(): void {
    if (this.view !== 'form') return;
    const store = this.deps.store();
    const { width, height } = this.dims();
    const fps = store.doc.fps;
    const frames = frameCount(store.duration(), fps);
    setText(
      this.summary,
      t('{w} by {h}, {fps} frames per second, {time}')
        .replace('{w}', String(width))
        .replace('{h}', String(height))
        .replace('{fps}', String(Math.round((fps.num / fps.den) * 100) / 100))
        .replace('{time}', formatTimecode(frameStart(frames, fps), fps)),
    );
    const sound = this.canAudio();
    setDisabled(this.audio, !sound);
    this.audio.checked = sound && this.settings.audio;
    setTitle(this.audioRow, sound ? '' : t('No clip in this edit has sound.'));
    this.disk.checked = this.settings.disk;
    this.library.checked = this.settings.library;
    this.quality.value = this.settings.quality;

    let note = this.probing ? t('Checking which formats this computer can export...') : '';
    for (const [id, b] of this.formatBtns) {
      const side = this.support?.[id];
      const choice = side ? (this.settings.audio && sound ? side.withAudio : side.videoOnly) : null;
      const off = !!choice && !choice.available;
      setDisabled(b, off);
      setAttr(b, 'aria-checked', String(this.settings.format === id));
      b.classList.toggle('is-on', this.settings.format === id);
      b.classList.toggle('is-off', off);
      if (off) setTitle(b, choice.reason);
      else setTitle(b, '');
      if (this.settings.format === id && choice) note = choice.available ? choice.note : choice.reason;
    }
    const other = FORMATS.find(([id]) => id !== this.settings.format)?.[0];
    const here = this.current();
    if (here && !here.available && other && this.support) {
      const alt = this.support[other];
      if ((this.settings.audio && sound ? alt.withAudio : alt.videoOnly).available) this.settings.format = other;
    }
    setText(this.formatNote, note);
    setHidden(this.formatNote, note === '');
    const none = !this.settings.disk && !this.settings.library;
    setText(this.destError, t('Pick at least one destination.'));
    setHidden(this.destError, !none);
    const ext = this.settings.format;
    setText(this.fileName, exportFileName(this.deps.projectName(), ext));
    const current = this.current();
    setDisabled(this.startBtn, this.probing || none || !current || !current.available || frames <= 0);
  }

  private paintView(): void {
    setHidden(this.formView, this.view !== 'form');
    setHidden(this.runView, this.view !== 'run');
    setHidden(this.doneView, this.view !== 'done' && this.view !== 'failed');
    setHidden(this.startBtn, this.view !== 'form');
    setHidden(this.cancelBtn, this.view === 'done' || this.view === 'failed');
    setHidden(this.closeBtn, this.view !== 'done' && this.view !== 'failed');
    setHidden(this.copyBtn, this.view !== 'failed');
    setHidden(this.retryBtn, this.view !== 'failed');
    this.setTitle(this.view === 'failed' ? 'Export failed' : 'Export');
  }

  private setView(view: View): void {
    this.view = view;
    this.paintView();
    this.paint();
  }

  open(): void {
    if (this.running) {
      toast(t('Export already in progress'), 'info', { key: 'edit-export-busy' });
      return;
    }
    const store = this.deps.store();
    if (store.duration() <= 0) {
      toast(t('Project is empty'), 'info', { key: 'edit-export-empty' });
      return;
    }
    if (this.isOpen) return;
    this.view = 'form';
    this.paintView();
    this.probing = true;
    this.paint();
    this.open_();
    const { width, height } = this.dims();
    void probeFormats(width, height, true).then((support) => {
      this.support = support;
      this.probing = false;
      this.paint();
    });
  }

  private open_(): void {
    super.open(this.formView.querySelector<HTMLElement>('.fc-ex-format'));
  }

  private plan(choice: Choice, sound: boolean): ExportPlan | string {
    const store = this.deps.store();
    const { width, height } = this.dims();
    const fps = store.doc.fps;
    const frames = frameCount(store.duration(), fps);
    if (frames <= 0) return t('Project is empty');
    const stem = this.deps.projectName().slice(0, NAME_MAX);
    const plan: ExportPlan = {
      ...this.settings,
      audio: this.settings.audio && sound,
      width,
      height,
      fps,
      frames,
      name: exportFileName(stem, this.settings.format),
      path: choice.path ?? 'window',
      videoCodec: choice.videoCodec,
      audioCodec: this.settings.audio && sound ? choice.audioCodec : null,
    };
    if (plan.path === 'engine') {
      const limits = engineLimits();
      if (limits) {
        const bytes = width * height * 4 * frames;
        if (frames > limits.maxFrames || bytes > limits.frameBudgetBytes || width > limits.maxEdge || height > limits.maxEdge || width < limits.minEdge || height < limits.minEdge) {
          return t('This edit is too large for the engine to encode at this size. Shorten it or lower the canvas size, or use a format this window can encode.');
        }
      }
    }
    return plan;
  }

  private async start(): Promise<void> {
    if (this.controller) {
      toast(t('Export already in progress'), 'info', { key: 'edit-export-busy' });
      return;
    }
    const choice = this.current();
    if (!choice || !choice.available) return;
    if (!this.settings.disk && !this.settings.library) {
      setHidden(this.destError, false);
      return;
    }
    const store = this.deps.store();
    const sound = this.canAudio();
    const plan = this.plan(choice, sound);
    if (typeof plan === 'string') {
      this.fail(plan);
      return;
    }
    const controller = new AbortController();
    this.controller = controller;
    this.outcome = null;
    const local =localJobs.start('edit.export', t('Edit export'), () => controller.abort());
    this.deps.beforeStart();
    this.lock.set(true);
    this.setView('run');
    const show = (p: Progress): void => {
      local.progress(p.percent / 100);
      this.lock.progress(p);
      this.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, p.percent / 100))})`;
      setText(this.percent, `${Math.floor(p.percent)}%`);
      setText(this.step, p.note);
    };
    show({ percent: 0, note: t('Preparing') });
    try {
      const feed = plan.audio ? createAudioFeed(store.doc, store.scene, (plan.frames * plan.fps.den) / plan.fps.num) : null;
      const result = await runExport({ store, plan, signal: controller.signal, progress: show, feed });
      const rows = await this.deliver(plan, result.finished, controller.signal);
      this.succeed(plan, result.via, result.audioCodec, rows);
    } catch (err) {
      if (isCancel(err) || controller.signal.aborted) {
        this.outcome = { ok: false, message: t('Export cancelled'), rows: [], mediaId: null, plan: null };
        toast(t('Export cancelled'), 'info', { key: 'edit-export-cancel' });
        if (this.isOpen) super.close();
        this.view = 'form';
        this.paintView();
      } else {
        console.error('[edit] export', err);
        this.fail(err instanceof ApiError && err.message ? err.message : err instanceof Error && err.message ? err.message : t('The export could not be finished.'));
      }
    } finally {
      this.controller = null;
      this.lock.set(false);
      this.deps.afterEnd();
      if (this.outcome?.ok) local.done(this.outcome.mediaId ? [this.outcome.mediaId] : []);
      else if (controller.signal.aborted) local.cancelled();
      else local.fail(this.outcome?.message || t('The export could not be finished.'));
    }
  }

  cancel(): void {
    this.controller?.abort();
  }

  async runWith(over: Partial<ExportSettings>): Promise<ExportOutcome> {
    const refuse = (message: string): ExportOutcome => ({ ok: false, message, rows: [], mediaId: null, plan: null });
    if (this.controller) return refuse(t('Export already in progress'));
    if (this.deps.store().duration() <= 0) return refuse(t('Project is empty'));
    const kept = this.settings;
    this.settings = { ...kept, ...over };
    this.outcome = null;
    try {
      if (!this.support) {
        const { width, height } = this.dims();
        this.support = await probeFormats(width, height, true);
      }
      const choice = this.current();
      if (!choice || !choice.available) return refuse(choice?.reason || t('This format cannot be exported on this computer.'));
      await this.start();
      return this.outcome ?? refuse(t('The export did not finish.'));
    } finally {
      this.settings = kept;
    }
  }

  private fail(message: string): void {
    this.outcome = { ok: false, message, rows: [], mediaId: null, plan: null };
    this.failure = message;
    setText(this.doneHead, t('Export failed'));
    setText(this.doneNote, message);
    this.renderRows([]);
    setHidden(this.handoffRow, true);
    this.setView('failed');
    if (!this.isOpen) this.open_();
  }

  private async copyFailure(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.failure);
      toast(t('Copied'), 'success', { key: 'edit-export-copy' });
    } catch {
      toast(t('The text could not be copied.'), 'error', { key: 'edit-export-copy' });
    }
  }

  private renderRows(rows: Row[]): void {
    while (this.rowNodes.length < rows.length) {
      const li = el('<li class="fc-ex-row"><span class="fc-ex-mark"></span><span class="fc-ex-row-text"></span></li>');
      this.rowNodes.push(li);
      this.rows.append(li);
    }
    this.rowNodes.forEach((li, i) => {
      const row = rows[i];
      setHidden(li, !row);
      if (!row) return;
      setAttr(li, 'data-mark', row.mark);
      setHtml(q(li, '.fc-ex-mark'), row.mark === 'ok' ? icon('check', 14) : row.mark === 'bad' ? '!' : '-', row.mark);
      setText(q(li, '.fc-ex-row-text'), row.text);
    });
  }

  private async deliver(plan: ExportPlan, done: Finished, signal: AbortSignal): Promise<Row[]> {
    const rows: Row[] = [];
    let media: Media | null = done.media;
    let temporary = !!media && !this.settings.library;
    const wantLibrary = this.settings.library;
    const wantDisk = this.settings.disk;
    if (!media && done.blob && (wantLibrary || (wantDisk && inDesktop()))) {
      try {
        const file = new File([done.blob], plan.name, { type: done.blob.type });
        const { items, created } = await importMediaFiles([file]);
        media = items[0] ?? null;
        temporary = !wantLibrary && !!media && created?.includes(media.id) === true;
      } catch (err) {
        const text = err instanceof ApiError && err.message ? err.message : t('The file could not be added to the library.');
        if (wantLibrary) rows.push({ mark: 'bad', text });
        else rows.push({ mark: 'bad', text: t('The file could not be saved to disk: {why}').replace('{why}', text) });
      }
    }
    if (signal.aborted) throw new Cancelled();
    if (wantLibrary && media && !temporary) rows.push({ mark: 'ok', text: t('Added to the library as {name}').replace('{name}', media.name) });
    const saved = wantDisk ? await this.toDisk(plan, media, done.blob) : null;
    if (saved) rows.push(saved);
    const drop = temporary && saved?.mark === 'ok' && inDesktop();
    if (media && drop) await deleteMedia(media.id).catch(() => undefined);
    else if (media && temporary) rows.push({ mark: 'ok', text: t('Added to the library as {name}').replace('{name}', media.name) });
    this.resultMedia = media && !drop ? media : null;
    return rows;
  }

  private async toDisk(plan: ExportPlan, media: Media | null, blob: Blob | null): Promise<Row> {
    try {
      if (bridge() && (blob || media)) {
        const name = blob ? await androidBlob(blob, plan.name) : await androidMedia((media as Media).id, { name: plan.name });
        return name ? { mark: 'ok', text: t('Saved "{name}".').replace('{name}', () => name) } : { mark: 'skip', text: t('Not saved to disk: no location was chosen.') };
      }
      if (!inDesktop()) {
        const url = blob ? URL.createObjectURL(blob) : media ? mediaFileUrl(media.id) : '';
        if (!url) return { mark: 'bad', text: t('The file could not be saved to disk.') };
        browserSave(url, plan.name);
        if (blob) window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        return { mark: 'ok', text: t('Your browser is downloading {name}').replace('{name}', plan.name) };
      }
      if (!media) return { mark: 'bad', text: t('The file could not be saved to disk.') };
      const settings = await getSettings().catch(() => null);
      let path: string | null = null;
      if (settings?.askLocation === true) {
        path = await pickSavePath(t('Export video'), plan.name);
        if (!path) return { mark: 'skip', text: t('Not saved to disk: no location was chosen.') };
      }
      const saved = await downloadMedia(media.id, path ? { path, overwrite: true } : { name: plan.name });
      return { mark: 'ok', text: t('Saved to {path}').replace('{path}', saved.path) };
    } catch (err) {
      const why = err instanceof ApiError && err.message ? err.message : typeof err === 'string' ? err : t('The file could not be saved to disk.');
      return { mark: 'bad', text: why };
    }
  }

  private succeed(plan: ExportPlan, via: ExportPlan['path'], audioCodec: string | null, rows: Row[]): void {
    const bad = rows.some((r) => r.mark === 'bad');
    this.outcome = {
      ok: !bad,
      message: bad ? t('Export finished with problems') : t('Export finished'),
      rows: rows.map((r) => r.text),
      mediaId: this.resultMedia?.id ?? null,
      plan: { format: plan.format, width: plan.width, height: plan.height, frames: plan.frames },
    };
    const how = via === 'window' ? t('Encoded in this window') : t('Encoded by the engine');
    const sound = plan.audio ? (audioCodec ? t('with {codec} audio').replace('{codec}', audioCodec.toUpperCase()) : t('with sound')) : t('without sound');
    setText(this.doneHead, bad ? t('Export finished with problems') : t('Export finished'));
    setText(this.doneNote, `${plan.format.toUpperCase()}, ${plan.width} by ${plan.height}, ${sound}. ${how}.`);
    this.renderRows(rows);
    this.paintHandoff();
    this.setView('done');
    if (!this.isOpen) this.open_();
    if (this.resultMedia) announceOutput([this.resultMedia.id], t('Export finished.'), 'edit-export-done');
  }

  private paintHandoff(): void {
    const media = this.resultMedia;
    setHidden(this.handoffRow, !media);
    if (!media) return;
    if (!this.handoffRow.childElementCount) {
      for (const app of FAMILY_APPS) {
        const b = el<HTMLButtonElement>(`<button type="button" class="cv-btn cv-btn-ghost" data-app="${app}"></button>`);
        b.addEventListener('click', () => {
          if (this.resultMedia) void sendToApp(app, this.resultMedia.id);
        });
        this.handoffRow.append(b);
      }
      const enc = el<HTMLButtonElement>('<button type="button" class="cv-btn cv-btn-ghost" data-encoder></button>');
      enc.dataset.en = 'Send to FormEncoder';
      setText(enc, t('Send to FormEncoder'));
      enc.addEventListener('click', () => {
        if (this.resultMedia) void sendToFormEncoder(this.resultMedia.id);
      });
      this.handoffRow.append(enc);
    }
    setHidden(q(this.handoffRow, '[data-encoder]'), !encoderOffered());
    for (const b of Array.from(this.handoffRow.querySelectorAll<HTMLButtonElement>('button[data-app]'))) {
      const app = b.dataset.app as FamilyApp;
      const state = appState(app);
      setText(b, handoffLabel(app));
      setDisabled(b, !state.found);
      setTitle(b, state.found ? '' : state.reason);
    }
  }
}

export function mountExport(deps: ExportDeps): ExportApi {
  return new ExportPanel(deps);
}
