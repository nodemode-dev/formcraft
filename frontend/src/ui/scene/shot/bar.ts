import { models } from '../../../engine/models';
import { ASPECTS, type AspectId } from '../../../engine/scene/types';
import type { Media, WindowModel } from '../../../io/api';
import { optionLabel } from '../../../engine/labels';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { confirmAndDelete } from '../../delete-media';
import { icon } from '../../icons';
import { loadPrefs, onPrefs } from '../../prefs';
import { PickPop } from '../../prompt/pick-pop';
import { saveMedia } from '../../save-media';
import { toast } from '../../toasts';
import { openLightbox } from '../../lightbox/lightbox';
import type { SceneContext } from '../context';
import { CameraPick } from '../generate/camera-pick';
import { importFrame } from '../generate/frame';
import { chooseModel, fitAspect, frameCounts, frameModels, frameSlot } from '../generate/frame-models';
import { SceneHistory } from '../generate/history';
import { ModelPick } from '../generate/model-pick';
import { openKeySheet } from '../../prompt/key-sheet';
import { submitFrame } from '../generate/run';
import { readSaved, writeSaved } from '../generate/saved';
import { alive, characterRefs } from './refs';
import type { ShotFloat } from './strip';
import type { ShotStore } from './store';

const SHELL =
  `<section class="fc-shot-bar" role="group" aria-label="${t('Shot')}" data-en-aria="Shot">` +
  `<textarea class="fc-shot-prompt" rows="2" spellcheck="true" placeholder="${t('Describe what happens in the shot')}" data-en-ph="Describe what happens in the shot" aria-label="${t('Shot prompt')}" data-en-aria="Shot prompt"></textarea>` +
  `<div class="fc-shot-ctl"><span class="fc-shot-slot-model"></span><span class="fc-shot-slot-history"></span>` +
  `<button class="fc-pill fc-shot-aspect" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="fc-gen-cam-i">${icon('scRatio', 14)}</span><span class="fc-shot-aspect-t"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>` +
  `<span class="fc-shot-slot-cam"></span>` +
  `<button class="fc-pill fc-gen-icon fc-shot-save" type="button" data-en-title="Save frame to library" title="${t('Save frame to library')}" aria-label="${t('Save frame to library')}">${icon('library', 16)}</button>` +
  `<button class="fc-pill fc-gen-icon fc-shot-dl" type="button" data-en-title="Download frame" title="${t('Download frame')}" aria-label="${t('Download frame')}">${icon('download', 16)}</button>` +
  `<button class="cv-btn fc-shot-go" type="button"><span class="fc-shot-go-i">${icon('image', 14)}</span><span class="fc-shot-go-spin" hidden>${icon('loading', 14)}</span><span class="fc-shot-go-t" data-en="Generate">${t('Generate')}</span></button></div></section>`;

export class ShotBar {
  readonly el: HTMLElement;

  private readonly prompt: HTMLTextAreaElement;
  private readonly picker: ModelPick;
  private readonly cam: CameraPick;
  private readonly aspectBtn: HTMLButtonElement;
  private readonly aspectPop: PickPop;
  private readonly aspectList: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly dlBtn: HTMLButtonElement;
  private readonly go: HTMLButtonElement;
  private used: Media[] = [];
  private enterToGenerate = loadPrefs().enterToGenerate;
  private busy = false;
  private framing = false;
  private local = false;
  private noteSeq = 0;
  private noteTimer = 0;

