import type { Item } from '../../../engine/board/doc';
import { mediaFileUrl } from '../../../io/api';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText, setValue } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { BoardContext } from '../context';
import { hostOf, openExternal } from '../shell/media';
import { eligible, useAsReference } from '../shell/reference';
import { copyText, paletteOf } from './palette';

const GEO_KEY = 'formcraft.board.inspector';
const MIN_W = 560;
const MIN_H = 380;
const DEFAULT_W = 1200;
const DEFAULT_H = 760;
const MARGIN = 16;
const KIND_LABEL: Record<string, string> = { image: 'Picture', video: 'Clip', note: 'Note', link: 'Link', colour: 'Colour' };

const SIDE_MIN = 220;
const SIDE_MAX = 520;
const SIDE_DEFAULT = 280;
const SIDE_STEP = 16;

interface Geo {
  x: number;
  y: number;
  w: number;
  h: number;
  expanded: boolean;
  side: number;
  sideHidden: boolean;
}

export class Inspector {
  readonly root: HTMLElement;
  private readonly win: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly pos: HTMLElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly expand: HTMLButtonElement;
  private readonly media: HTMLElement;
  private readonly stars: HTMLElement[];
  private readonly tagList: HTMLElement;
  private readonly tagInput: HTMLInputElement;
  private readonly tagOptions: HTMLDataListElement;
  private readonly palSection: HTMLElement;
  private readonly palList: HTMLElement;
  private readonly palNote: HTMLElement;
  private readonly palAdd: HTMLButtonElement;
  private readonly fields: Record<'caption' | 'text' | 'title' | 'url' | 'colour', HTMLElement>;
  private readonly useBtn: HTMLButtonElement;
  private geo: Geo = { x: 0, y: 0, w: DEFAULT_W, h: DEFAULT_H, expanded: false, side: SIDE_DEFAULT, sideHidden: false };
  private id: string | null = null;
  private mediaKey = '';
  private run = 0;
  private palette: string[] = [];
  private lastFocus: HTMLElement | null = null;

