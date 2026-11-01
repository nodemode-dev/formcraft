import { jobs } from '../../engine/jobs';
import { models, optionDefaults } from '../../engine/models';
import { mediaFileUrl, mediaThumbUrl, type GenerateRequest, type Media, type WindowModel } from '../../io/api';
import { el, q, setAttr, setDisabled, setHidden, setStyleVar, setText, swapMedia } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t, tn } from '../i18n';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { TILTS, OrbitSphere, displayRotation, snapTilt, storedRotation } from './orbit-sphere';
import { PlanLoop, RunBar, ToolShell, runGenerate, runHint, toolButton, trackJob, untrackJob, uuid, type StripItem } from './tool-shell';

const PAGE = 'angles';
const ZOOMS: readonly number[] = [0, 5, 10];
const ZOOM_FALLBACK = 5;
const THUMB = 128;

interface Result { media: Media; rotation: number; tilt: number; zoom: number }
interface Pending { key: string; jobId: string | null; rotation: number; tilt: number; zoom: number }
interface Slide { row: HTMLElement; input: HTMLInputElement; out: HTMLElement; ticks: HTMLElement; sig: string }

function slide(label: string): Slide {
  const row = el(
    `<div class="fc-ang-row"><span class="fc-ang-lab" data-en="${label}">${t(label)}</span>` +
      `<div class="fc-slide-track"><span class="fc-ticks" aria-hidden="true"></span><input class="fc-range" type="range" aria-label="${t(label)}"></div>` +
      `<output class="fc-ang-out"></output></div>`,
  );
  return { row, input: q(row, 'input'), out: q(row, 'output'), ticks: q(row, '.fc-ticks'), sig: '' };
}

function span(s: Slide, min: number, max: number, step: number): void {
  const sig = `${min}|${max}|${step}`;
  if (s.sig === sig) return;
  s.sig = sig;
  s.input.min = String(min);
  s.input.max = String(max);
  s.input.step = String(step);
  const stops: string[] = [];
  for (let v = min; v <= max + 1e-9; v += step) stops.push(`<i style="--p:${(((v - min) / (max - min)) * 100).toFixed(3)}"></i>`);
  s.ticks.innerHTML = stops.join('');
}

function fill(s: Slide): void {
  const lo = Number(s.input.min);
  const hi = Number(s.input.max);
  setStyleVar(s.input, '--f', String(hi > lo ? (s.input.valueAsNumber - lo) / (hi - lo) : 0));
}

const degrees = (n: number): string => `${n}°`;

class AnglesPage {
  private readonly shell: ToolShell;
  private readonly orb: OrbitSphere;
  private readonly run = new RunBar('Generate');
  private readonly loop: PlanLoop;
  private readonly stage: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly chip: HTMLElement;
  private readonly rot = slide('Rotation');
  private readonly tilt = slide('Tilt');
  private readonly zoom = slide('Zoom');
  private readonly download: HTMLButtonElement;

  private source: Media | null = null;
  private rotation = 0;
  private tiltValue = 0;
  private zoomValue = ZOOM_FALLBACK;
  private tilts: readonly number[] = TILTS;
  private zooms: readonly number[] = ZOOMS;
  private results: Result[] = [];
  private pending: Pending[] = [];
  private active: string | null = null;
  private notice: string | null = null;
  private submitting = false;
  private shown = '';
  private shownSeq = 0;
  private holding = '';