  constructor(private readonly ctx: SceneContext, private readonly store: ShotStore, private readonly float: ShotFloat) {
    const saved = readSaved();
    this.el = el(SHELL);
    this.prompt = q<HTMLTextAreaElement>(this.el, '.fc-shot-prompt');
    this.aspectBtn = q<HTMLButtonElement>(this.el, '.fc-shot-aspect');
    this.saveBtn = q<HTMLButtonElement>(this.el, '.fc-shot-save');
    this.dlBtn = q<HTMLButtonElement>(this.el, '.fc-shot-dl');
    this.go = q<HTMLButtonElement>(this.el, '.fc-shot-go');
    this.picker = new ModelPick({
      modelId: saved.modelId,
      onChange: (m) => this.onModel(m),
      onAddKey: (m) => openKeySheet(q(this.el, '.fc-shot-bar'), m.provider, { onSaved: () => undefined }),
    });
    this.cam = new CameraPick(ctx);
    q(this.el, '.fc-shot-slot-model').replaceWith(this.picker.el);
    q(this.el, '.fc-shot-slot-history').replaceWith(new SceneHistory({ onPick: (entry) => this.fromHistory(entry) }).el);
    q(this.el, '.fc-shot-slot-cam').replaceWith(this.cam.el);

    this.aspectPop = new PickPop({ anchor: this.aspectBtn, label: 'Choose an aspect', className: 'fc-gen-cam-pop fc-shot-aspect-pop', prefer: 'up' });
    this.aspectPop.el.innerHTML = `<div class="fc-gen-cam-list" role="listbox" tabindex="-1"></div>`;
    this.aspectList = q(this.aspectPop.el, '.fc-gen-cam-list');
    relabel(this.el);
    this.prompt.value = ctx.store.doc.prompt;
    this.wire();
    this.paintAspect();
    this.paintGo();
    this.scheduleNote();
  }

  focus(): void {
    this.prompt.focus();
  }

  useReference(media: Media): void {
    if (this.used.some((m) => m.id === media.id)) return;
    this.used.push(media);
    this.float.setUsed(this.used);
    this.scheduleNote();
    toast(t('This still will be sent with the next shot as a reference.'), 'info', { key: 'scene-shot-ref' });
  }

  dropReference(id: string): void {
    this.used = this.used.filter((m) => m.id !== id);
    this.float.setUsed(this.used);
    this.scheduleNote();
  }

