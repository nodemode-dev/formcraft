import type { SceneObject } from '../../../engine/scene/types';
import { el, patchList, q, setAttr, setHidden, setStyleVar, setText } from '../../dom';
import { icon } from '../../icons';
import { PopupMenu } from '../../menu';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { openPresets } from '../presets';
import { RowDrag, type Shown } from './drag';
import { alignOrder } from './order';
import { InlineRename } from './rename';
import { buildItems, createRow, fillRow, type RowFlags, type RowItem, type RowParts } from './rows';

const WATCHED: ReadonlySet<string> = new Set(['name', 'locked', 'visible', 'role', 'skeleton', 'kind', 'asset']);
const MENU_ITEMS = ['scene.duplicate', 'scene.delete', '-', 'scene.group', 'scene.ungroup', '-', 'scene.rename', '-', 'scene.displayAsInherit', 'scene.displayAsWire', 'scene.displayAsBounds', 'scene.displayAsNoRender'];
const HEIGHT_SHARE = 0.45;
const HEIGHT_FLOOR = 160;
const HEIGHT_GAP = 64;

export interface Outliner {
  readonly root: HTMLElement;
  rename(id: string): boolean;
}

function template(): string {
  return (
    `<section class="fc-sp-panel fc-sp-outliner" aria-label="${t('Scene')}" hidden>` +
    '<header class="fc-sp-head">' +
    `<h2 class="fc-sp-title" data-en="Scene">${t('Scene')}</h2>` +
    '<span class="fc-sp-count" aria-live="polite"></span>' +
    `<button class="fc-sp-add" type="button" data-k="add">${icon('plus', 14)}<span data-en="Add">${t('Add')}</span></button>` +
    `<button class="fc-sp-iconbtn" type="button" data-k="close" data-en-title="Close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 14)}</button>` +
    '</header>' +
    '<div class="fc-sp-find">' +
    `<input class="fc-sp-search" type="search" spellcheck="false" autocomplete="off" placeholder="${t('Search by name or kind')}" data-en-ph="Search by name or kind" aria-label="${t('Search by name or kind')}" data-en-aria="Search by name or kind">` +
    `<button class="fc-sp-iconbtn" type="button" data-k="fold-all" data-en-title="Collapse all" title="${t('Collapse all')}" aria-label="${t('Collapse all')}">${icon('chevronUp', 14)}</button>` +
    `<button class="fc-sp-iconbtn" type="button" data-k="open-all" data-en-title="Expand all" title="${t('Expand all')}" aria-label="${t('Expand all')}">${icon('chevronDown', 14)}</button>` +
    '</div>' +
    `<div class="fc-sp-scroll" role="tree" aria-label="${t('Objects in the scene')}">` +
    '<div class="fc-sp-list"></div>' +
    '<div class="fc-sp-drop" hidden></div>' +
    '</div>' +
    `<div class="fc-sp-empty" hidden><p data-en="Nothing here yet. Choose Add to place your first object.">${t('Nothing here yet. Choose Add to place your first object.')}</p>` +
    `<div class="fc-empty-acts"><button class="cv-btn cv-btn-primary" type="button" data-sp-empty-add data-en="Add an object">${t('Add an object')}</button>` +
    `<button class="fc-demo-link" type="button" data-demo-for="scene" data-en="Open the demo">${t('Open the demo')}</button>` +
    `<button class="fc-demo-link" type="button" data-tour-for="scene" data-en="Take the tour">${t('Take the tour')}</button></div></div>` +
    '</section>'
  );
}

