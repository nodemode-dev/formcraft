import { el, setAttr } from '../../dom';
import { clamp, rove } from './widgets';

export interface PopoverOptions {
  label: string;
  role: 'menu' | 'dialog';
  align?: 'start' | 'end';
  sticky?: boolean;
  onClose?: () => void;
}

const GAP = 6;
const EDGE = 8;

export class Popover {
  readonly panel: HTMLElement;

  private trigger: HTMLElement | null = null;
  private readonly align: 'start' | 'end';
  private readonly role: 'menu' | 'dialog';
  private readonly sticky: boolean;
  private readonly watcher: ResizeObserver;
  private readonly onClose: (() => void) | undefined;

  constructor(private readonly host: HTMLElement, opts: PopoverOptions) {
    this.align = opts.align ?? 'start';
    this.role = opts.role;
    this.sticky = opts.sticky === true;
    this.onClose = opts.onClose;
    this.panel = el(`<div class="fc-scc-pop" role="${opts.role}" tabindex="-1" hidden></div>`);
    this.panel.setAttribute('aria-label', opts.label);
    host.append(this.panel);
    this.watcher = new ResizeObserver(() => {
      if (this.isOpen) this.place();
    });
    this.watcher.observe(host);
    this.watcher.observe(this.panel);
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  get anchor(): HTMLElement | null {
    return this.trigger;
  }

  contains(node: Node): boolean {
    return this.panel.contains(node) || !!this.trigger?.contains(node);
  }

  open(trigger: HTMLElement, focus: boolean | HTMLElement = false): void {
    if (this.isOpen && this.trigger === trigger) return;
    if (this.isOpen) this.close(false);
    this.trigger = trigger;
    this.panel.style.visibility = 'hidden';
    this.panel.hidden = false;
    this.place();
    this.panel.style.visibility = '';
    setAttr(trigger, 'aria-expanded', 'true');
    window.addEventListener('keydown', this.onKey, true);
    if (!this.sticky) {
      document.addEventListener('pointerdown', this.onDown, true);
      window.addEventListener('blur', this.onBlur);
    }
    if (focus instanceof HTMLElement) focus.focus();
    else if (focus) (this.panel.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled), input, button') ?? this.panel).focus();
  }

  close(restore = true): void {
    if (!this.isOpen) return;
    const trigger = this.trigger;
    const inside = this.panel.contains(document.activeElement);
    this.panel.hidden = true;
    this.trigger = null;
    document.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('blur', this.onBlur);
    if (trigger) setAttr(trigger, 'aria-expanded', 'false');
    if (restore && inside && trigger?.isConnected) trigger.focus();
    this.onClose?.();
  }

  toggle(trigger: HTMLElement, focus: boolean | HTMLElement = false): void {
    if (this.isOpen && this.trigger === trigger) this.close();
    else this.open(trigger, focus);
  }

  place(): void {
    const trigger = this.trigger;
    if (!trigger) return;
    const area = this.host.getBoundingClientRect();
    const scale = this.host.offsetWidth > 0 ? area.width / this.host.offsetWidth : 1;
    const at = trigger.getBoundingClientRect();
    const width = this.panel.offsetWidth;
    const height = this.panel.offsetHeight;
    const room = this.host.offsetWidth;
    const tall = this.host.offsetHeight;
    const triggerLeft = (at.left - area.left) / scale;
    const triggerRight = (at.right - area.left) / scale;
    const triggerTop = (at.top - area.top) / scale;
    const triggerBottom = (at.bottom - area.top) / scale;
    const left = clamp(this.align === 'end' ? triggerRight - width : triggerLeft, EDGE, Math.max(EDGE, room - width - EDGE));
    const below = triggerBottom + GAP;
    const top = below + height > tall - EDGE ? Math.max(EDGE, triggerTop - GAP - height) : below;
    this.panel.style.left = `${Math.round(left)}px`;
    this.panel.style.top = `${Math.round(top)}px`;
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.target instanceof Node && this.contains(e.target)) return;
    this.close(false);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
      return;
    }
    if (this.role === 'menu' && this.panel.contains(document.activeElement)) {
      if (rove(this.panel, e)) e.stopPropagation();
      else if (e.key === 'Tab') this.close(false);
    }
  };

  private readonly onBlur = (): void => {
    this.close(false);
  };

  dispose(): void {
    this.close(false);
    this.watcher.disconnect();
    this.panel.remove();
  }
}
