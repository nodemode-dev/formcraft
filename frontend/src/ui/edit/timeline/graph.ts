import type { Bezier4 } from '../../../engine/edit/types';
import { el as html, setClass, setText } from '../../dom';
import { t } from '../../i18n';
import { keysValidity } from './actions';
import { anchorOf, openPopover, type Core } from './core';
import { tlIcon } from './icons';
import { clamp } from './model';

const PRESETS: { name: string; curve: Bezier4 | 'linear' }[] = [
  { name: 'Smooth', curve: [0.4, 0, 0.2, 1] },
  { name: 'Ease out', curve: [0, 0, 0.58, 1] },
  { name: 'Ease in', curve: [0.42, 0, 1, 1] },
  { name: 'In out', curve: [0.65, 0, 0.35, 1] },
  { name: 'Pop', curve: [0.34, 1.5, 0.64, 1] },
  { name: 'Linear', curve: 'linear' },
];

const LINEAR: Bezier4 = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
const STORE_KEY = 'formcraft.edit.curves';
const W = 260;
const H = 240;
const PAD = 24;
const PW = W - 2 * PAD;
const PH = H - 2 * PAD;
const SNAP = 0.06;
const ACTIVE = 0.02;

const px = (x: number): number => PAD + x * PW;
const py = (y: number): number => PAD + ((1.5 - y) / 2) * PH;

function loadSaved(): Bezier4[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((c): c is Bezier4 => Array.isArray(c) && c.length === 4 && c.every((n) => typeof n === 'number' && Number.isFinite(n))).slice(0, 12);
  } catch {
    return [];
  }
}

function saveAll(list: Bezier4[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    return;
  }
}

const near = (a: Bezier4, b: Bezier4): boolean => a.every((v, i) => Math.abs(v - b[i]) <= ACTIVE);

const miniPath = (c: Bezier4): string => `M2 18 C${2 + c[0] * 24} ${18 - c[1] * 16} ${2 + c[2] * 24} ${18 - c[3] * 16} 26 2`;

function startCurve(core: Core): Bezier4 {
  const k = core.store.selection.keyframes[0];
  const found = core.store.elementById(k.element);
  const keys = found?.el.anim[k.prop]?.keys ?? [];
  const key = keys.find((x) => x.id === k.key);
  if (key?.curve) return [key.curve[0], key.curve[1], key.curve[2], key.curve[3]];
  return [...LINEAR];
}

