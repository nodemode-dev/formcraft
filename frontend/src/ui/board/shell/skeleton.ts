import { t } from '../../i18n';
import { icon } from '../../icons';

const slot = (name: string): string => `<div class="fc-bd-slot fc-bd-${name}" data-slot="${name}"></div>`;

export const boardSkeleton = (): string =>
  `<div class="fc-bd" data-state="idle">` +
  `<div class="fc-bd-slot fc-bd-top" data-slot="top">` +
  `<button class="fc-bd-pick" type="button" aria-haspopup="true" aria-expanded="false" data-en-title="Boards" title="${t('Boards')}">${icon('board', 16)}<span class="fc-bd-pick-name"></span>${icon('chevronDown', 14)}</button>` +
  `<div class="fc-bd-switch" role="group" aria-label="${t('View')}">` +
  `<button class="fc-bd-sw" type="button" data-view="grid">${icon('viewGrid', 14)}<span data-en="Grid">${t('Grid')}</span></button>` +
  `<button class="fc-bd-sw" type="button" data-view="canvas">${icon('canvas', 14)}<span data-en="Freeform">${t('Freeform')}</span></button></div>` +
  `<span class="fc-bd-spacer"></span><span class="fc-bd-saved" aria-live="polite"></span>` +
  `<button class="fc-bg-btn fc-bd-present" type="button">${icon('bdPresent', 14)}<span data-en="Present">${t('Present')}</span></button></div>` +
  `<div class="fc-bd-slot fc-bd-view" data-slot="view"><div class="fc-bd-gridhost"></div><div class="fc-bd-canvashost" hidden></div></div>` +
  `${slot('bottom')}${slot('modal')}` +
  `<div class="fc-bd-boot" hidden role="status" aria-live="polite"><span class="fc-bd-boot-icon" data-k="wait">${icon('loading', 20)}</span>` +
  `<span class="fc-bd-boot-icon" data-k="fail" hidden>${icon('warning', 20)}</span><p class="fc-bd-boot-note"></p>` +
  `<button type="button" class="fc-bd-retry" data-en="Try again" hidden>${t('Try again')}</button></div></div>`;
