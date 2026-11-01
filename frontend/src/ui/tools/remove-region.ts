import { jobs } from '../../engine/jobs';
import { acceptsInput, models } from '../../engine/models';
import { mediaFileUrl, mediaThumbUrl, type GenerateRequest, type Job, type Media, type WindowModel } from '../../io/api';
import { anyDialogOpen } from '../dialogs';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText } from '../dom';
import { onLanguage, relabel, t } from '../i18n';
import { icon } from '../icons';
import { OptionsBar } from '../prompt/options-bar';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { importBlob } from './hidden-import';
import { BRUSH_DEFAULT, BRUSH_MAX, BRUSH_MIN, MaskPainter, type EditColour, type PaintTool, type PainterState } from './mask-painter';
import { PlanLoop, RunBar, ToolShell, runGenerate, runHint, toolButton, trackJob, untrackJob, type StripItem } from './tool-shell';
import '../../styles/tools-region.css';

const PAGE = 'remove-region';
const SIZE_KEY = 'formcraft.removeRegion.brush';
const BRUSH_STEPS = [BRUSH_MIN, 6, 8, 12, 16, 24, 32, BRUSH_DEFAULT, 56, 72, 96, 128, 160, 200, BRUSH_MAX];
const SOURCE_KEY = 'source';
const BLACK_EDITS = /\bmask is black where\b|\bblack (?:marks|is) the (?:edit|erase|erased|removed) (?:area|region)\b/i;

export function editColour(model: WindowModel | null): EditColour {
  const declared = model?.inputs.mask?.edit;
  if (declared === 'white' || declared === 'black') return declared;
  return model && BLACK_EDITS.test(model.note ?? '') ? 'black' : 'white';
}

function readSize(): number {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return Number.isFinite(n) && n >= BRUSH_MIN && n <= BRUSH_MAX ? Math.round(n) : BRUSH_DEFAULT;
  } catch {
    return BRUSH_DEFAULT;
  }
}

function writeSize(px: number): void {
  try {
    localStorage.setItem(SIZE_KEY, String(px));
  } catch {
    return;
  }
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(target.type);
}

interface Entry {
  key: string;
  media: Media | null;
  parent: string | null;
}

class RemoveRegion {
  private readonly shell: ToolShell;
  private readonly root: HTMLElement;
  private readonly painter: MaskPainter;
  private readonly toolBtns: Record<PaintTool, HTMLButtonElement>;
  private readonly size: HTMLInputElement;
  private readonly sizeOut: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly invertBtn: HTMLButtonElement;
  private readonly overlayBtn: HTMLButtonElement;
  private readonly compareBtn: HTMLButtonElement;
  private readonly prompt: HTMLInputElement;
  private readonly options: OptionsBar;
  private readonly runBar = new RunBar('Remove');
  private readonly cancelBtn: HTMLButtonElement;
  private readonly downloadBtn: HTMLButtonElement;
  private readonly loop: PlanLoop;
  private readonly saved = new Map<string, Record<string, unknown>>();
  private entries: Entry[] = [];
  private active = '';
  private running: { job: string } | null = null;
  private preparing = false;
  private comparing = false;
  private loadSeq = 0;