  constructor() {
    this.shell = new ToolShell({
      id: 'angles',
      title: 'Angles',
      description: 'Pick one picture and move the camera around it. A new view is made from the angle you choose.',
      icon: 'angles',
      page: PAGE,
      history: 'right',
      tile: 64,
      clear: true,
      onSource: (m) => this.setSource(m),
      onReset: () => this.reset(),
      onModel: () => this.modelChanged(),
    });
    this.loop = new PlanLoop(
      () => this.request(),
      () => this.paint(),
    );
    this.orb = new OrbitSphere({ onChange: (r, v) => this.fromSphere(r, v) });

    this.stage = el('<div class="fc-ang-stage fc-checker"><img class="fc-ang-img" alt="" draggable="false"><div class="fc-ang-chip" role="status" hidden><span class="fc-ang-chip-i">' + icon('loading', 14) + '</span><span class="fc-ang-chip-t"></span></div></div>');
    this.img = q(this.stage, '.fc-ang-img');
    this.chip = q(this.stage, '.fc-ang-chip');
    this.shell.work.append(this.stage);

    this.download = toolButton({ label: 'Download', icon: 'download', title: 'Save the selected angle', run: () => void this.save() });
    this.shell.actions.append(this.download);

    const panel = el(
      `<div class="fc-ang-panel"><div class="fc-ang-orb"></div><i class="fc-ang-div"></i><div class="fc-ang-sliders"></div><i class="fc-ang-div"></i><div class="fc-ang-run"></div></div>`,
    );
    q(panel, '.fc-ang-orb').append(this.orb.el);
    q(panel, '.fc-ang-sliders').append(this.rot.row, this.tilt.row, this.zoom.row);
    q(panel, '.fc-ang-run').append(this.run.el);
    this.shell.dock.append(panel);

    span(this.rot, -180, 180, 45);
    span(this.tilt, TILTS[0], TILTS[TILTS.length - 1], 30);
    span(this.zoom, ZOOMS[0], ZOOMS[ZOOMS.length - 1], 5);
    for (const [s, kind] of [[this.rot, 'rotation'], [this.tilt, 'tilt'], [this.zoom, 'zoom']] as const) {
      s.input.addEventListener('input', () => this.fromSlider(kind, false));
      s.input.addEventListener('change', () => this.fromSlider(kind, true));
      s.input.addEventListener('pointerdown', () => {
        this.holding = kind;
      });
    }
    window.addEventListener('pointerup', () => {
      this.holding = '';
    });

    this.run.onRun = () => void this.generate();
    this.shell.strip.onPick = (id) => this.pick(id);
    this.shell.strip.onRemove = (id) => this.remove(id);
    this.shell.strip.onClear = () => this.clear();

    models.on('change', () => {
      this.modelChanged();
    });
    onLanguage(() => {
      relabel(this.shell.el);
      this.paint();
    });
    this.zoomValue = this.defaultZoom();
    this.modelChanged();
    this.syncControls();
    this.paint();
  }

  get el(): HTMLElement {
    return this.shell.el;
  }

  private defaultZoom(): number {
    const m = this.shell.model();
    const d = m ? Number(optionDefaults(m).zoom) : NaN;
    return Number.isFinite(d) ? snap(d, this.zooms) : ZOOM_FALLBACK;
  }

  private modelChanged(): void {
    const m = this.shell.model();
    const vertical = m?.options.find((o) => o.key === 'verticalAngle');
    const lo = vertical?.min ?? TILTS[0];
    const hi = vertical?.max ?? TILTS[TILTS.length - 1];
    const tilts = TILTS.filter((v) => v >= lo && v <= hi);
    this.tilts = tilts.length ? tilts : TILTS;
    const zoomOpt = m?.options.find((o) => o.key === 'zoom');
    const zl = zoomOpt?.min ?? ZOOMS[0];
    const zh = zoomOpt?.max ?? ZOOMS[ZOOMS.length - 1];
    const zooms = ZOOMS.filter((v) => v >= zl && v <= zh);
    this.zooms = zooms.length ? zooms : ZOOMS;
    this.tiltValue = snapTilt(this.tiltValue, this.tilts);
    this.zoomValue = snap(this.zoomValue, this.zooms);
    this.notice = null;
    span(this.tilt, this.tilts[0], this.tilts[this.tilts.length - 1], 30);
    span(this.zoom, this.zooms[0], this.zooms[this.zooms.length - 1], 5);
    this.orb.setTilts(this.tilts);
    this.syncControls();
    this.loop.schedule();
    this.paint();
  }

  private setSource(media: Media): void {
    this.source = media;
    this.results = [];
    this.active = null;
    this.notice = null;
    setStyleVar(this.stage, '--ar', String(media.width && media.height ? media.width / media.height : 4 / 3));
    this.showImage();
    this.loop.schedule();
    this.paint();
  }

