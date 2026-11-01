import { el, q } from '../../dom';
import { t } from '../../i18n';
import { rootZoom } from '../../viewers/stage';
import type { SceneContext } from '../context';
import type { PresetCard } from './catalogue';

const THRESHOLD = 5;
const GHOST_W = 88;
const GHOST_H = 112;

export class Ghost {
  readonly node: HTMLElement;
  private readonly pic: HTMLImageElement;
  private readonly name: HTMLElement;

  constructor(private readonly slot: HTMLElement) {
    this.node = el('<div class="fc-pr-ghost" aria-hidden="true" hidden><span class="fc-pr-ghost-pic"><img alt="" draggable="false"></span><span class="fc-pr-ghost-name"></span></div>');
    this.pic = q<HTMLImageElement>(this.node, 'img');
    this.name = q(this.node, '.fc-pr-ghost-name');
    slot.appendChild(this.node);
  }

  show(card: PresetCard, source: HTMLElement): void {
    const img = source.querySelector<HTMLImageElement>('.fc-pr-img');
    const ready = source.dataset.thumb === 'ready' && !!img?.src;
    if (ready && img) this.pic.src = img.src;
    else this.pic.removeAttribute('src');
    this.pic.hidden = !ready;
    this.name.textContent = card.uploaded ? card.name : t(card.name);
    this.node.hidden = false;
  }

  move(clientX: number, clientY: number, ok: boolean): void {
    const origin = this.slot.getBoundingClientRect();
    const z = rootZoom();
    const x = (clientX - origin.left) / z - GHOST_W / 2;
    const y = (clientY - origin.top) / z - GHOST_H / 2;
    this.node.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    this.node.classList.toggle('is-bad', !ok);
  }

  hide(): void {
    this.node.hidden = true;
  }
}

interface Run {
  card: PresetCard;
  node: HTMLElement;
  id: number;
  startX: number;
  startY: number;
  on: boolean;
}

export interface DragHooks {
  state(on: boolean): void;
  drop(card: PresetCard, clientX: number, clientY: number): void;
}

export class CardDrag {
  private run: Run | null = null;
  private muted = false;

  constructor(
    private readonly ctx: SceneContext,
    private readonly ghost: Ghost,
    private readonly hooks: DragHooks,
  ) {}

  get justDragged(): boolean {
    return this.muted;
  }

  get active(): boolean {
    return this.run?.on === true;
  }

  arm(card: PresetCard, node: HTMLElement, e: PointerEvent): void {
    if (e.button !== 0 || !e.isPrimary || this.run) return;
    this.run = { card, node, id: e.pointerId, startX: e.clientX, startY: e.clientY, on: false };
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', this.onCancel, true);
    window.addEventListener('keydown', this.onKey, true);
  }

  valid(clientX: number, clientY: number): boolean {
    if (this.ctx.editor.mode !== 'build') return false;
    return document.elementFromPoint(clientX, clientY) === this.ctx.view.canvas;
  }

  private readonly onMove = (e: PointerEvent): void => {
    const run = this.run;
    if (!run || e.pointerId !== run.id) return;
    if (!run.on) {
      if (Math.hypot(e.clientX - run.startX, e.clientY - run.startY) < THRESHOLD) return;
      run.on = true;
      this.hooks.state(true);
      if (run.card.kind !== 'clip') this.ghost.show(run.card, run.node);
    }
    if (run.card.kind !== 'clip') this.ghost.move(e.clientX, e.clientY, this.valid(e.clientX, e.clientY));
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (this.run && e.pointerId === this.run.id) this.finish(true, e.clientX, e.clientY);
  };

  private readonly onCancel = (e: PointerEvent): void => {
    if (this.run && e.pointerId === this.run.id) this.finish(false, e.clientX, e.clientY);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.run?.on) return;
    e.preventDefault();
    e.stopPropagation();
    this.finish(false, 0, 0);
  };

  private finish(commit: boolean, clientX: number, clientY: number): void {
    const run = this.run;
    this.run = null;
    window.removeEventListener('pointermove', this.onMove, true);
    window.removeEventListener('pointerup', this.onUp, true);
    window.removeEventListener('pointercancel', this.onCancel, true);
    window.removeEventListener('keydown', this.onKey, true);
    if (!run?.on) return;
    const place = commit && run.card.kind !== 'clip' && this.valid(clientX, clientY);
    this.ghost.hide();
    this.hooks.state(false);
    this.muted = true;
    window.setTimeout(() => {
      this.muted = false;
    }, 0);
    if (place) this.hooks.drop(run.card, clientX, clientY);
  }
}
