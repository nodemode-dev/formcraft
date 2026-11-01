import { shortcuts } from '../../../engine/shortcuts';
import { el, escapeHtml } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';

export interface ButtonSpec {
  icon?: string;
  text?: string;
  english?: string;
  cls?: string;
  size?: number;
  chevron?: boolean;
  role?: string;
}

export function chromeButton(spec: ButtonSpec): HTMLButtonElement {
  const label = spec.english ?? spec.text;
  const text = label === undefined ? '' : `<span class="fc-scc-text"${spec.english ? ` data-en="${escapeHtml(spec.english)}"` : ''}>${escapeHtml(spec.english ? t(spec.english) : label)}</span>`;
  const lead = spec.icon ? icon(spec.icon, spec.size ?? 16) : '';
  const tail = spec.chevron ? `<span class="fc-scc-chev">${icon('chevronDown', 12)}</span>` : '';
  const role = spec.role ? ` role="${spec.role}"` : '';
  return el<HTMLButtonElement>(`<button class="fc-scc-btn${spec.cls ? ` ${spec.cls}` : ''}" type="button"${role}>${lead}${text}${tail}</button>`);
}

export function tip(english: string, action?: string): string {
  const keys = action ? shortcuts.label(action) : '';
  return keys ? `${t(english)} (${keys})` : t(english);
}

export function keepFocus(root: HTMLElement): void {
  root.addEventListener('pointerdown', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('input, select, textarea')) return;
    if (target.closest('button')) e.preventDefault();
  });
}

export function ownTab(root: HTMLElement): void {
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') e.stopPropagation();
  });
}

export function rove(panel: HTMLElement, e: KeyboardEvent): boolean {
  const items = Array.from(panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'));
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  if (e.key === 'ArrowDown') next = (at + 1) % items.length;
  else if (e.key === 'ArrowUp') next = (at <= 0 ? items.length : at) - 1;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = items.length - 1;
  if (next < 0) return false;
  e.preventDefault();
  items[next].focus();
  return true;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
