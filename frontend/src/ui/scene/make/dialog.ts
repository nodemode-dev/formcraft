import { models } from '../../../engine/models';
import { priceSummary } from '../../../engine/labels';
import { mediaThumbUrl, type Media, type WindowModel } from '../../../io/api';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { handTarget, type HandSide } from '../hand';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLibraryPicker } from '../../library/library-modal';
import type { SceneContext } from '../context';
import { PAGE_FOR, acceptsPicture, modelsFor } from './request';
import { estimateHeight, estimateSize } from './size';
import type { MakeKind, MakeSpec, RigMode } from './types';

type Source = 'none' | 'picture' | 'frame';

const STORE = 'formcraft.scene.make';
const TITLES: Record<MakeKind, string> = { object: 'Generate object', character: 'Generate character', world: 'Generate world' };
const HOLD: Record<MakeKind, string> = {
  object: 'Describe the object, for example a worn leather armchair',
  character: 'Describe the character, for example a tired detective in a long coat',
  world: 'Describe the place, for example a rain-soaked alley at night',
};

const span = (text: string): string => `<span data-en="${escapeHtml(text)}">${escapeHtml(t(text))}</span>`;

function recall(): Partial<Record<MakeKind, string>> {
  try {
    const raw = window.localStorage.getItem(STORE);
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    return data && typeof data === 'object' ? (data as Partial<Record<MakeKind, string>>) : {};
  } catch {
    return {};
  }
}

function remember(kind: MakeKind, id: string): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify({ ...recall(), [kind]: id }));
  } catch {
    return;
  }
}

export class MakeDialog {
  readonly root: HTMLElement;

  private kind: MakeKind = 'object';
  private source: Source = 'none';
  private picture: Media | null = null;
  private readonly title: HTMLElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly sources: HTMLButtonElement[];
  private readonly pic: HTMLElement;
  private readonly picImg: HTMLImageElement;
  private readonly picName: HTMLElement;
  private readonly select: HTMLSelectElement;
  private readonly sizeRow: HTMLElement;
  private readonly sizeLabel: HTMLElement;
  private readonly size: HTMLInputElement;
  private readonly rigRow: HTMLElement;
  private readonly handRow: HTMLElement;
  private readonly hand: HTMLSelectElement;
  private readonly rig: HTMLSelectElement;
  private readonly note: HTMLElement;
  private readonly go: HTMLButtonElement;
  private busy = false;

