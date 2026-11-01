import type { Item } from '../../../engine/board/doc';
import { mediaFileUrl } from '../../../io/api';
import { el, q, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { BoardContext } from '../context';
import { hostOf } from '../shell/media';

export class Present {
  readonly root: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly count: HTMLElement;
  private readonly note: HTMLElement;
  private order: Item[] = [];
  private at = 0;
  private lastFocus: HTMLElement | null = null;

  constructor(private readonly ctx: BoardContext) {
    this.root = el<HTMLElement>(
      `<div class="fc-bp" role="dialog" aria-modal="true" aria-label="${t('Present')}" tabindex="-1" hidden>` +
        `<div class="fc-bp-stage"></div><p class="fc-bp-empty" hidden></p><span class="fc-bp-count"></span>` +
        `<button class="fc-bp-close" type="button" data-act="close" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 20)}</button>` +
        `<button class="fc-bp-nav is-prev" type="button" data-act="prev" aria-label="${t('Previous')}">${icon('chevronLeft', 28)}</button>` +
        `<button class="fc-bp-nav is-next" type="button" data-act="next" aria-label="${t('Next')}">${icon('chevronRight', 28)}</button></div>`,
    );
    this.stage = q(this.root, '.fc-bp-stage');
    this.count = q(this.root, '.fc-bp-count');
    this.note = q(this.root, '.fc-bp-empty');
    this.root.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'close') this.close();
      else this.step(b.dataset.act === 'next' ? 1 : -1);
    });
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    if (this.isOpen) return;
    this.order = Array.from(this.ctx.store.items);
    this.at = 0;
    this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.root.hidden = false;
    this.paint();
    this.root.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.stage.replaceChildren();
    this.order = [];
    if (this.lastFocus?.isConnected) this.lastFocus.focus({ preventScroll: true });
    this.lastFocus = null;
  }

  step(dir: 1 | -1): void {
    const n = this.order.length;
    if (n < 2) return;
    this.at = (this.at + dir + n) % n;
    this.paint();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'Escape') this.close();
    else if (k === 'ArrowRight' || k === ' ' || k === 'PageDown') this.step(1);
    else if (k === 'ArrowLeft' || k === 'PageUp') this.step(-1);
    else if (k === 'Home' && this.order.length) {
      this.at = 0;
      this.paint();
    } else if (k === 'End' && this.order.length) {
      this.at = this.order.length - 1;
      this.paint();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private paint(): void {
    const n = this.order.length;
    setHidden(this.note, n > 0);
    setHidden(this.count, n === 0);
    this.root.classList.toggle('is-empty', n === 0);
    if (!n) {
      setText(this.note, t('This board is empty.'));
      this.stage.replaceChildren();
      return;
    }
    setText(this.count, `${this.at + 1} / ${n}`);
    const item = this.order[this.at];
    const id = item.asset?.$media ?? '';
    let html: string;
    if (item.kind === 'image') html = `<img class="fc-bp-img" alt="" draggable="false" src="${mediaFileUrl(id)}">`;
    else if (item.kind === 'video') html = `<video class="fc-bp-img" autoplay loop muted playsinline controls src="${mediaFileUrl(id)}"></video>`;
    else if (item.kind === 'note') html = '<div class="fc-bp-note"></div>';
    else if (item.kind === 'link') html = `<div class="fc-bp-link">${icon('bdLink', 48)}<strong></strong><span></span></div>`;
    else html = '<div class="fc-bp-colour"><span></span></div>';
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    this.stage.replaceChildren(tpl.content);
    if (item.kind === 'note') setText(this.stage.querySelector('.fc-bp-note'), item.text || ' ');
    if (item.kind === 'link') {
      setText(this.stage.querySelector('.fc-bp-link strong'), item.title || hostOf(item.url));
      setText(this.stage.querySelector('.fc-bp-link span'), item.url);
    }
    if (item.kind === 'colour') {
      const box = this.stage.querySelector<HTMLElement>('.fc-bp-colour');
      if (box) box.style.background = item.colour;
      setText(this.stage.querySelector('.fc-bp-colour span'), item.colour);
    }
  }
}
