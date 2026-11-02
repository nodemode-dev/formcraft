import '../../../styles/edit-panels.css';
import type { EditElement, ElementKind } from '../../../engine/edit/types';
import { el, q, setAttr, setClass, setHidden } from '../../dom';
import { t } from '../../i18n';
import type { EditContext, SlotMount } from '../context';
import type { Env } from './fields';
import { insideClip } from './link';
import { audioPane, blendingPane, graphicPane, speedPane, textPane, transformPane, type Pane } from './panes';
import { effectsPane, masksPane } from './panes-fx';

type TabId = 'text' | 'transform' | 'audio' | 'speed' | 'blending' | 'masks' | 'effects' | 'graphic';

const LABELS: Record<TabId, string> = {
  text: 'Text',
  transform: 'Transform',
  audio: 'Audio',
  speed: 'Speed',
  blending: 'Blending',
  masks: 'Masks',
  effects: 'Effects',
  graphic: 'Graphic',
};

const TABS: Record<ElementKind, TabId[]> = {
  text: ['text', 'transform', 'blending'],
  video: ['transform', 'audio', 'speed', 'blending', 'masks', 'effects'],
  image: ['transform', 'blending', 'masks', 'effects'],
  sticker: ['transform', 'blending', 'effects'],
  graphic: ['graphic', 'transform', 'blending', 'masks', 'effects'],
  audio: ['audio', 'speed'],
  effect: ['effects'],
};

const KEY = 'formcraft.edit.props.tab.';

const remembered = (kind: ElementKind): TabId | null => {
  try {
    const v = localStorage.getItem(KEY + kind);
    return v && (TABS[kind] as string[]).includes(v) ? (v as TabId) : null;
  } catch {
    return null;
  }
};

const remember = (kind: ElementKind, tab: TabId): void => {
  try {
    localStorage.setItem(KEY + kind, tab);
  } catch {
    return;
  }
};

interface KindView {
  root: HTMLElement;
  buttons: Map<TabId, HTMLButtonElement>;
  panes: Map<TabId, Pane>;
  active: TabId;
}

export const mountProperties: SlotMount = (slot: HTMLElement, ctx: EditContext): void | (() => void) => {
  if (slot.querySelector('.fc-ep')) return;
  const root = el<HTMLElement>(
    `<div class="fc-ep"><div class="fc-ep-views"></div>` +
      `<p class="fc-ep-hint" data-en="Select a clip to see its properties.">${t('Select a clip to see its properties.')}</p></div>`,
  );
  slot.appendChild(root);
  const views = q(root, '.fc-ep-views');
  const hint = q(root, '.fc-ep-hint');
  const store = ctx.store;

  let selected: string | null = null;
  const env: Env = {
    store,
    playhead: () => ctx.transport.playhead,
    id: () => selected,
    cur: () => (selected ? (store.elementById(selected)?.el ?? null) : null),
  };

  const made = new Map<ElementKind, KindView>();
  let shownKind: ElementKind | null = null;
  let lastEl: EditElement | null = null;
  let lastLocal = Number.NaN;
  let lastInside: boolean | null = null;

  const build = (kind: ElementKind): KindView => {
    const view = el<HTMLElement>(`<div class="fc-ep-view" data-kind="${kind}" hidden><div class="fc-ep-tabs" role="tablist"></div><div class="fc-ep-panes"></div></div>`);
    const tabs = q(view, '.fc-ep-tabs');
    const holder = q(view, '.fc-ep-panes');
    const buttons = new Map<TabId, HTMLButtonElement>();
    const panes = new Map<TabId, Pane>();
    for (const id of TABS[kind]) {
      const b = el<HTMLButtonElement>(`<button class="fc-ep-tab" type="button" role="tab" data-tab="${id}" aria-selected="false">${t(LABELS[id])}</button>`);
      tabs.appendChild(b);
      buttons.set(id, b);
      const pane = makePane(id, kind);
      pane.el.hidden = true;
      holder.appendChild(pane.el);
      panes.set(id, pane);
    }
    const first = TABS[kind][0];
    const state: KindView = { root: view, buttons, panes, active: remembered(kind) ?? first };
    tabs.addEventListener('click', (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>('[data-tab]');
      if (!b?.dataset.tab) return;
      state.active = b.dataset.tab as TabId;
      remember(kind, state.active);
      paintTabs(kind, state);
      const e = env.cur();
      if (e) state.panes.get(state.active)?.sync(e);
    });
    views.appendChild(view);
    return state;
  };

  const makePane = (id: TabId, kind: ElementKind): Pane => {
    switch (id) {
      case 'text':
        return textPane(env);
      case 'graphic':
        return graphicPane(env);
      case 'transform':
        return transformPane(env, kind);
      case 'audio':
        return audioPane(env, kind);
      case 'speed':
        return speedPane(env);
      case 'blending':
        return blendingPane(env, kind);
      case 'masks':
        return masksPane(env);
      default:
        return effectsPane(env);
    }
  };

  const paintTabs = (kind: ElementKind, view: KindView, e?: EditElement): void => {
    const silent = e?.kind === 'video' && !e.hasAudio && !e.audioExtracted;
    if (silent && view.active === 'audio') view.active = TABS[kind].find((x) => x !== 'audio') ?? view.active;
    for (const [id, b] of view.buttons) {
      const on = id === view.active;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-selected', String(on));
      setHidden(b, id === 'audio' && kind === 'video' && silent);
      const pane = view.panes.get(id);
      if (pane) setHidden(pane.el, !on);
    }
  };

  const refresh = (force: boolean): void => {
    const e = env.cur();
    if (!e) {
      selected = null;
      if (shownKind) {
        const old = made.get(shownKind);
        if (old) setHidden(old.root, true);
        shownKind = null;
      }
      lastEl = null;
      const many = store.selection.clips.length > 1;
      hint.textContent = many ? t('Select one clip to edit its properties.') : t('Select a clip to see its properties.');
      setHidden(hint, false);
      return;
    }
    setHidden(hint, true);
    const playhead = env.playhead();
    const local = Math.min(e.duration, Math.max(0, playhead - e.start));
    const inside = insideClip(e, playhead);
    const animated = Object.keys(e.anim).length > 0;
    if (!force && e === lastEl && local === lastLocal && inside === lastInside) return;
    if (!force && e === lastEl && !animated && inside === lastInside) return;
    lastEl = e;
    lastLocal = local;
    lastInside = inside;
    let view = made.get(e.kind);
    if (!view) {
      view = build(e.kind);
      made.set(e.kind, view);
    }
    if (shownKind !== e.kind) {
      if (shownKind) {
        const old = made.get(shownKind);
        if (old) setHidden(old.root, true);
      }
      setHidden(view.root, false);
      shownKind = e.kind;
    }
    paintTabs(e.kind, view, e);
    view.panes.get(view.active)?.sync(e);
  };

  const pick = (): void => {
    const ids = store.selection.clips;
    const next = ids.length === 1 ? ids[0] : null;
    if (next !== selected) {
      selected = next;
      lastEl = null;
    }
    refresh(true);
  };

  let raf = 0;
  const soon = (): void => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      refresh(false);
    });
  };

  const offs = [store.on('selection', pick), store.on('change', soon), store.on('history', soon), ctx.transport.onTick(soon)];
  pick();
  return () => {
    for (const off of offs) off();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
};