  constructor(host: HTMLElement) {
    this.shell = new ToolShell({
      id: PAGE,
      title: 'Remove a region',
      description: 'Paint over anything you want gone and a model fills the gap in.',
      icon: 'removeRegion',
      kinds: ['image'],
      page: PAGE,
      history: 'bottom',
      change: true,
      clear: true,
      onSource: (media) => this.begin(media),
      onReset: () => this.end(),
      onModel: (model) => this.useModel(model),
    });
    this.downloadBtn = toolButton({ label: 'Download', icon: 'download', title: 'Save the image on screen', run: () => void this.download() });
    this.shell.actions.append(this.downloadBtn);

    this.root = el(
      `<div class="fc-mr"><div class="fc-mr-bar" role="toolbar" data-en-title="Painting tools">` +
        `<span class="fc-seg fc-mr-tools" role="group" data-en-title="Tool">` +
        `<button type="button" data-tool="brush" data-en-title="Brush (B)">${icon('maskBrush', 14)}<span data-en="Brush">Brush</span></button>` +
        `<button type="button" data-tool="eraser" data-en-title="Eraser (E)">${icon('maskEraser', 14)}<span data-en="Eraser">Eraser</span></button></span>` +
        `<label class="fc-mr-size"><span class="fc-mr-size-lab" data-en="Size">Size</span>` +
        `<input type="range" min="${BRUSH_MIN}" max="${BRUSH_MAX}" step="1" value="${BRUSH_DEFAULT}" data-en-title="Brush size ([ and ])"><output class="fc-mr-size-out"></output></label>` +
        `<span class="fc-mr-sep"></span>` +
        `<button class="fc-mr-ib" type="button" data-act="undo" data-en-title="Undo (Ctrl+Z)">${icon('undo', 16)}</button>` +
        `<button class="fc-mr-ib" type="button" data-act="redo" data-en-title="Redo (Ctrl+Shift+Z)">${icon('redo', 16)}</button>` +
        `<button class="fc-mr-ib" type="button" data-act="clear" data-en-title="Clear the mask">${icon('trash', 16)}</button>` +
        `<button class="fc-mr-ib" type="button" data-act="invert" data-en-title="Invert the mask">${icon('maskInvert', 16)}</button>` +
        `<button class="fc-mr-ib" type="button" data-act="overlay" aria-pressed="true" data-en-title="Show the mask">${icon('eye', 16)}</button>` +
        `<span class="fc-mr-fill"></span>` +
        `<button class="cv-btn fc-mr-cmp-btn" type="button" data-act="compare" data-en-title="Hold to see the image before this change (C)">${icon('maskCompare', 14)}<span data-en="Hold to compare">Hold to compare</span></button>` +
        `</div><div class="fc-mr-stage"></div></div>`,
    );
    this.toolBtns = { brush: q(this.root, '[data-tool="brush"]'), eraser: q(this.root, '[data-tool="eraser"]') };
    this.size = q(this.root, '.fc-mr-size input');
    this.sizeOut = q(this.root, '.fc-mr-size-out');
    this.undoBtn = q(this.root, '[data-act="undo"]');
    this.redoBtn = q(this.root, '[data-act="redo"]');
    this.clearBtn = q(this.root, '[data-act="clear"]');
    this.invertBtn = q(this.root, '[data-act="invert"]');
    this.overlayBtn = q(this.root, '[data-act="overlay"]');
    this.compareBtn = q(this.root, '[data-act="compare"]');
    this.shell.work.append(this.root);
    this.painter = new MaskPainter(q(this.root, '.fc-mr-stage'), (state) => this.onPainter(state));

    const dock = el(
      `<div class="fc-mr-dock"><div class="fc-mr-dock-l"><input class="cv-input fc-mr-prompt" type="text" maxlength="2000" hidden data-en-ph="Describe what should fill the gap (optional)"></div>` +
        `<div class="fc-mr-dock-r"></div></div>`,
    );
    this.prompt = q(dock, '.fc-mr-prompt');
    this.options = new OptionsBar({
      onChange: (values) => {
        const m = this.shell.model();
        if (m) this.saved.set(m.id, values);
        this.loop.schedule();
      },
    });
    q(dock, '.fc-mr-dock-l').append(this.options.el);
    this.cancelBtn = toolButton({ label: 'Cancel', icon: 'close', title: 'Stop this run', run: () => void this.cancel() });
    setHidden(this.cancelBtn, true);
    q(dock, '.fc-mr-dock-r').append(this.cancelBtn, this.runBar.el);
    this.shell.dock.append(dock);

    this.loop = new PlanLoop(
      () => this.request(null),
      () => this.paintRun(),
    );
    this.runBar.onRun = () => void this.generate();
    this.shell.strip.onPick = (key) => void this.pick(key);
    this.shell.strip.onRemove = (key) => this.drop(key);
    this.shell.strip.onClear = () => this.dropAll();

    this.wire();
    relabel(this.root);
    relabel(dock);
    onLanguage(() => {
      relabel(this.root);
      relabel(dock);
      this.paintBar();
    });
    models.on('change', () => {
      this.useModel(this.shell.model());
    });
    host.replaceChildren(this.shell.el);
    this.painter.setSize(readSize());
    this.paintBar();
    this.useModel(this.shell.model());
  }

