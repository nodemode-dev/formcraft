import { jobs } from '../../engine/jobs';
import { models, optionDefaults, reconcile } from '../../engine/models';
import { optionLabel, valueLabel } from '../../engine/labels';
import { getMedia, mediaFileUrl, mediaThumbUrl, type GenerateRequest, type Media, type ModelOption, type OptionValue, type WindowModel } from '../../io/api';
import { clipsOf, extOf, importModelFile, isFbx, metaOf, patchMediaMeta, roleOf, sourceIdOf, swapExt, type MediaMeta, type MetaMedia } from '../../io/api-media-meta';
import { selectRow, toggleRow } from '../controls';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t, tn } from '../i18n';
import { openLibraryPicker } from '../library/library-modal';
import { ModelPicker } from '../prompt/model-picker';
import { saveMedia } from '../save-media';
import { toast } from '../toasts';
import { openUploadDialog } from '../upload/upload-dialog';
import { coverKey, ensureCover, onCover } from '../viewers/cover';
import { fbxToGlb, probeGltf } from '../viewers/fbx-convert';
import type { ModelKind, ModelViewer } from '../viewers/model-viewer';
import { HistoryStrip, PlanLoop, RunBar, runGenerate, runHint, toolButton, trackJob, untrackJob, uuid, type StripItem } from './tool-shell';
import '../../styles/tools-mesh.css';

const PAGE = 'mesh-tools';
const THUMB = 128;
const OWN_OPTIONS: ReadonlySet<string> = new Set(['inputFileType']);
const TYPE_EXT: Readonly<Record<string, string>> = {
  'model/gltf-binary': 'glb',
  'model/gltf+json': 'gltf',
  'model/obj': 'obj',
  'model/stl': 'stl',
  'application/vnd.autodesk.fbx': 'fbx',
  'model/vnd.usdz+zip': 'usdz',
};

interface Result { media: MetaMedia; label: string; original: Media | null; seq: number }
interface Pending { key: string; jobId: string | null; model: string; seq: number }
interface Group { id: string; el: HTMLElement; sync(values: Record<string, unknown>): void }
type Side = 'before' | 'after';

function acceptedExts(model: WindowModel): string[] | null {
  const types = model.inputs.sourceMesh?.types;
  if (!types?.length) return null;
  const out: string[] = [];
  for (const type of types) {
    const ext = TYPE_EXT[type.toLowerCase()];
    if (!ext) return null;
    out.push(ext);
  }
  return out;
}

function viewKind(m: Pick<Media, 'name'>): ModelKind | null {
  const ext = extOf(m.name);
  return ext === 'glb' || ext === 'gltf' || ext === 'fbx' || ext === 'obj' || ext === 'stl' ? ext : null;
}

