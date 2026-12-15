import { ask, bridge } from './android';
import { el, escapeHtml, patchList, q, setHidden, setText } from './dom';
import { t } from './i18n';

export const TERMUX_LABEL = 'Termux agents';

interface State {
  installed: boolean;
  permitted: boolean;
  answered: boolean;
  agents: { id: string; program: string; label: string }[];
  steps: string[];
  note: string;
}

export function mountTermux(host: HTMLElement): void {
  const root = el(
    `<div class="fc-assist fc-termux">` +
      `<p class="cv-note fc-termux-lead"></p>` +
      `<p class="fc-termux-said" role="status">&nbsp;</p>` +
      `<ol class="fc-termux-steps" hidden></ol>` +
      `<div class="fc-termux-act"><button class="cv-btn" type="button" data-act="allow" hidden></button><button class="cv-btn cv-btn-ghost" type="button" data-act="again"></button></div>` +
      `<ul class="fc-termux-agents"></ul>` +
      `</div>`,
  );
  host.append(root);
  const said = q(root, '.fc-termux-said');
  const steps = q<HTMLOListElement>(root, '.fc-termux-steps');
  const allow = q<HTMLButtonElement>(root, '[data-act="allow"]');
  const again = q<HTMLButtonElement>(root, '[data-act="again"]');
  const list = q<HTMLUListElement>(root, '.fc-termux-agents');
  setText(q(root, '.fc-termux-lead'), t('Claude Code, Codex, OpenCode and Grok Build run on this device inside Termux. Each one Termux has gets a Start button here and opens in a Termux session.'));
  setText(allow, t('Allow running commands in Termux'));
  setText(again, t('Check again'));
  const b = bridge();

  const paint = (st: State | null): void => {
    if (!st) {
      setText(said, t(b ? 'Asking Termux which agents it has.' : 'This window is not inside the FormCraft app for Android.'));
      return;
    }
    const text = !st.installed
      ? t('Termux is not installed. Install it from F-Droid or GitHub, then come back.')
      : st.note || (st.answered && !st.agents.length ? t('Termux answered, and none of Claude Code, Codex, OpenCode or Grok Build is installed in it. Install one inside Termux, then Check again.') : '');
    setText(said, text || ' ');
    setHidden(steps, !st.installed || !st.steps.length);
    patchList(steps, st.steps, {
      key: (line) => line,
      create: (line) => el(`<li>${escapeHtml(t(line))}</li>`),
      update: () => undefined,
    });
    setHidden(allow, !st.installed || st.permitted);
    patchList(list, st.agents, {
      key: (a) => a.id,
      create: (a) => {
        const li = el(`<li><button class="cv-btn" type="button">${escapeHtml(t('Start {label}').replace('{label}', a.label))}</button></li>`);
        q(li, 'button').addEventListener('click', () => {
          if (!b) return;
          void ask((token) => b.termuxStart(token, a.id)).then((ok) => setText(said, t(ok ? '{label} opened in Termux.' : 'Termux did not start {label}.').replace('{label}', a.label)));
        });
        return li;
      },
      update: () => undefined,
    });
  };

  const probe = (): void => {
    paint(null);
    if (!b) return;
    void ask((token) => b.termuxProbe(token)).then((text) => {
      try {
        paint(JSON.parse(text) as State);
      } catch {
        paint({ installed: true, permitted: true, answered: false, agents: [], steps: [], note: t('Termux did not answer.') });
      }
    });
  };
  allow.addEventListener('click', () => {
    if (b) void ask((token) => b.termuxAllow(token)).then(probe);
  });
  again.addEventListener('click', probe);
  probe();
}
