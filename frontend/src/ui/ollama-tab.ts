import { request } from '../io/api';
import { loadProviders, saveProviders } from '../io/providers';
import { ensureWindowKey } from '../io/window-key';
import { el, q, setDisabled, setText } from './dom';
import { t } from './i18n';

export const OLLAMA_LABEL = 'Ollama';

interface Ollama { address: string; answers: boolean; model: string; active: boolean }

export function mountOllama(host: HTMLElement, openPrefs: () => void): void {
  const root = el(
    `<div class="fc-assist fc-ollama">` +
      `<p class="cv-note"></p>` +
      `<p class="fc-ollama-said" role="status">&nbsp;</p>` +
      `<div class="fc-termux-act"><button class="cv-btn" type="button" data-act="use"></button>` +
      `<button class="cv-btn cv-btn-ghost" type="button" data-act="address"></button>` +
      `<button class="cv-btn cv-btn-ghost" type="button" data-act="again"></button></div>` +
      `</div>`,
  );
  host.append(root);
  const said = q(root, '.fc-ollama-said');
  const use = q<HTMLButtonElement>(root, '[data-act="use"]');
  setText(q(root, '.cv-note'), t('An Ollama server on another computer, or in Termux on this device, is reached by its address. Its models then answer in the Assistant tab.'));
  setText(use, t('Use Ollama in the Assistant'));
  setText(q(root, '[data-act="address"]'), t('Change the Address'));
  setText(q(root, '[data-act="again"]'), t('Check again'));

  const check = async (): Promise<void> => {
    setText(said, t('Asking the Ollama server.'));
    try {
      await ensureWindowKey();
      const o = await request<Ollama>('GET', '/providers/ollama');
      setText(said, (o.answers ? t('Ollama answers at {address}.') : t('Nothing answers at {address}. Start Ollama there, or change the address.')).replace('{address}', o.address));
      setDisabled(use, !o.answers || o.active);
    } catch (err) {
      setText(said, err instanceof Error ? err.message : String(err));
    }
  };
  use.addEventListener('click', () => {
    void loadProviders()
      .then((view) => saveProviders({ providers: { ...view.providers, active: 'ollama' } }))
      .then(check);
  });
  q(root, '[data-act="address"]').addEventListener('click', openPrefs);
  q(root, '[data-act="again"]').addEventListener('click', () => void check());
  void check();
}
