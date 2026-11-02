import { el } from '../../dom';
import { t } from '../../i18n';
import { eaIcon } from './icons';
import type { TabBuild } from './util';

export const buildCaptions: TabBuild = (page) => {
  page.appendChild(
    el(
      `<div class="fc-ea-soon">${eaIcon('captions', 28)}<h3 data-en="Coming later">${t('Coming later')}</h3>` +
        `<p data-en="Captions will arrive in a later release.">${t('Captions will arrive in a later release.')}</p></div>`,
    ),
  );
};