function sizeText(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function coverThumb(m: Media): string | null {
  const key = coverKey(m);
  return key ? `${mediaThumbUrl(m.id, THUMB)}&c=${encodeURIComponent(key)}` : null;
}

function listWords(list: readonly string[]): string {
  const up = list.map((e) => e.toUpperCase());
  if (up.length <= 1) return up.join('');
  return `${up.slice(0, -1).join(', ')} ${t('or')} ${up[up.length - 1]}`;
}

function live(o: ModelOption, values: Record<string, unknown>): boolean {
  if (!o.requires) return true;
  return Object.entries(o.requires).every(([k, allowed]) => allowed.some((a) => String(a) === String(values[k])));
}

function buildGroup(model: WindowModel, change: (key: string, value: unknown) => void, fit: (key: string, raw: number) => unknown): Group {
  const root = el(`<div class="fc-ms-group" data-model="${escapeHtml(model.id)}"></div>`);
  const syncs: Array<(values: Record<string, unknown>) => void> = [];
  for (const o of model.options) {
    if (OWN_OPTIONS.has(o.key)) continue;
    const label = o.label ?? optionLabel(o.key);
    if (o.type === 'enum' && o.values?.length) {
      const list = o.values as OptionValue[];
      const text = (v: OptionValue): string => o.labels?.[String(v)] ?? valueLabel(o.key, v);
      const row = selectRow(label, list.map((v) => [String(v), text(v)] as const), (raw) => {
        const hit = list.find((v) => String(v) === raw);
        if (hit !== undefined) change(o.key, hit);
      });
      root.append(row.el);
      syncs.push((values) => {
        row.set(values[o.key] === undefined ? String(list[0]) : String(values[o.key]));
        setHidden(row.el, !live(o, values));
      });
    } else if (o.type === 'bool') {
      const row = toggleRow(label, (v) => change(o.key, v));
      root.append(row.el);
      syncs.push((values) => {
        row.set(values[o.key] === true);
        setHidden(row.el, !live(o, values));
      });
    } else if (o.type === 'int' || o.type === 'number') {
      const span = o.min !== undefined && o.max !== undefined ? `${o.min.toLocaleString('en-US')} ${t('to')} ${o.max.toLocaleString('en-US')}` : '';
      const row = el(
        `<label class="cv-field fc-ms-numrow"><span data-en="${escapeHtml(label)}">${escapeHtml(t(label))}</span>` +
          `<span class="fc-ms-num"><input class="cv-input" type="number" inputmode="numeric" data-en-ph="Auto" placeholder="${escapeHtml(t('Auto'))}"${o.min !== undefined ? ` min="${o.min}"` : ''}${o.max !== undefined ? ` max="${o.max}"` : ''}${o.step !== undefined ? ` step="${o.step}"` : ''}>` +
          `<span class="fc-ms-range">${escapeHtml(span)}</span></span></label>`,
      );
      const input = q<HTMLInputElement>(row, 'input');
      input.addEventListener('change', () => {
        const raw = input.valueAsNumber;
        if (!Number.isFinite(raw)) {
          input.value = '';
          change(o.key, undefined);
          return;
        }
        const fitted = fit(o.key, raw);
        if (typeof fitted === 'number') input.value = String(fitted);
        change(o.key, fitted);
      });
      root.append(row);
      syncs.push((values) => {
        const v = values[o.key];
        const shown = typeof v === 'number' ? String(v) : '';
        if (input.value !== shown && document.activeElement !== input) input.value = shown;
        setHidden(row, !live(o, values));
      });
    }
  }
  return { id: model.id, el: root, sync: (values) => syncs.forEach((s) => s(values)) };
}

class MeshToolsPage {
  readonly el: HTMLElement;

  private readonly head: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly card: HTMLElement;
  private readonly body: HTMLElement;
  private readonly picker: ModelPicker;
  private readonly strip: HistoryStrip;
  private readonly run = new RunBar('Generate');
  private readonly loop: PlanLoop;
  private readonly panes: Record<Side, HTMLElement>;
  private readonly hosts: Record<Side, HTMLElement>;
  private readonly noteText: HTMLElement;
  private readonly noteIcon: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly srcName: HTMLElement;
  private readonly srcMeta: HTMLElement;
  private readonly srcNote: HTMLElement;
  private readonly blurb: HTMLElement;
  private readonly options: HTMLElement;
  private readonly download: HTMLButtonElement;
  private readonly downloadFbx: HTMLButtonElement;

  private source: MetaMedia | null = null;
  private original: MetaMedia | null = null;
  private results: Result[] = [];
  private pending: Pending[] = [];
  private seqNo = 0;
  private active: string | null = null;
  private notice: { text: string; kind: 'info' | 'error' } | null = null;
  private submitting = false;
  private loading = false;
  private epoch = 0;
  private readonly values = new Map<string, Record<string, unknown>>();
  private readonly groups = new Map<string, Group>();
  private readonly viewers: Record<Side, ModelViewer | null> = { before: null, after: null };
  private readonly opening: Record<Side, Promise<ModelViewer> | null> = { before: null, after: null };
  private readonly shown: Record<Side, string> = { before: '', after: '' };

  constructor() {
    this.el = el(
      `<div class="fc-toolpage fc-ms" data-tool="mesh-tools" data-state="empty" data-history="bottom">` +
        `<header class="fc-tool-head" hidden><div class="fc-tool-id"><span class="fc-tool-mark">${icon('meshTools', 16)}</span><h2 class="fc-tool-title" data-en="Mesh tools">${t('Mesh tools')}</h2></div>` +
        `<div class="fc-tool-acts" role="toolbar" data-en-title="Mesh tools"></div><div class="fc-tool-pick"></div></header>` +
        `<section class="fc-tool-empty"><div class="fc-tool-card">` +
        `<span class="fc-tool-card-mark">${icon('meshTools', 28)}</span>` +
        `<h2 class="fc-tool-card-title" data-en="Mesh tools">${t('Mesh tools')}</h2>` +
        `<p class="fc-tool-card-note" data-en="Split a 3D model into parts or rebuild its mesh with cleaner topology. Every result is saved to your library.">${t('Split a 3D model into parts or rebuild its mesh with cleaner topology. Every result is saved to your library.')}</p>` +
        `<div class="fc-tool-card-btns"><button class="cv-btn cv-btn-primary" type="button" data-act="upload">${icon('upload', 14)}<span data-en="Upload 3D model">${t('Upload 3D model')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="library">${icon('library', 14)}<span data-en="Choose from library">${t('Choose from library')}</span></button></div>` +
        `<p class="fc-tool-card-hint" data-en="or drop a 3D file here">${t('or drop a 3D file here')}</p>` +
        `<div class="fc-tool-card-pick"></div>` +
        `<div class="fc-tool-card-veil" hidden>${icon('loading', 28)}</div></div></section>` +
        `<section class="fc-tool-body" hidden><div class="fc-tool-main"><div class="fc-tool-work">` +
        `<div class="fc-ms-panes">` +
        `<div class="fc-ms-pane" data-side="before" data-mode="view"><div class="fc-ms-host"></div><span class="fc-ms-tag" data-en="Before">${t('Before')}</span>` +
        `<div class="fc-ms-note"><span class="fc-ms-note-t"></span></div></div>` +
        `<div class="fc-ms-pane" data-side="after" data-mode="empty"><div class="fc-ms-host"></div><span class="fc-ms-tag" data-en="After">${t('After')}</span>` +
        `<div class="fc-ms-note"><span class="fc-ms-note-i">${icon('loading', 22)}</span><span class="fc-ms-note-t"></span></div>` +
        `<div class="fc-ms-chip" role="status" hidden><span class="fc-ms-chip-i">${icon('loading', 14)}</span><span class="fc-ms-chip-t"></span></div></div>` +
        `</div></div></div>` +
        `<div class="fc-tool-dock"><div class="fc-ms-panel">` +
        `<div class="fc-ms-src"><span class="fc-ms-src-name"></span><span class="fc-ms-src-meta"></span><p class="fc-ms-src-note" data-kind="warning" role="status"></p></div>` +
        `<i class="fc-ms-div"></i>` +
        `<div class="fc-ms-set"><p class="fc-ms-blurb"></p><div class="fc-ms-opts"></div></div>` +
        `<i class="fc-ms-div"></i>` +
        `<div class="fc-ms-run"></div></div></div>` +
        `<div class="fc-tool-foot"></div></section></div>`,
    );
    this.head = q(this.el, '.fc-tool-head');
    this.empty = q(this.el, '.fc-tool-empty');
    this.card = q(this.el, '.fc-tool-card');
    this.body = q(this.el, '.fc-tool-body');
    this.panes = { before: q(this.el, '[data-side="before"]'), after: q(this.el, '[data-side="after"]') };
    this.hosts = { before: q(this.panes.before, '.fc-ms-host'), after: q(this.panes.after, '.fc-ms-host') };
    this.noteText = q(this.panes.after, '.fc-ms-note-t');
    this.noteIcon = q(this.panes.after, '.fc-ms-note-i');
    this.chip = q(this.panes.after, '.fc-ms-chip');
    this.srcName = q(this.el, '.fc-ms-src-name');
    this.srcMeta = q(this.el, '.fc-ms-src-meta');
    this.srcNote = q(this.el, '.fc-ms-src-note');
    this.blurb = q(this.el, '.fc-ms-blurb');
    this.options = q(this.el, '.fc-ms-opts');

    const acts = q(this.el, '.fc-tool-acts');
    const change = toolButton({ label: 'Change model', icon: 'refresh', title: 'Choose a different 3D model', run: () => this.reset() });
    this.download = toolButton({ label: 'Download', icon: 'download', title: 'Save the selected result', run: () => void this.save(false) });
    this.downloadFbx = toolButton({ label: 'Download FBX', icon: 'download', title: 'Save the FBX file this result was made from', run: () => void this.save(true) });
    acts.append(change, this.download, this.downloadFbx);

    this.picker = new ModelPicker({ page: PAGE, onChange: () => undefined });
    q(this.el, '.fc-tool-card-pick').append(this.picker.el);

    this.strip = new HistoryStrip({ vertical: false, size: 56, label: 'History', clear: true });
    q(this.el, '.fc-tool-foot').append(this.strip.el);
    this.strip.onPick = (id) => this.pick(id);
    this.strip.onRemove = (id) => this.remove(id);
    this.strip.onClear = () => this.clear();

    this.loop = new PlanLoop(
      () => this.request(),
      () => this.paint(),
    );
    q(this.el, '.fc-ms-run').append(this.run.el);
    this.run.onRun = () => void this.generate();

    q(this.card, '[data-act="upload"]').addEventListener('click', () => void this.upload([]));
    q(this.card, '[data-act="library"]').addEventListener('click', () => void this.chooseFromLibrary());
    this.wireDrop();

    models.on('selected', (page) => {
      if (page === PAGE) this.modelChanged();
    });
    models.on('change', () => this.modelChanged());
    onCover((id) => {
      if (id === this.source?.id || this.results.some((r) => r.media.id === id)) this.paint();
    });
    relabel(this.el);
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
    this.paint();
  }

  private model(): WindowModel | null {
    return models.selected(PAGE);
  }

  private modelChanged(): void {
    this.notice = null;
    this.loop.schedule();
    this.paint();
  }

  private setSource(media: MetaMedia | null): void {
    this.cancelPending();
    this.source = media;
    this.original = null;
    this.results = [];
    this.active = null;
    this.notice = null;
    const editing = media !== null;
    this.el.dataset.state = editing ? 'editor' : 'empty';
    setHidden(this.head, !editing);
    setHidden(this.body, !editing);
    setHidden(this.empty, editing);
    q(this.el, editing ? '.fc-tool-pick' : '.fc-tool-card-pick').append(this.picker.el);
    if (!media) {
      this.dropViewers();
    } else {
      if (isFbx(media)) this.original = media;
      const link = sourceIdOf(media);
      if (link && !this.original) {
        void getMedia(link)
          .then((found) => {
            if (this.source !== media) return;
            this.original = found as MetaMedia;
            this.loop.schedule();
            this.paint();
          })
          .catch(() => undefined);
      }
      void ensureCover(media);
    }
    this.loop.schedule();
    this.paint();
  }

  private reset(): void {
    this.setSource(null);
  }

  private dropViewers(): void {
    this.epoch++;
    for (const side of ['before', 'after'] as const) {
      this.viewers[side]?.dispose();
      this.viewers[side] = null;
      this.opening[side] = null;
      this.shown[side] = '';
      this.hosts[side].replaceChildren();
    }
  }

  private async viewer(side: Side): Promise<ModelViewer> {
    const have = this.viewers[side];
    if (have) return have;
    const epoch = this.epoch;
    this.opening[side] ??= (async () => {
      const mod = await import('../viewers/model-viewer');
      const made = new mod.ModelViewer({ grid: true });
      if (epoch !== this.epoch) {
        made.dispose();
        throw new Error('superseded');
      }
      this.viewers[side] = made;
      this.hosts[side].replaceChildren(made.el);
      return made;
    })();
    return this.opening[side] as Promise<ModelViewer>;
  }

  private show(side: Side, media: Media | null): void {
    const id = media?.id ?? '';
    if (this.shown[side] === id) return;
    this.shown[side] = id;
    if (!media) return;
    const kind = viewKind(media);
    if (!kind) return;
    void this.viewer(side)
      .then((v) => {
        if (this.shown[side] !== id) return Promise.resolve();
        return v.load(mediaFileUrl(media.id), kind);
      })
      .catch(() => undefined);
  }

  private async upload(files: File[]): Promise<void> {
    if (this.loading) return;
    this.setLoading(true);
    try {
      const items = await openUploadDialog({ kinds: ['model'], files });
      const hit = items.find((m) => m.kind === 'model');
      if (hit) this.setSource(hit as MetaMedia);
    } finally {
      this.setLoading(false);
    }
  }

  private async chooseFromLibrary(): Promise<void> {
    if (this.loading) return;
    const picked = await openLibraryPicker({ kinds: ['model'], max: 1, title: t('Choose a 3D model') });
    const hit = picked.find((m) => m.kind === 'model');
    if (hit) this.setSource(hit as MetaMedia);
  }

  private setLoading(on: boolean): void {
    this.loading = on;
    setHidden(q(this.card, '.fc-tool-card-veil'), !on);
    for (const b of Array.from(this.card.querySelectorAll<HTMLButtonElement>('button'))) setDisabled(b, on);
  }

  private wireDrop(): void {
    const has = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const live = (): boolean => this.source === null;
    let depth = 0;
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
      void this.upload(Array.from(e.dataTransfer?.files ?? []));
    });
  }

  private fileFor(model: WindowModel): Media | null {
    const src = this.source;
    if (!src) return null;
    const exts = acceptedExts(model);
    if (!exts) return src;
    if (exts.includes(extOf(src.name))) return src;
    if (exts.includes('fbx') && this.original && isFbx(this.original)) return this.original;
    return null;
  }

  private incompatible(model: WindowModel): string | null {
    const src = this.source;
    const exts = acceptedExts(model);
    if (!src || !exts || this.fileFor(model)) return null;
    if (exts.length === 1 && exts[0] === 'fbx') {
      if (sourceIdOf(src) && !this.original) return null;
      return t('{model} reads FBX files only. This file has no FBX original, so upload the FBX again or choose another tool.').replace('{model}', model.label);
    }
    return t('{model} takes {types} files. This file is {kind}.').replace('{model}', model.label).replace('{types}', listWords(exts)).replace('{kind}', extOf(src.name).toUpperCase() || t('another format'));
  }

  private optionValues(model: WindowModel): Record<string, unknown> {
    let have = this.values.get(model.id);
    if (!have) {
      have = { ...optionDefaults(model) };
      this.values.set(model.id, have);
    }
    return have;
  }

  private request(model: WindowModel | null = this.model()): GenerateRequest | null {
    const file = model ? this.fileFor(model) : null;
    if (!model || !file) return null;
    const raw: Record<string, unknown> = { ...this.optionValues(model) };
    if (model.options.some((o) => o.key === 'inputFileType')) raw.inputFileType = extOf(file.name) === 'obj' ? 'obj' : 'glb';
    return { model: model.id, page: PAGE, prompt: '', options: reconcile(model, raw), media: { sourceMesh: file.id }, subscriberId: 'tool:mesh-tools' };
  }

  private group(model: WindowModel): Group {
    let have = this.groups.get(model.id);
    if (!have) {
      have = buildGroup(
        model,
        (key, value) => {
          const values = this.optionValues(model);
          if (value === undefined) delete values[key];
          else values[key] = value;
          this.notice = null;
          this.loop.schedule();
          this.paint();
        },
        (key, raw) => reconcile(model, { ...this.optionValues(model), [key]: raw })[key],
      );
      this.groups.set(model.id, have);
      this.options.append(have.el);
      relabel(have.el);
    }
    return have;
  }

  private async generate(): Promise<void> {
    const model = this.model();
    const src = this.source;
    if (!model || !src || this.submitting) return;
    const req = this.request(model);
    if (!req) return;
    const slot: Pending = { key: uuid(), jobId: null, model: model.label, seq: ++this.seqNo };
    this.pending.push(slot);
    this.notice = null;
    this.submitting = true;
    this.paint();
    const created = await runGenerate(model, req, this.loop.matching(req));
    this.submitting = false;
    if (!this.pending.includes(slot)) {
      for (const j of created ?? []) void jobs.cancel(j.id).catch(() => undefined);
      this.paint();
      return;
    }
    if (!created || !created.length) {
      this.pending = this.pending.filter((p) => p !== slot);
      this.paint();
      return;
    }
    created.forEach((job, i) => {
      let mine = slot;
      if (i > 0) {
        mine = { ...slot, key: uuid(), jobId: null, seq: ++this.seqNo };
        this.pending.push(mine);
      }
      mine.jobId = job.id;
      trackJob(job, {
        done: (_j, media) => void this.landed(mine, media),
        fail: (_j, message) => this.failed(mine, message),
      });
    });
    this.paint();
  }

  private inheritedRole(): MetaMedia['role'] {
    const src = this.source;
    return (src && roleOf(src)) ?? 'object';
  }

  private async fromFbx(fbx: Media, label: string, seq: number): Promise<Result> {
    try {
      const res = await fetch(mediaFileUrl(fbx.id));
      if (!res.ok) throw new Error('download');
      const made = await fbxToGlb(await res.arrayBuffer());
      const glb = await importModelFile(made.glb, swapExt(fbx.name, 'glb'), { hidden: false });
      const meta: MediaMeta = { sourceId: fbx.id, clips: made.clips, rig: made.rig };
      const role = this.inheritedRole();
      const saved = await patchMediaMeta(glb.id, { role, meta }).catch(() => glb);
      const kept = await patchMediaMeta(fbx.id, { role, meta: { glbId: saved.id }, hidden: true }).catch(() => fbx);
      void ensureCover(saved, { source: made.glb });
      return { media: saved, label, original: kept, seq };
    } catch {
      this.notice = { text: t('{name} could not be converted for preview. The FBX file is in your library.').replace('{name}', fbx.name), kind: 'error' };
      return { media: fbx as MetaMedia, label, original: fbx, seq };
    }
  }

  private async plain(m: Media, label: string, seq: number): Promise<Result> {
    let media = m as MetaMedia;
    const role = this.inheritedRole();
    let blob: Blob | undefined;
    let meta: MediaMeta | undefined;
    if (extOf(m.name) === 'glb') {
      try {
        const res = await fetch(mediaFileUrl(m.id));
        if (res.ok) {
          blob = await res.blob();
          const found = await probeGltf(blob);
          meta = { clips: found.clips, rig: found.rig };
        }
      } catch {
        meta = undefined;
      }
    }
    if ((role && roleOf(media) === null) || (meta && !metaOf(media).rig)) {
      media = await patchMediaMeta(m.id, { ...(role && roleOf(media) === null ? { role } : {}), ...(meta ? { meta: { ...metaOf(media), ...meta } } : {}) }).catch(() => media);
    }
    void ensureCover(media, blob ? { source: blob } : undefined);
    return { media, label, original: null, seq };
  }

  private async landed(slot: Pending, list: Media[]): Promise<void> {
    if (!this.pending.includes(slot)) return;
    const models3d = list.filter((m) => m.kind === 'model');
    if (!models3d.length) {
      this.failed(slot, t('The provider returned no 3D file.'));
      return;
    }
    let added = 0;
    for (let i = 0; i < models3d.length; i++) {
      if (!this.pending.includes(slot)) return;
      const m = models3d[i];
      const label = models3d.length > 1 ? `${slot.model} · ${t('part {n}').replace('{n}', String(i + 1))}` : slot.model;
      const done = isFbx(m) ? await this.fromFbx(m, label, slot.seq) : await this.plain(m, label, slot.seq);
      if (!this.pending.includes(slot)) return;
      if (!this.results.some((r) => r.media.id === done.media.id)) {
        this.results.push(done);
        added++;
        if (this.active === null || i === 0) this.active = done.media.id;
      }
      this.paint();
    }
    this.pending = this.pending.filter((p) => p !== slot);
    if (added && !this.notice) this.notice = { text: tn(added, '{n} result saved to your library.', '{n} results saved to your library.'), kind: 'info' };
    this.paint();
  }

  private failed(slot: Pending, message: string): void {
    if (!this.pending.includes(slot)) return;
    this.pending = this.pending.filter((p) => p !== slot);
    this.notice = { text: t('That run could not finish. {message}').replace('{message}', message), kind: 'error' };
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

  private current(): Result | null {
    return this.results.find((r) => r.media.id === this.active) ?? null;
  }

  private async save(fbx: boolean): Promise<void> {
    const cur = this.current();
    if (!cur) return;
    const id = fbx ? (cur.original?.id ?? sourceIdOf(cur.media)) : cur.media.id;
    if (!id) {
      toast(t('There is no FBX file for this result.'), 'info', { key: 'mesh-fbx' });
      return;
    }
    await saveMedia([id]);
  }

  private items(): StripItem[] {
    const out: StripItem[] = [];
    const src = this.source;
    if (src) out.push({ id: src.id, thumb: coverThumb(src), label: t('Original'), removable: false });
    const rows: Array<{ at: number; item: StripItem }> = [];
    for (const r of this.results) rows.push({ at: r.seq, item: { id: r.media.id, thumb: coverThumb(r.media), label: r.label, removable: true } });
    for (const p of this.pending) if (!this.results.some((r) => r.seq === p.seq)) rows.push({ at: p.seq + 0.5, item: { id: p.key, thumb: null, label: t('Working on {model}').replace('{model}', p.model), busy: true, removable: true } });
    rows.sort((a, b) => a.at - b.at);
    for (const row of rows) out.push(row.item);
    return out;
  }

  private paintSource(model: WindowModel | null): string | null {
    const src = this.source;
    if (!src) return null;
    setText(this.srcName, src.name);
    setTitle(this.srcName, src.name);
    const bits = [extOf(src.name).toUpperCase() || t('3D'), sizeText(src.bytes)];
    const role = roleOf(src);
    if (role) bits.push(t(role.charAt(0).toUpperCase() + role.slice(1)));
    const clips = clipsOf(src).length;
    if (clips) bits.push(tn(clips, '{n} animation', '{n} animations'));
    if (this.original && !isFbx(src)) bits.push(t('FBX original kept'));
    setText(this.srcMeta, bits.join(' · '));
    const why = model ? this.incompatible(model) : null;
    setText(this.srcNote, why ?? '');
    setTitle(this.srcNote, why ?? '');
    return why;
  }

  private paint(): void {
    const src = this.source;
    const model = this.model();
    const why = this.paintSource(model);
    this.strip.set(this.items(), src ? (this.active ?? src.id) : null);
    if (model) {
      const group = this.group(model);
      for (const g of this.groups.values()) setHidden(g.el, g.id !== model.id);
      group.sync(reconcile(model, this.optionValues(model)));
      setText(this.blurb, model.blurb);
      setTitle(this.blurb, model.note ?? model.blurb);
    } else {
      setText(this.blurb, '');
    }
    const cur = this.current();
    setDisabled(this.download, !cur);
    setDisabled(this.downloadFbx, !cur || !(cur.original || sourceIdOf(cur.media)));
    this.showPanes(cur);

    const guide = runHint(model, this.loop.plan, this.loop.error);
    const finding = src !== null && model !== null && why === null && this.fileFor(model) === null;
    const blocked = why ?? (finding ? t('Looking for the FBX original.') : guide.blocked);
    const hint = why ? (this.notice?.text ?? null) : (this.notice?.text ?? guide.hint);
    this.run.paint({
      model,
      plan: why ? null : this.loop.plan,
      blocked,
      hint,
      hintKind: this.notice ? this.notice.kind : guide.hintKind,
      busy: this.submitting,
    });
  }

  private showPanes(cur: Result | null): void {
    this.show('before', this.source);
    this.show('after', cur ? cur.media : null);
    const working = this.pending.length > 0;
    const after = this.panes.after;
    after.dataset.mode = cur ? 'view' : 'empty';
    setHidden(this.chip, !(cur && working));
    if (cur && working) setText(q(this.chip, '.fc-ms-chip-t'), t('Working on another run'));
    setClass(this.noteIcon, 'is-idle', !working);
    const sec = this.model()?.expectedSec;
    const time = sec ? t('{n} s').replace('{n}', String(Math.round(sec))) : '';
    setText(this.noteText, working ? (time ? t('Working on it. This usually takes about {time}.').replace('{time}', time) : t('Working on it.')) : t('Run a tool to see the result here.'));
    const unsupported = this.source !== null && viewKind(this.source) === null;
    this.panes.before.dataset.mode = unsupported ? 'empty' : 'view';
    setText(q(this.panes.before, '.fc-ms-note-t'), unsupported ? t('This format has no preview here.') : '');
    setAttr(after, 'aria-busy', working ? 'true' : null);
  }
}

let page: MeshToolsPage | null = null;

export function mountMeshTools(host: HTMLElement): void {
  if (page) return;
  page = new MeshToolsPage();
  host.replaceChildren(page.el);
}
