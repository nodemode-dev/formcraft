import { commands } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { anyDialogOpen } from './dialogs';
import { el, isMac, q, setAttr, setClass, setDisabled, setText } from './dom';
import { icon } from './icons';
import { t } from './i18n';
import { placeFloating, pointTarget, safeArea } from './position';
import { onWindowResize } from './typing';
import '../styles/menu.css';

export interface SubMenu {
  label: string;
  items: MenuItem[];
}

export type MenuItem = string | SubMenu;

export interface MenuDef {
  label: string;
  items: MenuItem[] | (() => MenuItem[]);
}

const isSub = (i: MenuItem): i is SubMenu => typeof i === 'object';

const MENU_SHARE = 0.75;
export const barFloor = (): number => safeArea().top;
export const menuCap = (top: number): number => Math.max(0, Math.min(Math.floor(window.innerHeight * MENU_SHARE), Math.floor(safeArea().bottom - top)));
export const MENU_MORE =
  '<div class="cv-menu-more" aria-hidden="true"><svg viewBox="0 0 12 8"><path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';

export function showMore(panel: HTMLElement, list: HTMLElement, instant = false): void {
  const more = !panel.hidden && list.scrollHeight - list.clientHeight - list.scrollTop > 1;
  if (instant) setClass(panel, 'no-fade', true);
  setClass(panel, 'has-more', more);
  if (instant) {
    void getComputedStyle(panel.lastElementChild ?? panel).opacity;
    setClass(panel, 'no-fade', false);
  }
}

export function resolveItems(items: readonly MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const i of items) {
    if (i === '-') {
      if (out.length && out[out.length - 1] !== '-') out.push(i);
      continue;
    }
    if (isSub(i)) {
      const inner = resolveItems(i.items);
      if (inner.some((x) => x !== '-')) out.push({ label: i.label, items: inner });
      continue;
    }
    if (commands.get(i)) out.push(i);
  }
  while (out.length && out[out.length - 1] === '-') out.pop();
  return out;
}

export const itemsOf = (def: MenuDef): MenuItem[] => resolveItems(typeof def.items === 'function' ? def.items() : def.items);

export class PopupMenu {
  readonly panel: HTMLElement;
  readonly list: HTMLElement;
  onClose: (() => void) | null = null;
  private rows: Array<{ id: string; node: HTMLButtonElement }> = [];
  private subs: Array<{ sub: SubMenu; node: HTMLButtonElement; menu: PopupMenu }> = [];
  private key = '';
  private openSub: PopupMenu | null = null;
  private subTop = 0;
  private floor: number | null = null;
  private again: (() => void) | null = null;