  constructor(private readonly ctx: BoardContext) {
    this.root = el<HTMLElement>(
      `<div class="fc-bi" hidden><section class="fc-bi-win" role="dialog" aria-modal="true" aria-label="${t('Card details')}" tabindex="-1">` +
        `<header class="fc-bi-head"><span class="fc-bi-kind"></span><span class="fc-bi-pos"></span><div class="fc-bi-tools">` +
        `<button class="fc-bi-tool" type="button" data-act="prev" data-en-title="Previous" title="${t('Previous')}" aria-label="${t('Previous')}">${icon('chevronLeft', 16)}</button>` +
        `<button class="fc-bi-tool" type="button" data-act="next" data-en-title="Next" title="${t('Next')}" aria-label="${t('Next')}">${icon('chevronRight', 16)}</button>` +
        `<button class="fc-bi-tool" type="button" data-act="side" aria-pressed="true" data-en-title="Show or hide the details" title="${t('Show or hide the details')}" aria-label="${t('Show or hide the details')}">${icon('sidebar', 16)}</button>` +
        `<button class="fc-bi-tool" type="button" data-act="expand" data-en-title="Expand" title="${t('Expand')}" aria-label="${t('Expand')}">${icon('bdExpand', 16)}</button>` +
        `<button class="fc-bi-tool" type="button" data-act="close" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 16)}</button></div></header>` +
        `<div class="fc-bi-body"><div class="fc-bi-media"></div>` +
        `<div class="fc-bi-split" role="separator" aria-orientation="vertical" tabindex="0" data-en-title="Drag to resize the details" title="${t('Drag to resize the details')}" aria-label="${t('Drag to resize the details')}"></div><aside class="fc-bi-side">` +
        `<section class="fc-bi-sec"><h3 class="fc-bi-h" data-en="Rating">${t('Rating')}</h3><div class="fc-bi-stars" role="group">` +
        [1, 2, 3, 4, 5].map((n) => `<button class="fc-bi-star" type="button" data-act="star" data-n="${n}" aria-label="${n}">${icon('star', 18)}</button>`).join('') +
        `</div></section>` +
        `<section class="fc-bi-sec" data-field="caption"><h3 class="fc-bi-h" data-en="Caption">${t('Caption')}</h3><textarea class="cv-input fc-bi-area" rows="2" data-key="caption" spellcheck="false"></textarea></section>` +
        `<section class="fc-bi-sec" data-field="text"><h3 class="fc-bi-h" data-en="Text">${t('Text')}</h3><textarea class="cv-input fc-bi-area" rows="5" data-key="text" spellcheck="false"></textarea></section>` +
        `<section class="fc-bi-sec" data-field="title"><h3 class="fc-bi-h" data-en="Title">${t('Title')}</h3><input class="cv-input fc-bi-line" type="text" data-key="title" spellcheck="false"></section>` +
        `<section class="fc-bi-sec" data-field="url"><h3 class="fc-bi-h" data-en="Address">${t('Address')}</h3><input class="cv-input fc-bi-line" type="text" data-key="url" spellcheck="false"></section>` +
        `<section class="fc-bi-sec" data-field="colour"><h3 class="fc-bi-h" data-en="Colour">${t('Colour')}</h3><input class="cv-input fc-bi-line" type="text" maxlength="7" data-key="colour" spellcheck="false"></section>` +
        `<section class="fc-bi-sec"><h3 class="fc-bi-h" data-en="Tags">${t('Tags')}</h3><div class="fc-bi-tags"></div>` +
        `<input class="cv-input fc-bi-line fc-bi-taginput" type="text" list="fc-bi-tag-options" placeholder="${t('Add a tag')}" data-en-placeholder="Add a tag" spellcheck="false" autocomplete="off" aria-label="${t('Add a tag')}"><datalist id="fc-bi-tag-options"></datalist></section>` +
        `<section class="fc-bi-sec" data-field="palette"><h3 class="fc-bi-h" data-en="Palette">${t('Palette')}</h3><div class="fc-bi-pal"></div><p class="fc-bi-pal-note"></p>` +
        `<button class="fc-bg-btn" type="button" data-act="swatches">${icon('plus', 14)}<span data-en="Add swatches to board">${t('Add swatches to board')}</span></button></section>` +
        `<div class="fc-bi-actions"><button class="fc-bg-btn" type="button" data-act="ref">${icon('bdUse', 14)}<span data-en="Use as reference">${t('Use as reference')}</span></button>` +
        `<button class="fc-bg-btn is-danger" type="button" data-act="delete">${icon('trash', 14)}<span data-en="Delete">${t('Delete')}</span></button></div>` +
        `</aside></div><div class="fc-bi-grip" aria-hidden="true"></div></section></div>`,
    );
    this.win = q(this.root, '.fc-bi-win');
    this.kind = q(this.root, '.fc-bi-kind');
    this.pos = q(this.root, '.fc-bi-pos');
    this.prev = q<HTMLButtonElement>(this.root, '[data-act="prev"]');
    this.next = q<HTMLButtonElement>(this.root, '[data-act="next"]');
    this.expand = q<HTMLButtonElement>(this.root, '[data-act="expand"]');
    this.media = q(this.root, '.fc-bi-media');
    this.stars = Array.from(this.root.querySelectorAll<HTMLElement>('.fc-bi-star'));
    this.tagList = q(this.root, '.fc-bi-tags');
    this.tagInput = q<HTMLInputElement>(this.root, '.fc-bi-taginput');
    this.tagOptions = q<HTMLDataListElement>(this.root, '#fc-bi-tag-options');
    this.palSection = q(this.root, '[data-field="palette"]');
    this.palList = q(this.root, '.fc-bi-pal');
    this.palNote = q(this.root, '.fc-bi-pal-note');
    this.palAdd = q<HTMLButtonElement>(this.root, '[data-act="swatches"]');
    this.useBtn = q<HTMLButtonElement>(this.root, '.fc-bi-actions [data-act="ref"]');
    this.fields = {
      caption: q(this.root, '[data-field="caption"]'),
      text: q(this.root, '[data-field="text"]'),
      title: q(this.root, '[data-field="title"]'),
      url: q(this.root, '[data-field="url"]'),
      colour: q(this.root, '[data-field="colour"]'),
    };
    this.loadGeo();
    this.wire();
    ctx.slots.modal.appendChild(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get current(): string | null {
    return this.id;
  }

  private loadGeo(): void {
    try {
      const raw = JSON.parse(localStorage.getItem(GEO_KEY) ?? 'null') as Partial<Geo> | null;
      if (raw && typeof raw === 'object') {
        const n = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
        this.geo = {
          x: n(raw.x, 0), y: n(raw.y, 0), w: n(raw.w, DEFAULT_W), h: n(raw.h, DEFAULT_H), expanded: raw.expanded === true,
          side: Math.min(SIDE_MAX, Math.max(SIDE_MIN, n(raw.side, SIDE_DEFAULT))), sideHidden: raw.sideHidden === true,
        };
      }
    } catch {
      return;
    }
  }

  private saveGeo(): void {
    try {
      localStorage.setItem(GEO_KEY, JSON.stringify(this.geo));
    } catch {
      return;
    }
  }

  private bounds(): { w: number; h: number } {
    const r = this.ctx.slots.modal.getBoundingClientRect();
    return { w: r.width || window.innerWidth, h: r.height || window.innerHeight };
  }

  private applyGeo(): void {
    const b = this.bounds();
    const g = this.geo;
    const s = this.win.style;
    if (g.expanded) {
      s.left = `${MARGIN}px`;
      s.top = `${MARGIN}px`;
      s.width = `${Math.max(MIN_W, b.w - MARGIN * 2)}px`;
      s.height = `${Math.max(MIN_H, b.h - MARGIN * 2)}px`;
    } else {
      const w = Math.max(Math.min(MIN_W, b.w - 8), Math.min(g.w, b.w - MARGIN * 2));
      const h = Math.max(Math.min(MIN_H, b.h - 8), Math.min(g.h, b.h - MARGIN * 2));
      const x = g.x === 0 && g.y === 0 ? (b.w - w) / 2 : Math.min(Math.max(g.x, 8 - w + 96), b.w - 96);
      const y = g.x === 0 && g.y === 0 ? (b.h - h) / 2 : Math.min(Math.max(g.y, 0), b.h - 44);
      s.left = `${Math.round(x)}px`;
      s.top = `${Math.round(y)}px`;
      s.width = `${Math.round(w)}px`;
      s.height = `${Math.round(h)}px`;
    }
    setClass(this.root, 'is-expanded', g.expanded);
    this.applySide();
    this.expand.innerHTML = icon(g.expanded ? 'bdShrink' : 'bdExpand', 16);
    const label = g.expanded ? t('Restore') : t('Expand');
    this.expand.title = label;
    this.expand.setAttribute('aria-label', label);
  }

  private applySide(): void {
    const g = this.geo;
    this.win.style.setProperty('--fc-bi-side-w', `${g.side}px`);
    setClass(this.root, 'is-side-hidden', g.sideHidden);
    const btn = q(this.root, '[data-act="side"]');
    setAttr(btn, 'aria-pressed', g.sideHidden ? 'false' : 'true');
    setClass(btn, 'is-on', !g.sideHidden);
    setAttr(q(this.root, '.fc-bi-split'), 'aria-valuenow', String(g.side));
  }

  private setSide(w: number, save: boolean): void {
    const body = q(this.root, '.fc-bi-body').getBoundingClientRect().width || SIDE_MAX * 2;
    this.geo.side = Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, body - 200, w)));
    this.applySide();
    if (save) this.saveGeo();
  }

  private bindSplit(): void {
    const split = q(this.root, '.fc-bi-split');
    split.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX;
      const w0 = this.geo.side;
      split.setPointerCapture(e.pointerId);
      setClass(split, 'is-drag', true);
      const move = (ev: PointerEvent): void => this.setSide(w0 - (ev.clientX - sx), false);
      const up = (): void => {
        split.removeEventListener('pointermove', move);
        split.removeEventListener('pointerup', up);
        split.removeEventListener('pointercancel', up);
        setClass(split, 'is-drag', false);
        this.saveGeo();
      };
      split.addEventListener('pointermove', move);
      split.addEventListener('pointerup', up);
      split.addEventListener('pointercancel', up);
    });
    split.addEventListener('dblclick', () => this.setSide(SIDE_DEFAULT, true));
    split.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      e.stopPropagation();
      this.setSide(this.geo.side + (e.key === 'ArrowLeft' ? SIDE_STEP : -SIDE_STEP), true);
    });
  }

  private wire(): void {
    const s = this.ctx.store;
    this.bindSplit();
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close();
    });
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.root.querySelectorAll<HTMLElement>('[data-key]').forEach((n) => {
      n.addEventListener('change', () => this.commitField(n as HTMLInputElement | HTMLTextAreaElement));
      n.addEventListener('keydown', (e) => {
        const ke = e as KeyboardEvent;
        if (ke.key === 'Enter' && n instanceof HTMLInputElement) {
          ke.preventDefault();
          n.blur();
        }
      });
    });
    this.tagInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        this.addTag();
      }
    });
    this.tagInput.addEventListener('blur', () => this.addTag());
    this.bindDrag();
    this.bindResize();
    s.on('items', () => {
      if (this.isOpen) this.refresh();
    });
    s.on('reset', () => this.close());
    window.addEventListener('resize', () => {
      if (this.isOpen) this.applyGeo();
    });
  }

  private onKey(e: KeyboardEvent): void {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (typing) (e.target as HTMLElement).blur();
      this.close();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) {
      e.stopPropagation();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      this.step(e.key === 'ArrowRight' ? 1 : -1);
    }
  }

  private onClick(e: MouseEvent): void {
    const b = (e.target as Element).closest<HTMLElement>('[data-act], [data-hex], [data-tag]');
    if (!b || !this.id) return;
    const s = this.ctx.store;
    const item = s.item(this.id);
    if (!item) return;
    if (b.dataset.hex) {
      void copyText(b.dataset.hex).then((ok) => this.ctx.toast(ok ? `${t('Copied')} ${b.dataset.hex}` : t('Copying is not allowed here.'), ok ? 'success' : 'warning', { key: 'board-copied' }));
      return;
    }
    if (b.dataset.tag) {
      s.removeTag(item.id, b.dataset.tag);
      return;
    }
    switch (b.dataset.act) {
      case 'close':
        this.close();
        break;
      case 'prev':
        this.step(-1);
        break;
      case 'next':
        this.step(1);
        break;
      case 'side':
        this.geo.sideHidden = !this.geo.sideHidden;
        this.applySide();
        this.saveGeo();
        break;
      case 'expand':
        this.geo.expanded = !this.geo.expanded;
        this.applyGeo();
        this.saveGeo();
        break;
      case 'star': {
        const n = Number(b.dataset.n);
        s.setRating([item.id], n === item.rating ? 0 : n);
        break;
      }
      case 'ref':
        useAsReference([item]);
        break;
      case 'delete': {
        const list = s.visible();
        const at = list.findIndex((i) => i.id === item.id);
        const after = list[at + 1]?.id ?? list[at - 1]?.id ?? null;
        s.removeItems([item.id]);
        if (after) this.show(after);
        else this.close();
        break;
      }
      case 'swatches':
        if (this.palette.length) s.addItems(this.palette.map((hex) => ({ kind: 'colour', colour: hex, section: item.section })));
        break;
      case 'open':
        void openExternal(item.url);
        break;
    }
  }

  private addTag(): void {
    const v = this.tagInput.value;
    this.tagInput.value = '';
    if (this.id && v.trim()) this.ctx.store.addTag(this.id, v);
  }

  private commitField(n: HTMLInputElement | HTMLTextAreaElement): void {
    if (!this.id) return;
    const key = n.dataset.key as 'caption' | 'text' | 'title' | 'url' | 'colour';
    this.ctx.store.updateItem(this.id, { [key]: n.value });
  }

  private bindDrag(): void {
    const head = q(this.root, '.fc-bi-head');
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest('button') || this.geo.expanded) return;
      const r = this.win.getBoundingClientRect();
      const host = this.ctx.slots.modal.getBoundingClientRect();
      const ox = e.clientX - r.left;
      const oy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        this.geo.x = Math.round(ev.clientX - host.left - ox);
        this.geo.y = Math.round(ev.clientY - host.top - oy);
        this.applyGeo();
      };
      const up = (): void => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
        this.saveGeo();
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
    head.addEventListener('dblclick', (e) => {
      if ((e.target as Element).closest('button')) return;
      this.geo.expanded = !this.geo.expanded;
      this.applyGeo();
      this.saveGeo();
    });
  }

  private bindResize(): void {
    const grip = q(this.root, '.fc-bi-grip');
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.geo.expanded) return;
      e.preventDefault();
      const r = this.win.getBoundingClientRect();
      const host = this.ctx.slots.modal.getBoundingClientRect();
      this.geo.x = Math.round(r.left - host.left);
      this.geo.y = Math.round(r.top - host.top);
      const sx = e.clientX;
      const sy = e.clientY;
      const w0 = r.width;
      const h0 = r.height;
      grip.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        this.geo.w = Math.round(Math.max(MIN_W, Math.min(w0 + ev.clientX - sx, host.width - this.geo.x - 4)));
        this.geo.h = Math.round(Math.max(MIN_H, Math.min(h0 + ev.clientY - sy, host.height - this.geo.y - 4)));
        this.applyGeo();
      };
      const up = (): void => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        this.saveGeo();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
  }

  open(id: string): void {
    if (!this.ctx.store.item(id)) return;
    if (!this.isOpen) {
      this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.root.hidden = false;
      this.ctx.slots.modal.classList.add('is-open');
      this.applyGeo();
    }
    this.show(id);
    if (!this.win.contains(document.activeElement)) this.win.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.ctx.slots.modal.classList.remove('is-open');
    this.id = null;
    this.mediaKey = '';
    this.media.replaceChildren();
    this.run++;
    delete this.palList.dataset.for;
    if (this.lastFocus?.isConnected) this.lastFocus.focus({ preventScroll: true });
    this.lastFocus = null;
  }

  step(dir: 1 | -1): void {
    if (!this.id) return;
    const list = this.ctx.store.visible();
    const at = list.findIndex((i) => i.id === this.id);
    const to = list[at + dir];
    if (to) this.show(to.id);
  }

  private show(id: string): void {
    this.id = id;
    this.refresh();
  }

  private buildMedia(item: Item): void {
    const key = `${item.id}:${item.kind}`;
    if (this.mediaKey === key) return;
    this.mediaKey = key;
    const id = item.asset?.$media ?? '';
    let html = '';
    if (item.kind === 'image') html = `<img class="fc-bi-img" alt="" draggable="false" src="${mediaFileUrl(id)}">`;
    else if (item.kind === 'video') html = `<video class="fc-bi-img" controls autoplay muted loop playsinline src="${mediaFileUrl(id)}"></video>`;
    else if (item.kind === 'note') html = '<div class="fc-bi-note"></div>';
    else if (item.kind === 'link') html = `<div class="fc-bi-link"><span class="fc-bi-link-glyph">${icon('bdLink', 40)}</span><strong class="fc-bi-link-host"></strong><span class="fc-bi-link-url"></span><button class="fc-bg-btn" type="button" data-act="open">${icon('external', 14)}<span>${t('Open')}</span></button></div>`;
    else html = '<div class="fc-bi-colour"><span class="fc-bi-colour-hex"></span></div>';
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    this.media.replaceChildren(tpl.content);
  }

  private refresh(): void {
    const s = this.ctx.store;
    const item = this.id ? s.item(this.id) : undefined;
    if (!item) {
      this.close();
      return;
    }
    this.buildMedia(item);
    setText(this.kind, t(KIND_LABEL[item.kind] ?? 'Card'));
    const list = s.visible();
    const at = list.findIndex((i) => i.id === item.id);
    setText(this.pos, at >= 0 ? `${at + 1} / ${list.length}` : '');
    setDisabled(this.prev, at <= 0);
    setDisabled(this.next, at < 0 || at >= list.length - 1);
    this.stars.forEach((st, i) => setClass(st, 'is-on', i < item.rating));
    if (item.kind === 'note') setText(this.media.querySelector('.fc-bi-note'), item.text || ' ');
    if (item.kind === 'link') {
      setText(this.media.querySelector('.fc-bi-link-host'), item.title || hostOf(item.url));
      setText(this.media.querySelector('.fc-bi-link-url'), item.url);
    }
    if (item.kind === 'colour') {
      const box = this.media.querySelector<HTMLElement>('.fc-bi-colour');
      if (box) box.style.background = item.colour;
      setText(this.media.querySelector('.fc-bi-colour-hex'), item.colour);
    }
    const show: Record<string, boolean> = {
      caption: item.kind === 'image' || item.kind === 'video',
      text: item.kind === 'note',
      title: item.kind === 'link',
      url: item.kind === 'link',
      colour: item.kind === 'colour',
    };
    for (const [k, node] of Object.entries(this.fields)) {
      setHidden(node, !show[k]);
      const input = node.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-key]');
      if (input) setValue(input, String(item[k as keyof Item] ?? ''));
    }
    const sig = item.tags.join('\n');
    if (this.tagList.dataset.sig !== sig) {
      this.tagList.dataset.sig = sig;
      this.tagList.replaceChildren(
        ...item.tags.map((tag) => {
          const b = el<HTMLButtonElement>(`<button class="fc-bg-chip is-on" type="button" data-en-title="Remove the tag" title="${t('Remove the tag')}"></button>`);
          b.dataset.tag = tag;
          b.textContent = tag;
          return b;
        }),
      );
    }
    const optSig = s.tags.join('\n');
    if (this.tagOptions.dataset.sig !== optSig) {
      this.tagOptions.dataset.sig = optSig;
      this.tagOptions.replaceChildren(...s.tags.map((tag) => el(`<option value="${tag.replace(/"/g, '&quot;')}"></option>`)));
    }
    setHidden(this.useBtn, eligible([item]).length === 0);
    const hasPalette = item.kind === 'image' && !!item.asset;
    setHidden(this.palSection, !hasPalette);
    if (hasPalette) void this.loadPalette(item.asset?.$media ?? '');
    else this.palette = [];
  }

  private async loadPalette(mediaId: string): Promise<void> {
    if (this.palList.dataset.for === mediaId && this.palList.dataset.state) return;
    const run = ++this.run;
    this.palList.dataset.for = mediaId;
    this.palList.dataset.state = 'busy';
    setText(this.palNote, t('Reading colours...'));
    setDisabled(this.palAdd, true);
    this.palList.replaceChildren();
    const found = await paletteOf(mediaId);
    if (run !== this.run) return;
    this.palette = found ?? [];
    this.palList.dataset.state = found ? 'ready' : 'none';
    setText(this.palNote, found ? '' : t('The colours of this picture could not be read.'));
    setDisabled(this.palAdd, !found);
    this.palList.replaceChildren(
      ...(found ?? []).map((hex) => {
        const b = el<HTMLButtonElement>(`<button class="fc-bi-swatch" type="button" data-en-title="Copy the colour" title="${t('Copy the colour')}"><span class="fc-bi-swatch-dot"></span><span class="fc-bi-swatch-hex"></span></button>`);
        b.dataset.hex = hex;
        q(b, '.fc-bi-swatch-dot').style.background = hex;
        setText(q(b, '.fc-bi-swatch-hex'), hex);
        setAttr(b, 'aria-label', `${t('Copy the colour')} ${hex}`);
        return b;
      }),
    );
  }
}
