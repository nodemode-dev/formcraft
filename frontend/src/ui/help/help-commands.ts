import { commands, type Command } from '../../engine/commands';
import { studios } from '../../engine/studios';
import { capabilities } from '../../io/api';
import { bridge } from '../android';
import { Dialog } from '../dialogs';
import { el, escapeHtml } from '../dom';
import { t } from '../i18n';
import { inDesktop, invokeHost } from '../prefs';
import { listDemos, openDemo, type Demo } from '../projects/demos';
import { revealFile } from '../projects/disk';
import { toast } from '../toasts';
import { hasTour, mountTours, startTour, tourIdFor } from './tour';
import { WHATS_NEW, WHATS_NEW_VERSION } from './whats-new-data';

const ISSUES_URL = 'https://github.com/nodemode-dev/formcraft/issues';
const LOG_FILE = 'formcraft-engine.log';
const DEMO_MAX = 12;
const DEMO_IDS: readonly string[] = Array.from({ length: DEMO_MAX }, (_, i) => `open-demo-${i}`);

let demos: Demo[] = [];
let whatsNew: Dialog | null = null;

function showWhatsNew(): void {
  if (!whatsNew) {
    whatsNew = new Dialog(t("What's new in {version}").replace('{version}', WHATS_NEW_VERSION), 480);
    whatsNew.body.appendChild(el(`<ul class="fc-whats-new">${WHATS_NEW.map((line) => `<li>${escapeHtml(t(line))}</li>`).join('')}</ul>`));
    const d = whatsNew;
    d.button('Close', 'primary', () => d.close());
  }
  whatsNew.open();
}

function openPage(url: string): void {
  if (inDesktop()) {
    void invokeHost<void>('open_url', { url }).catch(() => toast(t('The page could not be opened.'), 'error', { key: 'help-open-url' }));
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

async function showLogs(): Promise<void> {
  try {
    const caps = await capabilities();
    const sep = caps.dataDir.includes('\\') && !caps.dataDir.includes('/') ? '\\' : '/';
    await revealFile(`${caps.dataDir.replace(/[\\/]+$/, '')}${sep}logs${sep}${LOG_FILE}`);
  } catch {
    toast(t('The logs folder could not be found.'), 'error', { key: 'help-logs' });
  }
}

export const demoIds = (): string[] => DEMO_IDS.filter((_, i) => i < demos.length);

export function registerHelpCommands(): void {
  mountTours();
  const list: Command[] = [
    { id: 'tour-studio', label: 'Tour This Studio', group: 'Help', description: 'Show the open studio one control at a time. Press Esc to leave.', enabled: () => hasTour(tourIdFor(studios.active)), run: () => void startTour() },
    { id: 'whats-new', label: () => t("What's New in {version}...").replace('{version}', WHATS_NEW_VERSION), group: 'Help', run: showWhatsNew },
    { id: 'report-problem', label: 'Report a Problem...', group: 'Help', description: 'Opens the formcraft issues page in your browser.', run: () => openPage(ISSUES_URL) },
    ...(bridge() ? [] : [{ id: 'show-logs', label: 'Show Logs Folder', group: 'Help', description: 'Shows the engine log in the file manager.', run: () => void showLogs() }]),
    ...DEMO_IDS.map((id, i): Command => ({
      id,
      label: () => demos[i]?.title ?? t('No demo is installed.'),
      group: 'Help',
      enabled: () => i < demos.length,
      run: () => {
        const d = demos[i];
        if (d) void openDemo(d.id);
      },
    })),
  ];
  const fresh = list.filter((c) => !commands.get(c.id));
  if (!fresh.length) return;
  commands.register(fresh);
  void listDemos().then((found) => {
    demos = found.slice(0, DEMO_MAX);
    commands.refresh();
  });
}
