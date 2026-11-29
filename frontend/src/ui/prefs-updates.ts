import { checkForUpdate, restartApp, updaterGate, type FoundUpdate } from '../io/updater';
import { VERSION } from '../version';
import { jobs } from '../engine/jobs';
import { el, q, setClass, setDisabled, setStyleVar, setText } from './dom';
import { t } from './i18n';
import { icon } from './icons';

type Phase = 'idle' | 'checking' | 'found' | 'current' | 'installing' | 'ready' | 'error';

function field(label: string): { root: HTMLElement; value: HTMLElement } {
  const root = el('<div class="cv-field"><span></span><span class="fc-prefs-value"></span></div>');
  const name = q(root, ':scope > span');
  name.dataset.en = label;
  setText(name, t(label));
  return { root, value: q(root, '.fc-prefs-value') };
}

function button(label: string, glyph: string): { node: HTMLButtonElement; text: HTMLElement } {
  const node = el<HTMLButtonElement>(`<button class="cv-btn cv-btn-ghost" type="button">${icon(glyph, 14)}<span class="fc-lbl"></span></button>`);
  const text = q(node, '.fc-lbl');
  text.dataset.en = label;
  setText(text, t(label));
  return { node, text };
}

export function buildUpdates(): HTMLElement[] {
  const version = field('Installed version');
  setText(version.value, `formcraft v${VERSION}`);
  const status = field('Status');
  status.value.classList.add('fc-upd-state');

  const bar = el('<div class="cv-bar fc-upd-bar"><i></i><b></b></div>');
  const check = button('Check for updates', 'refresh');
  const install = button('Download and install', 'download');
  const restart = button('Restart to finish', 'check');
  const actions = el('<div class="fc-upd-actions"></div>');
  actions.append(check.node, install.node, restart.node);

  const note = el('<p class="cv-note"></p>');
  setText(note, t('Updates also arrive through FormPortal.'));
  note.dataset.en = 'Updates also arrive through FormPortal.';

  let phase: Phase = 'idle';
  let allowed = false;
  let found: FoundUpdate | null = null;
  let failure = '';
  let ratio = 0;
  let known = false;

  const paint = (): void => {
    const text: Record<Phase, string> = {
      idle: 'Not checked yet',
      checking: 'Checking',
      found: found ? `Version ${found.version} is available` : 'An update is available',
      current: 'formcraft is up to date',
      installing: known ? `Downloading ${Math.round(ratio * 100)} percent` : 'Downloading',
      ready: 'Installed. Restart to use the new version',
      error: failure || 'The update failed',
    };
    setText(status.value, t(text[phase]));
    setDisabled(check.node, !allowed || phase === 'checking' || phase === 'installing');
    setDisabled(install.node, !allowed || phase !== 'found');
    setDisabled(restart.node, phase !== 'ready');
    setClass(bar, 'is-on', phase === 'installing' || phase === 'checking');
    setClass(bar, 'is-indeterminate', phase === 'checking' || (phase === 'installing' && !known));
    setStyleVar(bar, '--p', String(phase === 'ready' ? 1 : ratio));
  };

  const fail = (err: unknown): void => {
    failure = err instanceof Error && err.message ? err.message : typeof err === 'string' ? err : 'The update failed';
    phase = 'error';
    paint();
  };

  check.node.addEventListener('click', () => {
    phase = 'checking';
    found = null;
    ratio = 0;
    known = false;
    paint();
    checkForUpdate()
      .then((update) => {
        found = update;
        phase = update ? 'found' : 'current';
        paint();
      })
      .catch(fail);
  });

  install.node.addEventListener('click', () => {
    if (!found) return;
    const busy = jobs.running().length;
    if (busy > 0) {
      const reason = busy === 1 ? 'Wait for the running job to finish, then install' : `Wait for the ${busy} running jobs to finish, then install`;
      setText(note, t(reason));
      note.dataset.en = reason;
      return;
    }
    phase = 'installing';
    ratio = 0;
    known = false;
    paint();
    found
      .install((done, total) => {
        known = total > 0;
        ratio = known ? Math.min(1, done / total) : 0;
        paint();
      })
      .then(() => {
        phase = 'ready';
        paint();
      })
      .catch(fail);
  });

  restart.node.addEventListener('click', () => {
    setDisabled(restart.node, true);
    restartApp().catch(fail);
  });

  paint();
  updaterGate().then((gate) => {
    allowed = gate.ok;
    if (!gate.ok) {
      setText(note, t(gate.reason));
      note.dataset.en = gate.reason;
    }
    paint();
  });

  return [version.root, status.root, bar, actions, note];
}
