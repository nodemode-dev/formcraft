import '../../styles/tour.css';
import { studios } from '../../engine/studios';
import { anyDialogOpen } from '../dialogs';
import { el, q, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { placeFloating, type Side, type Target } from '../position';
import { toast } from '../toasts';
import { TOURS, type TourStep } from './tour-steps';

const SEEN_PREFIX = 'formcraft.tour.';
const RING_PAD = 4;
const GAP = 14;
const AUTO_DELAY = 900;
const SIDES: Side[] = ['bottom', 'top', 'right', 'left'];

const seenKey = (id: string): string => `${SEEN_PREFIX}${id}`;

function seen(id: string): boolean {
  try {
    return localStorage.getItem(seenKey(id)) === '1';
  } catch {
    return true;
  }
}

function markSeen(id: string): void {
  try {
    localStorage.setItem(seenKey(id), '1');
  } catch {
    return;
  }
}

export function resetTours(): void {
  try {
    for (const id of Object.keys(TOURS)) localStorage.removeItem(seenKey(id));
  } catch {
    return;
  }
}

export function toursButton(): HTMLButtonElement {
  const b = el<HTMLButtonElement>(`<button class="cv-btn" type="button" data-en="Show the Tours Again">${t('Show the Tours Again')}</button>`);
  b.addEventListener('click', () => {
    resetTours();
    toast(t('Each studio shows its tour again the next time it opens.'), 'success', { key: 'tours-reset' });
  });
  return b;
}

function visible(node: Element | null): node is HTMLElement {
  if (!(node instanceof HTMLElement) || !node.isConnected || node.closest('[hidden]')) return false;
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) return false;
  if (getComputedStyle(node).visibility === 'hidden') return false;
  const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
  const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
  const hit = document.elementFromPoint(x, y);
  return !!hit && (node === hit || node.contains(hit) || hit.closest('.fc-tour') !== null);
}

function find(step: TourStep): HTMLElement | null {
  for (const sel of step.target) {
    for (const node of Array.from(document.querySelectorAll(sel))) if (visible(node)) return node;
  }
  return null;
}

const overlaps = (a: DOMRect, b: Target): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

