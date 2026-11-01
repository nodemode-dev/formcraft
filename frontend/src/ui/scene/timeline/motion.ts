import { easeNameOf } from '../../../engine/scene/ease';
import { EASE, type Bezier, type EaseName } from '../../../engine/scene/types';
import { clamp } from '../../../engine/scene/tl-core';
import { el, q, setHidden } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { openPop } from './pop';

const BOX = 150;

const PRESETS: ReadonlyArray<readonly [EaseName, string]> = [
  ['linear', 'Linear'],
  ['in', 'In'],
  ['out', 'Out'],
  ['inOut', 'In-Out'],
];

export interface MotionSpec {
  title: string;
  curve: Bezier;
  gesture: string;
  init?: () => boolean;
  apply(curve: Bezier | EaseName): boolean;
  alive(): boolean;
  remove?: () => void;
}

const round = (v: number): number => Math.round(clamp(v, 0, 1) * 1000) / 1000;

function html(spec: MotionSpec): string {
  const presets = PRESETS.map(([name, label]) => `<button type="button" class="fc-tl-preset" data-ease="${name}" aria-pressed="false">${t(label)}</button>`).join('');
  return (
    `<div class="fc-tl-pop fc-tl-motion" role="dialog" aria-label="${t(spec.title)}">` +
    `<p class="fc-tl-pop-title">${t(spec.title)}</p>` +
    `<div class="fc-tl-presets">${presets}</div>` +
    `<svg class="fc-tl-curve" viewBox="0 0 ${BOX} ${BOX}" width="${BOX}" height="${BOX}">` +
    `<rect class="fc-tl-curve-box" x="0" y="0" width="${BOX}" height="${BOX}"/>` +
    `<line class="fc-tl-curve-ref" x1="0" y1="${BOX}" x2="${BOX}" y2="0"/>` +
    '<line class="fc-tl-stem" data-h="0"/><line class="fc-tl-stem" data-h="1"/>' +
    '<path class="fc-tl-curve-line"/>' +
    '<circle class="fc-tl-handle" data-h="0" r="6" tabindex="0"/><circle class="fc-tl-handle" data-h="1" r="6" tabindex="0"/>' +
    '</svg>' +
    `<button type="button" class="fc-tl-remove" hidden>${t('Remove transition')}</button>` +
    '</div>'
  );
}

export function openMotion(ctx: SceneContext, anchor: HTMLElement, spec: MotionSpec): void {
  const { store } = ctx;
  const node = el<HTMLElement>(html(spec));
  const svg = q<SVGSVGElement>(node, '.fc-tl-curve');
  const line = q<SVGPathElement>(svg, '.fc-tl-curve-line');
  const stems = Array.from(svg.querySelectorAll<SVGLineElement>('.fc-tl-stem'));
  const handles = Array.from(svg.querySelectorAll<SVGCircleElement>('.fc-tl-handle'));
  const presets = Array.from(node.querySelectorAll<HTMLButtonElement>('.fc-tl-preset'));
  const remove = q<HTMLButtonElement>(node, '.fc-tl-remove');
  let curve: Bezier = [...spec.curve] as Bezier;
  const offs: Array<() => void> = [];

  const paint = (): void => {
    const [x1, y1, x2, y2] = curve;
    const p = [x1 * BOX, (1 - y1) * BOX, x2 * BOX, (1 - y2) * BOX];
    line.setAttribute('d', `M0 ${BOX} C${p[0]} ${p[1]} ${p[2]} ${p[3]} ${BOX} 0`);
    const ends = [[0, BOX], [BOX, 0]];
    handles.forEach((h, i) => {
      h.setAttribute('cx', String(p[i * 2]));
      h.setAttribute('cy', String(p[i * 2 + 1]));
      stems[i].setAttribute('x1', String(ends[i][0]));
      stems[i].setAttribute('y1', String(ends[i][1]));
      stems[i].setAttribute('x2', String(p[i * 2]));
      stems[i].setAttribute('y2', String(p[i * 2 + 1]));
    });
    const name = easeNameOf(curve);
    for (const b of presets) b.setAttribute('aria-pressed', String(b.dataset.ease === name));
  };

  const set = (next: Bezier | EaseName): void => {
    curve = typeof next === 'string' ? ([...EASE[next]] as Bezier) : next;
    paint();
    if (!spec.apply(next)) pop.close();
  };

  for (const b of presets) b.addEventListener('click', () => set(b.dataset.ease as EaseName));

  const drag = (e: PointerEvent, which: number): void => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    const move = (ev: PointerEvent): void => {
      const x = round((ev.clientX - rect.left) / rect.width);
      const y = round(1 - (ev.clientY - rect.top) / rect.height);
      const next = [...curve] as Bezier;
      next[which * 2] = x;
      next[which * 2 + 1] = y;
      set(next);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };
  handles.forEach((h, i) => h.addEventListener('pointerdown', (e) => drag(e, i)));

  setHidden(remove, !spec.remove);
  remove.addEventListener('click', () => {
    pop.close();
    spec.remove?.();
  });

  const pop = openPop(ctx, node, anchor, () => {
    for (const off of offs) off();
    store.commit();
  });
  store.begin(spec.gesture);
  if (spec.init && !spec.init()) {
    pop.close();
    return;
  }
  offs.push(
    store.on('timeline', () => {
      if (!spec.alive()) pop.close();
    }),
    store.on('reset', () => pop.close()),
    store.on('history', () => {
      if (!store.gesturing) pop.close();
    }),
  );
  paint();
}
