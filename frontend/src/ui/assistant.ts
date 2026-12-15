import '../styles/assistant.css';
import { commands } from '../engine/commands';
import { ApiError } from '../io/api';
import { activeProvider, answerAssistant, askAssistant, watchProviders, type AssistantCommand, type AssistantTurn, type ProvidersView } from '../io/providers';
import { el, escapeHtml, q, setAttr, setDisabled, setHidden, setText } from './dom';
import { t } from './i18n';
import { icon } from './icons';

const OWN = new Set(['quit', 'view-assistant', 'settings', 'report-problem']);
const KEEP = 60;

export const ASSISTANT_LABEL = 'Assistant';

function commandList(): AssistantCommand[] {
  return commands.all()
    .filter((c) => !OWN.has(c.id) && !c.risky)
    .map((c) => ({ id: c.id, label: commands.label(c), group: c.group ?? '', enabled: commands.enabled(c) }));
}

async function runOne(id: string): Promise<string> {
  const cmd = commands.get(id);
  if (!cmd || OWN.has(id) || cmd.risky) return t('There is no command {id}.').replace('{id}', id);
  const label = commands.label(cmd);
  if (!commands.enabled(cmd)) return t('{label} is not possible now.').replace('{label}', label);
  return (await commands.run(id)) ? t('Ran {label}.').replace('{label}', label) : t('{label} did not finish.').replace('{label}', label);
}

export function mountAssistant(host: HTMLElement, openPrefs: () => void): () => void {
  const root = el(
    `<div class="fc-assist">` +
      `<div class="fc-assist-head">${icon('agent', 16)}<span class="fc-assist-using"></span></div>` +
      `<div class="fc-assist-off" hidden><p class="cv-note"></p><button class="cv-btn" type="button"></button></div>` +
      `<ol class="fc-assist-log" aria-live="polite"></ol>` +
      `<form class="fc-assist-ask"><input class="cv-input" type="text" autocomplete="off" spellcheck="true">` +
      `<button class="cv-btn cv-btn-primary" type="submit">${icon('pbSend', 16)}<span></span></button></form>` +
      `<p class="cv-note fc-assist-state" role="status">&nbsp;</p>` +
      `</div>`,
  );
  host.append(root);
  const using = q(root, '.fc-assist-using');
  const off = q(root, '.fc-assist-off');
  const log = q(root, '.fc-assist-log');
  const form = q<HTMLFormElement>(root, '.fc-assist-ask');
  const input = q<HTMLInputElement>(form, 'input');
  const send = q<HTMLButtonElement>(form, 'button');
  const state = q(root, '.fc-assist-state');
  const ask = t('Ask the assistant to do something in formcraft');
  input.placeholder = ask;
  input.setAttribute('aria-label', ask);
  setText(q(send, 'span'), t('Send'));
  setText(q(off, 'p'), t('The Assistant is off. Turn it on in Preferences, Providers, then ask it here in words: it runs formcraft\'s own commands for you.'));
  const openButton = q<HTMLButtonElement>(off, 'button');
  setText(openButton, t('Open Preferences, Providers'));
  openButton.addEventListener('click', openPrefs);
  let ready = false;
  let busy = false;

  const add = (who: 'you' | 'it' | 'step', text: string, bad = false): void => {
    if (!text) return;
    const li = el(`<li class="fc-assist-${who}"><span class="fc-assist-who">${escapeHtml(t(who === 'you' ? 'You' : who === 'it' ? 'Assistant' : 'Command'))}</span><span class="fc-assist-text"></span></li>`);
    if (bad) li.classList.add('is-bad');
    setText(q(li, '.fc-assist-text'), text);
    log.append(li);
    while (log.children.length > KEEP) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  };

  const paintReady = (): void => {
    setDisabled(input, !ready);
    setDisabled(send, !ready || busy);
    setAttr(form, 'aria-busy', busy ? 'true' : null);
    setText(state, busy ? t('Working') : ' ');
  };

  const paint = (view: ProvidersView): void => {
    const p = activeProvider(view);
    const on = view.assistant.enabled;
    setHidden(off, on);
    setText(using, !p ? '' : p.model ? `${p.name} · ${p.model}` : t('{name} has no model chosen yet. Choose one in Preferences, Providers.').replace('{name}', p.name));
    ready = on && !!p?.model;
    paintReady();
  };

  const run = async (question: string): Promise<void> => {
    busy = true;
    paintReady();
    add('you', question);
    try {
      let turn: AssistantTurn = await askAssistant(question, commandList());
      for (;;) {
        add('it', turn.text);
        if (!turn.conversation || !turn.calls.length) break;
        const results: { id: string; text: string }[] = [];
        for (const c of turn.calls) {
          const text = await runOne(c.command);
          add('step', text);
          results.push({ id: c.id, text });
        }
        turn = await answerAssistant(turn.conversation, results);
      }
    } catch (err) {
      add('it', err instanceof ApiError || err instanceof Error ? err.message : String(err), true);
    } finally {
      busy = false;
      paintReady();
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question || busy || !ready) return;
    input.value = '';
    void run(question);
  });
  paintReady();
  return watchProviders(paint);
}
