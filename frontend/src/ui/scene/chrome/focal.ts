import { DEFAULT_FOCAL_MM, MAX_FOCAL_MM, MIN_FOCAL_MM } from '../../../engine/scene/types';
import { el, setAttr, setDisabled } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { clamp, ownTab } from './widgets';

const RANGE_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

export const shownFocal =(mm: number): string => `${Math.round(mm * 10) / 10} mm`;

export interface FocalPanel {
  readonly node: HTMLElement;
  sync(): void;
  settle(): void;
}

export function buildFocal(ctx: SceneContext): FocalPanel {
  const { store } = ctx;
  const node = el(
    `<div class="fc-scc-focal">` +
      `<span class="fc-scc-focal-head" data-en="Focal length">${t('Focal length')}</span>` +
      `<div class="fc-scc-focal-row">` +
      `<input class="fc-scc-range" type="range" min="${MIN_FOCAL_MM}" max="${MAX_FOCAL_MM}" step="1" aria-label="${t('Focal length in millimetres')}">` +
      `<span class="fc-scc-num"><input class="cv-input fc-scc-numin" type="number" min="${MIN_FOCAL_MM}" max="${MAX_FOCAL_MM}" step="1" inputmode="numeric" aria-label="${t('Focal length in millimetres')}"><span class="fc-scc-unit">mm</span></span>` +
      `</div>` +
      `<p class="cv-note fc-scc-focal-note" data-en="Wide near ${MIN_FOCAL_MM}, long near ${MAX_FOCAL_MM}. Look through the camera to see the frame change.">${t(`Wide near ${MIN_FOCAL_MM}, long near ${MAX_FOCAL_MM}. Look through the camera to see the frame change.`)}</p>` +
      `</div>`,
  );
  ownTab(node);
  const range = node.querySelector('.fc-scc-range') as HTMLInputElement;
  const number = node.querySelector('.fc-scc-numin') as HTMLInputElement;
  let dragging = false;

  const camera = (): { id: string; focal: number; locked: boolean } | null => {
    const id = store.doc.activeCamera;
    const obj = store.object(id);
    if (!obj || obj.kind !== 'camera') return null;
    return { id, focal: obj.camera?.focal ?? DEFAULT_FOCAL_MM, locked: obj.locked };
  };

  const settle = (): void => {
    if (!dragging) return;
    dragging = false;
    store.commit();
  };

  const sync = (): void => {
    const cam = camera();
    const off = !cam || cam.locked;
    setDisabled(range, off);
    setDisabled(number, off);
    setAttr(range, 'title', cam?.locked ? t('This camera is locked') : '');
    if (!cam) return;
    const text = String(Math.round(cam.focal * 10) / 10);
    if (!dragging && range.value !== String(Math.round(cam.focal))) range.value = String(Math.round(cam.focal));
    if (document.activeElement !== number && number.value !== text) number.value = text;
  };

  range.addEventListener('input', () => {
    const cam = camera();
    if (!cam || cam.locked) return;
    const mm = clamp(Number(range.value), MIN_FOCAL_MM, MAX_FOCAL_MM);
    if (!dragging) {
      dragging = true;
      store.begin('Change focal length');
    }
    store.preview(cam.id, { camera: { focal: mm } });
    number.value = String(mm);
  });
  range.addEventListener('change', settle);
  range.addEventListener('blur', settle);
  range.addEventListener('keydown', (e) => {
    if (RANGE_KEYS.has(e.key)) e.stopPropagation();
  });

  number.addEventListener('change', () => {
    const cam = camera();
    const raw = Number(number.value);
    if (!cam || cam.locked || !number.value.trim() || !Number.isFinite(raw)) {
      sync();
      return;
    }
    store.setFocal(cam.id, clamp(raw, MIN_FOCAL_MM, MAX_FOCAL_MM));
    number.value = String(Math.round((camera()?.focal ?? raw) * 10) / 10);
    sync();
  });

  return { node, sync, settle };
}