export function openGraph(core: Core, anchor: HTMLElement): void {
  if (!keysValidity(core).ok) return;
  const keys = core.store.selection.keyframes.slice();
  let curve = startCurve(core);
  let saved = loadSaved();
  const props = Array.from(new Set(keys.map((k) => k.prop))).join(', ');
  const root = html<HTMLElement>(
    `<div class="fc-etl-graph"><div class="fc-etl-graph-head"><strong>${t('Curve')}</strong><span class="fc-etl-graph-props"></span></div><svg class="fc-etl-graph-plot" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect x="${PAD}" y="${PAD}" width="${PW}" height="${PH}" class="fc-etl-g-frame"/><line class="fc-etl-g-grid" x1="${PAD}" x2="${PAD + PW}" y1="${py(0)}" y2="${py(0)}"/><line class="fc-etl-g-grid" x1="${PAD}" x2="${PAD + PW}" y1="${py(1)}" y2="${py(1)}"/><path class="fc-etl-g-curve"/><line class="fc-etl-g-arm" data-h="0"/><line class="fc-etl-g-arm" data-h="1"/><circle class="fc-etl-g-handle" data-h="0" r="6"/><circle class="fc-etl-g-handle" data-h="1" r="6"/></svg><div class="fc-etl-graph-presets"></div><div class="fc-etl-graph-foot"><button type="button" class="fc-etl-link" data-act="save">${t('Save this curve')}</button></div></div>`,
  );
  setText(root.querySelector('.fc-etl-graph-props'), props);
  const svg = root.querySelector('svg') as SVGSVGElement;
  const path = svg.querySelector('.fc-etl-g-curve') as SVGPathElement;
  const arms = Array.from(svg.querySelectorAll<SVGLineElement>('.fc-etl-g-arm'));
  const hands = Array.from(svg.querySelectorAll<SVGCircleElement>('.fc-etl-g-handle'));
  const presetHost = root.querySelector('.fc-etl-graph-presets') as HTMLElement;
  const presetBtns: { node: HTMLButtonElement; curve: Bezier4 | 'linear' }[] = [];

  const draw = (): void => {
    path.setAttribute('d', `M${px(0)} ${py(0)} C${px(curve[0])} ${py(curve[1])} ${px(curve[2])} ${py(curve[3])} ${px(1)} ${py(1)}`);
    const ends = [[px(0), py(0)], [px(1), py(1)]];
    [0, 1].forEach((i) => {
      const cx = px(curve[i * 2]);
      const cy = py(curve[i * 2 + 1]);
      hands[i].setAttribute('cx', String(cx));
      hands[i].setAttribute('cy', String(cy));
      arms[i].setAttribute('x1', String(ends[i][0]));
      arms[i].setAttribute('y1', String(ends[i][1]));
      arms[i].setAttribute('x2', String(cx));
      arms[i].setAttribute('y2', String(cy));
    });
    for (const p of presetBtns) setClass(p.node, 'is-on', near(curve, p.curve === 'linear' ? LINEAR : p.curve));
  };

  const commit = (): void => {
    const straight = Math.abs(curve[0] - curve[1]) < 1e-6 && Math.abs(curve[2] - curve[3]) < 1e-6;
    core.store.setKeyCurve(keys, straight ? 'linear' : curve);
  };

  const addPreset = (label: string, c: Bezier4 | 'linear', index = -1): void => {
    const shape = c === 'linear' ? LINEAR : c;
    const node = html<HTMLButtonElement>(
      `<button type="button" class="fc-etl-preset"><svg viewBox="0 0 28 20" width="28" height="20"><path d="${miniPath(shape)}"/></svg><span></span>${index >= 0 ? `<i class="fc-etl-preset-x" data-del="${index}" title="${t('Remove')}">${tlIcon('close', 10)}</i>` : ''}</button>`,
    );
    setText(node.querySelector('span'), label);
    node.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-del]')) {
        saved = saved.filter((_, i) => i !== index);
        saveAll(saved);
        rebuildSaved();
        return;
      }
      curve = [...shape];
      draw();
      commit();
    });
    presetBtns.push({ node, curve: c });
    presetHost.appendChild(node);
  };
  for (const p of PRESETS) addPreset(t(p.name), p.curve);
  const fixed = presetBtns.length;
  function rebuildSaved(): void {
    while (presetBtns.length > fixed) presetBtns.pop()?.node.remove();
    saved.forEach((c, i) => addPreset(`${t('Custom')} ${i + 1}`, c, i));
    draw();
  }
  rebuildSaved();

  hands.forEach((h, i) => {
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        const r = svg.getBoundingClientRect();
        const x = clamp(((ev.clientX - r.left) * (W / r.width) - PAD) / PW, 0, 1);
        let y = clamp(1.5 - (((ev.clientY - r.top) * (H / r.height) - PAD) / PH) * 2, -0.5, 1.5);
        if (!ev.shiftKey) {
          if (Math.abs(y) < SNAP) y = 0;
          else if (Math.abs(y - 1) < SNAP) y = 1;
        }
        curve = i === 0 ? [x, y, curve[2], curve[3]] : [curve[0], curve[1], x, y];
        draw();
      };
      const up = (): void => {
        h.removeEventListener('pointermove', move);
        h.removeEventListener('pointerup', up);
        h.removeEventListener('pointercancel', up);
        commit();
      };
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    });
  });

  root.querySelector('[data-act="save"]')?.addEventListener('click', () => {
    if (saved.some((c) => near(c, curve)) || saved.length >= 12) return;
    saved = [...saved, [...curve]];
    saveAll(saved);
    rebuildSaved();
  });

  openPopover(root, anchorOf(anchor.getBoundingClientRect()));
}
