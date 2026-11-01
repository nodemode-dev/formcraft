import { el, patchList, q, setAttr, setClass, setText } from '../../dom';
import { onLanguage, t } from '../../i18n';
import { PX_PER_SEC, formatSeconds, type Shot } from './model';
import type { Pictures } from './pictures';
import { Reorder, type ReorderSlot } from './reorder';
import type { Store } from './store';

export const TL = { pad: 12, slack: 120 };

const px = (sec: number): number => TL.pad + sec * PX_PER_SEC;

interface Tick { s: number }

export class Timeline {
  readonly el: HTMLElement;
  private readonly inner: HTMLElement;
  private readonly ruler: HTMLElement;
  private readonly track: HTMLElement;
  private readonly head: HTMLElement;
  private readonly caret: HTMLElement;
  private readonly reorder: Reorder;
  private width = '';
  private resizing = false;
  private viewLeft = 0;
  private viewWidth = 0;

  constructor(
    private readonly store: Store,
    private readonly pictures: Pictures,
  ) {
    this.el = el(
      `<section class="fc-sb-tl" aria-label="${t('Timeline')}">` +
        `<div class="fc-sb-tl-in"><div class="fc-sb-ruler"></div><div class="fc-sb-track"></div>` +
        `<div class="fc-sb-caret is-tall" hidden></div><div class="fc-sb-playhead"><span class="fc-sb-ph-knob"></span></div></div></section>`,
    );
    this.inner = q(this.el, '.fc-sb-tl-in');
    this.ruler = q(this.el, '.fc-sb-ruler');
    this.track = q(this.el, '.fc-sb-track');
    this.head = q(this.el, '.fc-sb-playhead');
    this.caret = q(this.el, '.fc-sb-caret');
    this.reorder = new Reorder({
      scroller: this.el,
      caret: this.caret,
      gap: 0,
      itemOf: (target) => (target instanceof Element ? target.closest<HTMLElement>('.fc-sb-block') : null),
      slots: () => this.slots(),
      accepts: (ev) => !(ev.target instanceof Element && ev.target.closest('.fc-sb-handle')),
      onClick: (id) => this.store.select(id),
      onDrop: (from, to) => this.store.moveShot(from, to),
    });
    this.el.addEventListener('pointerdown', (e) => this.press(e));
    this.el.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.el.addEventListener('scroll', () => (this.viewLeft = this.el.scrollLeft), { passive: true });
    new ResizeObserver(() => {
      this.viewWidth = this.el.clientWidth;
      this.viewLeft = this.el.scrollLeft;
    }).observe(this.el);
    store.on('reset', () => this.render());
    store.on('shots', (kind, id) => {
      if (kind === 'structure' || kind === 'duration') this.render();
      else if (id) this.paintId(id);
    });
    store.on('select', () => this.select());
    store.on('head', () => this.moveHead());
    pictures.on((id) => this.paintId(id));
    onLanguage(() => {
      setAttr(this.el, 'aria-label', t('Timeline'));
      this.render();
    });
    this.render();
  }

  private slots(): ReorderSlot[] {
    return this.store.slots.map((s) => ({ id: s.id, x: px(s.start), w: (s.end - s.start) * PX_PER_SEC }));
  }

  private render(): void {
    const shots = this.store.shots;
    patchList(this.track, shots, { key: (s) => s.id, create: (s) => this.create(s), update: () => undefined });
    shots.forEach((s, i) => {
      const node = this.track.children[i] as HTMLElement | undefined;
      if (node) this.place(node, s, i);
    });
    const total = this.store.total;
    const width = `${Math.ceil(px(total) + TL.slack)}px`;
    if (width !== this.width) {
      this.width = width;
      this.inner.style.width = width;
    }
    this.ticks(total);
    this.select();
    this.moveHead();
  }

  private ticks(total: number): void {
    const step = total <= 60 ? 1 : total <= 300 ? 5 : 10;
    const reach = total + TL.slack / PX_PER_SEC;
    const list: Tick[] = [];
    for (let s = 0; s <= reach; s += step) list.push({ s });
    patchList(this.ruler, list, {
      key: (x) => String(x.s),
      create: (x) => {
        const node = el(`<span class="fc-sb-tick"></span>`);
        node.style.transform = `translateX(${px(x.s)}px)`;
        setText(node, `${Math.floor(x.s / 60)}:${String(x.s % 60).padStart(2, '0')}`);
        return node;
      },
      update: () => undefined,
    });
  }

  private create(shot: Shot): HTMLElement {
    const node = el(
      `<div class="fc-sb-block"><span class="fc-sb-block-n"></span><span class="fc-sb-block-t"></span><span class="fc-sb-block-d"></span>` +
        `<span class="fc-sb-handle" data-en-title="Drag to change the length" title="${t('Drag to change the length')}"></span></div>`,
    );
    node.dataset.shot = shot.id;
    q(node, '.fc-sb-handle').addEventListener('pointerdown', (e) => this.stretch(e, shot.id));
    return node;
  }

