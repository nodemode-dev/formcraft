import { el, q, setAttr, setDisabled, setText } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { MENU_MORE, barFloor, menuCap, showMore } from '../menu';
import { placeFloating, pointTarget } from '../position';
import { onWindowResize } from '../typing';
import { zoomOf } from './grid-shared';
import '../../styles/menu.css';

export interface MenuEntry {
  id: string;
  label: string;
  icon?: string;
  keys?: string;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

export type MenuRow = MenuEntry | '-';

const PAD = 4;

export class ContextMenu {
  readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  onClose: (() => void) | null = null;
  private rows: Array<{ entry: MenuEntry; node: HTMLButtonElement }> = [];
  private key = '';
  private back: HTMLElement | null = null;
  private at = { x: 0, y: 0 };

  constructor() {
    this.panel = el(`<div class="cv-menu fc-ls-ctx" role="menu" tabindex="-1" hidden><div class="cv-menu-list" role="none"></div>${MENU_MORE}</div>`);
    this.list = q(this.panel, '.cv-menu-list');
    this.list.addEventListener('scroll', () => showMore(this.panel, this.list), { passive: true });
    document.getElementById('overlay-root')?.appendChild(this.panel);
    this.panel.addEventListener('contextmenu', (e) => e.preventDefault());
    this.panel.addEventListener('pointerdown', (e) => e.preventDefault());
    this.panel.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (this.isOpen && !this.panel.contains(e.target as Node)) this.close(false);
      },
      true,
    );
    window.addEventListener('blur', () => this.close(false));
    onWindowResize(() => this.close(false), () => this.place());
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  open(x: number, y: number, list: readonly MenuRow[], returnTo: HTMLElement | null = null): void {
    this.setRows(list);
    this.back = returnTo;
    this.panel.style.visibility = 'hidden';
    this.panel.hidden = false;
    this.list.scrollTop = 0;
    this.at = { x, y };
    this.place();
    this.panel.style.visibility = '';
    this.panel.focus({ preventScroll: true });
  }

  private place(): void {
    if (this.panel.hidden) return;
    placeFloating(this.panel, pointTarget(this.at.x, this.at.y), { side: 'bottom', align: 'start', pad: PAD, scale: zoomOf(), cap: menuCap(barFloor()) });
    showMore(this.panel, this.list, true);
  }

  close(restore = true): void {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    const back = this.back;
    this.back = null;
    if (restore && back?.isConnected) back.focus({ preventScroll: true });
    this.onClose?.();
  }

  private setRows(list: readonly MenuRow[]): void {
    const clean: MenuRow[] = [];
    for (const r of list) {
      if (r === '-') {
        if (clean.length && clean[clean.length - 1] !== '-') clean.push(r);
      } else clean.push(r);
    }
    while (clean.length && clean[clean.length - 1] === '-') clean.pop();
    const key = JSON.stringify(clean.map((r) => (r === '-' ? r : [r.id, r.label, r.icon ?? '', r.keys ?? '', !!r.danger, !!r.disabled])));
    if (key === this.key) {
      let at = 0;
      for (const r of clean) if (r !== '-') this.rows[at++].entry = r;
      return;
    }
    this.key = key;
    this.list.replaceChildren();
    this.rows = [];
    for (const r of clean) {
      if (r === '-') {
        this.list.appendChild(el('<div class="cv-menu-sep" role="separator"></div>'));
        continue;
      }
      const node = el<HTMLButtonElement>(
        `<button class="cv-menu-item${r.danger ? ' is-danger' : ''}" role="menuitem" type="button"><span class="cv-menu-check">${r.icon ? icon(r.icon, 14) : ''}</span><span class="cv-menu-label"></span><span class="cv-menu-keys"></span></button>`,
      );
      setText(q(node, '.cv-menu-label'), t(r.label));
      setText(q(node, '.cv-menu-keys'), r.keys ?? '');
      setDisabled(node, !!r.disabled);
      setAttr(node, 'data-id', r.id);
      const row = { entry: r, node };
      node.addEventListener('click', () => {
        this.close(false);
        row.entry.run();
      });
      this.rows.push(row);
      this.list.appendChild(node);
    }
  }

  private items(): HTMLButtonElement[] {
    return this.rows.map((r) => r.node).filter((n) => !n.disabled);
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      this.close(true);
      return;
    }
    const list = this.items();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = at < 0 ? 0 : (at + 1) % list.length;
    else if (e.key === 'ArrowUp') to = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = list.length - 1;
    else return;
    e.preventDefault();
    list[to].focus();
  }
}