export function mountOutliner(ctx: SceneContext): Outliner {
  const { store, editor, view } = ctx;
  const root = el<HTMLElement>(template());
  ctx.slots.left.append(root);

  const scroller = q(root, '.fc-sp-scroll');
  const list = q(root, '.fc-sp-list');
  const line = q(root, '.fc-sp-drop');
  const empty = q(root, '.fc-sp-empty');
  const add = q<HTMLButtonElement>(root, '[data-k="add"]');
  const search = q<HTMLInputElement>(root, '.fc-sp-search');
  const count = q(root, '.fc-sp-count');

  const collapsed = new Set<string>();
  const parts = new WeakMap<HTMLElement, RowParts>();
  const byId = new Map<string, HTMLElement>();
  const itemById = new Map<string, RowItem>();
  let items: RowItem[] = [];
  let shown: Shown[] = [];
  let queued = false;
  let stale = true;
  let reveal: string | null = null;

  const rename = new InlineRename();

  const flags = (o: Readonly<SceneObject>): RowFlags => ({
    selected: store.selected === o.id || store.selection.includes(o.id),
    looking: editor.cameraView && store.doc.activeCamera === o.id,
    active: store.doc.activeCamera === o.id,
    skinned: !!view.builtFor(o.id)?.skinned,
  });

  const open = (): boolean => !root.hidden;

  const refreshRow = (id: string): void => {
    const node = byId.get(id);
    const item = itemById.get(id);
    const p = node ? parts.get(node) : undefined;
    const obj = store.object(id);
    if (!node || !item || !p || !obj) return;
    item.obj = obj;
    fillRow(node, p, item, flags(obj));
  };

  const scrollTo = (id: string): void => {
    const node = byId.get(id);
    if (!node || node.hidden || !open()) return;
    const top = node.offsetTop;
    const bottom = top + node.offsetHeight;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
  };

  const flush = (): void => {
    queued = false;
    if (rename.running || !open()) {
      stale = true;
      return;
    }
    stale = false;
    for (const id of Array.from(collapsed)) if (!store.has(id)) collapsed.delete(id);
    const needle = search.value.trim().toLowerCase();
    items = buildItems(store.objects, needle ? new Set<string>() : collapsed);
    if (needle) {
      const keep = new Set<string>();
      for (const i of items) {
        if (!i.obj.name.toLowerCase().includes(needle) && !i.obj.kind.toLowerCase().includes(needle)) continue;
        keep.add(i.obj.id);
        for (const a of store.ancestors(i.obj.id)) keep.add(a.id);
      }
      for (const i of items) i.hidden = !keep.has(i.obj.id);
    }
    const total = store.objects.length;
    const visible = items.reduce((n, i) => n + (i.hidden ? 0 : 1), 0);
    setText(count, needle ? t('{shown} of {total}').replace('{shown}', String(visible)).replace('{total}', String(total)) : String(total));
    setAttr(count, 'title', t('{n} objects in the scene').replace('{n}', String(total)));
    alignOrder(list, items.map((i) => i.obj.id));
    patchList(list, items, {
      key: (i) => i.obj.id,
      create: (i) => {
        const made = createRow();
        parts.set(made.node, made.parts);
        byId.set(i.obj.id, made.node);
        fillRow(made.node, made.parts, i, flags(i.obj));
        return made.node;
      },
      update: (node, i) => {
        const p = parts.get(node);
        if (p) fillRow(node, p, i, flags(i.obj));
      },
    });
    itemById.clear();
    for (const i of items) itemById.set(i.obj.id, i);
    for (const id of Array.from(byId.keys())) if (!itemById.has(id)) byId.delete(id);
    shown = [];
    for (const i of items) {
      const node = byId.get(i.obj.id);
      if (!i.hidden && node) shown.push({ id: i.obj.id, depth: i.depth, group: i.obj.kind === 'group', open: i.open, kids: i.kids, node });
    }
    setHidden(empty, items.some((i) => i.obj.kind !== 'camera'));
    if (reveal) {
      scrollTo(reveal);
      reveal = null;
    }
  };

  const schedule = (): void => {
    stale = true;
    if (queued) return;
    queued = true;
    requestAnimationFrame(flush);
  };

  const expandAround = (id: string): boolean => {
    let changed = false;
    for (const a of store.ancestors(id)) changed = collapsed.delete(a.id) || changed;
    return changed;
  };

  const lookThrough = (id: string): void => {
    if (editor.busy) return;
    if (editor.cameraView && store.doc.activeCamera === id) {
      view.exitCameraView();
      return;
    }
    store.setActiveCamera(id);
    store.select(id);
    view.enterCameraView();
  };

  const activate = (id: string): void => {
    const obj = store.object(id);
    if (!obj || editor.busy) return;
    if (obj.kind === 'camera') {
      lookThrough(id);
      return;
    }
    if (editor.cameraView && editor.mode === 'build') view.exitCameraView();
    view.focus(id);
  };

  const beginRename = (id: string): boolean => {
    const node = byId.get(id);
    const p = node ? parts.get(node) : undefined;
    const obj = store.object(id);
    if (!node || !p || !obj || !open() || node.hidden || editor.busy) return false;
    if (stale) flush();
    scrollTo(id);
    rename.begin(node, p.text, obj.name, (text) => {
      if (text) store.rename(id, text);
      if (stale) flush();
      node.focus({ preventScroll: true });
    });
    return true;
  };

  let menu: PopupMenu | null = null;
  const openMenu = (x: number, y: number, back: HTMLElement | null): void => {
    if (!menu) {
      const made = new PopupMenu(null, true);
      made.setItems(MENU_ITEMS);
      made.panel.addEventListener('keydown', (e) => {
        const entries = made.items();
        const at = entries.indexOf(document.activeElement as HTMLButtonElement);
        const go = (i: number): void => entries[(i + entries.length) % entries.length]?.focus();
        if (e.key === 'ArrowDown') go(at + 1);
        else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
        else if (e.key === 'Escape') made.close();
        else return;
        e.preventDefault();
        e.stopPropagation();
      });
      menu = made;
    }
    const m = menu;
    m.onClose = () => back?.focus({ preventScroll: true });
    m.setItems(MENU_ITEMS);
    m.openAt(x, y);
    m.panel.focus();
  };

  const act = (name: string, id: string, button: HTMLElement): void => {
    const obj = store.object(id);
    if (!obj) return;
    if (name === 'twist') {
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      schedule();
      return;
    }
    if (editor.busy) return;
    if (name === 'look') lookThrough(id);
    else if (name === 'bones') store.setSkeleton(id, !obj.skeleton);
    else if (name === 'lock') store.setLocked(id, !obj.locked);
    else if (name === 'shown') store.setVisible(id, !obj.visible);
    else if (name === 'more') {
      store.select(id);
      const r = button.getBoundingClientRect();
      openMenu(r.left, r.bottom + 4, button.closest<HTMLElement>('.fc-sp-row'));
    }
  };

  list.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('.fc-sp-row');
    const id = row?.dataset.key;
    if (!row || !id || target.closest('.fc-sp-rename')) return;
    const button = target.closest<HTMLElement>('button[data-act]');
    if (button) act(button.dataset.act ?? '', id, button);
    else if (e.shiftKey || e.metaKey || e.ctrlKey) store.toggleSelected(id);
    else store.select(id);
  });

  list.addEventListener('dblclick', (e) => {
    const target = e.target as HTMLElement;
    const id = target.closest<HTMLElement>('.fc-sp-row')?.dataset.key;
    if (!id || target.closest('button, input')) return;
    if (target.closest('.fc-sp-name')) beginRename(id);
    else activate(id);
  });

  list.addEventListener('contextmenu', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.fc-sp-row');
    const id = row?.dataset.key;
    if (!row || !id) return;
    e.preventDefault();
    store.select(id);
    openMenu(e.clientX, e.clientY, row);
  });

  list.addEventListener('keydown', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.fc-sp-row');
    if (!row || e.target !== row) return;
    if (e.key === 'Enter' && row.dataset.key) {
      e.preventDefault();
      store.select(row.dataset.key);
    }
  });

  const drag = new RowDrag({
    scroller,
    list,
    line,
    store,
    shown: () => shown,
    enabled: () => !editor.busy && editor.mode === 'build' && !rename.running,
  });

  q(root, '[data-k="close"]').addEventListener('click', () => editor.setOutlinerOpen(false));
  add.addEventListener('click', () => openPresets(ctx));
  q(root, '[data-sp-empty-add]').addEventListener('click', () => openPresets(ctx));
  search.addEventListener('input', () => {
    schedule();
    if (store.selected) reveal = store.selected;
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !search.value) return;
    e.stopPropagation();
    search.value = '';
    schedule();
  });
  q(root, '[data-k="fold-all"]').addEventListener('click', () => {
    for (const o of store.objects) if (store.objects.some((c) => c.parent === o.id)) collapsed.add(o.id);
    schedule();
  });
  q(root, '[data-k="open-all"]').addEventListener('click', () => {
    collapsed.clear();
    if (store.selected) reveal = store.selected;
    schedule();
  });

  const visibility = (): void => {
    const next = editor.outlinerOpen && editor.mode === 'build';
    setHidden(root, !next);
    if (!next) {
      drag.cancel();
      menu?.close();
    }
    setAttr(root, 'aria-busy', editor.busy ? 'true' : null);
    root.toggleAttribute('inert', editor.busy);
    if (next && stale) flush();
  };

  let before = store.selected;
  let beforeAll: readonly string[] = store.selection;
  store.on('selection', (id) => {
    const prev = before;
    before = id;
    const all = store.selection;
    for (const x of new Set([...beforeAll, ...all])) if (x !== id && x !== prev && store.has(x)) refreshRow(x);
    beforeAll = all;
    if (prev) refreshRow(prev);
    if (id) {
      if (expandAround(id)) {
        reveal = id;
        schedule();
      } else {
        refreshRow(id);
        scrollTo(id);
      }
    }
  });
  store.on('added', schedule);
  store.on('removed', schedule);
  store.on('order', schedule);
  store.on('reset', () => {
    collapsed.clear();
    schedule();
  });
  store.on('changed', (id, keys) => {
    if (keys.includes('parent')) schedule();
    else if (keys.some((k) => WATCHED.has(k))) refreshRow(id);
  });
  const cameras = (): void => {
    for (const c of store.cameras) refreshRow(c.id);
  };
  store.on('env', (keys) => {
    if (keys.includes('activeCamera')) cameras();
  });
  editor.on('cameraView', cameras);
  for (const ev of ['mode', 'panels', 'busy'] as const) editor.on(ev, visibility);
  view.events.on('built', (id, built) => {
    if (built.skinned && !editor.isRigged(id)) editor.setRigged(id, true);
    refreshRow(id);
  });

  const sizeToHost = (): void => {
    const h = ctx.host.clientHeight;
    if (h <= 0) return;
    setStyleVar(root, '--sp-outliner-h', `${Math.round(Math.max(HEIGHT_FLOOR, Math.min(h * HEIGHT_SHARE, h - HEIGHT_GAP)))}px`);
  };
  new ResizeObserver(sizeToHost).observe(ctx.host);
  sizeToHost();

  visibility();

  return {
    root,
    rename: beginRename,
  };
}
