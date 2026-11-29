import { frameTime } from '../../../engine/scene/tl-core';
import { el, q, setAttr, setHidden, setStyleVar, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import type { DurationField } from './duration';
import { clock, fraction } from './format';

export interface Bar {
  readonly node: HTMLElement;
  paint(): void;
  paintTime(): void;
}

export function createBar(ctx: SceneContext, duration: DurationField, toggle: () => void): Bar {
  const { store, editor } = ctx;
  const node = el<HTMLElement>(
    `<div class="fc-tl-bar" role="group" aria-label="${t('Timeline')}">` +
      '<button type="button" class="fc-tl-btn" data-act="play">' +
      `<span data-k="play">${icon('play', 16)}</span><span data-k="pause" hidden>${icon('pause', 16)}</span></button>` +
      '<span class="fc-tl-now">0:00</span>' +
      `<input type="range" class="fc-tl-scrub" min="0" max="10" step="any" value="0" aria-label="${t('Playhead')}">` +
      '<span class="fc-tl-end"><span class="fc-tl-dur-slot"></span>' +
      `<button type="button" class="fc-tl-btn" data-act="expand">${icon('chevronUp', 16)}</button></span>` +
      '</div>',
  );
  const playBtn = q<HTMLButtonElement>(node, '[data-act="play"]');
  const playIcon = q(playBtn, '[data-k="play"]');
  const pauseIcon = q(playBtn, '[data-k="pause"]');
  const now = q(node, '.fc-tl-now');
  const scrub = q<HTMLInputElement>(node, '.fc-tl-scrub');
  const expand = q<HTMLButtonElement>(node, '[data-act="expand"]');
  q(node, '.fc-tl-dur-slot').replaceWith(duration.node);
  let dragging = false;
  let written = Number.NaN;

  playBtn.dataset.tipKeys = 'scene.togglePlay';
  expand.dataset.tipKeys = 'scene.timelineToggle';
  playBtn.addEventListener('click', () => editor.togglePlay());
  expand.addEventListener('click', toggle);
  scrub.addEventListener('pointerdown', () => {
    dragging = true;
    const end = (): void => {
      dragging = false;
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    };
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  });
  scrub.addEventListener('input', () => {
    editor.setPlaying(false);
    editor.setPlayhead(frameTime(store.doc.timeline, Number(scrub.value)));
  });
  scrub.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    editor.setPlaying(false);
    editor.stepFrames(e.key === 'ArrowLeft' ? -1 : 1);
  });

  const paintTime = (): void => {
    const tl = store.doc.timeline;
    setText(now, clock(editor.playhead));
    if (!dragging && written !== editor.playhead) {
      written = editor.playhead;
      scrub.value = String(written);
    }
    setStyleVar(scrub, '--p', String(fraction(editor.playhead, tl.duration)));
  };

  const paint = (): void => {
    const tl = store.doc.timeline;
    const playing = editor.playing;
    if (scrub.max !== String(tl.duration)) scrub.max = String(tl.duration);
    setHidden(playIcon, playing);
    setHidden(pauseIcon, !playing);
    const label = playing ? t('Pause') : t('Play');
    setTitle(playBtn, label);
    setAttr(playBtn, 'aria-label', label);
    const open = editor.timelineOpen;
    setAttr(expand, 'aria-expanded', String(open));
    const hint = t('Show the timeline');
    setTitle(expand, hint);
    setAttr(expand, 'aria-label', hint);
    node.classList.toggle('is-record', editor.mode === 'record');
    duration.paint();
    paintTime();
  };

  paint();
  return { node, paint, paintTime };
}