  constructor(private readonly parent: PopupMenu | null = null, standalone = false) {
    this.panel = el<HTMLElement>(`<div class="cv-menu" role="menu" tabindex="-1" hidden><div class="cv-menu-list" role="none"></div>${MENU_MORE}</div>`);
    this.list = q(this.panel, '.cv-menu-list');
    document.getElementById('overlay-root')?.appendChild(this.panel);
    this.panel.addEventListener('contextmenu', (e) => e.preventDefault());
    this.panel.addEventListener('pointerdown', (e) => e.preventDefault());
    this.list.addEventListener(
      'scroll',
      () => {
        if (this.list.scrollTop !== this.subTop) this.closeSub();
        showMore(this.panel, this.list);
      },
      { passive: true },
    );
    if (standalone) {
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (this.isOpen && !this.contains(e.target as Node)) this.close();
        },
        true,
      );
      onWindowResize(() => this.close(), () => this.isOpen && this.again?.());
    }
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  contains(node: Node): boolean {
    return this.panel.contains(node) || !!this.openSub?.contains(node);
  }

  setItems(items: readonly MenuItem[]): void {
    const list = resolveItems(items);
    const key = JSON.stringify(list);
    if (key === this.key) return;
    this.key = key;
    this.closeSub();
    for (const s of this.subs) s.menu.panel.remove();
    this.list.replaceChildren();
    this.rows = [];
    this.subs = [];
    for (const item of list) {
      if (item === '-') {
        this.list.appendChild(el<HTMLElement>('<div class="cv-menu-sep" role="separator"></div>'));
        continue;
      }
      if (isSub(item)) {
        const node = el<HTMLButtonElement>(
          `<button class="cv-menu-item cv-menu-sub" role="menuitem" aria-haspopup="menu" aria-expanded="false" type="button"><span class="cv-menu-check"></span><span class="cv-menu-label"></span><span class="cv-menu-keys">${icon('chevronRight', 12)}</span></button>`,
        );
        setText(q(node, '.cv-menu-label'), t(item.label));
        const menu = new PopupMenu(this);
        menu.setItems(item.items);
        node.addEventListener('pointerenter', () => this.showSub(menu, node));
        node.addEventListener('click', () => this.showSub(menu, node));
        this.subs.push({ sub: item, node, menu });
        this.list.appendChild(node);
        continue;
      }
      const cmd = commands.get(item);
      if (!cmd) continue;
      const node = el<HTMLButtonElement>(
        `<button class="cv-menu-item" role="${cmd.checked ? 'menuitemcheckbox' : 'menuitem'}" type="button"><span class="cv-menu-check">${icon('check', 14)}</span><span class="cv-menu-label"></span><span class="cv-menu-keys"></span></button>`,
      );
      node.addEventListener('pointerenter', () => this.closeSub());
      node.addEventListener('click', () => {
        this.root().close();
        void commands.run(item);
      });
      this.rows.push({ id: item, node });
      this.list.appendChild(node);
    }
    this.refresh();
  }

  private root(): PopupMenu {
    let m: PopupMenu = this;
    while (m.parent) m = m.parent;
    return m;
  }

  items(): HTMLButtonElement[] {
    return Array.from(this.list.children).filter((n): n is HTMLButtonElement => n instanceof HTMLButtonElement && !n.disabled);
  }

  deepest(): PopupMenu {
    let m: PopupMenu = this;
    while (m.openSub?.isOpen) m = m.openSub;
    return m;
  }

  openSubAt(row: HTMLElement): PopupMenu | null {
    const s = this.subs.find((x) => x.node === row);
    if (!s) return null;
    this.showSub(s.menu, row);
    return s.menu;
  }

  leave(): boolean {
    const p = this.parent;
    if (!p) return false;
    const row = p.subs.find((x) => x.menu === this)?.node;
    p.closeSub();
    row?.focus();
    return true;
  }

  private showSub(menu: PopupMenu, row: HTMLElement): void {
    if (this.openSub === menu && menu.isOpen) return;
    this.closeSub();
    this.openSub = menu;
    this.subTop = this.list.scrollTop;
    setClass(row, 'is-open', true);
    setAttr(row, 'aria-expanded', 'true');
    menu.onClose = () => {
      setClass(row, 'is-open', false);
      setAttr(row, 'aria-expanded', 'false');
    };
    menu.openBeside(row.getBoundingClientRect());
  }

  private closeSub(): void {
    const s = this.openSub;
    this.openSub = null;
    s?.close();
  }

  openAt(x: number, y: number): void {
    this.again = () => {
      this.closeSub();
      this.openAt(x, y);
    };
    this.floor = barFloor();
    this.refresh();
    this.panel.style.visibility = 'hidden';
    this.panel.hidden = false;
    this.list.scrollTop = 0;
    placeFloating(this.panel, pointTarget(x, y), { side: 'bottom', align: 'start', cap: menuCap(this.floor) });
    showMore(this.panel, this.list, true);
    this.panel.style.visibility = '';
  }

  openUnder(x: number, y: number): void {
    const top = Math.max(y, barFloor());
    this.floor = top;
    this.refresh();
    this.panel.style.visibility = 'hidden';
    this.panel.hidden = false;
    this.panel.style.maxHeight = `${menuCap(top)}px`;
    this.list.scrollTop = 0;
    const w = this.panel.offsetWidth;
    const area = safeArea();
    const left = Math.max(area.left, Math.min(x, area.right - w));
    this.panel.style.left = `${Math.round(left)}px`;
    this.panel.style.top = `${Math.round(top)}px`;
    showMore(this.panel, this.list, true);
    this.panel.style.visibility = '';
  }

  private openBeside(row: DOMRect): void {
    const floor = this.root().floor ?? barFloor();
    this.refresh();
    this.panel.style.visibility = 'hidden';
    this.panel.hidden = false;
    this.list.scrollTop = 0;
    placeFloating(this.panel, { left: row.left, right: row.right, top: row.top - 4, bottom: row.bottom }, { side: 'right', align: 'start', gap: -2, cap: menuCap(floor) });
    showMore(this.panel, this.list, true);
    this.panel.style.visibility = '';
  }

  refresh(): void {
    for (const r of this.rows) {
      const cmd = commands.get(r.id);
      if (!cmd) continue;
      setText(q(r.node, '.cv-menu-label'), t(commands.label(cmd)));
      setText(q(r.node, '.cv-menu-keys'), shortcuts.label(cmd.id));
      setDisabled(r.node, !commands.enabled(cmd));
      if (cmd.checked) {
        const on = commands.checked(cmd);
        setClass(r.node, 'is-checked', on);
        setAttr(r.node, 'aria-checked', String(on));
      }
    }
    for (const s of this.subs) {
      setText(q(s.node, '.cv-menu-label'), t(s.sub.label));
      s.menu.refresh();
    }
  }

  close(): void {
    this.closeSub();
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.onClose?.();
  }
}