  private wire(): void {
    this.toolBtns.brush.addEventListener('click', () => this.painter.setTool('brush'));
    this.toolBtns.eraser.addEventListener('click', () => this.painter.setTool('eraser'));
    this.size.addEventListener('input', () => {
      this.painter.setSize(Number(this.size.value));
      writeSize(this.painter.state().size);
    });
    this.undoBtn.addEventListener('click', () => this.painter.undo());
    this.redoBtn.addEventListener('click', () => this.painter.redo());
    this.clearBtn.addEventListener('click', () => this.painter.clear());
    this.invertBtn.addEventListener('click', () => this.painter.invert());
    this.overlayBtn.addEventListener('click', () => this.painter.setOverlay(!this.painter.state().overlay));
    this.compareBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.compareBtn.disabled) return;
      this.compareBtn.setPointerCapture(e.pointerId);
      this.holdCompare(true);
    });
    const release = (): void => this.holdCompare(false);
    this.compareBtn.addEventListener('pointerup', release);
    this.compareBtn.addEventListener('pointercancel', release);
    this.compareBtn.addEventListener('lostpointercapture', release);
    this.compareBtn.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.holdCompare(true);
      }
    });
    this.compareBtn.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') this.holdCompare(false);
    });
    this.compareBtn.addEventListener('blur', release);
    this.prompt.addEventListener('input', () => this.loop.schedule());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.key.toLowerCase() === 'c' && this.comparing) this.holdCompare(false);
    });
    window.addEventListener('blur', () => this.holdCompare(false));
  }

  private live(): boolean {
    return this.shell.editing && this.root.closest('[hidden]') === null && !document.querySelector('.cv-home:not([hidden])') && !anyDialogOpen();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.isComposing || !this.live() || typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.painter.redo();
        else this.painter.undo();
      } else if (k === 'y') {
        e.preventDefault();
        this.painter.redo();
      }
      return;
    }
    if (mod || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'b') this.painter.setTool('brush');
    else if (k === 'e') this.painter.setTool('eraser');
    else if (k === '[' || k === ']') {
      const s = this.painter.state().size;
      const next = k === ']' ? BRUSH_STEPS.find((n) => n > s) : BRUSH_STEPS.filter((n) => n < s).pop();
      if (next !== undefined) this.painter.setSize(next);
      writeSize(this.painter.state().size);
    } else if (k === 'c' && !e.repeat) this.holdCompare(true);
    else return;
    e.preventDefault();
  }

  private holdCompare(on: boolean): void {
    if (on === this.comparing) return;
    if (on && (this.compareBtn.disabled || !this.painter.comparable || this.running || this.preparing)) return;
    this.comparing = on;
    this.painter.showCompare(on);
    setClass(this.compareBtn, 'is-held', on);
  }

  private current(): Entry | undefined {
    return this.entries.find((e) => e.key === this.active);
  }

  private begin(media: Media): void {
    this.loadSeq++;
    this.entries = [{ key: SOURCE_KEY, media, parent: null }];
    this.active = SOURCE_KEY;
    this.running = null;
    this.preparing = false;
    this.painter.setBusy(false);
    void this.show(this.entries[0]);
    this.paintStrip();
    this.paintBar();
    this.loop.schedule();
  }

  private end(): void {
    this.loadSeq++;
    if (this.running) untrackJob(this.running.job);
    this.running = null;
    this.preparing = false;
    this.entries = [];
    this.active = '';
    this.holdCompare(false);
    this.painter.setBusy(false);
    this.painter.unload();
    this.paintStrip();
    this.loop.schedule();
  }

  private async show(entry: Entry): Promise<void> {
    const token = ++this.loadSeq;
    const media = entry.media;
    if (!media) return;
    const parent = entry.parent ? this.entries.find((e) => e.key === entry.parent)?.media : null;
    try {
      await this.painter.load(mediaFileUrl(media.id), parent ? mediaFileUrl(parent.id) : null);
    } catch (err) {
      if (token === this.loadSeq) toast(err instanceof Error && err.message ? err.message : t('The image could not be opened.'), 'error', { key: 'mr-open' });
      return;
    }
    if (token !== this.loadSeq) return;
    this.active = entry.key;
    this.paintStrip();
    this.paintBar();
    this.loop.schedule();
  }

  private async pick(key: string): Promise<void> {
    if (this.running || this.preparing || key === this.active) return;
    const entry = this.entries.find((e) => e.key === key);
    if (entry?.media) await this.show(entry);
  }

  private drop(key: string): void {
    if (key === SOURCE_KEY || this.running || this.preparing) return;
    const entry = this.entries.find((e) => e.key === key);
    if (!entry) return;
    const heirs = this.entries.filter((e) => e.parent === key);
    for (const h of heirs) h.parent = entry.parent;
    this.entries = this.entries.filter((e) => e.key !== key);
    if (this.active === key) void this.show(this.entries.find((e) => e.key === entry.parent) ?? this.entries[0]);
    else this.paintStrip();
  }

  private dropAll(): void {
    if (this.running || this.preparing) return;
    const source = this.entries.find((e) => e.key === SOURCE_KEY);
    if (!source) return;
    this.entries = [source];
    void this.show(source);
  }

  private paintStrip(): void {
    const items: StripItem[] = this.entries.map((e) => ({
      id: e.key,
      thumb: e.media ? mediaThumbUrl(e.media.id, 112) : null,
      label: t(e.key === SOURCE_KEY ? 'Original' : e.media ? 'Result' : 'Working'),
      busy: e.media === null,
      removable: e.key !== SOURCE_KEY && e.media !== null,
    }));
    this.shell.strip.set(items, this.active || null);
  }

  private onPainter(state: PainterState): void {
    this.paintBar(state);
    this.paintRun();
  }

  private paintBar(state: PainterState = this.painter.state()): void {
    const locked = !state.loaded || state.busy;
    for (const [tool, b] of Object.entries(this.toolBtns) as Array<[PaintTool, HTMLButtonElement]>) {
      setClass(b, 'is-chosen', state.tool === tool);
      setAttr(b, 'aria-pressed', String(state.tool === tool));
      setDisabled(b, locked);
    }
    setAttr(this.size, 'aria-label', t('Brush size'));
    if (Number(this.size.value) !== state.size) this.size.value = String(state.size);
    setText(this.sizeOut, `${state.size}`);
    setDisabled(this.size, locked);
    setDisabled(this.undoBtn, !state.canUndo);
    setDisabled(this.redoBtn, !state.canRedo);
    setDisabled(this.clearBtn, locked || !state.filled);
    setDisabled(this.invertBtn, locked);
    setAttr(this.overlayBtn, 'aria-pressed', String(state.overlay));
    setClass(this.overlayBtn, 'is-chosen', state.overlay);
    setDisabled(this.overlayBtn, !state.loaded);
    const entry = this.current();
    setDisabled(this.compareBtn, !(entry && entry.parent) || state.busy);
    setDisabled(this.downloadBtn, !entry?.media);
  }

  private useModel(model: WindowModel | null): void {
    if (!model) {
      this.paintRun();
      return;
    }
    this.options.setModel(model, this.saved.get(model.id) ?? {});
    this.saved.set(model.id, this.options.values());
    setHidden(this.prompt, model.prompt.field === null);
    this.loop.schedule();
  }

  private sourceKey(model: WindowModel): 'sourceImage' | 'referenceImages' {
    return acceptsInput(model, 'sourceImage') || !acceptsInput(model, 'referenceImages') ? 'sourceImage' : 'referenceImages';
  }

  private request(maskId: string | null): GenerateRequest | null {
    const model = this.shell.model();
    const entry = this.current();
    if (!model || !entry?.media) return null;
    return {
      model: model.id,
      page: PAGE,
      prompt: model.prompt.field === null ? '' : this.prompt.value.trim(),
      options: this.options.values(),
      media: { [this.sourceKey(model)]: entry.media.id, mask: maskId ?? entry.media.id },
      strategy: null,
      subscriberId: `tool:${PAGE}`,
    };
  }

  private paintRun(): void {
    const model = this.shell.model();
    const state = this.painter.state();
    const busy = this.running !== null || this.preparing;
    let gate: string | null = null;
    if (this.shell.editing && !state.busy && !state.filled) gate = t('Paint over the area you want removed.');
    let h = runHint(model, this.loop.plan, this.loop.error);
    if (!h.blocked && gate) h = { blocked: gate, hint: gate, hintKind: 'info' };
    this.runBar.paint({ model, plan: this.loop.plan, blocked: this.shell.editing ? h.blocked : null, hint: this.shell.editing ? h.hint : null, hintKind: h.hintKind, busy });
    setHidden(this.cancelBtn, this.running === null);
    setDisabled(this.cancelBtn, this.running === null);
  }

  private async generate(): Promise<void> {
    if (this.running || this.preparing) return;
    const model = this.shell.model();
    const entry = this.current();
    if (!model || !entry?.media || !this.painter.state().filled) return;
    this.preparing = true;
    this.holdCompare(false);
    this.painter.setBusy(true, t('Preparing the mask'));
    this.paintRun();
    let started = false;
    try {
      const mask = await this.painter.exportMask(editColour(model));
      if (mask.edited === 0) {
        toast(t('Paint over the area you want removed first.'), 'warning', { key: 'mr-empty' });
        return;
      }
      const item = await importBlob(mask.blob, 'region-mask.png', { hidden: true });
      const req = this.request(item.id);
      if (!req) return;
      const created = await runGenerate(model, req, null);
      const job = created?.[0];
      if (!job) return;
      this.running = { job: job.id };
      started = true;
      this.painter.setBusy(true, t('Removing the region'));
      const from = entry.key;
      trackJob(job, {
        done: (done, list) => this.finish(done, list, from),
        fail: (failed, message) => this.fail(failed, message),
      });
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The mask could not be sent.'), 'error', { key: 'mr-mask' });
    } finally {
      this.preparing = false;
      if (!started) this.painter.setBusy(false);
      this.paintRun();
      this.paintBar();
    }
  }

  private finish(job: Job, list: Media[], from: string): void {
    if (this.running?.job !== job.id) return;
    this.running = null;
    const media = list[0];
    const parent = this.entries.find((e) => e.key === from);
    if (!media || !parent) {
      this.painter.setBusy(false);
      this.paintRun();
      return;
    }
    const entry: Entry = { key: media.id, media, parent: parent.key };
    this.entries = [...this.entries.filter((e) => e.key !== entry.key), entry];
    this.painter.setBusy(false);
    toast(t('The region was removed. The result is saved in the library.'), 'success', { key: 'mr-done' });
    void this.show(entry);
    this.paintRun();
  }

  private fail(job: Job, message: string): void {
    if (this.running?.job !== job.id) return;
    this.running = null;
    this.painter.setBusy(false);
    if (job.status !== 'cancelled') toast(message, 'error', { key: 'mr-fail' });
    this.paintRun();
    this.paintBar();
  }

  private async cancel(): Promise<void> {
    const run = this.running;
    if (!run) return;
    setDisabled(this.cancelBtn, true);
    try {
      await jobs.cancel(run.job);
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The run could not be stopped.'), 'error', { key: 'mr-cancel' });
      setDisabled(this.cancelBtn, false);
    }
  }

  private async download(): Promise<void> {
    const media = this.current()?.media;
    if (media) await saveMedia([media.id]);
  }
}

let mounted = false;

export function mountRemoveRegion(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  new RemoveRegion(host);
}