  private reset(): void {
    this.cancelPending();
    this.source = null;
    this.results = [];
    this.active = null;
    this.notice = null;
    this.rotation = 0;
    this.tiltValue = 0;
    this.zoomValue = this.defaultZoom();
    this.tiltValue = snapTilt(this.tiltValue, this.tilts);
    this.syncControls();
    this.loop.schedule();
    this.paint();
  }

  private cancelPending(): void {
    for (const p of this.pending) {
      if (p.jobId) {
        untrackJob(p.jobId);
        void jobs.cancel(p.jobId).catch(() => undefined);
      }
    }
    this.pending = [];
  }

  private fromSphere(rotation: number, tilt: number): void {
    this.rotation = rotation;
    this.tiltValue = tilt;
    this.configChanged();
  }

  private fromSlider(kind: 'rotation' | 'tilt' | 'zoom', settle: boolean): void {
    if (kind === 'rotation') this.rotation = storedRotation(this.rot.input.valueAsNumber);
    else if (kind === 'tilt') this.tiltValue = snapTilt(this.tilt.input.valueAsNumber, this.tilts);
    else this.zoomValue = snap(this.zoom.input.valueAsNumber, this.zooms);
    if (settle) this.holding = '';
    this.configChanged();
  }

  private configChanged(): void {
    this.notice = null;
    this.syncControls();
    this.loop.schedule();
    this.paint();
  }

  private syncControls(): void {
    this.orb.set(this.rotation, this.tiltValue);
    const place = (s: Slide, value: number, label: string, key: string): void => {
      if (this.holding !== key && s.input.valueAsNumber !== value) s.input.value = String(value);
      fill(s);
      setText(s.out, label);
    };
    place(this.rot, displayRotation(this.rotation), degrees(displayRotation(this.rotation)), 'rotation');
    place(this.tilt, this.tiltValue, degrees(this.tiltValue), 'tilt');
    place(this.zoom, this.zoomValue, String(this.zoomValue), 'zoom');
  }

  private request(model: WindowModel | null = this.shell.model()): GenerateRequest | null {
    const src = this.source;
    if (!src || !model) return null;
    return {
      model: model.id,
      page: PAGE,
      prompt: '',
      options: { horizontalAngle: this.rotation, verticalAngle: this.tiltValue, zoom: this.zoomValue },
      media: { sourceImage: src.id },
      subscriberId: 'tool:angles',
    };
  }

  private async generate(): Promise<void> {
    const model = this.shell.model();
    const src = this.source;
    if (!model || !src || this.submitting) return;
    const req = this.request(model);
    if (!req) return;
    const entry: Pending = { key: uuid(), jobId: null, rotation: this.rotation, tilt: this.tiltValue, zoom: this.zoomValue };
    this.pending.push(entry);
    this.notice = null;
    this.submitting = true;
    this.paint();
    const created = await runGenerate(model, req, this.loop.matching(req));
    this.submitting = false;
    if (!this.pending.includes(entry)) {
      for (const j of created ?? []) void jobs.cancel(j.id).catch(() => undefined);
      this.paint();
      return;
    }
    if (!created || !created.length) {
      this.pending = this.pending.filter((p) => p !== entry);
      this.paint();
      return;
    }
    created.forEach((job, i) => {
      let slot = entry;
      if (i > 0) {
        slot = { ...entry, key: uuid(), jobId: null };
        this.pending.push(slot);
      }
      slot.jobId = job.id;
      trackJob(job, {
        done: (_j, media) => this.landed(slot, media),
        fail: (_j, message) => this.failed(slot, message),
      });
    });
    this.paint();
  }

  private landed(slot: Pending, media: Media[]): void {
    if (!this.pending.includes(slot)) return;
    this.pending = this.pending.filter((p) => p !== slot);
    const fresh = media.filter((m) => m.kind === 'image' && !this.results.some((r) => r.media.id === m.id));
    for (const m of fresh) this.results.push({ media: m, rotation: slot.rotation, tilt: slot.tilt, zoom: slot.zoom });
    if (fresh.length) this.active = fresh[0].id;
    this.paint();
  }