class Tour {
  private readonly root: HTMLElement;
  private readonly ring: HTMLElement;
  private readonly card: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private readonly dots: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private id = '';
  private steps: readonly TourStep[] = [];
  private at = -1;
  private target: HTMLElement | null = null;
  private returnTo: HTMLElement | null = null;
  private frame = 0;
  private readonly watch = new ResizeObserver(() => this.schedule());
  private readonly onMove = (): void => this.schedule();
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.running() || this.root.hidden || this.card.getClientRects().length === 0) return;
    const from = e.target instanceof Element ? e.target : null;
    if (from && !this.root.contains(from) && from.closest('[role="dialog"], [role="menu"], [popover]')) return;
    if (e.key === 'Escape' && document.querySelector('.cv-jp-pop:not([hidden])')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.end();
    } else if (this.card.contains(document.activeElement) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'ArrowRight') this.forward();
      else this.go(this.at - 1, -1);
    }
  };

  constructor() {
    this.root = el(
      `<div class="fc-tour" hidden><div class="fc-tour-ring"></div>` +
        `<div class="fc-tour-card" role="dialog" aria-labelledby="fc-tour-title" aria-describedby="fc-tour-body" tabindex="-1">` +
        `<span class="fc-tour-arrow" aria-hidden="true"></span>` +
        `<h2 class="fc-tour-title" id="fc-tour-title"></h2><p class="fc-tour-body" id="fc-tour-body"></p>` +
        `<div class="fc-tour-foot"><span class="fc-tour-dots" aria-hidden="true"></span>` +
        `<button type="button" class="cv-btn cv-btn-ghost fc-tour-skip" data-en="Skip">${t('Skip')}</button>` +
        `<button type="button" class="cv-btn cv-btn-ghost fc-tour-back" data-en="Back">${t('Back')}</button>` +
        `<button type="button" class="cv-btn cv-btn-primary fc-tour-next" data-en="Next">${t('Next')}</button></div></div></div>`,
    );
    this.ring = q(this.root, '.fc-tour-ring');
    this.card = q(this.root, '.fc-tour-card');
    this.arrow = q(this.root, '.fc-tour-arrow');
    this.title = q(this.root, '.fc-tour-title');
    this.body = q(this.root, '.fc-tour-body');
    this.dots = q(this.root, '.fc-tour-dots');
    this.back = q<HTMLButtonElement>(this.root, '.fc-tour-back');
    this.next = q<HTMLButtonElement>(this.root, '.fc-tour-next');
    q(this.root, '.fc-tour-skip').addEventListener('click', () => this.end());
    this.back.addEventListener('click', () => this.go(this.at - 1, -1));
    this.next.addEventListener('click', () => this.forward());
    document.body.append(this.root);
  }

  running(): boolean {
    return this.at >= 0;
  }

  start(id: string): boolean {
    const steps = TOURS[id];
    if (!steps) return false;
    if (this.running()) this.end();
    this.id = id;
    this.steps = steps;
    if (!this.go(0, 1)) {
      this.id = '';
      return false;
    }
    const active = document.activeElement;
    this.returnTo = active instanceof HTMLElement && active !== document.body ? active : null;
    window.addEventListener('resize', this.onMove);
    window.addEventListener('scroll', this.onMove, true);
    document.addEventListener('keydown', this.onKey, true);
    markSeen(id);
    this.card.focus({ preventScroll: true });
    return true;
  }

  private forward(): void {
    if (!this.go(this.at + 1, 1)) this.end();
  }

  private go(from: number, dir: 1 | -1): boolean {
    for (let i = from; i >= 0 && i < this.steps.length; i += dir) {
      const node = find(this.steps[i]);
      if (!node) continue;
      this.at = i;
      this.watch.disconnect();
      this.target = node;
      this.watch.observe(node);
      this.fill();
      this.place();
      return true;
    }
    return false;
  }

  private fill(): void {
    const step = this.steps[this.at];
    const live = this.steps.map((s, i) => i === this.at || find(s) !== null);
    const index = live.slice(0, this.at).filter(Boolean).length;
    const total = live.filter(Boolean).length;
    setText(this.title, t(step.title));
    setText(this.body, t(step.body));
    this.dots.replaceChildren(...live.filter(Boolean).map((_, i) => el(`<i class="${i === index ? 'is-on' : ''}"></i>`)));
    this.dots.setAttribute('title', t('Step {n} of {total}').replace('{n}', String(index + 1)).replace('{total}', String(total)));
    setHidden(this.back, index === 0);
    const last = index === total - 1;
    this.next.dataset.en = last ? 'Done' : 'Next';
    setText(this.next, t(this.next.dataset.en));
  }

  private schedule(): void {
    if (this.frame || !this.running()) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.running()) return;
      if (this.target && this.target.isConnected && this.target.getBoundingClientRect().width > 0) this.place();
      else if (!this.go(this.at, 1) && !this.go(this.at, -1)) this.end();
    });
  }

  private place(): void {
    if (!this.target) return;
    setHidden(this.root, false);
    const r = this.target.getBoundingClientRect();
    const box: Target = { left: r.left - RING_PAD, top: r.top - RING_PAD, right: r.right + RING_PAD, bottom: r.bottom + RING_PAD };
    const rs = this.ring.style;
    rs.left = `${Math.round(box.left)}px`;
    rs.top = `${Math.round(box.top)}px`;
    rs.width = `${Math.round(box.right - box.left)}px`;
    rs.height = `${Math.round(box.bottom - box.top)}px`;
    const pref = this.steps[this.at].side ?? 'bottom';
    const order = [pref, ...SIDES.filter((s) => s !== pref)];
    let side: Side = pref;
    let fitted = false;
    for (const s of order) {
      side = placeFloating(this.card, box, { side: s, align: 'center', gap: GAP, minHeight: 0 }).side;
      if (side === s && !overlaps(this.card.getBoundingClientRect(), box) && this.card.scrollHeight <= this.card.clientHeight + 1) {
        fitted = true;
        break;
      }
    }
    if (!fitted) side = placeFloating(this.card, box, { side: pref, align: 'center', gap: GAP }).side;
    this.card.dataset.side = side;
    const c = this.card.getBoundingClientRect();
    const as = this.arrow.style;
    if (side === 'top' || side === 'bottom') {
      const x = Math.min(Math.max((box.left + box.right) / 2 - c.left, 16), c.width - 16);
      as.left = `${Math.round(x)}px`;
      as.top = '';
    } else {
      const y = Math.min(Math.max((box.top + box.bottom) / 2 - c.top, 16), c.height - 16);
      as.top = `${Math.round(y)}px`;
      as.left = '';
    }
  }

  end(): void {
    if (!this.running()) return;
    markSeen(this.id);
    this.at = -1;
    this.id = '';
    this.target = null;
    this.watch.disconnect();
    window.removeEventListener('resize', this.onMove);
    window.removeEventListener('scroll', this.onMove, true);
    document.removeEventListener('keydown', this.onKey, true);
    setHidden(this.root, true);
    const back = this.returnTo;
    this.returnTo = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }
}

let tour: Tour | null = null;
const instance = (): Tour => (tour ??= new Tour());

export const tourIdFor = (studioId: string): string => studios.rootOf(studioId);

export const hasTour = (id: string): boolean => Boolean(TOURS[id]);

export function startTour(id = tourIdFor(studios.active)): boolean {
  return hasTour(id) && instance().start(id);
}

const homeShowing = (): boolean => {
  const h = document.querySelector<HTMLElement>('.cv-home');
  return !!h && !h.hidden && h.getBoundingClientRect().width > 0;
};

let timer = 0;

function autoStart(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const id = tourIdFor(studios.active);
    if (!hasTour(id) || seen(id) || anyDialogOpen() || homeShowing() || tour?.running()) return;
    if (document.querySelector('.ft-tour:not([hidden])')) return;
    startTour(id);
  }, AUTO_DELAY);
}

let mounted = false;

export function mountTours(): void {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  studios.on('active', (id, previous) => {
    if (tourIdFor(id) !== tourIdFor(previous)) tour?.end();
    autoStart();
  });
  window.setTimeout(() => {
    const home = document.querySelector('.cv-home');
    if (home)
      new MutationObserver(() => {
        if (homeShowing()) tour?.end();
        autoStart();
      }).observe(home, { attributes: true, attributeFilter: ['hidden'] });
    autoStart();
  }, 0);
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tour-for]') : null;
    if (b?.dataset.tourFor) startTour(b.dataset.tourFor);
  });
}
