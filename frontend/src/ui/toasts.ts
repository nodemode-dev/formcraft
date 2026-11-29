import { el, q, setAttr, setHtml, setText } from './dom';
import { icon } from './icons';
import { t } from './i18n';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';
export interface ToastAction { label: string; run: () => void }
export interface ToastOptions { key?: string; ms?: number; actions?: ToastAction[] }

const KIND_ICON: Record<ToastKind, string> = { info: 'info', success: 'check', warning: 'warning', error: 'error' };
const DEFAULT_MS: Record<ToastKind, number> = { info: 3600, success: 3600, warning: 6500, error: 9000 };
const MAX_SHOWN = 3;
const LEAVE_MS = 180;
const HOVER_GRACE_MS = 1500;

interface Queued { key: string; message: string; kind: ToastKind; opts: ToastOptions }

const nodes = new Map<string, HTMLElement>();
const waiting: Queued[] = [];
const timers = new WeakMap<HTMLElement, number>();
const deadlines = new WeakMap<HTMLElement, number>();
const actionsOf = new WeakMap<HTMLElement, ToastAction[]>();
let wired: HTMLElement | null = null;

function shownCount(root: HTMLElement): number {
  return Array.from(root.children).filter((c) => !c.classList.contains('is-leaving')).length;
}

function drain(): void {
  const root = document.getElementById('toast-root');
  while (root && waiting.length && shownCount(root) < MAX_SHOWN) {
    const next = waiting.shift();
    if (next) toast(next.message, next.kind, { ...next.opts, key: next.key });
  }
}

function dismiss(node: HTMLElement): void {
  window.clearTimeout(timers.get(node));
  const key = node.dataset.key ?? '';
  if (nodes.get(key) === node) nodes.delete(key);
  if (node.classList.contains('is-leaving')) return;
  node.classList.add('is-leaving');
  window.setTimeout(() => {
    node.remove();
    drain();
  }, LEAVE_MS);
}

function arm(node: HTMLElement, ms: number): void {
  window.clearTimeout(timers.get(node));
  deadlines.set(node, ms > 0 ? Date.now() + ms : 0);
  if (ms > 0) timers.set(node, window.setTimeout(() => dismiss(node), ms));
}

function hold(node: HTMLElement, on: boolean): void {
  const due = deadlines.get(node) ?? 0;
  if (!due || node.classList.contains('is-leaving')) return;
  window.clearTimeout(timers.get(node));
  if (on) return;
  const left = Math.max(HOVER_GRACE_MS, due - Date.now());
  arm(node, left);
}

function paintActions(node: HTMLElement, actions: ToastAction[]): void {
  actionsOf.set(node, actions);
  const bar = q(node, '.cv-toast-actions');
  const sig = actions.map((a) => a.label).join('\u0001');
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;
  bar.replaceChildren(
    ...actions.map((a, i) => {
      const b = el<HTMLButtonElement>('<button class="cv-toast-action" type="button"></button>');
      b.dataset.at = String(i);
      setText(b, a.label);
      return b;
    }),
  );
}

function wire(root: HTMLElement): void {
  if (wired === root) return;
  wired = root;
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('role', 'log');
  const over = (on: boolean) => (e: Event): void => {
    const node = e.target instanceof Element ? e.target.closest<HTMLElement>('.cv-toast') : null;
    const to = e instanceof MouseEvent && e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (node && !(to && node.contains(to))) hold(node, on);
  };
  root.addEventListener('pointerover', over(true));
  root.addEventListener('pointerout', over(false));
  root.addEventListener('focusin', over(true));
  root.addEventListener('focusout', over(false));
  root.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const node = target?.closest<HTMLElement>('.cv-toast');
    if (!node || !target) return;
    if (target.closest('.cv-toast-close')) {
      dismiss(node);
      return;
    }
    const act = target.closest<HTMLElement>('.cv-toast-action');
    if (!act) return;
    const run = actionsOf.get(node)?.[Number(act.dataset.at)];
    dismiss(node);
    run?.run();
  });
}

export function toast(message: string, kind: ToastKind = 'info', opts: ToastOptions = {}): () => void {
  const root = document.getElementById('toast-root');
  if (!root) return () => undefined;
  wire(root);
  const key = opts.key ?? `${kind}:${message}`;
  const actions = opts.actions ?? [];
  const ms = opts.ms ?? (actions.length ? 10000 : DEFAULT_MS[kind]);
  let node = nodes.get(key);
  if (!node && shownCount(root) >= MAX_SHOWN) {
    const at = waiting.findIndex((w) => w.key === key);
    const entry = { key, message, kind, opts };
    if (at >= 0) waiting[at] = entry;
    else waiting.push(entry);
    return () => {
      const i = waiting.indexOf(entry);
      if (i >= 0) waiting.splice(i, 1);
    };
  }
  if (!node) {
    node = el(
      `<div class="cv-toast" data-kind="${kind}"><span class="cv-toast-icon"></span><span class="cv-toast-text"></span>` +
        `<span class="cv-toast-actions"></span><button class="cv-toast-close" type="button" data-en-title="Dismiss" title="${t('Dismiss')}" aria-label="${t('Dismiss')}">${icon('close', 12)}</button></div>`,
    );
    node.dataset.key = key;
    nodes.set(key, node);
    root.append(node);
  }
  setAttr(node, 'data-kind', kind);
  setAttr(node, 'data-tip', message);
  setHtml(q(node, '.cv-toast-icon'), icon(KIND_ICON[kind], 16), kind);
  setText(q(node, '.cv-toast-text'), message);
  paintActions(node, actions);
  arm(node, ms);
  const mine = node;
  return () => dismiss(mine);
}

export function clearToasts(): void {
  waiting.length = 0;
  for (const node of Array.from(nodes.values())) dismiss(node);
}