  private failed(slot: Pending, message: string): void {
    if (!this.pending.includes(slot)) return;
    this.pending = this.pending.filter((p) => p !== slot);
    this.notice = t('That angle could not be made. {message}').replace('{message}', message);
    this.paint();
  }

  private pick(id: string): void {
    const src = this.source;
    if (!src) return;
    if (id === src.id) this.active = null;
    else if (this.results.some((r) => r.media.id === id)) this.active = id;
    else return;
    this.paint();
  }

  private remove(id: string): void {
    const slot = this.pending.find((p) => p.key === id);
    if (slot) {
      this.pending = this.pending.filter((p) => p !== slot);
      if (slot.jobId) {
        untrackJob(slot.jobId);
        void jobs.cancel(slot.jobId).catch(() => undefined);
      }
    } else {
      this.results = this.results.filter((r) => r.media.id !== id);
      if (this.active === id) this.active = null;
    }
    this.paint();
  }

  private clear(): void {
    this.cancelPending();
    this.results = [];
    this.active = null;
    this.paint();
  }

  private async save(): Promise<void> {
    if (!this.active) return;
    if (this.pending.length) {
      toast(t('Wait for the running generation to finish.'), 'info', { key: 'angles-save' });
      return;
    }
    await saveMedia([this.active]);
  }

  private showImage(): void {
    const id = this.active ?? this.source?.id ?? '';
    if (!id || id === this.shown) return;
    this.shown = id;
    const seq = ++this.shownSeq;
    swapMedia(this.img, mediaFileUrl(id)).catch(() => {
      if (seq === this.shownSeq) this.shown = '';
    });
  }

  private items(): StripItem[] {
    const out: StripItem[] = [];
    const src = this.source;
    if (src) out.push({ id: src.id, thumb: mediaThumbUrl(src.id, THUMB), label: t('Original'), removable: false });
    for (const r of this.results) {
      out.push({
        id: r.media.id,
        thumb: mediaThumbUrl(r.media.id, THUMB),
        label: t('Rotation {r}, tilt {t}, zoom {z}').replace('{r}', degrees(displayRotation(r.rotation))).replace('{t}', degrees(r.tilt)).replace('{z}', String(r.zoom)),
        removable: true,
      });
    }
    for (const p of this.pending) {
      out.push({ id: p.key, thumb: null, label: t('Making this angle'), busy: true, removable: true });
    }
    return out;
  }

  private paint(): void {
    const src = this.source;
    this.showImage();
    this.shell.strip.set(this.items(), src ? (this.active ?? src.id) : null);
    const count = this.pending.length;
    const model = this.shell.model();
    setHidden(this.chip, count === 0);
    if (count) {
      const sec = model?.expectedSec;
      const base = tn(count, 'Making {n} angle', 'Making {n} angles');
      setText(q(this.chip, '.fc-ang-chip-t'), sec ? `${base}, ${t('usually about {time}').replace('{time}', t('{n} s').replace('{n}', String(Math.round(sec))))}` : base);
    }
    setDisabled(this.download, !this.active || count > 0);
    setAttr(this.download, 'title', !this.active ? t('Select a generated angle to save it.') : count > 0 ? t('Wait for the running generation to finish.') : t('Save the selected angle'));
    const guide = runHint(model, this.loop.plan, this.loop.error);
    const hint = this.notice ?? guide.hint;
    this.run.paint({
      model,
      plan: this.loop.plan,
      blocked: guide.blocked,
      hint,
      hintKind: this.notice ? 'error' : guide.hintKind,
      busy: this.submitting,
    });
  }
}

function snap(value: number, list: readonly number[]): number {
  return list.reduce((best, c) => (Math.abs(c - value) < Math.abs(best - value) ? c : best), list[0]);
}

let page: AnglesPage | null = null;

export function mountAngles(host: HTMLElement): void {
  if (page) return;
  page = new AnglesPage();
  host.replaceChildren(page.el);
}