  constructor(
    private readonly ctx: SceneContext,
    private readonly submit: (spec: MakeSpec) => Promise<boolean>,
  ) {
    this.root = el(
      `<section class="fc-mk-panel" role="dialog" aria-label="${escapeHtml(t('Generate into the scene'))}" hidden>` +
        `<header class="fc-mk-head"><h2 class="fc-mk-title"></h2><button type="button" class="fc-mk-close" aria-label="${escapeHtml(t('Close'))}" data-en-title="Close">${icon('close', 14)}</button></header>` +
        `<textarea class="fc-mk-prompt" rows="3" spellcheck="true" maxlength="2000"></textarea>` +
        `<div class="fc-mk-src" role="group" aria-label="${escapeHtml(t('Start from'))}">` +
        `<button type="button" class="fc-mk-seg" data-src="none">${span('Prompt only')}</button>` +
        `<button type="button" class="fc-mk-seg" data-src="picture">${span('Picture')}</button>` +
        `<button type="button" class="fc-mk-seg" data-src="frame">${span('Current frame')}</button></div>` +
        `<div class="fc-mk-pic" hidden><img alt=""><span class="fc-mk-picname"></span><button type="button" class="fc-mk-choose">${span('Choose')}</button></div>` +
        `<label class="fc-mk-row"><span class="fc-mk-lab" data-en="Model">${escapeHtml(t('Model'))}</span><select class="fc-mk-select"></select></label>` +
        `<label class="fc-mk-row fc-mk-size"><span class="fc-mk-lab"></span><input class="fc-mk-num" type="number" min="0.02" max="200" step="0.05" inputmode="decimal"></label>` +
        `<label class="fc-mk-row fc-mk-rigrow"><span class="fc-mk-lab" data-en="Skeleton">${escapeHtml(t('Skeleton'))}</span><select class="fc-mk-rigsel"><option value="provider">${escapeHtml(t('Provider rig, else fitted here'))}</option><option value="fit">${escapeHtml(t('Fit a skeleton on this computer'))}</option></select></label>` +
        `<label class="fc-mk-row fc-mk-handrow"><span class="fc-mk-lab" data-en="Put in hand">${escapeHtml(t('Put in hand'))}</span><select class="fc-mk-handsel"><option value="">${escapeHtml(t('No, place on the floor'))}</option><option value="right">${escapeHtml(t('Right hand'))}</option><option value="left">${escapeHtml(t('Left hand'))}</option></select></label>` +
        `<p class="fc-mk-note"></p>` +
        `<footer class="fc-mk-foot"><button type="button" class="fc-mk-btn" data-act="cancel">${span('Cancel')}</button><button type="button" class="fc-mk-btn is-primary" data-act="go">${span('Generate')}</button></footer></section>`,
    );
    ctx.slots.modal.appendChild(this.root);
    this.title = q(this.root, '.fc-mk-title');
    this.prompt = q<HTMLTextAreaElement>(this.root, '.fc-mk-prompt');
    this.sources = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.fc-mk-seg'));
    this.pic = q(this.root, '.fc-mk-pic');
    this.picImg = q<HTMLImageElement>(this.pic, 'img');
    this.picName = q(this.pic, '.fc-mk-picname');
    this.select = q<HTMLSelectElement>(this.root, '.fc-mk-select');
    this.sizeRow = q(this.root, '.fc-mk-size');
    this.sizeLabel = q(this.sizeRow, '.fc-mk-lab');
    this.size = q<HTMLInputElement>(this.sizeRow, '.fc-mk-num');
    this.rigRow = q(this.root, '.fc-mk-rigrow');
    this.handRow = q(this.root, '.fc-mk-handrow');
    this.hand = q<HTMLSelectElement>(this.handRow, '.fc-mk-handsel');
    this.rig = q<HTMLSelectElement>(this.root, '.fc-mk-rigsel');
    this.note = q(this.root, '.fc-mk-note');
    this.go = q<HTMLButtonElement>(this.root, '[data-act="go"]');
    this.wire();
    models.on('change', () => this.isOpen && this.refresh());
    ctx.store.on('selection', () => this.isOpen && this.paintHand());
    onLanguage(() => {
      relabel(this.root);
      this.paintStatic();
      this.refresh();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private wire(): void {
    q(this.root, '.fc-mk-close').addEventListener('click', () => this.close(true));
    q(this.root, '[data-act="cancel"]').addEventListener('click', () => this.close(true));
    this.go.addEventListener('click', () => void this.generate());
    q(this.root, '.fc-mk-choose').addEventListener('click', () => void this.choose());
    for (const b of this.sources) b.addEventListener('click', () => this.pick(b.dataset.src as Source));
    this.prompt.addEventListener('input', () => this.refresh());
    this.select.addEventListener('change', () => {
      remember(this.kind, this.select.value);
      this.refresh();
    });
    this.size.addEventListener('input', () => this.refresh());
    this.rig.addEventListener('change', () => this.refresh());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close(true);
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void this.generate();
      }
    });
  }

  open(kind: MakeKind, preset: { prompt?: string; picture?: Media } = {}): void {
    this.kind = kind;
    this.source = 'none';
    this.picture = null;
    if (preset.picture) {
      this.picture = preset.picture;
      this.source = 'picture';
    }
    if (preset.prompt !== undefined) this.prompt.value = preset.prompt;
    this.size.value = '';
    this.hand.value = '';
    this.paintStatic();
    this.root.hidden = false;
    void models.load().then(() => this.refresh());
    this.refresh();
    this.prompt.focus({ preventScroll: true });
  }

