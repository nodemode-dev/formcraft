import { newImageNode } from '../../../engine/canvas/nodes';
import { mediaFileUrl, mediaThumbUrl } from '../../../io/api';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import type { CanvasContext } from '../context';
import { runs, type RunMeta } from '../generate/session';
import '../../../styles/canvas-review.css';

export interface Version {
  media: string;
  jobId: string;
  prompt: string;
  meta: RunMeta;
}

const SHELL =
  `<section class="fc-cg-rev" aria-label="${t('Review results')}" data-en-aria="Review results" tabindex="-1">` +
  `<div class="fc-cg-rev-head"><span class="fc-cg-rev-title" data-en="New result">${t('New result')}</span><span class="fc-cg-rev-count"></span></div>` +
  `<div class="fc-cg-rev-step">` +
  `<button class="cv-btn fc-cg-rev-btn" type="button" data-act="prev" data-en-title="Previous result (Left arrow)" title="${t('Previous result (Left arrow)')}">${icon('chevronLeft', 14)}</button>` +
  `<img class="fc-cg-rev-thumb" alt="" draggable="false" decoding="async">` +
  `<button class="cv-btn fc-cg-rev-btn" type="button" data-act="next" data-en-title="Next result (Right arrow)" title="${t('Next result (Right arrow)')}">${icon('chevronRight', 14)}</button></div>` +
  `<button class="cv-btn fc-cg-rev-compare" type="button" data-act="compare" data-en-title="Hold to see the canvas before this result" title="${t('Hold to see the canvas before this result')}">${icon('eye', 14)}<span data-en="Hold to compare">${t('Hold to compare')}</span></button>` +
  `<div class="fc-cg-rev-acts">` +
  `<button class="cv-btn fc-cg-rev-accept" type="button" data-act="accept">${icon('check', 14)}<span class="fc-cg-rev-accept-t"></span></button>` +
  `<button class="cv-btn fc-cg-rev-discard" type="button" data-act="discard" data-en-title="Drop this result from the review. It stays in Results and your library." title="${t('Drop this result from the review. It stays in Results and your library.')}">${icon('close', 14)}<span data-en="Discard">${t('Discard')}</span></button>` +
  `</div></section>`;

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export interface Review {
  readonly shown: Version | null;
}

export function mountVersions(ctx: CanvasContext): Review {
  const root = el(SHELL);
  const preview = el<HTMLImageElement>('<img class="fc-cg-rev-preview" alt="" draggable="false" decoding="async" hidden>');
  ctx.slots.overlay.append(preview, root);
  const thumb = q<HTMLImageElement>(root, '.fc-cg-rev-thumb');
  const count = q(root, '.fc-cg-rev-count');
  const accept = q<HTMLButtonElement>(root, '.fc-cg-rev-accept');
  const stack: Version[] = [];
  const seen = new Set<string>();
  let at = 0;
  let before = false;
  let working = false;

  const shown = (): Version | null => stack[at] ?? null;

  const place = (): void => {
    const v = shown();
    const show = !!v && !before && v.meta.baseKey === ctx.store.baseKey;
    setHidden(preview, !show);
    if (!v || !show) return;
    const src = mediaFileUrl(v.media);
    if (preview.dataset.src !== src) {
      preview.dataset.src = src;
      preview.src = src;
    }
    const r = v.meta.rect;
    const box = v.meta.mode === 'mask' ? { x: 0, y: 0, width: ctx.store.size.width, height: ctx.store.size.height } : r;
    const a = ctx.stage.canvasToView(box.x, box.y);
    const z = ctx.stage.canvasToView(box.x + box.width, box.y + box.height);
    const s = preview.style;
    s.left = `${Math.round(a.x)}px`;
    s.top = `${Math.round(a.y)}px`;
    s.width = `${Math.max(1, Math.round(z.x - a.x))}px`;
    s.height = `${Math.max(1, Math.round(z.y - a.y))}px`;
  };

  const paint = (): void => {
    const v = shown();
    setHidden(root, !v);
    setClass(root, 'is-before', before);
    if (v) {
      const src = mediaThumbUrl(v.media, 160);
      if (thumb.dataset.src !== src) {
        thumb.dataset.src = src;
        thumb.src = src;
      }
      setAttr(thumb, 'title', v.prompt);
      setText(count, t('{n} of {total}').replace('{n}', String(at + 1)).replace('{total}', String(stack.length)));
      const label = v.meta.mode === 'mask' ? 'Accept into the masked area' : 'Accept as a new layer';
      setText(q(accept, '.fc-cg-rev-accept-t'), t(label));
    }
    setDisabled(q<HTMLButtonElement>(root, '[data-act="prev"]'), at <= 0);
    setDisabled(q<HTMLButtonElement>(root, '[data-act="next"]'), at >= stack.length - 1);
    setDisabled(accept, working);
    place();
  };

  const step = (d: number): void => {
    const next = Math.max(0, Math.min(stack.length - 1, at + d));
    if (next === at) return;
    at = next;
    paint();
  };

  const drop = (): void => {
    stack.splice(at, 1);
    at = Math.min(at, Math.max(0, stack.length - 1));
    before = false;
    paint();
  };

  const take = async (): Promise<void> => {
    const v = shown();
    if (!v || working) return;
    working = true;
    paint();
    try {
      const { width, height } = ctx.store.size;
      const node = { ...newImageNode(v.media, { x: 0, y: 0, width, height }), name: t('Generated result') };
      ctx.store.addNodes([node], true);
      ctx.toast(t('Added as a new layer. Undo removes it.'), 'success', { key: 'canvas-accept' });
      drop();
    } finally {
      working = false;
      paint();
    }
  };

  const collect = (): void => {
    let added = false;
    for (const b of ctx.store.results) {
      if (b.status !== 'done' || seen.has(b.id)) continue;
      const meta = runs.get(b.jobId);
      if (!meta) continue;
      seen.add(b.id);
      for (const m of b.media) stack.push({ media: m, jobId: b.jobId, prompt: b.prompt, meta });
      added = true;
    }
    if (added) at = stack.length - 1;
    paint();
  };

  root.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    const act = b?.dataset.act;
    if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'accept') void take();
    else if (act === 'discard') drop();
  });
  const compare = q<HTMLButtonElement>(root, '[data-act="compare"]');
  const hold = (on: boolean): void => {
    if (before === on) return;
    before = on;
    paint();
  };
  compare.addEventListener('pointerdown', (e) => {
    compare.setPointerCapture(e.pointerId);
    hold(true);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) compare.addEventListener(ev, () => hold(false));
  compare.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      hold(true);
    }
  });
  compare.addEventListener('keyup', () => hold(false));
  compare.addEventListener('blur', () => hold(false));

  window.addEventListener(
    'keydown',
    (e) => {
      if (!shown() || !ctx.root.isConnected || ctx.root.offsetParent === null || typing(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      const inside = e.target instanceof Node && root.contains(e.target);
      if (!inside && ctx.store.hasSelection) return;
      const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      step(d);
    },
    true,
  );

  ctx.store.on('results', collect);
  ctx.store.on('base', place);
  ctx.store.on('reset', () => {
    stack.length = 0;
    at = 0;
    paint();
  });
  ctx.stage.on('view', place);
  onLanguage(() => {
    relabel(root);
    paint();
  });
  collect();
  return { get shown() { return shown(); } };
}
