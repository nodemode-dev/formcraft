import '../styles/about.css';
import { noticesText } from '../io/api';
import { Dialog } from './dialogs';
import { el, q, setText } from './dom';
import { t } from './i18n';

const FAILED = 'The notices could not be loaded. THIRD-PARTY-NOTICES.txt in the licences folder installed with formcraft holds the same text.';

let dialog: Dialog | null = null;
let box: HTMLElement | null = null;
let loaded = false;
let asking = false;

function build(): Dialog {
  const d = new Dialog('Third-party notices', 640);
  d.body.append(
    el(`<p class="cv-dialog-note"></p>`),
    el('<pre class="fc-notices-text" tabindex="0" aria-live="polite"></pre>'),
  );
  setText(q(d.body, '.cv-dialog-note'), t('The licence texts of the third-party software that ships with formcraft.'));
  box = q(d.body, '.fc-notices-text');
  setText(box, t('Loading the notices...'));
  d.button('OK', 'primary', () => d.close());
  return d;
}

export async function fillNotices(): Promise<void> {
  if (!box || loaded || asking) return;
  const target = box;
  asking = true;
  try {
    const text = await noticesText();
    setText(target, text);
    loaded = true;
  } catch {
    setText(target, t(FAILED));
  } finally {
    asking = false;
  }
}

export function showNotices(): void {
  dialog ??= build();
  dialog.open();
  void fillNotices();
}
