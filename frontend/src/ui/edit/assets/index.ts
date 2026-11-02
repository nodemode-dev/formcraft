import '../../../styles/edit-panels.css';
import { el, q, setAttr, setClass, setHidden } from '../../dom';
import { t } from '../../i18n';
import type { SlotMount } from '../context';
import { eaIcon } from './icons';
import { buildCaptions } from './tab-captions';
import { buildEffects } from './tab-effects';
import { buildMedia } from './tab-media';
import { buildSettings } from './tab-settings';
import { buildSounds } from './tab-sounds';
import { buildStickers } from './tab-stickers';
import { buildText } from './tab-text';
import type { TabBuild, TabHandle } from './util';

const TABS: ReadonlyArray<{ id: string; label: string; icon: string; build: TabBuild }> = [
  { id: 'media', label: 'Media', icon: 'media', build: buildMedia },
  { id: 'sounds', label: 'Sounds', icon: 'sounds', build: buildSounds },
  { id: 'text', label: 'Text', icon: 'text', build: buildText },
  { id: 'stickers', label: 'Stickers', icon: 'stickers', build: buildStickers },
  { id: 'effects', label: 'Effects', icon: 'effects', build: buildEffects },
  { id: 'captions', label: 'Captions', icon: 'captions', build: buildCaptions },
  { id: 'settings', label: 'Settings', icon: 'settings', build: buildSettings },
];

const KEY = 'formcraft.edit.assets.tab';

const remembered = (): string => {
  try {
    const v = localStorage.getItem(KEY);
    return TABS.some((x) => x.id === v) ? (v as string) : 'media';
  } catch {
    return 'media';
  }
};

export const mountAssets: SlotMount = (slot, ctx): void | (() => void) => {
  if (slot.querySelector('.fc-ea')) return;
  const root = el<HTMLElement>(
    `<div class="fc-ea"><div class="fc-ea-tabs" role="tablist" aria-label="${t('Assets')}">` +
      TABS.map((x) => `<button class="fc-ea-tab" type="button" role="tab" data-tab="${x.id}" aria-selected="false" title="${t(x.label)}">${eaIcon(x.icon, 14)}<span>${t(x.label)}</span></button>`).join('') +
      `</div><div class="fc-ea-pages"></div></div>`,
  );
  slot.appendChild(root);
  const tabs = q(root, '.fc-ea-tabs');
  const pages = q(root, '.fc-ea-pages');
  const handles = new Map<string, TabHandle | void>();
  const nodes = new Map<string, HTMLElement>();

  for (const x of TABS) {
    const page = el<HTMLElement>(`<div class="fc-ea-page" role="tabpanel" data-page="${x.id}" hidden></div>`);
    pages.appendChild(page);
    nodes.set(x.id, page);
    try {
      handles.set(x.id, x.build(page, ctx));
    } catch (err) {
      console.error('[edit assets] tab', x.id, err);
    }
  }

  let active = '';
  const select = (id: string): void => {
    if (id === active) return;
    if (active) handles.get(active)?.hide?.();
    active = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {
      void 0;
    }
    for (const b of Array.from(tabs.children) as HTMLElement[]) {
      const on = b.dataset.tab === id;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-selected', String(on));
    }
    for (const [k, n] of nodes) setHidden(n, k !== id);
    handles.get(id)?.show?.();
  };

  tabs.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-tab]');
    if (b?.dataset.tab) select(b.dataset.tab);
  });
  select(remembered());
  return () => {
    for (const h of handles.values()) h?.dispose?.();
  };
};
