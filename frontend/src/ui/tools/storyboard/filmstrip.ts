import { el, patchList, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { t, onLanguage } from '../../i18n';
import { icon } from '../../icons';
import type { Shot } from './model';
import type { Pictures } from './pictures';
import { Reorder, type ReorderSlot } from './reorder';
import type { Store } from './store';

export const FILM = { w: 144, h: 108, gap: 8, pad: 12, add: 72 };

export interface FilmstripHandlers {
  add(): void;
  remove(): void;
  nudge(direction: -1 | 1): void;
}

const slotX = (i: number): number => FILM.pad + i * (FILM.w + FILM.gap);

export class Filmstrip {
  readonly el: HTMLElement;
  private readonly inner: HTMLElement;
  private readonly items: HTMLElement;
  private readonly add: HTMLButtonElement;
  private readonly caret: HTMLElement;
  private readonly reorder: Reorder;
  private shown: string | null = null;
  private viewLeft = 0;
  private viewWidth = 0;

  constructor(
    private readonly store: Store,
    private readonly pictures: Pictures,
    private readonly handlers: FilmstripHandlers,
  ) {
    this.el = el(
      `<section class="fc-sb-film" role="listbox" aria-orientation="horizontal" tabindex="0" aria-label="${t('Shots')}">` +
        `<div class="fc-sb-film-in"><div class="fc-sb-film-items"></div>` +
        `<button class="fc-sb-add" type="button" data-en-title="Add shot" title="${t('Add shot')}" aria-label="${t('Add shot')}">${icon('plus', 20)}</button>` +
        `<div class="fc-sb-caret" hidden></div></div></section>`,
    );
    this.inner = q(this.el, '.fc-sb-film-in');
    this.items = q(this.el, '.fc-sb-film-items');
    this.add = q<HTMLButtonElement>(this.el, '.fc-sb-add');
    this.caret = q(this.el, '.fc-sb-caret');
    this.add.addEventListener('click', () => this.handlers.add());
    this.reorder = new Reorder({
      scroller: this.el,
      caret: this.caret,
      gap: FILM.gap,
      itemOf: (target) => (target instanceof Element ? target.closest<HTMLElement>('.fc-sb-shot') : null),
      slots: () => this.slots(),
      onClick: (id) => this.store.select(id),
      onPress: (id) => this.store.select(id),
      onDrop: (from, to) => this.store.moveShot(from, to),
    });
    this.el.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('scroll', () => (this.viewLeft = this.el.scrollLeft), { passive: true });
    new ResizeObserver(() => {
      this.viewWidth = this.el.clientWidth;
      this.viewLeft = this.el.scrollLeft;
    }).observe(this.el);
    store.on('reset', () => this.render());
    store.on('shots', (kind, id) => {
      if (kind === 'structure') this.render();
      else if (kind !== 'duration' && id) this.paintId(id);
    });
    store.on('select', () => this.select());
    pictures.on((id) => this.paintId(id));
    onLanguage(() => {
      setAttr(this.el, 'aria-label', t('Shots'));
      this.render();
    });
    this.render();
  }

  private slots(): ReorderSlot[] {
    return this.store.shots.map((s, i) => ({ id: s.id, x: slotX(i), w: FILM.w }));
  }

  private render(): void {
    const shots = this.store.shots;
    patchList(this.items, shots, {
      key: (s) => s.id,
      create: (s) => this.create(s),
      update: () => undefined,
    });
    shots.forEach((s, i) => {
      const node = this.items.children[i] as HTMLElement | undefined;
      if (node) this.paint(node, s, i);
    });
    const end = slotX(shots.length);
    const move = `translateX(${end}px)`;
    if (this.add.style.transform !== move) this.add.style.transform = move;
    const width = `${end + FILM.add + FILM.pad}px`;
    if (this.inner.style.width !== width) this.inner.style.width = width;
    this.select();
  }

  private create(shot: Shot): HTMLElement {
    const node = el(
      `<div class="fc-sb-shot" role="option" aria-selected="false">` +
        `<div class="fc-sb-shot-pic"><img alt="" draggable="false" decoding="async" hidden></div>` +
        `<span class="fc-sb-shot-n"></span><span class="fc-sb-shot-t"></span></div>`,
    );
    node.id = `fc-sb-shot-${shot.id}`;
    return node;
  }

  private paintId(id: string): void {
    const i = this.store.shots.findIndex((s) => s.id === id);
    const node = this.items.children[i] as HTMLElement | undefined;
    if (node && node.dataset.key === id) this.paint(node, this.store.shots[i], i);
  }

  private paint(node: HTMLElement, shot: Shot, i: number): void {
    const move = `translateX(${slotX(i)}px)`;
    if (node.style.transform !== move) node.style.transform = move;
    setText(q(node, '.fc-sb-shot-n'), String(i + 1));
    const label = q(node, '.fc-sb-shot-t');
    const title = shot.title.trim();
    setText(label, title || t('Untitled shot'));
    setClass(label, 'is-empty', !title);
    const img = q<HTMLImageElement>(node, 'img');
    const src = this.pictures.thumb(shot, 256);
    if (src) {
      if (img.getAttribute('src') !== src) img.src = src;
      setHidden(img, false);
    } else {
      setHidden(img, true);
      if (img.hasAttribute('src')) img.removeAttribute('src');
    }
    setAttr(node, 'title', `${t('Shot {n}').replace('{n}', String(i + 1))}${title ? `: ${title}` : ''}`);
  }

  private select(): void {
    const id = this.store.selectedId;
    for (const node of Array.from(this.items.children) as HTMLElement[]) {
      const on = node.dataset.key === id;
      setClass(node, 'is-selected', on);
      setAttr(node, 'aria-selected', on ? 'true' : 'false');
    }
    setAttr(this.el, 'aria-activedescendant', id ? `fc-sb-shot-${id}` : null);
    if (id !== this.shown) {
      this.shown = id;
      this.reveal(id);
    }
  }

  private reveal(id: string | null): void {
    const i = id ? this.store.shots.findIndex((s) => s.id === id) : -1;
    if (i < 0) return;
    const left = slotX(i) - FILM.pad;
    const right = slotX(i) + FILM.w + FILM.pad;
    if (!this.viewWidth) return;
    if (left < this.viewLeft) this.scrollTo(left);
    else if (right > this.viewLeft + this.viewWidth) this.scrollTo(right - this.viewWidth);
  }

  private scrollTo(left: number): void {
    this.viewLeft = left;
    this.el.scrollLeft = left;
  }

  private wheel(e: WheelEvent): void {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || this.el.scrollWidth <= this.el.clientWidth) return;
    e.preventDefault();
    this.el.scrollLeft += e.deltaY;
  }

  private key(e: KeyboardEvent): void {
    if (e.target !== this.el) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.handlers.remove();
    } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopPropagation();
      this.handlers.nudge(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  dispose(): void {
    this.reorder.destroy();
  }
}
