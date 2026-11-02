import { TICKS_PER_SECOND } from '../../../engine/edit/types';
import { el as html, setText } from '../../dom';
import { t } from '../../i18n';
import { openPopover, type Core } from './core';
import { clamp, isMedia } from './model';

const MIN = 0.01;
const MAX = 5;

export function openSpeed(core: Core, id: string, at: { x: number; y: number }): void {
  const found = core.store.elementById(id);
  if (!found || !isMedia(found.el)) return;
  const el = found.el;
  let speed = el.speed;
  const root = html<HTMLElement>(
    `<div class="fc-etl-speed"><div class="fc-etl-speed-head"><strong>${t('Speed')}</strong><span class="fc-etl-speed-len"></span></div><div class="fc-etl-speed-row"><span class="fc-etl-speed-scrub" title="${t('Drag to change the speed')}">${t('Rate')}</span><input type="range" min="${MIN}" max="${MAX}" step="0.01"><input type="number" min="${MIN}" max="${MAX}" step="0.01"></div><label class="fc-etl-check"><input type="checkbox" data-pitch> ${t('Change pitch')}</label></div>`,
  );
  const range = root.querySelector('input[type="range"]') as HTMLInputElement;
  const num = root.querySelector('input[type="number"]') as HTMLInputElement;
  const pitch = root.querySelector('[data-pitch]') as HTMLInputElement;
  const len = root.querySelector('.fc-etl-speed-len') as HTMLElement;
  const scrub = root.querySelector('.fc-etl-speed-scrub') as HTMLElement;
  pitch.checked = !el.keepPitch;
  pitch.disabled = el.kind === 'video' && !el.hasAudio;

  const show = (): void => {
    if (document.activeElement !== num) num.value = speed.toFixed(2);
    range.value = String(speed);
    const sec = ((el.duration * el.speed) / speed) / TICKS_PER_SECOND;
    setText(len, `${sec.toFixed(2)} s`);
  };
  const set = (v: number): void => {
    speed = clamp(Math.round(v * 100) / 100, MIN, MAX);
    show();
  };
  const commit = (): void => {
    if (speed !== el.speed || pitch.checked === el.keepPitch) core.store.setSpeed(id, speed, !pitch.checked);
  };
  range.addEventListener('input', () => set(Number(range.value)));
  range.addEventListener('change', commit);
  num.addEventListener('input', () => {
    const v = Number(num.value);
    if (Number.isFinite(v) && v > 0) {
      speed = clamp(Math.round(v * 100) / 100, MIN, MAX);
      range.value = String(speed);
      setText(len, `${(((el.duration * el.speed) / speed) / TICKS_PER_SECOND).toFixed(2)} s`);
    }
  });
  num.addEventListener('change', () => {
    set(Number(num.value) || speed);
    commit();
  });
  num.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') num.blur();
  });
  pitch.addEventListener('change', commit);
  scrub.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    scrub.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const v0 = speed;
    const move = (ev: PointerEvent): void => {
      const dx = ev.clientX - x0;
      set(v0 + (v0 < 1 ? dx / 160 : dx / 48));
    };
    const up = (): void => {
      scrub.removeEventListener('pointermove', move);
      scrub.removeEventListener('pointerup', up);
      commit();
    };
    scrub.addEventListener('pointermove', move);
    scrub.addEventListener('pointerup', up);
  });
  show();
  openPopover(root, at);
}
