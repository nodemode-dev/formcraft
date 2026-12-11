import { shortcuts } from '../engine/shortcuts';
import { el } from './dom';
import { t } from './i18n';
import { placeFloating } from './position';
import '../styles/tooltip.css';
import '../styles/legibility.css';

const SHOW_MS = 450;
const GRACE_MS = 500;
const TIP_GAP = 8;
const KEY_GLYPHS = /[⌘⇧⌥⌃⌫⏎⇥␣←↑→↓]/;
const KEY_NAMES = /^(?:(?:Ctrl|Cmd|Alt|Shift|Meta|Opt|Option|Mod)\+)+\S+$|^(?:Space|Esc|Enter|Return|Tab|Del|Delete|Backspace|Home|End|PageUp|PageDown|F\d{1,2}|[A-Z0-9`[\]\\,./=-])$/;
const TRAILING = /^(.*?)\s*\(([^()]{1,24})\)\s*$/;
const TIP_SELECTOR = '[data-tip], [title], button[aria-label]';

interface Parts {
  text: string;
  keys: string;
}

const stashed = new WeakMap<Element, string>();
let tip: HTMLElement | null = null;
let body: HTMLElement | null = null;
let chip: HTMLElement | null = null;
let live: HTMLElement | null = null;
let current: Element | null = null;
let pending = 0;
let lastHide = 0;
let installed = false;

function zoomOf(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function looksLikeKeys(s: string): boolean {
  const v = s.trim();
  return KEY_GLYPHS.test(v) || KEY_NAMES.test(v);
}

export function split(raw: string, keysId = ''): Parts {
  const id = keysId && shortcuts.has(keysId) ? shortcuts.label(keysId) : '';
  const m = TRAILING.exec(raw);
  if (m && looksLikeKeys(m[2])) return { text: m[1].trim(), keys: id || m[2].trim() };
  return { text: raw.trim(), keys: id };
}

export function toggleTipText(label: string, state: string, next: string): string {
  return `${label}: ${state}. ${t('Click for {next}').replace('{next}', next)}`;
}

function iconOnly(node: Element): boolean {
  return node instanceof HTMLButtonElement && !(node.textContent ?? '').trim();
}

function rawOf(node: Element): string {
  const own = node.getAttribute('data-tip') ?? node.getAttribute('title') ?? '';
  if (own) return own;
  return iconOnly(node) ? node.getAttribute('aria-label') ?? '' : '';
}

function ensure(): HTMLElement {
  if (tip) return tip;
  const node = el<HTMLElement>('<div class="cv-tip" id="cv-tip" role="tooltip" hidden><span class="cv-tip-text"></span><kbd class="cv-tip-keys" hidden></kbd></div>');
  document.body.append(node);
  tip = node;
  body = node.querySelector<HTMLElement>('.cv-tip-text');
  chip = node.querySelector<HTMLElement>('.cv-tip-keys');
  return node;
}

function announce(text: string): void {
  if (!live) {
    live = el<HTMLElement>('<div class="cv-sr-only" role="status" aria-live="polite"></div>');
    document.body.append(live);
  }
  live.textContent = '';
  window.setTimeout(() => {
    if (live) live.textContent = text;
  }, 30);
}

function restore(node: Element): void {
  const title = stashed.get(node);
  if (title === undefined) return;
  stashed.delete(node);
  if (!node.hasAttribute('title')) node.setAttribute('title', title);
}

export function hideTip(): void {
  window.clearTimeout(pending);
  pending = 0;
  if (tip && !tip.hidden) {
    tip.hidden = true;
    lastHide = performance.now();
  }
  if (current) {
    current.removeAttribute('aria-describedby');
    restore(current);
  }
  current = null;
}

function reveal(node: Element): void {
  if (!node.isConnected || current !== node) return;
  const parts = split(stashed.get(node) || rawOf(node),(node as HTMLElement).dataset.tipKeys ?? '');
  if (!parts.text) return;
  const box = ensure();
  if (body) body.textContent = parts.text;
  if (chip) {
    chip.textContent = parts.keys;
    chip.hidden = !parts.keys;
  }
  box.style.visibility = 'hidden';
  box.hidden = false;
  const r = node.getBoundingClientRect();
  const lower = r.top + r.height / 2 > window.innerHeight / 2;
  placeFloating(box, r, { side: lower ? 'top' : 'bottom', align: 'center', gap: TIP_GAP, minHeight: 24, scale: zoomOf() });
  box.style.visibility = '';
  node.setAttribute('aria-describedby', 'cv-tip');
}

function target(e: Event): Element | null {
  const node = e.target instanceof Element ? e.target : null;
  if (!node || node.closest('.cv-tip')) return null;
  const hit = node.closest(TIP_SELECTOR);
  return hit && rawOf(hit) ? hit : null;
}

function arm(node: Element, instant: boolean): void {
  if (current === node) return;
  hideTip();
  current = node;
  const title = node.getAttribute('title');
  if (title) {
    if (iconOnly(node) && !node.hasAttribute('aria-label')) node.setAttribute('aria-label', split(title).text);
    stashed.set(node, title);
    node.removeAttribute('title');
  }
  const quick = instant || performance.now() - lastHide < GRACE_MS;
  if (quick) reveal(node);
  else pending = window.setTimeout(() => reveal(node), SHOW_MS);
}

export function installTooltips(): void {
  if (installed) return;
  installed = true;
  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType === 'touch') return;
      const node = target(e);
      if (node) arm(node, false);
      else if (current && !(e.target instanceof Element && current.contains(e.target))) hideTip();
    },
    true,
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      if (current && e.target instanceof Node && current.contains(e.target) && !(e.relatedTarget instanceof Node && current.contains(e.relatedTarget))) hideTip();
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    hideTip,
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[aria-pressed]') : null;
      if (!btn) return;
      window.setTimeout(() => {
        const said = split(rawOf(btn) || btn.getAttribute('aria-label') || '').text;
        if (said) announce(said);
      }, 80);
    },
    true,
  );
  document.addEventListener(
    'focusin',
    (e) => {
      const node = target(e);
      if (node && node instanceof HTMLElement && node.matches(':focus-visible')) arm(node, true);
    },
    true,
  );
  document.addEventListener('focusout', hideTip, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTip();
  }, true);
  document.addEventListener('wheel', hideTip, { capture: true, passive: true });
  document.addEventListener('scroll', hideTip, { capture: true, passive: true });
  window.addEventListener('blur', hideTip);
  window.addEventListener('resize', hideTip);
}