export class MenuBar {
  private readonly bars: Array<{ btn: HTMLButtonElement; menu: PopupMenu; def: MenuDef }> = [];
  private openIndex = -1;
  private returnTo: HTMLElement | null = null;
  private barBack: HTMLElement | null = null;
  private typed = '';
  private typedAt = 0;
  private altLone = false;

  constructor(private readonly host: HTMLElement, defs: MenuDef[]) {
    defs.forEach((def, idx) => {
      const btn = el<HTMLButtonElement>(
        `<button class="cv-menu-btn" type="button" aria-haspopup="menu" aria-expanded="false" tabindex="${idx === 0 ? 0 : -1}"></button>`,
      );
      btn.dataset.en = def.label;
      setText(btn, t(def.label));
      host.appendChild(btn);
      const menu = new PopupMenu();
      menu.setItems(itemsOf(def));
      menu.onClose = () => {
        if (this.openIndex !== idx) return;
        const inside = !!document.activeElement?.closest('.cv-menu');
        const back = this.returnTo;
        this.openIndex = -1;
        setClass(btn, 'is-open', false);
        setAttr(btn, 'aria-expanded', 'false');
        this.returnTo = null;
        if (inside && back?.isConnected) back.focus();
      };
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (this.openIndex === idx) this.close();
        else this.open(idx);
      });
      btn.addEventListener('pointerenter', () => {
        if (this.openIndex >= 0 && this.openIndex !== idx) this.open(idx);
      });
      this.bars.push({ btn, menu, def });
    });
    host.addEventListener('focusin', (e) => {
      const at = this.bars.findIndex((b) => b.btn === e.target);
      if (at >= 0) this.rove(at);
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        this.altLone = false;
        if (this.openIndex < 0) return;
        const m = this.bars[this.openIndex];
        const target = e.target as Node;
        if (!m.menu.contains(target) && !m.btn.contains(target)) this.close();
      },
      true,
    );
    window.addEventListener('blur', () => {
      this.close();
      this.altLone = false;
      setClass(document.documentElement, 'is-menu-mnemonics', false);
    });
    onWindowResize(() => this.close(), () => {
      const b = this.bars[this.openIndex];
      if (b) b.menu.panel.style.maxHeight = `${menuCap(b.menu.panel.offsetTop)}px`;
    });
    document.addEventListener('keydown', (e) => this.key(e), true);
    document.addEventListener('keyup', (e) => this.altUp(e), true);
  }

  get isOpen(): boolean {
    return this.openIndex >= 0;
  }

  private rove(at: number): void {
    this.bars.forEach((b, i) => setAttr(b.btn, 'tabindex', i === at ? '0' : '-1'));
  }

  private altUp(e: KeyboardEvent): void {
    if (e.key !== 'Alt') return;
    setClass(document.documentElement, 'is-menu-mnemonics', false);
    if (!this.altLone) return;
    this.altLone = false;
    if (this.openIndex >= 0 || anyDialogOpen() || !this.bars.length) return;
    e.preventDefault();
    const from = document.activeElement;
    this.barBack = from instanceof HTMLElement && !this.bars.some((b) => b.btn === from) ? from : this.barBack;
    this.bars[0].btn.focus();
  }

  private leaveBar(): void {
    const back = this.barBack;
    this.barBack = null;
    if (back?.isConnected && back !== document.body) back.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  }

  private initial(i: number): string {
    return (this.bars[i].btn.textContent ?? '').trim().charAt(0).toLowerCase();
  }

  private key(e: KeyboardEvent): void {
    const stop = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === 'Alt') {
      if (!e.repeat && !isMac && this.openIndex < 0 && !anyDialogOpen() && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        this.altLone = true;
        setClass(document.documentElement, 'is-menu-mnemonics', true);
      }
      return;
    }
    this.altLone = false;
    if (this.openIndex < 0) {
      if (anyDialogOpen() || e.ctrlKey || e.metaKey || !this.host.getClientRects().length) return;
      const at = this.bars.findIndex((b) => b.btn === document.activeElement);
      if (at >= 0 && !e.altKey && !e.shiftKey) {
        const focus = (i: number): void => this.bars[(i + this.bars.length) % this.bars.length].btn.focus();
        if (e.key === 'ArrowRight') return stop(), focus(at + 1);
        if (e.key === 'ArrowLeft') return stop(), focus(at - 1);
        if (e.key === 'Home') return stop(), focus(0);
        if (e.key === 'End') return stop(), focus(-1);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') return stop(), this.open(at, true);
        if (e.key === 'Escape') return stop(), this.leaveBar();
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const hit = this.bars.findIndex((_, i) => this.initial(i) === e.key.toLowerCase());
          if (hit >= 0) {
            stop();
            this.open(hit, true);
          }
          return;
        }
      }
      if (e.key === 'F10' && !e.altKey && !e.shiftKey && this.bars.length) return stop(), this.open(0, true);
      if (!e.altKey || e.shiftKey || isMac || !/^Key[A-Z]$/.test(e.code)) return;
      const letter = e.code.slice(3).toLowerCase();
      const hit = this.bars.findIndex((_, i) => this.initial(i) === letter);
      if (hit < 0) return;
      stop();
      this.open(hit, true);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = this.bars[this.openIndex].menu.deepest();
    const items = cur.items();
    const at = items.findIndex((n) => n === document.activeElement);
    const go = (i: number): void => {
      if (items.length) items[(i + items.length) % items.length].focus();
    };
    if (e.key === 'ArrowDown') {
      stop();
      go(at + 1);
    } else if (e.key === 'ArrowUp') {
      stop();
      go(at < 0 ? -1 : at - 1);
    } else if (e.key === 'Home') {
      stop();
      go(0);
    } else if (e.key === 'End') {
      stop();
      go(-1);
    } else if (e.key === 'ArrowRight') {
      stop();
      const sub = at >= 0 ? cur.openSubAt(items[at]) : null;
      if (sub) sub.items()[0]?.focus();
      else this.open((this.openIndex + 1) % this.bars.length, true);
    } else if (e.key === 'ArrowLeft') {
      stop();
      if (!cur.leave()) this.open((this.openIndex + this.bars.length - 1) % this.bars.length, true);
    } else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) {
      stop();
      const sub = cur.openSubAt(items[at]);
      if (sub) sub.items()[0]?.focus();
      else items[at].click();
    } else if (e.key === 'Escape') {
      stop();
      if (!cur.leave()) this.close();
    } else if (e.key === 'Tab') {
      stop();
      this.close();
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.shiftKey) {
      stop();
      const now = performance.now();
      const word = now - this.typedAt < 700 ? this.typed + e.key.toLowerCase() : e.key.toLowerCase();
      this.typed = word;
      this.typedAt = now;
      const starts = (n: HTMLElement): boolean => (n.querySelector('.cv-menu-label')?.textContent ?? '').trim().toLowerCase().startsWith(word);
      const from = word.length === 1 ? at + 1 : Math.max(0, at);
      for (let k = 0; k < items.length; k++) {
        const n = items[(from + k) % items.length];
        if (starts(n)) {
          n.focus();
          break;
        }
      }
    }
  }

  open(i: number, keyboard = false): void {
    const from = document.activeElement;
    const keep = this.returnTo;
    this.shut();
    this.returnTo = keep ?? (keyboard && from instanceof HTMLElement && !from.closest('.cv-menu') ? from : null);
    const b = this.bars[i];
    b.menu.setItems(itemsOf(b.def));
    this.openIndex = i;
    setClass(b.btn, 'is-open', true);
    setAttr(b.btn, 'aria-expanded', 'true');
    const r = b.btn.getBoundingClientRect();
    b.menu.openUnder(r.left, r.bottom + 4);
    if (keyboard) (b.menu.items()[0] ?? b.menu.panel).focus();
  }

  private shut(): void {
    if (this.openIndex < 0) return;
    const b = this.bars[this.openIndex];
    this.openIndex = -1;
    setClass(b.btn, 'is-open', false);
    setAttr(b.btn, 'aria-expanded', 'false');
    b.menu.close();
  }

  close(): void {
    const inside = !!document.activeElement?.closest('.cv-menu');
    this.shut();
    const back = this.returnTo;
    this.returnTo = null;
    if (inside && back?.isConnected) back.focus();
  }
}
