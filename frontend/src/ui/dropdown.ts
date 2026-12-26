import { el, escapeHtml, q, setClass, setHidden, setText } from './dom';
import { t } from './i18n';
import { onWindowResize } from './typing';
import '../styles/dropdown.css';

const S = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
const CHEVRON = `<svg class="fc-dd-chevron" ${S}><path d="M6.5 9.5l5.5 5.5 5.5-5.5"/></svg>`;
const TICK = `<svg class="fc-dd-tick" ${S}><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const SEARCH_FROM = 16;
const PAD = 4;

function enhanceSelect(select: HTMLSelectElement): void {
  const btn = el<HTMLButtonElement>(`<button class="fc-dd-btn" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="fc-dd-label"></span>${CHEVRON}</button>`);
  const find = escapeHtml(t('Search'));
  const pop = el(`<div class="fc-dd-pop cv-dd-pop" role="listbox" hidden><input class="fc-dd-search" type="search" placeholder="${find}" aria-label="${find}" spellcheck="false" autocomplete="off" hidden><div class="fc-dd-list"></div></div>`);
  const list = q<HTMLElement>(pop, '.fc-dd-list');
  const search = q<HTMLInputElement>(pop, '.fc-dd-search');
  for (const c of Array.from(select.classList)) btn.classList.add(c);
  const named = select.getAttribute('aria-label') ?? (select.id ? document.querySelector(`label[for="${CSS.escape(select.id)}"]`)?.textContent : null) ?? '';
  if (named) pop.setAttribute('aria-label', named);
  select.classList.add('fc-dd-native');
  select.tabIndex = -1;
  select.after(btn);
  (document.getElementById('overlay-root') ?? document.body).append(pop);
  let picked = 0;
  const items = (): HTMLButtonElement[] => Array.from(list.querySelectorAll<HTMLButtonElement>('.fc-dd-item'));
  const label = (): void => {
    const text = select.selectedOptions[0]?.textContent ?? '';
    setText(q(btn, '.fc-dd-label'), text);
    btn.setAttribute('aria-label', named ? `${named}: ${text}` : text);
    if (btn.disabled !== select.disabled) btn.disabled = select.disabled;
    if (btn.title !== select.title) btn.title = select.title;
    if (btn.hidden !== select.hidden) btn.hidden = select.hidden;
  };
  for (const name of ['value', 'disabled', 'selectedIndex'] as const) {
    const real = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, name);
    if (!real) continue;
    Object.defineProperty(select, name, { configurable: true, get: () => real.get?.call(select) as unknown, set: (v: unknown) => { real.set?.call(select, v); label(); } });
  }
  new MutationObserver(label).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'disabled', 'selected', 'hidden'] });
  select.addEventListener('change', label);
  select.addEventListener('focus', () => btn.focus());
  const mark = (): void => { items().forEach((n, i) => setClass(n, 'is-picked', i === picked)); };
  const close = (back = false): void => {
    if (pop.hidden) return;
    setHidden(pop, true);
    btn.setAttribute('aria-expanded', 'false');
    if (back) btn.focus({ preventScroll: true });
  };
  const fill = (): void => {
    const want = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const node of Array.from(select.children)) {
      const group = node instanceof HTMLOptGroupElement ? node : null;
      const options = (group ? Array.from(group.children) : [node]).filter((o): o is HTMLOptionElement => o instanceof HTMLOptionElement && !o.hidden && (!want || (o.textContent ?? '').toLowerCase().includes(want)));
      if (!options.length) continue;
      if (group && !want) { const head = el('<div class="fc-dd-head"></div>'); setText(head, group.label); list.append(head); }
      for (const o of options) {
        const item = el<HTMLButtonElement>(`<button class="fc-dd-item" type="button" role="option"><span></span>${TICK}</button>`);
        setText(q(item, 'span'), o.textContent ?? '');
        const chosen = o.value === select.value;
        setClass(item, 'is-chosen', chosen);
        item.setAttribute('aria-selected', String(chosen));
        item.disabled = o.disabled;
        item.addEventListener('click', () => {
          const changed = select.value !== o.value;
          if (changed) select.value = o.value;
          close(true);
          if (changed) { select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        item.addEventListener('pointerenter', () => { picked = items().indexOf(item); mark(); });
        list.append(item);
      }
    }
    picked = want ? 0 : Math.max(0, items().findIndex((n) => n.classList.contains('is-chosen')));
    mark();
  };
  const place = (): void => {
    if (pop.hidden) return;
    const r = btn.getBoundingClientRect();
    pop.style.minWidth = `${Math.round(r.width)}px`;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = `${Math.round(Math.max(PAD, Math.min(r.left, window.innerWidth - w - PAD)))}px`;
    pop.style.top = `${Math.round(r.bottom + PAD + h <= window.innerHeight - PAD ? r.bottom + PAD : Math.max(PAD, Math.min(r.top, window.innerHeight) - PAD - h))}px`;
  };
  const open = (): void => {
    search.value = '';
    setHidden(search, select.options.length < SEARCH_FROM);
    fill();
    pop.style.visibility = 'hidden';
    setHidden(pop, false);
    place();
    pop.style.visibility = '';
    btn.setAttribute('aria-expanded', 'true');
    const at = items()[picked];
    (search.hidden ? at ?? btn : search).focus({ preventScroll: true });
    at?.scrollIntoView({ block: 'nearest' });
  };
  btn.addEventListener('click', () => { if (pop.hidden) open(); else close(); });
  btn.addEventListener('keydown', (e) => { if (pop.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(); } });
  search.addEventListener('input', fill);
  pop.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true); return; }
    const all = items();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (search.hidden && (e.key === 'Home' || e.key === 'End'))) {
      e.preventDefault();
      if (!all.length) return;
      picked = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (picked + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length;
      mark();
      if (search.hidden) all[picked].focus({ preventScroll: true });
      all[picked].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); all[picked]?.click(); }
  });
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target as Node) && !btn.contains(e.target as Node)) close(); }, true);
  window.addEventListener('blur', () => close());
  onWindowResize(() => close(), place);
  label();
}

const PLAIN = 'select:not(.fc-dd-native):not([multiple]):not([size]):not([data-native])';

export function enhanceAllSelects(): void {
  const pick = (n: ParentNode): void => { for (const s of n.querySelectorAll<HTMLSelectElement>(PLAIN)) enhanceSelect(s); };
  pick(document);
  new MutationObserver((records) => {
    for (const r of records) for (const node of r.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.matches(PLAIN)) enhanceSelect(node as HTMLSelectElement);
      else pick(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
}
