import { allElements, currentScene } from '../../../engine/edit/tracks';
import { cutNear } from '../../../engine/edit/transitions';
import { TICKS_PER_SECOND } from '../../../engine/edit/types';
import { el as html, setAttr, setClass, setDisabled, setTitle } from '../../dom';
import { t } from '../../i18n';
import { keysValidity, splitTargets, type Actions } from './actions';
import type { Core } from './core';
import { openAddMenu } from './add';
import { tlIcon } from './icons';
import { ZOOM_STEP, sliderToZoom, zoomBounds, zoomToSlider } from './model';

interface Btn {
  act: string;
  icon: string;
  label: string;
  toggle?: boolean;
}

const GROUPS: Btn[][] = [
  [{ act: 'addMedia', icon: 'plus', label: 'Add media' }],
  [
    { act: 'split', icon: 'split', label: 'Split at the playhead' },
    { act: 'splitLeft', icon: 'splitLeft', label: 'Split and remove the left part' },
    { act: 'splitRight', icon: 'splitRight', label: 'Split and remove the right part' },
    { act: 'remove', icon: 'trash', label: 'Delete' },
    { act: 'duplicate', icon: 'duplicate', label: 'Duplicate' },
    { act: 'dissolve', icon: 'dissolve', label: 'Cross dissolve at the nearest cut' },
    { act: 'freeze', icon: 'freeze', label: 'Freeze the frame at the playhead' },
  ],
  [
    { act: 'ripple', icon: 'ripple', label: 'Ripple edit', toggle: true },
    { act: 'snapping', icon: 'magnet', label: 'Snapping', toggle: true },
    { act: 'bookmark', icon: 'bookmark', label: 'Bookmark at the playhead' },
    { act: 'loop', icon: 'loop', label: 'Loop playback', toggle: true },
  ],
];

export interface Toolbar {
  paint(): void;
  graphButton: HTMLElement;
}

export function createToolbar(core: Core, host: HTMLElement, actions: Actions): Toolbar {
  const buttons = new Map<string, HTMLButtonElement>();
  const button = (b: Btn): HTMLButtonElement => {
    const n = html<HTMLButtonElement>(`<button type="button" class="fc-etl-tb" data-act="${b.act}" aria-label="${t(b.label)}">${tlIcon(b.icon, 16)}</button>`);
    n.title = t(b.label);
    buttons.set(b.act, n);
    return n;
  };
  GROUPS.forEach((group, i) => {
    if (i) host.appendChild(html('<span class="fc-etl-tb-sep"></span>'));
    for (const b of group) host.appendChild(button(b));
  });
  host.appendChild(html('<span class="fc-etl-tb-fill"><span class="fc-etl-hint" aria-live="off"></span></span>'));
  const graph = button({ act: 'graph', icon: 'graph', label: 'Curve editor' });
  host.appendChild(graph);
  host.appendChild(html('<span class="fc-etl-tb-sep"></span>'));
  const zoomOut = button({ act: 'zoomOut', icon: 'zoomOut', label: 'Zoom out' });
  const slider = html<HTMLInputElement>(`<input class="fc-etl-zoom" type="range" min="0" max="1000" step="1" value="0" aria-label="${t('Zoom')}">`);
  const zoomIn = button({ act: 'zoomIn', icon: 'zoomIn', label: 'Zoom in' });
  const fit = button({ act: 'fit', icon: 'fit', label: 'Fit the project to the width' });
  host.append(zoomOut, slider, zoomIn, fit);

  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    switch (b.dataset.act) {
      case 'split': return actions.split('both');
      case 'splitLeft': return actions.split('left');
      case 'splitRight': return actions.split('right');
      case 'remove': return actions.remove();
      case 'duplicate': return actions.duplicate();
      case 'dissolve': return actions.dissolve();
      case 'freeze': return actions.freeze();
      case 'ripple': return actions.ripple();
      case 'snapping': return actions.snapping();
      case 'bookmark': return actions.bookmark();
      case 'loop': return core.ctx.transport.setLoop(!core.ctx.transport.looping);
      case 'addMedia': return openAddMenu(core, b);
      case 'graph': return core.openGraph(graph);
      case 'zoomOut': return core.zoomTo(core.geo.zoom / ZOOM_STEP);
      case 'zoomIn': return core.zoomTo(core.geo.zoom * ZOOM_STEP);
      case 'fit': return core.fit();
    }
  });
  slider.addEventListener('input', () => {
    const { min, max } = zoomBounds(core.store.duration(), core.viewW());
    core.zoomTo(sliderToZoom(Number(slider.value) / 1000, min, max));
  });

  return {
    graphButton: graph,
    paint() {
      const { store } = core;
      const has = store.selection.clips.length > 0;
      const canSplit = splitTargets(core).length > 0;
      for (const act of ['split', 'splitLeft', 'splitRight']) setDisabled(buttons.get(act) as HTMLButtonElement, !canSplit);
      setDisabled(buttons.get('remove') as HTMLButtonElement, !has);
      setDisabled(buttons.get('duplicate') as HTMLButtonElement, !has);
      const at = core.playhead();
      const scene = currentScene(store.doc);
      setDisabled(buttons.get('dissolve') as HTMLButtonElement, !cutNear(scene, at, store.selection.clips, 2 * TICKS_PER_SECOND));
      setDisabled(buttons.get('freeze') as HTMLButtonElement, !allElements(scene).some((e) => e.kind === 'video' && !e.freeze && e.start <= at && at < e.start + e.duration));
      const view = store.doc.view;
      for (const [act, on] of [['ripple', view.ripple], ['snapping', view.snapping], ['loop', core.ctx.transport.looping]] as const) {
        const n = buttons.get(act) as HTMLButtonElement;
        setClass(n, 'is-on', on);
        setAttr(n, 'aria-pressed', String(on));
      }
      const v = keysValidity(core);
      setDisabled(graph as HTMLButtonElement, !v.ok);
      setTitle(graph, v.reason);
      const { min, max } = zoomBounds(store.duration(), core.viewW());
      const pos = String(Math.round(zoomToSlider(core.geo.zoom, min, max) * 1000));
      if (slider.value !== pos && document.activeElement !== slider) slider.value = pos;
    },
  };
}
