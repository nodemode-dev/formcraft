import { frameIndexAt, frameStart, fpsValue } from '../../../engine/edit/time';
import { TICKS_PER_SECOND, type Rational } from '../../../engine/edit/types';
import { RULER_H, formatClock } from './model';

const SECOND_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800];
const FRAME_STEPS = [1, 2, 3, 5, 10, 15, 20, 30];
const MIN_LABEL_PX = 120;
const MAJOR = 18;
const MINOR = 6;

export function createRuler(canvas: HTMLCanvasElement): (scrollX: number, width: number, pps: number, fps: Rational) => void {
  return (scrollX, width, pps, fps) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.round(RULER_H * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(canvas);
    const ink = css.getPropertyValue('--text-secondary').trim() || '#a4a4a4';
    const line = css.getPropertyValue('--line-3').trim() || '#555';
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, RULER_H);
    g.font = '10px ui-monospace, monospace';
    g.textBaseline = 'top';
    g.fillStyle = ink;
    g.strokeStyle = line;
    g.lineWidth = 1;
    const fv = fpsValue(fps);
    const t0 = (scrollX / pps) * TICKS_PER_SECOND;
    const secStep = SECOND_STEPS.find((s) => s * pps >= MIN_LABEL_PX) ?? SECOND_STEPS[SECOND_STEPS.length - 1];
    const perFrame = pps / fv;
    const frameStep = pps >= MIN_LABEL_PX ? FRAME_STEPS.find((n) => n * perFrame >= MIN_LABEL_PX && n < fv) : undefined;
    const draw = (x: number, len: number, label?: string): void => {
      const px = Math.round(x - scrollX) + 0.5;
      if (px < -60 || px > width + 60) return;
      g.beginPath();
      g.moveTo(px, RULER_H);
      g.lineTo(px, RULER_H - len);
      g.stroke();
      if (label) g.fillText(label, px + 4, 2);
    };
    if (frameStep === undefined) {
      const first = Math.floor(t0 / TICKS_PER_SECOND / secStep) * secStep - secStep;
      const last = (scrollX + width) / pps;
      const sub = secStep >= 10 ? 5 : secStep >= 2 ? secStep : 5;
      for (let s = first; s <= last + secStep; s += secStep) {
        if (s < 0) continue;
        draw(s * pps, MAJOR, formatClock(s));
        for (let k = 1; k < sub; k++) {
          const ms = s + (secStep / sub) * k;
          if ((secStep / sub) * pps >= 4) draw(ms * pps, MINOR);
        }
      }
      return;
    }
    const f0 = Math.max(0, frameIndexAt(t0, fps) - frameStep);
    const f1 = frameIndexAt(((scrollX + width) / pps) * TICKS_PER_SECOND, fps) + frameStep;
    const startF = f0 - (f0 % frameStep);
    for (let f = startF; f <= f1; f += frameStep) {
      const t = frameStart(f, fps);
      const x = (t / TICKS_PER_SECOND) * pps;
      const sec = Math.floor(t / TICKS_PER_SECOND);
      const first = Math.ceil((sec * fps.num) / fps.den - 1e-9);
      const within = f - first;
      draw(x, MAJOR, within === 0 ? formatClock(sec) : `${within}f`);
      if (frameStep > 1 && perFrame >= 4) for (let k = 1; k < frameStep; k++) draw((frameStart(f + k, fps) / TICKS_PER_SECOND) * pps, MINOR);
    }
  };
}