  private place(node: HTMLElement, shot: Shot, i: number): void {
    const slot = this.store.slots[i];
    if (!slot) return;
    const move = `translateX(${px(slot.start)}px)`;
    if (node.style.transform !== move) node.style.transform = move;
    const w = `${(slot.end - slot.start) * PX_PER_SEC}px`;
    if (node.style.width !== w) node.style.width = w;
    setText(q(node, '.fc-sb-block-n'), String(i + 1));
    setText(q(node, '.fc-sb-block-d'), formatSeconds(shot.duration));
    this.paint(node, shot, i);
  }

  private paint(node: HTMLElement, shot: Shot, i: number): void {
    const title = shot.title.trim();
    setText(q(node, '.fc-sb-block-t'), title || t('Untitled shot'));
    setClass(q(node, '.fc-sb-block-t'), 'is-empty', !title);
    const src = this.pictures.thumb(shot, 128);
    const want = src ? `url("${src}")` : '';
    if (node.style.getPropertyValue('--fc-thumb') !== want) {
      if (want) node.style.setProperty('--fc-thumb', want);
      else node.style.removeProperty('--fc-thumb');
    }
    setClass(node, 'has-image', !!src);
    setAttr(node, 'title', `${t('Shot {n}').replace('{n}', String(i + 1))}${title ? `: ${title}` : ''} (${formatSeconds(shot.duration)})`);
  }

  private paintId(id: string): void {
    const i = this.store.shots.findIndex((s) => s.id === id);
    const node = this.track.children[i] as HTMLElement | undefined;
    if (node && node.dataset.key === id) this.paint(node, this.store.shots[i], i);
  }

  private select(): void {
    const id = this.store.selectedId;
    for (const node of Array.from(this.track.children) as HTMLElement[]) setClass(node, 'is-selected', node.dataset.key === id);
  }

  private moveHead(): void {
    const x = px(this.store.playhead);
    const move = `translateX(${x}px)`;
    if (this.head.style.transform !== move) this.head.style.transform = move;
    if (!this.viewWidth || this.resizing) return;
    const margin = 48;
    if (x < this.viewLeft + margin) this.scrollTo(Math.max(0, x - margin));
    else if (x > this.viewLeft + this.viewWidth - margin) this.scrollTo(x - this.viewWidth + margin * 2);
  }

  private scrollTo(left: number): void {
    this.viewLeft = left;
    this.el.scrollLeft = left;
  }

  private atTime(clientX: number): number {
    const r = this.el.getBoundingClientRect();
    return (clientX - r.left + this.el.scrollLeft - TL.pad) / PX_PER_SEC;
  }

  private press(e: PointerEvent): void {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    if (e.target.closest('.fc-sb-block')) return;
    e.preventDefault();
    const pointer = e.pointerId;
    this.store.seek(this.atTime(e.clientX));
    this.el.setPointerCapture(pointer);
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId === pointer) this.store.seek(this.atTime(ev.clientX));
    };
    const done = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) return;
      this.el.removeEventListener('pointermove', move);
      this.el.removeEventListener('pointerup', done);
      this.el.removeEventListener('pointercancel', done);
      if (this.el.hasPointerCapture(pointer)) this.el.releasePointerCapture(pointer);
    };
    this.el.addEventListener('pointermove', move);
    this.el.addEventListener('pointerup', done);
    this.el.addEventListener('pointercancel', done);
  }

  private stretch(e: PointerEvent, id: string): void {
    if (e.button !== 0) return;
    const shot = this.store.shots.find((s) => s.id === id);
    const handle = e.currentTarget as HTMLElement;
    if (!shot) return;
    e.preventDefault();
    e.stopPropagation();
    const pointer = e.pointerId;
    const from = e.clientX;
    const base = shot.duration * PX_PER_SEC;
    this.resizing = true;
    handle.setPointerCapture(pointer);
    handle.classList.add('is-active');
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId === pointer) this.store.setDuration(id, (base + ev.clientX - from) / PX_PER_SEC);
    };
    const done = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) return;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', done);
      handle.removeEventListener('pointercancel', done);
      handle.classList.remove('is-active');
      this.resizing = false;
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', done);
    handle.addEventListener('pointercancel', done);
  }

  private wheel(e: WheelEvent): void {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || this.el.scrollWidth <= this.el.clientWidth) return;
    e.preventDefault();
    this.el.scrollLeft += e.deltaY;
  }

  dispose(): void {
    this.reorder.destroy();
  }
}
