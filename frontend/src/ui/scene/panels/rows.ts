import type { SceneObject } from '../../../engine/scene/types';
import { el, q, setAttr, setClass, setHidden, setHtml, setStyleVar, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';

export interface RowItem {
  obj: Readonly<SceneObject>;
  depth: number;
  kids: number;
  hidden: boolean;
  open: boolean;
}

export interface RowFlags {
  selected: boolean;
  looking: boolean;
  active: boolean;
  skinned: boolean;
}

export interface RowParts {
  twist: HTMLButtonElement;
  kind: HTMLElement;
  text: HTMLElement;
  name: HTMLElement;
  sub: HTMLElement;
  look: HTMLButtonElement;
  bones: HTMLButtonElement;
  lock: HTMLButtonElement;
  shown: HTMLButtonElement;
  more: HTMLButtonElement;
}

export function buildItems(objects: readonly SceneObject[], collapsed: ReadonlySet<string>): RowItem[] {
  const kids = new Map<string | null, SceneObject[]>();
  for (const o of objects) {
    const list = kids.get(o.parent);
    if (list) list.push(o);
    else kids.set(o.parent, [o]);
  }
  const out: RowItem[] = [];
  const walk = (parent: string | null, depth: number, hidden: boolean): void => {
    for (const obj of kids.get(parent) ?? []) {
      const below = kids.get(obj.id) ?? [];
      const open = !collapsed.has(obj.id);
      out.push({ obj, depth, kids: below.length, hidden, open });
      if (below.length) walk(obj.id, depth + 1, hidden || !open);
    }
  };
  walk(null, 0, false);
  return out;
}

export function kindIcon(o: Readonly<SceneObject>): string {
  switch (o.kind) {
    case 'shape':
      return 'spShapes';
    case 'water':
      return 'spWaves';
    case 'light':
      return 'spBulb';
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    case 'model':
      return o.role === 'character' ? 'spFigure' : o.role === 'creature' ? 'spPaw' : o.role === 'set' ? 'scene' : 'cube';
    case 'splat':
      return 'globe';
    case 'group':
      return 'folder';
    case 'camera':
      return 'spCamera';
  }
}

export function subtitleOf(o: Readonly<SceneObject>): string {
  switch (o.kind) {
    case 'shape':
      return 'Shape';
    case 'water':
      return 'Water';
    case 'light':
      return 'Point light';
    case 'image':
      return 'Image';
    case 'video':
      return 'Video';
    case 'model':
      return o.role === 'character' ? 'Character' : o.role === 'creature' ? 'Creature' : o.role === 'set' ? 'Set' : 'Object';
    case 'splat':
      return 'World';
    case 'group':
      return 'Group';
    case 'camera':
      return 'Camera';
  }
}

const action = (act: string, name: string, extra = ''): string =>
  `<button class="fc-sp-act" type="button" tabindex="-1" data-act="${act}" data-en-title="${name}" title="${t(name)}" aria-label="${t(name)}" ${extra}></button>`;

export function createRow(): { node: HTMLElement; parts: RowParts } {
  const node = el<HTMLElement>(
    '<div class="fc-sp-row" role="treeitem" tabindex="-1" aria-selected="false">' +
      `<button class="fc-sp-twist" type="button" tabindex="-1" data-act="twist" aria-label="${t('Expand or collapse')}"></button>` +
      '<span class="fc-sp-kind"></span>' +
      '<span class="fc-sp-text"><span class="fc-sp-name"></span><span class="fc-sp-sub"></span></span>' +
      '<span class="fc-sp-acts">' +
      '<span class="fc-sp-special">' +
      action('look', 'Look through this camera', 'hidden') +
      action('bones', 'Show skeleton', 'hidden') +
      '</span>' +
      action('lock', 'Lock') +
      action('shown', 'Hide') +
      action('more', 'More') +
      '</span></div>',
  );
  const parts: RowParts = {
    twist: q<HTMLButtonElement>(node, '.fc-sp-twist'),
    kind: q(node, '.fc-sp-kind'),
    text: q(node, '.fc-sp-text'),
    name: q(node, '.fc-sp-name'),
    sub: q(node, '.fc-sp-sub'),
    look: q<HTMLButtonElement>(node, '[data-act="look"]'),
    bones: q<HTMLButtonElement>(node, '[data-act="bones"]'),
    lock: q<HTMLButtonElement>(node, '[data-act="lock"]'),
    shown: q<HTMLButtonElement>(node, '[data-act="shown"]'),
    more: q<HTMLButtonElement>(node, '[data-act="more"]'),
  };
  setHtml(parts.more, icon('more', 14), 'more');
  setHtml(parts.look, icon('spLookThrough', 14), 'look');
  setHtml(parts.bones, icon('skeleton', 14), 'bones');
  return { node, parts };
}

function toggle(button: HTMLButtonElement, name: string, on: boolean, iconName: string): void {
  setHtml(button, icon(iconName, 14), iconName);
  setClass(button, 'is-on', on);
  setAttr(button, 'aria-pressed', String(on));
  const label = t(name);
  setTitle(button, label);
  setAttr(button, 'aria-label', label);
}

export function fillRow(node: HTMLElement, parts: RowParts, item: RowItem, flags: RowFlags): void {
  const o = item.obj;
  setHidden(node, item.hidden);
  setStyleVar(node, '--depth', String(item.depth));
  setClass(node, 'is-selected', flags.selected);
  setAttr(node, 'aria-selected', String(flags.selected));
  setAttr(node, 'aria-level', String(item.depth + 1));
  setClass(node, 'is-off', !o.visible);
  setClass(node, 'is-locked', o.locked);
  setClass(node, 'is-group', o.kind === 'group');
  if (o.kind === 'group') setAttr(node, 'aria-expanded', String(item.open));
  else setAttr(node, 'aria-expanded', null);
  setText(parts.name, o.name);
  setText(parts.sub, o.kind === 'camera' && flags.active ? `${t('Camera')} · ${t('active')}` : t(subtitleOf(o)));
  const iconName = kindIcon(o);
  setHtml(parts.kind, icon(iconName, 16), iconName);
  setClass(parts.twist, 'is-void', item.kids === 0);
  setClass(parts.twist, 'is-open', item.open);
  setHtml(parts.twist, icon(item.open ? 'chevronDown' : 'chevronRight', 12), item.open ? 'open' : 'shut');
  setAttr(parts.twist, 'aria-expanded', item.kids ? String(item.open) : null);
  setHidden(parts.look, o.kind !== 'camera');
  setHidden(parts.bones, !(o.kind === 'model' && flags.skinned));
  if (o.kind === 'camera') {
    setClass(parts.look, 'is-on', flags.looking);
    setAttr(parts.look, 'aria-pressed', String(flags.looking));
    const label = t(flags.looking ? 'Leave camera view' : 'Look through this camera');
    setTitle(parts.look, label);
    setAttr(parts.look, 'aria-label', label);
  }
  if (o.kind === 'model') {
    const on = o.skeleton === true;
    setClass(parts.bones, 'is-on', on);
    setAttr(parts.bones, 'aria-pressed', String(on));
    const label = t(on ? 'Hide skeleton' : 'Show skeleton');
    setTitle(parts.bones, label);
    setAttr(parts.bones, 'aria-label', label);
  }
  toggle(parts.lock, o.locked ? 'Unlock' : 'Lock', o.locked, o.locked ? 'lock' : 'unlock');
  toggle(parts.shown, o.visible ? 'Hide' : 'Show', !o.visible, o.visible ? 'eye' : 'eyeOff');
}
