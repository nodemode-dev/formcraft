import { openExternal } from '../../board/shell/media';
import { Dialog } from '../../dialogs';
import { el, escapeHtml, q, setText } from '../../dom';
import { t } from '../../i18n';
import { licenceLabel, starterCredits } from './api-starter';

let dialog: Dialog | null = null;
let list: HTMLElement | null = null;

function build(): Dialog {
  const d = new Dialog('Starter library credits', 560);
  d.body.append(
    el(`<p class="cv-dialog-note">${escapeHtml(t('The starter library is CC0 1.0: public domain, free for any use. Credit is not required, but here is where each pack came from.'))}</p>`),
    el('<ul class="fc-st-credits" aria-live="polite"></ul>'),
  );
  list = q(d.body, '.fc-st-credits');
  list.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a.fc-st-link');
    if (!a) return;
    e.preventDefault();
    void openExternal(a.href);
  });
  d.button('OK', 'primary', () => d.close());
  return d;
}

async function fill(): Promise<void> {
  if (!list) return;
  const box = list;
  try {
    const { packs } = await starterCredits();
    if (!packs.length) {
      box.innerHTML = '';
      box.append(el(`<li class="cv-note"></li>`));
      setText(box.firstElementChild, t('No starter packs are in this build.'));
      return;
    }
    box.innerHTML = packs
      .map(
        (p) =>
          `<li class="fc-st-credit"><strong>${escapeHtml(p.name)}</strong> <span class="fc-st-muted">${escapeHtml(t(licenceLabel(p.licence)))} · ${escapeHtml(p.author)} · ${p.count}</span>` +
          (/^https?:\/\//.test(p.sourceUrl) ? `<a class="fc-st-link" href="${escapeHtml(p.sourceUrl)}">${escapeHtml(p.sourceUrl)}</a>` : `<span>${escapeHtml(p.sourceUrl)}</span>`) +
          `<span class="fc-st-muted">${escapeHtml(p.version)} · ${escapeHtml(p.retrieved)}</span></li>`,
      )
      .join('');
  } catch (err) {
    box.innerHTML = '';
    box.append(el(`<li class="cv-note"></li>`));
    setText(box.firstElementChild, err instanceof Error ? err.message : t('The starter library could not be read.'));
  }
}

export function showStarterCredits(): void {
  dialog ??= build();
  dialog.open();
  void fill();
}
