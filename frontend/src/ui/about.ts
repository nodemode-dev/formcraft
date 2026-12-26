import '../styles/about.css';
import { capabilities, getSettings } from '../io/api';
import { APP_NAME, VERSION } from '../version';
import { bridge } from './android';
import { Dialog } from './dialogs';
import { el, q, setClass, setText, setTitle } from './dom';
import { t } from './i18n';

type Field = 'address' | 'engine' | 'window' | 'os' | 'data' | 'downloads';

const ROWS: ReadonlyArray<{ id: Field; label: string; tall?: boolean }> = [
  { id: 'address', label: 'Engine address' },
  { id: 'engine', label: 'Engine version' },
  { id: 'window', label: 'Window version' },
  { id: 'os', label: 'Operating system' },
  { id: 'data', label: 'Data folder', tall: true },
  { id: 'downloads', label: 'Download folder', tall: true },
];

const OS_NAMES: Record<string, string> = { macos: 'macOS', windows: 'Windows', linux: 'Linux', android: 'Android' };

let dialog: Dialog | null = null;
const values = new Map<Field, HTMLElement>();
let seq = 0;

function put(field: Field, value: string | null): void {
  const node = values.get(field);
  if (!node) return;
  setText(node, value ?? t('Not available'));
  setClass(node, 'is-missing', value === null);
  setTitle(node, value ?? '');
}

async function refresh(): Promise<void> {
  const mine = ++seq;
  const [caps, settings] = await Promise.allSettled([capabilities(), getSettings()]);
  if (mine !== seq) return;
  const c = caps.status === 'fulfilled' ? caps.value : null;
  const s = settings.status === 'fulfilled' ? settings.value : null;
  put('engine', c ? `v${c.version}` : null);
  put('os', c ? OS_NAMES[c.platform] ?? c.platform : null);
  put('data', c ? c.dataDir : null);
  put('downloads', s ? s.downloadDir : null);
}

function build(): Dialog {
  const d = new Dialog('About formcraft', 480);
  const line = (english: string, cls: string): HTMLElement => {
    const p = el(`<p class="${cls}"></p>`);
    p.dataset.en = english;
    p.textContent = t(english);
    return p;
  };
  const grid = el('<dl class="fc-about-grid"></dl>');
  for (const row of ROWS) {
    if (row.tall && bridge()) continue;
    const node = el(`<div class="fc-about-row${row.tall ? ' is-tall' : ''}"><dt></dt><dd class="fc-about-val"></dd></div>`);
    const label = q(node, 'dt');
    label.dataset.en = row.label;
    setText(label, t(row.label));
    values.set(row.id, q(node, 'dd'));
    grid.append(node);
  }
  d.body.append(
    el(`<p class="cv-dialog-note fc-about-head"><img class="fc-about-mark" src="${import.meta.env.BASE_URL}brand-64.png" srcset="${import.meta.env.BASE_URL}brand-64.png 1x, ${import.meta.env.BASE_URL}brand-128.png 2x" width="48" height="48" alt="" decoding="async" draggable="false"><span><strong>${APP_NAME}</strong> v${VERSION}<br><span class="fc-about-by">by nodemode.ai</span></span></p>`),
    line('A studio for images, video, audio, 3D models and worlds, with a local library.', 'cv-dialog-note'),
    grid,
    line('Apache-2.0 · Copyright 2026 NodeAgentc, Inc.', 'cv-note'),
  );
  d.button('Third-party notices', 'ghost', () => void import('./notices').then((m) => m.showNotices()));
  d.button('Starter library credits', 'ghost', () => void import('./library/starter/starter-credits').then((m) => m.showStarterCredits()));
  d.button('OK', 'primary', () => d.close());
  put('address', location.origin);
  put('window', `v${VERSION}`);
  return d;
}

export function showAbout(): void {
  dialog ??= build();
  dialog.open();
  void refresh();
}
