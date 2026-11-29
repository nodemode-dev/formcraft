import type { Item } from '../../../engine/board/doc';
import { mediaFileUrl, mediaThumbUrl } from '../../../io/api';
import { el, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { hostOf, thumbUrl, thumbWidth } from '../shell/media';

export interface CardNode {
  el: HTMLElement;
  id: string;
  face: HTMLElement;
  faceKey: string;
  stars: HTMLElement[];
  ref: HTMLButtonElement;
  open: HTMLButtonElement;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  rating: number;
  selected: boolean;
  focused: boolean;
  editing: boolean;
}

const star = (n: number): string =>
  `<button class="fc-bg-star" type="button" tabindex="-1" data-act="star" data-n="${n}" aria-label="${n}">${icon('star', 14)}</button>`;

export function createCard(id: string): CardNode {
  const root = el<HTMLElement>(
    `<div class="fc-bg-card" role="option" aria-selected="false" tabindex="-1" data-id="${id}">` +
      `<div class="fc-bg-face"></div>` +
      `<span class="fc-bg-check">${icon('check', 12)}</span>` +
      `<div class="fc-bg-stars" role="group">${[1, 2, 3, 4, 5].map(star).join('')}</div>` +
      `<div class="fc-bg-rail">` +
      `<button class="fc-bg-act" type="button" tabindex="-1" data-act="open" data-en-title="Open" title="${t('Open')}" aria-label="${t('Open')}">${icon('external', 14)}</button>` +
      `<button class="fc-bg-act" type="button" tabindex="-1" data-act="ref" data-en-title="Use as reference" title="${t('Use as reference')}" aria-label="${t('Use as reference')}">${icon('bdUse', 14)}</button>` +
      `<button class="fc-bg-act is-danger" type="button" tabindex="-1" data-act="delete" data-en-title="Delete" title="${t('Delete')}" aria-label="${t('Delete')}">${icon('trash', 14)}</button>` +
      `</div></div>`,
  );
  return {
    el: root,
    id,
    face: q(root, '.fc-bg-face'),
    faceKey: '',
    stars: Array.from(root.querySelectorAll<HTMLElement>('.fc-bg-star')),
    ref: q<HTMLButtonElement>(root, '[data-act="ref"]'),
    open: q<HTMLButtonElement>(root, '[data-act="open"]'),
    x: NaN,
    y: NaN,
    w: NaN,
    h: NaN,
    text: '\u0000',
    rating: -1,
    selected: false,
    focused: false,
    editing: false,
  };
}

export function rebind(node: CardNode, id: string): CardNode {
  node.id = id;
  node.el.dataset.id = id;
  node.faceKey = '';
  node.text = '\u0000';
  node.rating = -1;
  node.selected = false;
  node.focused = false;
  node.editing = false;
  node.face.replaceChildren();
  node.el.classList.remove('is-selected', 'is-editing', 'is-loaded', 'is-broken', 'is-rated', 'is-dragging');
  node.el.setAttribute('aria-selected', 'false');
  return node;
}

function buildFace(item: Item, width: number): string {
  const id = item.asset?.$media ?? '';
  switch (item.kind) {
    case 'image':
      return `<img class="fc-bg-img" alt="" draggable="false" decoding="async" src="${thumbUrl(id, width)}">`;
    case 'video':
      return (
        `<video class="fc-bg-img" muted loop playsinline autoplay preload="metadata" disablepictureinpicture poster="${mediaThumbUrl(id, thumbWidth(width))}" src="${mediaFileUrl(id)}"></video>` +
        `<span class="fc-bg-badge">${icon('video', 12)}</span>`
      );
    case 'note':
      return `<div class="fc-bg-note"><p class="fc-bg-note-text" data-placeholder="${t('Empty note. Double-click to write.')}"></p></div>`;
    case 'link':
      return `<div class="fc-bg-link"><span class="fc-bg-link-glyph">${icon('bdLink', 22)}</span><span class="fc-bg-link-host"></span><span class="fc-bg-link-url"></span></div>`;
    case 'colour':
      return '<div class="fc-bg-colour"><span class="fc-bg-colour-hex"></span></div>';
  }
}

const keyOf = (item: Item, width: number): string =>
  item.kind === 'image' || item.kind === 'video' ? `${item.kind}:${item.asset?.$media}:${item.kind === 'image' ? thumbWidth(width) : ''}` : item.kind;

function contrast(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  if (!Number.isFinite(n)) return '#ffffff';
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.62 ? '#111111' : '#ffffff';
}

export function paintCard(node: CardNode, item: Item, state: { selected: boolean; focused: boolean; editing: boolean; width: number }): void {
  const k = keyOf(item, state.width);
  if (node.faceKey !== k) {
    node.faceKey = k;
    const t0 = document.createElement('template');
    t0.innerHTML = buildFace(item, state.width);
    node.face.replaceChildren(t0.content);
    node.text = '\u0000';
    const img = node.face.querySelector<HTMLImageElement | HTMLVideoElement>('.fc-bg-img');
    if (img) {
      const broken = (): void => setClass(node.el, 'is-broken', true);
      img.addEventListener('error', broken, { once: true });
      img.addEventListener('load', () => setClass(node.el, 'is-loaded', true), { once: true });
      img.addEventListener('loadeddata', () => setClass(node.el, 'is-loaded', true), { once: true });
      setClass(node.el, 'is-broken', false);
      setClass(node.el, 'is-loaded', false);
      if (img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0) setClass(node.el, 'is-loaded', true);
    }
  }
  const sig = `${item.text}|${item.title}|${item.url}|${item.colour}`;
  if (node.text !== sig) {
    node.text = sig;
    if (item.kind === 'note') setText(node.face.querySelector('.fc-bg-note-text'), item.text);
    else if (item.kind === 'link') {
      setText(node.face.querySelector('.fc-bg-link-host'), item.title || hostOf(item.url));
      setText(node.face.querySelector('.fc-bg-link-url'), item.url);
    } else if (item.kind === 'colour') {
      const box = node.face.querySelector<HTMLElement>('.fc-bg-colour');
      if (box) {
        box.style.background = item.colour;
        box.style.color = contrast(item.colour);
      }
      setText(node.face.querySelector('.fc-bg-colour-hex'), item.colour);
    }
  }
  if (node.rating !== item.rating) {
    node.rating = item.rating;
    node.stars.forEach((s, i) => setClass(s, 'is-on', i < item.rating));
    setClass(node.el, 'is-rated', item.rating > 0);
  }
  if (node.selected !== state.selected) {
    node.selected = state.selected;
    setClass(node.el, 'is-selected', state.selected);
    setAttr(node.el, 'aria-selected', state.selected ? 'true' : 'false');
  }
  if (node.focused !== state.focused) {
    node.focused = state.focused;
    node.el.tabIndex = state.focused ? 0 : -1;
  }
  if (node.editing !== state.editing) {
    node.editing = state.editing;
    setClass(node.el, 'is-editing', state.editing);
  }
  setHidden(node.ref, item.kind !== 'image' || !item.asset);
  node.open.dataset.kind = item.kind;
  setAttr(node.el, 'data-kind', item.kind);
}

export function placeCard(node: CardNode, x: number, y: number, w: number, h: number): void {
  if (node.x !== x || node.y !== y) {
    node.x = x;
    node.y = y;
    node.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }
  if (node.w !== w) {
    node.w = w;
    node.el.style.width = `${w}px`;
  }
  if (node.h !== h) {
    node.h = h;
    node.el.style.height = `${h}px`;
  }
}