  private wire(): void {
    const { store: scene, editor } = this.ctx;
    this.prompt.addEventListener('input', () => {
      this.local = true;
      scene.setPrompt(this.prompt.value);
      this.local = false;
      this.paintGo();
    });
    this.prompt.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      const plain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
      if ((plain && this.enterToGenerate && !coarse) || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        void this.run();
      }
    });
    this.go.addEventListener('click', () => void this.run());
    this.saveBtn.addEventListener('click', () => void this.frame('save'));
    this.dlBtn.addEventListener('click', () => void this.frame('download'));
    this.aspectBtn.addEventListener('click', () => this.aspectPop.toggle(() => this.aspectList.querySelector<HTMLElement>('[aria-selected="true"]') ?? this.aspectList));
    this.aspectList.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-id]') : null;
      if (!row?.dataset.id) return;
      scene.setAspect(row.dataset.id as AspectId);
      this.aspectPop.close(true);
    });
    this.aspectBtn.addEventListener('click', () => this.paintAspectList(), { capture: true });
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart'] as const) {
      this.el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    this.float.onDropReference((id) => this.dropReference(id));
    scene.on('env', (keys) => {
      if (keys.includes('aspect')) this.paintAspect();
      if (keys.includes('activeCamera')) this.scheduleNote();
      if (keys.includes('prompt') && !this.local) {
        this.prompt.value = scene.doc.prompt;
        this.paintGo();
      }
    });
    scene.on('reset', () => {
      this.prompt.value = scene.doc.prompt;
      this.used = [];
      this.float.setUsed(this.used);
      this.paintAspect();
      this.paintGo();
      this.scheduleNote();
    });
    for (const ev of ['added', 'removed', 'changed', 'history'] as const) scene.on(ev, () => this.scheduleNote());
    this.ctx.view.events.on('built', () => this.scheduleNote());
    models.on('change', () => {
      this.paintGo();
      this.scheduleNote();
    });
    editor.on('mode', () => this.float.refresh());
    onPrefs((p) => {
      this.enterToGenerate = p.enterToGenerate;
      this.paintGo();
    });
    onLanguage(() => {
      relabel(this.el);
      this.paintAspect();
      this.paintGo();
    });
  }

  private paintAspect(): void {
    const a = this.ctx.store.doc.aspect;
    setText(q(this.aspectBtn, '.fc-shot-aspect-t'), a);
    const text = `${t('Aspect')}: ${a}`;
    setTitle(this.aspectBtn, text);
    setAttr(this.aspectBtn, 'aria-label', text);
    if (this.aspectPop.isOpen) this.paintAspectList();
  }

  private paintAspectList(): void {
    const active = this.ctx.store.doc.aspect;
    patchList(this.aspectList, ASPECTS, {
      key: (a) => a,
      create: (a) => {
        const row = el<HTMLButtonElement>(`<button class="fc-gen-cam-row" type="button" role="option"><span class="fc-gen-cam-name"></span><span class="fc-gen-cam-focal"></span><span class="fc-gen-cam-tick">${icon('check', 14)}</span></button>`);
        row.dataset.id = a;
        setText(q(row, '.fc-gen-cam-name'), a);
        return row;
      },
      update: () => undefined,
    });
    for (const node of Array.from(this.aspectList.children) as HTMLElement[]) {
      const on = node.dataset.id === active;
      setAttr(node, 'aria-selected', String(on));
      setClass(node, 'is-chosen', on);
    }
  }

  private paintGo(): void {
    const model = this.picker.current();
    const blank = this.prompt.value.trim() === '';
    const label = this.enterToGenerate ? `${t('Generate')} (Enter)` : t('Generate');
    let why = '';
    if (!model) why = models.failed ? t('The model list could not be loaded.') : models.ready && frameModels().length === 0 ? t('No image model takes a picture to work from.') : t('The models are still loading.');
    else if (blank && models.promptNeed(model, frameCounts(model, {})) === 'required') why = t('Write what happens in the shot first.');
    setAttr(this.go, 'aria-disabled', this.busy || why ? 'true' : 'false');
    setClass(this.go, 'is-disabled', !!why && !this.busy);
    setAttr(this.go, 'aria-busy', this.busy ? 'true' : null);
    setHidden(q(this.go, '.fc-shot-go-i'), this.busy);
    setHidden(q(this.go, '.fc-shot-go-spin'), !this.busy);
    setTitle(this.go, why || label);
    setAttr(this.go, 'aria-label', label);
    setClass(this.saveBtn, 'is-disabled', this.framing);
    setClass(this.dlBtn, 'is-disabled', this.framing);
    setAttr(this.saveBtn, 'aria-disabled', String(this.framing));
    setAttr(this.dlBtn, 'aria-disabled', String(this.framing));
  }

  private onModel(model: WindowModel): void {
    writeSaved({ modelId: model.id });
    this.paintGo();
    this.scheduleNote();
  }

  private room(model: WindowModel): number {
    const refs = model.inputs.referenceImages;
    if (!refs) return 0;
    const max = refs.max === undefined || refs.max === null ? 64 : refs.max;
    return Math.max(0, frameSlot(model) === 'referenceImages' ? max - 1 : max);
  }

  private async gather(model: WindowModel): Promise<{ ids: string[]; names: string[]; left: string[]; gone: string[] }> {
    const gone: string[] = [];
    const chars = await characterRefs(this.ctx, gone);
    const room = this.room(model);
    const ids: string[] = [];
    const names: string[] = [];
    const left: string[] = [];
    for (const m of this.used.slice()) {
      if (await alive(m.id)) continue;
      gone.push(m.name);
      this.used = this.used.filter((u) => u.id !== m.id);
      this.float.setUsed(this.used);
    }
    for (const c of chars) {
      if (ids.length < room) {
        ids.push(c.imageId);
        names.push(c.name);
      } else left.push(c.name);
    }
    for (const m of this.used) {
      if (ids.includes(m.id)) continue;
      if (ids.length < room) ids.push(m.id);
      else left.push(m.name);
    }
    return { ids, names, left, gone };
  }

  private scheduleNote(): void {
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => void this.paintNote(), 160);
  }

  private async paintNote(): Promise<void> {
    const seq = ++this.noteSeq;
    const model = this.picker.current();
    if (!model) {
      this.float.setNote('');
      return;
    }
    const got = await this.gather(model);
    if (seq !== this.noteSeq) return;
    let text = '';
    if (got.names.length) text = t('Character references added: {names}.').replace('{names}', got.names.join(', '));
    if (got.left.length) text = `${text} ${t('Left out, the model takes no more: {names}.').replace('{names}', got.left.join(', '))}`.trim();
    this.float.setNote(text);
  }

  private fromHistory(entry: { model: string; prompt: string }): void {
    this.prompt.value = entry.prompt;
    this.local = true;
    this.ctx.store.setPrompt(entry.prompt);
    this.local = false;
    const wanted = entry.model ? models.get(entry.model) : undefined;
    if (wanted && frameSlot(wanted) !== null) {
      this.picker.set(wanted.id);
      writeSaved({ modelId: wanted.id });
    } else if (entry.model) {
      toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'scene-gen-model-gone' });
    }
    this.paintGo();
    this.prompt.focus();
  }

  async run(): Promise<void> {
    if (this.busy) return;
    const model = this.picker.current() ?? chooseModel('');
    if (!model) {
      toast(models.failed ? t('The model list could not be loaded.') : t('The models are still loading.'), 'info', { key: 'scene-gen-models' });
      return;
    }
    if (!models.configured(model.provider)) {
      openKeySheet(q(this.el, '.fc-shot-bar'), model.provider, { onSaved: () => void this.run() });
      return;
    }
    const text = this.prompt.value;
    if (text.trim() === '' && models.promptNeed(model, frameCounts(model, {})) === 'required') {
      toast(t('Write what happens in the shot first.'), 'info', { key: 'scene-shot-blank' });
      this.prompt.focus();
      return;
    }
    const got = await this.gather(model).catch(() => ({ ids: [] as string[], names: [] as string[], left: [] as string[], gone: [] as string[] }));
    if (got.gone.length) toast(t('A reference picture is no longer in your library, so this shot went without it: {names}.').replace('{names}', got.gone.join(', ')), 'warning', { key: 'scene-shot-ref-gone' });
    const wanted: Record<string, unknown> = { ...readSaved().options };
    const fit = fitAspect(model, this.ctx.store.doc.aspect);
    if (fit) wanted.aspectRatio = fit;
    if (model.options.some((o) => o.key === 'count')) wanted.count = 1;
    const options = models.reconcile(model, wanted);
    const missing = models.missing(model, options);
    if (missing.length) {
      toast(t('Choose {options} before generating.').replace('{options}', missing.map((k) => t(optionLabel(k))).join(', ')), 'warning', { key: 'scene-gen-missing' });
      return;
    }
    const refs: Record<string, string | string[]> = got.ids.length ? { referenceImages: got.ids } : {};
    this.busy = true;
    this.paintGo();
    try {
      const out = await submitFrame(this.ctx, model, { modelId: model.id, prompt: text, options, refs });
      if (!out) return;
      this.store.begin('image', out.jobs, { prompt: text, modelId: model.id, sourceId: out.frame?.id ?? null, ratio: this.ctx.store.doc.aspect });
    } finally {
      this.busy = false;
      this.paintGo();
    }
  }

  private async frame(kind: 'download' | 'save'): Promise<void> {
    if (this.framing) return;
    this.framing = true;
    this.paintGo();
    try {
      const media = await importFrame(this.ctx, kind === 'download');
      if (kind === 'download') await saveMedia([media.id]);
      else
        toast(t('Frame saved to your library.'), 'success', {
          key: 'scene-frame-saved',
          actions: [{ label: t('Open'), run: () => openLightbox([media], 0, { actions: ['download', 'delete'], onAction: (a, m) => void (a === 'delete' && confirmAndDelete([m.id])) }) }],
        });
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t('The scene frame could not be captured.'), 'error', { key: 'scene-gen-frame' });
    } finally {
      this.framing = false;
      this.paintGo();
    }
  }
}
