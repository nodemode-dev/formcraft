import { onAndroid } from '../android';
import { el, setAttr, setHidden } from '../dom';
import { relabel, t } from '../i18n';
import { safeArea } from '../position';
import '../../styles/picker.css';

const MARGIN = 8;
const GAP = 6;
const FOCUSABLE = 'button:not(:disabled):not([hidden]), input:not(:disabled):not([hidden]), select:not(:disabled):not([hidden]), textarea:not(:disabled):not([hidden]), [tabindex="0"]';

let active: PickPop | null = null;

export interface PopConfig {
  anchor: HTMLElement;
  label: string;
  className?: string;
  prefer?: 'up' | 'down';
  align?: 'start' | 'end';
  onOpen?: () => void;
  onClose?: () => void;
}

const zoomOf = (): number => {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
};

export function closeActivePop(): void {
  active?.close();
}

export class PickPop {
  readonly el: HTMLElement;
  private shown = false;
  private frame = 0;
  private placed = '';

  private readonly outside = (e: PointerEvent): void => {
    const target = e.target instanceof Node ? e.target : null;
    if (!target || this.el.contains(target) || this.cfg.anchor.contains(target)) return;
    this.close();
  };

  private readonly follow = (): void => {
    if (!this.shown) return;
    this.place();
    this.frame = requestAnimationFrame(this.follow);
  };

  constructor(private readonly cfg: PopConfig) {
    this.el = el(`<div class="fc-pop${cfg.className ? ` ${cfg.className}` : ''}" role="dialog" tabindex="-1" hidden></div>`);
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    cfg.anchor.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.shown) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return this.shown;
  }

  contains(node: Node | null): boolean {
    return !!node && (this.el.contains(node) || this.cfg.anchor.contains(node));
  }

  toggle(focus?: () => HTMLElement | null): void {
    if (this.shown) this.close();
    else this.open(focus);
  }

  open(focus?: () => HTMLElement | null): void {
    if (this.shown) return;
    if (active && active !== this) active.close();
    active = this;
    if (!this.el.isConnected) (document.getElementById('overlay-root') ?? document.body).appendChild(this.el);
    setAttr(this.el, 'aria-label', t(this.cfg.label));
    relabel(this.el);
    this.cfg.onOpen?.();
    setHidden(this.el, false);
    this.shown = true;
    setAttr(this.cfg.anchor, 'aria-expanded', 'true');
    this.cfg.anchor.classList.add('is-open');
    this.placed = '';
    this.place();
    document.addEventListener('pointerdown', this.outside, true);
    this.frame = requestAnimationFrame(this.follow);
    (focus?.() ?? this.el).focus({ preventScroll: true });
  }

  close(restoreFocus = false): void {
    if (!this.shown) return;
    this.shown = false;
    cancelAnimationFrame(this.frame);
    document.removeEventListener('pointerdown', this.outside, true);
    if (active === this) active = null;
    const hadFocus = this.el.contains(document.activeElement);
    setHidden(this.el, true);
    setAttr(this.cfg.anchor, 'aria-expanded', 'false');
    this.cfg.anchor.classList.remove('is-open');
    this.cfg.onClose?.();
    if (restoreFocus || hadFocus) this.cfg.anchor.focus({ preventScroll: true });
  }

  place(): void {
    const anchor = this.cfg.anchor.getBoundingClientRect();
    if (!anchor.width && !anchor.height) {
      this.close();
      return;
    }
    const z = zoomOf();
    const own = this.el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const area = safeArea(0);
    const above = anchor.top - Math.max(area.top, MARGIN * z) - GAP * z;
    const below = Math.min(area.bottom, vh - MARGIN * z) - anchor.bottom - GAP * z;
    const need = Math.min(own.height, 260 * z);
    const up = this.cfg.prefer === 'down' ? !(below >= need || below >= above) : above >= need || above >= below;
    const left = Math.min(Math.max(this.cfg.align === 'end' ? anchor.right - own.width : anchor.left, MARGIN * z), Math.max(MARGIN * z, vw - own.width - MARGIN * z));
    const pin = onAndroid() && (Math.max(above, below) < 180 * z || anchor.bottom < area.top || anchor.top > area.bottom);
    const room = pin ? vh - 2 * MARGIN * z : Math.max(120 * z, up ? above : below);
    const sig = `${Math.round(left)}|${pin ? 'p' : up ? 'u' : 'd'}|${Math.round(up ? anchor.top : anchor.bottom)}|${Math.round(room)}|${vh}`;
    if (sig === this.placed) return;
    this.placed = sig;
    const s = this.el.style;
    s.left = `${left / z}px`;
    if (pin) {
      s.bottom = 'auto';
      s.top = `${MARGIN}px`;
    } else if (up) {
      s.top = 'auto';
      s.bottom = `${(vh - anchor.top + GAP * z) / z}px`;
    } else {
      s.bottom = 'auto';
      s.top = `${(anchor.bottom + GAP * z) / z}px`;
    }
    s.setProperty('--fc-pop-room', `${room / z}px`);
    this.el.dataset.side = up ? 'up' : 'down';
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close(true);
      return;
    }
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
    const items = Array.from(this.el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === this.el)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  }
}
