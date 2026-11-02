import { q } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { edIcon } from './icons';

export const SLOT_NAMES = ['assets', 'preview', 'props', 'timeline'] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

export interface EditShell {
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  readonly main: HTMLElement;
  readonly slots: Readonly<Record<SlotName, HTMLElement>>;
  readonly fails: Readonly<Record<SlotName, HTMLElement>>;
}

const L = (en: string): string => `data-en="${en}">${t(en)}`;

function column(name: SlotName, label: string): string {
  return (
    `<section class="fc-ed-col" data-col="${name}" aria-label="${t(label)}" data-en-label="${label}">` +
    `<div class="fc-ed-slot" data-slot="${name}"></div>` +
    `<div class="fc-ed-fail" data-fail="${name}" hidden role="alert"><p class="fc-ed-fail-note" ${L('This panel could not be loaded.')}</p>` +
    `<button type="button" class="cv-btn cv-btn-ghost" data-retry="${name}" ${L('Try again')}</button></div></section>`
  );
}

function sep(id: string, vertical: boolean, label: string): string {
  return `<div class="fc-ed-sep" data-sep="${id}" role="separator" aria-orientation="${vertical ? 'vertical' : 'horizontal'}" tabindex="0" aria-label="${t(label)}" data-en-label="${label}"></div>`;
}

const MENU_ITEMS: readonly [string, string, string][] = [
  ['formcut', 'film', 'Open in formcut'],
  ['formvfx', 'vfx', 'Send to formvfx'],
  ['shortcuts', 'keys', 'Shortcuts'],
  ['exit', 'exit', 'Exit project'],
];

export function skeleton(): string {
  const menu = MENU_ITEMS.map(
    ([id, ic, label]) =>
      `<button type="button" class="fc-ed-menu-item" role="menuitem" data-menu="${id}">${edIcon(ic, 16)}<span ${L(label)}</span></button>`,
  ).join('');
  return (
    '<div class="fc-edshell" data-state="idle">' +
    '<header class="fc-ed-head">' +
    `<input class="fc-ed-name" type="text" maxlength="120" spellcheck="false" autocomplete="off" aria-label="${t('Edit name')}" data-en-label="Edit name">` +
    '<span class="fc-ed-status" role="status" aria-live="polite"></span>' +
    `<button type="button" class="fc-ed-export" data-act="export">${edIcon('export', 16)}<span ${L('Export')}</span></button>` +
    '<div class="fc-ed-menu-wrap">' +
    `<button type="button" class="cv-icon-btn fc-ed-menu-btn" aria-haspopup="menu" aria-expanded="false" title="${t('Project menu')}" data-en-title="Project menu" aria-label="${t('Project menu')}">${edIcon('menu', 16)}</button>` +
    `<div class="fc-ed-menu" role="menu" hidden>${menu}</div></div>` +
    '</header>' +
    '<div class="fc-ed-body">' +
    '<div class="fc-ed-main">' +
    column('assets', 'Assets') +
    sep('a', true, 'Resize the assets panel') +
    column('preview', 'Preview') +
    sep('c', true, 'Resize the properties panel') +
    column('props', 'Properties') +
    '</div>' +
    sep('main', false, 'Resize the timeline') +
    column('timeline', 'Timeline') +
    '</div>' +
    '<div class="fc-ed-lock" hidden role="alertdialog" aria-live="polite" aria-label="' + t('Exporting') + '" data-en-label="Exporting">' +
    `<div class="fc-ed-lock-card">${edIcon('lock', 20)}<p class="fc-ed-lock-title" ${L('Exporting your edit')}</p>` +
    '<div class="fc-ed-bar"><span class="fc-ed-bar-fill"></span></div>' +
    '<p class="fc-ed-lock-note"></p>' +
    `<button type="button" class="cv-btn cv-btn-ghost" data-act="cancel-export" ${L('Cancel')}</button></div></div>` +
    '<div class="fc-ed-cover fc-ed-unreadable" hidden role="alert">' +
    `<div class="fc-ed-card">${icon('warning', 22)}<h2 class="fc-ed-card-title" ${L('This edit cannot be read')}</h2>` +
    '<p class="fc-ed-unreadable-note"></p>' +
    `<button type="button" class="cv-btn cv-btn-primary" data-act="home" ${L('Back to projects')}</button></div></div>` +
    '<div class="fc-ed-cover fc-ed-gate" hidden role="dialog" aria-modal="true">' +
    `<div class="fc-ed-card">${edIcon('desktop', 24)}<h2 class="fc-ed-card-title" ${L('Edit works best in a wider window')}</h2>` +
    `<p ${L('The timeline and panels need at least 1024 pixels across. Make the window wider, or carry on with a tighter layout.')}</p>` +
    `<button type="button" class="cv-btn cv-btn-primary" data-act="gate-continue" ${L('Continue')}</button></div></div>` +
    '<div class="fc-ed-cover fc-ed-onboard" hidden role="dialog" aria-modal="true" aria-labelledby="fc-ed-ob-title">' +
    '<div class="fc-ed-card">' +
    '<div class="fc-ed-dots" aria-hidden="true"><span></span><span></span><span></span></div>' +
    '<h2 class="fc-ed-card-title" id="fc-ed-ob-title"></h2><p class="fc-ed-ob-text"></p>' +
    '<div class="fc-ed-ob-actions">' +
    `<button type="button" class="cv-btn cv-btn-ghost" data-act="ob-skip" ${L('Skip')}</button>` +
    `<button type="button" class="cv-btn cv-btn-ghost" data-act="ob-back" ${L('Back')}</button>` +
    `<button type="button" class="cv-btn cv-btn-primary" data-act="ob-next" ${L('Next')}</button>` +
    '</div></div></div>' +
    '<div class="fc-ed-boot" hidden role="status" aria-live="polite">' +
    `<span class="fc-ed-boot-icon" data-k="wait">${icon('loading', 20)}</span>` +
    `<span class="fc-ed-boot-icon" data-k="fail" hidden>${icon('warning', 20)}</span>` +
    `<p class="fc-ed-boot-note">${t('Loading the Edit studio')}</p>` +
    `<button type="button" class="cv-btn cv-btn-ghost fc-ed-retry" hidden ${L('Try again')}</button>` +
    '</div></div>'
  );
}

export function collect(host: HTMLElement, root: HTMLElement): EditShell {
  const slots = {} as Record<SlotName, HTMLElement>;
  const fails = {} as Record<SlotName, HTMLElement>;
  for (const name of SLOT_NAMES) {
    slots[name] = q(root, `[data-slot="${name}"]`);
    fails[name] = q(root, `[data-fail="${name}"]`);
  }
  return { host, root, head: q(root, '.fc-ed-head'), body: q(root, '.fc-ed-body'), main: q(root, '.fc-ed-main'), slots, fails };
}
