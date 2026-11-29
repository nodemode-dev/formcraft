import { cutsOf, dissolveLength } from '../../../engine/edit/transitions';
import { TICKS_PER_SECOND, type Tick } from '../../../engine/edit/types';
import { el as html, setClass, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import type { Core } from './core';
import { tlIcon } from './icons';
import { patchKeyed } from './keyed';
import type { Row } from './model';

interface CutItem {
  id: string;
  at: Tick;
  len: Tick;
}

const TEMPLATE = (): string =>
  `<div class="fc-etl-xd"><button type="button" class="fc-etl-xd-add" data-xd="add" title="${t('Add a cross dissolve')}" aria-label="${t('Add a cross dissolve')}">${tlIcon('dissolve', 12)}</button><div class="fc-etl-xd-band" data-xd="band" title="${t('Cross dissolve. Drag an end to change its length, right-click for more.')}"><i class="fc-etl-xd-grip is-l" data-xd="grip"></i><span class="fc-etl-xd-label"></span><i class="fc-etl-xd-grip is-r" data-xd="grip"></i></div></div>`;

export const cutHost = (lane: HTMLElement): HTMLElement | null => lane.querySelector(':scope > .fc-etl-cuts');

export function syncCuts(core: Core, rows: readonly Row[], lanes: ReadonlyMap<string, HTMLElement>, x0: number, x1: number): void {
  const ppt = core.geo.ppt;
  for (const row of rows) {
    const lane = lanes.get(row.id);
    const host = lane ? cutHost(lane) : null;
    if (!host) continue;
    const items: CutItem[] = [];
    if (!row.track.locked) {
      for (const c of cutsOf(row.track)) {
        const x = c.at * ppt;
        if (x < x0 || x > x1) continue;
        items.push({ id: c.b.id, at: c.at, len: dissolveLength(row.track, c.b) });
      }
    }
    patchKeyed(host, items, {
      key: (i) => i.id,
      create: () => html<HTMLElement>(TEMPLATE()),
      update: (node, i) => {
        node.dataset.id = i.id;
        node.dataset.at = String(i.at);
        setStyleVar(node, 'left', `${Math.round(i.at * ppt)}px`);
        setStyleVar(node, '--xw', `${Math.max(6, Math.round(i.len * ppt))}px`);
        setClass(node, 'is-on', i.len > 0);
        setText(node.querySelector('.fc-etl-xd-label'), i.len > 0 ? `${(i.len / TICKS_PER_SECOND).toFixed(1)}s` : '');
      },
    });
  }
}
