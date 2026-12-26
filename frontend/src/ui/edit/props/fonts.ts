import { el, q, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { onWindowResize } from '../../typing';
import { epIcon } from './icons';

const ROW = 40;
const BUNDLED = ['Inter', 'JetBrains Mono'];
const FIXED = [
  'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Georgia', 'Times New Roman', 'Palatino', 'Garamond', 'Courier New',
  'Impact', 'Comic Sans MS', 'system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy',
];

type State = 'idle' | 'loading' | 'ready' | 'failed';

interface LocalFont {
  family: string;
}

let families: string[] = [...BUNDLED, ...FIXED];
let state: State = 'idle';
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  if (loading) return loading;
  const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
  if (!query) {
    state = 'ready';
    return Promise.resolve();
  }
  state = 'loading';
  loading = query
    .call(window)
    .then((list) => {
      const seen = new Set<string>(BUNDLED);
      const system = list.map((f) => f.family).filter((f) => f && !seen.has(f) && (seen.add(f), true));
      system.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      families = [...BUNDLED, ...(system.length ? system : FIXED)];
      state = 'ready';
    })
    .catch(() => {
      state = 'failed';
      families = [...BUNDLED, ...FIXED];
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

interface Picker {
  open(anchor: HTMLElement, current: string, pick: (family: string) => void): void;
  close(): void;
}

let picker: Picker | null = null;

function build(): Picker {
  const root = el<HTMLElement>(
    `<div class="fc-ep-fonts" role="dialog" aria-label="${t('Fonts')}" hidden>` +
      `<label class="fc-ep-fonts-find">${epIcon('search', 14)}<input type="search" placeholder="${t('Search fonts')}" aria-label="${t('Search fonts')}" spellcheck="false" autocomplete="off"></label>` +
      `<div class="fc-ep-fonts-status" hidden><span></span><button type="button" class="fc-ep-btn">${t('Try again')}</button></div>` +
      `<div class="fc-ep-fonts-list" tabindex="0" role="listbox"><div class="fc-ep-fonts-space"></div></div>` +
      `<p class="fc-ep-fonts-empty" hidden>${t('No fonts found.')}</p></div>`,
  );
  const input = q<HTMLInputElement>(root, 'input');
  const status = q(root, '.fc-ep-fonts-status');
  const statusText = q(status, 'span');
  const retry = q<HTMLButtonElement>(status, 'button');
  const list = q(root, '.fc-ep-fonts-list');
  const space = q(root, '.fc-ep-fonts-space');
  const empty = q(root, '.fc-ep-fonts-empty');
  const pool: HTMLButtonElement[] = [];
  let shown: string[] = [];
  let current = '';
  let pick: ((f: string) => void) | null = null;
  let anchor: HTMLElement | null = null;
  let raf = 0;

  const poolSize = (): number => Math.ceil((list.clientHeight || 280) / ROW) + 4;
  const ensurePool = (): void => {
    const need = poolSize();
    while (pool.length < need) {
      const b = el<HTMLButtonElement>('<button type="button" class="fc-ep-font" role="option"></button>');
      b.style.position = 'absolute';
      b.style.top = '0';
      b.style.left = '0';
      b.style.right = '0';
      b.style.height = `${ROW}px`;
      pool.push(b);
      list.appendChild(b);
    }
  };

  const paint = (): void => {
    raf = 0;
    ensurePool();
    const first = Math.max(0, Math.floor(list.scrollTop / ROW) - 1);
    pool.forEach((b, i) => {
      const idx = first + i;
      const family = shown[idx];
      if (family === undefined) {
        setHidden(b, true);
        return;
      }
      setHidden(b, false);
      b.style.transform = `translateY(${idx * ROW}px)`;
      if (b.dataset.family !== family) {
        b.dataset.family = family;
        b.textContent = family;
        b.style.fontFamily = `"${family}", ${/^(sans-serif|serif|monospace|cursive|fantasy|system-ui)$/.test(family) ? family : 'sans-serif'}`;
      }
      b.classList.toggle('is-on', family === current);
      b.setAttribute('aria-selected', String(family === current));
    });
  };
  const schedule = (): void => {
    if (!raf) raf = requestAnimationFrame(paint);
  };

  const refresh = (): void => {
    const term = input.value.trim().toLowerCase();
    shown = term ? families.filter((f) => f.toLowerCase().includes(term)) : families;
    space.style.height = `${shown.length * ROW}px`;
    setHidden(empty, shown.length > 0 || state === 'loading');
    setHidden(status, state !== 'failed' && state !== 'loading');
    setText(statusText, state === 'failed' ? t('System fonts could not be read.') : t('Reading fonts'));
    setHidden(retry, state !== 'failed');
    schedule();
  };

  const start = (): void => {
    if (state === 'idle' || state === 'failed') {
      loading = null;
      state = 'idle';
    }
    void load().then(() => {
      if (!root.hidden) refresh();
    });
  };

  list.addEventListener('scroll', schedule);
  input.addEventListener('input', () => {
    list.scrollTop = 0;
    refresh();
  });
  retry.addEventListener('click', () => {
    loading = null;
    state = 'idle';
    refresh();
    start();
  });
  list.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.fc-ep-font');
    if (!b?.dataset.family) return;
    const fn = pick;
    close();
    fn?.(b.dataset.family);
  });

  const onDown = (e: PointerEvent): void => {
    const target = e.target as Node;
    if (root.contains(target) || anchor?.contains(target)) return;
    close();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      anchor?.focus();
    }
  };

  function close(): void {
    if (root.hidden) return;
    setHidden(root, true);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    pick = null;
    anchor = null;
  }

  function place(a: HTMLElement): void {
    const r = a.getBoundingClientRect();
    const w = 260;
    root.style.width = `${w}px`;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    const h = Math.min(360, window.innerHeight - 16);
    const top = r.bottom + h + 8 > window.innerHeight ? Math.max(8, Math.min(r.top, window.innerHeight - 4) - h - 4) : r.bottom + 4;
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
    root.style.height = `${h}px`;
  }

  onWindowResize(() => undefined, () => {
    if (!root.hidden && anchor) place(anchor);
  });

  function open(a: HTMLElement, cur: string, fn: (family: string) => void): void {
    if (!root.hidden && anchor === a) {
      close();
      return;
    }
    close();
    anchor = a;
    pick = fn;
    current = cur;
    input.value = '';
    setHidden(root, false);
    place(a);
    list.scrollTop = Math.max(0, families.indexOf(cur) * ROW - ROW * 2);
    refresh();
    start();
    input.focus();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  }

  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  return { open, close };
}

export function openFontPicker(anchor: HTMLElement, current: string, pick: (family: string) => void): void {
  if (!picker) picker = build();
  picker.open(anchor, current, pick);
}

export function closeFontPicker(): void {
  picker?.close();
}
