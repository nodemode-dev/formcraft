import { el } from '../../dom';

export interface PopoverOptions {
  className?: string;
  align?: 'start' | 'end';
}

export class Popover {
  readonly panel: HTMLElement;
  onClose: (() => void) | null = null;
  private anchor: HTMLElement | null = null;
  private readonly align: 'start' | 'end';

  constructor(opts: PopoverOptions = {}) {
    this.align = opts.align ?? 'start';
    this.panel = el<HTMLElement>(`<div class="fc-bd-pop ${opts.className ?? ''}" hidden></div>`);
    (document.getElementById('overlay-root') ?? document.body).appendChild(this.panel);
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.isOpen) return;
        const n = e.target as Node;
        if (this.panel.contains(n) || this.anchor?.contains(n)) return;
        this.close();
      },
      true,
    );
    this.panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      const a = this.anchor;
      this.close();
      a?.focus();
    });
    window.addEventListener('resize', () => this.close());
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  open(anchor: HTMLElement, focus?: HTMLElement | null): void {
    this.anchor = anchor;
    this.panel.hidden = false;
    this.place();
    anchor.setAttribute('aria-expanded', 'true');
    (focus ?? this.panel.querySelector<HTMLElement>('button, input'))?.focus({ preventScroll: true });
  }

  place(): void {
    const a = this.anchor;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const p = this.panel;
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    let left = this.align === 'end' ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
  }

  close(): void {
    if (!this.isOpen) return;
    this.panel.hidden = true;
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.anchor = null;
    this.onClose?.();
  }
}