  close(restore: boolean): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    if (restore) this.ctx.host.querySelector<HTMLElement>('.fc-pr-plus')?.focus({ preventScroll: true });
  }

  private paintStatic(): void {
    setText(this.title, t(TITLES[this.kind]));
    this.prompt.placeholder = t(HOLD[this.kind]);
    setText(this.sizeLabel, t(this.kind === 'character' ? 'Height (m)' : 'Size (m)'));
    setHidden(this.sizeRow, this.kind === 'world');
    setHidden(this.rigRow, this.kind !== 'character');
    setHidden(this.handRow, this.kind !== 'object');
    this.paintHand();
    this.paintSource();
  }

  private paintHand(): void {
    const who = handTarget(this.ctx);
    setDisabled(this.hand, !who);
    if (!who && this.hand.value !== '') this.hand.value = '';
    setTitle(this.hand, who ? '' : t('Select a character first to put the object in a hand.'));
  }

  private paintSource(): void {
    for (const b of this.sources) {
      const on = b.dataset.src === this.source;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', on ? 'true' : 'false');
    }
    setHidden(this.pic, this.source !== 'picture');
    if (this.picture) {
      const url = mediaThumbUrl(this.picture.id, 160);
      if (this.picImg.getAttribute('src') !== url) this.picImg.src = url;
      setText(this.picName, this.picture.name);
    } else {
      this.picImg.removeAttribute('src');
      setText(this.picName, t('No picture chosen'));
    }
  }

  private pick(source: Source): void {
    this.source = source;
    this.paintSource();
    this.refresh();
    if (source === 'picture' && !this.picture) void this.choose();
  }

  private async choose(): Promise<void> {
    const picked = await openLibraryPicker({ kinds: ['image'], max: 1, title: t('Choose a picture') });
    if (picked[0]) {
      this.picture = picked[0];
      this.source = 'picture';
    }
    this.paintSource();
    this.refresh();
  }

  private candidates(): WindowModel[] {
    let list = modelsFor(this.kind);
    if (this.kind === 'character' && list.length === 0) list = modelsFor('object');
    const wantPicture = this.source !== 'none';
    return list.filter((m) => (wantPicture ? acceptsPicture(m) : m.prompt.field !== null));
  }

  currentModel(): WindowModel | null {
    return models.get(this.select.value) ?? null;
  }

  private fillModels(): void {
    const list = this.candidates();
    const sig = list.map((m) => m.id).join('|');
    const refilled = this.select.dataset.sig !== sig;
    if (refilled) {
      this.select.dataset.sig = sig;
      this.select.replaceChildren(
        ...list.map((m) => {
          const o = document.createElement('option');
          o.value = m.id;
          o.textContent = m.available ? m.label : `${m.label} (${t('key needed')})`;
          return o;
        }),
      );
    }
    const wanted = recall()[this.kind];
    const have = new Set(list.map((m) => m.id));
    const page = models.defaultFor(PAGE_FOR[this.kind]);
    const keep = !refilled && have.has(this.select.value) ? this.select.value : wanted && have.has(wanted) ? wanted : page && have.has(page) ? page : (list.find((m) => m.available) ?? list[0])?.id;
    if (keep && this.select.value !== keep) this.select.value = keep;
  }

  private sizeNumber(): number | null {
    const n = Number(this.size.value);
    return this.size.value.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
  }

  private refresh(): void {
    this.fillModels();
    const model = this.currentModel();
    const text = this.prompt.value.trim();
    const guess = this.kind === 'character' ? estimateHeight(text) : estimateSize(text || this.picture?.prompt || this.picture?.name || '');
    this.size.placeholder = this.kind === 'world' ? '' : `${guess.metres < 10 ? guess.metres.toFixed(2) : guess.metres.toFixed(1)} ${t(guess.basis === 'default' ? 'default' : 'estimated')}`;
    const parts: string[] = [];
    if (model) parts.push(`${priceSummary(model.price)}`);
    if (this.kind === 'character') {
      const chars = modelsFor('character').length > 0;
      const rigs = models.list('rig').length > 0;
      if (this.rig.value === 'fit') parts.push(t('The skeleton is fitted on this computer.'));
      else if (chars) parts.push(t('A rigged character model makes it.'));
      else if (rigs) parts.push(t('An object model makes the mesh, then a rigging model rigs it.'));
      else parts.push(t('The mesh is made, then a skeleton is fitted on this computer.'));
    }
    if (this.source === 'frame') parts.push(t('The frame is captured when you press Generate.'));
    setText(this.note, parts.join('  '));
    const needsText = this.source === 'none';
    const blocked = !model || (needsText && text === '') || (this.source === 'picture' && !this.picture) || this.busy;
    setDisabled(this.go, blocked);
  }

  private async generate(): Promise<void> {
    const model = this.currentModel();
    if (!model || this.go.disabled) return;
    this.busy = true;
    this.refresh();
    const spec: MakeSpec = {
      kind: this.kind,
      prompt: this.prompt.value.trim(),
      modelId: model.id,
      picture: this.source === 'picture' ? this.picture : null,
      fromFrame: this.source === 'frame',
      size: this.sizeNumber(),
      rig: this.rig.value as RigMode,
      hand: this.kind === 'object' && this.hand.value && handTarget(this.ctx) ? { of: handTarget(this.ctx) as string, side: this.hand.value as HandSide } : null,
    };
    const ok = await this.submit(spec).catch(() => false);
    this.busy = false;
    if (ok) {
      this.prompt.value = '';
      this.close(false);
    }
    this.refresh();
  }
}
