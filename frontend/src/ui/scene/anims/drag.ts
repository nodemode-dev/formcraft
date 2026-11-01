import type { ClipSource } from '../../../engine/scene/types';
import { el, q, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { rootZoom } from '../../viewers/stage';
import type { SceneContext } from '../context';
import { markRow, rowUnder } from './rows';
import { inspectClip, sourceKey, type ClipInfo } from './inspect';
import { MISMATCH, addClip, boneNames, fits, resolveTarget } from './place';

type Hover = { kind: 'row'; id: string; time: number } | { kind: 'view'; id: string } | { kind: 'miss' } | { kind: 'none' };
type Look = 'checking' | 'ok' | 'bad';

interface Drop {
  ctx: SceneContext;
  id: string;
  time: number | undefined;
  source: ClipSource;
  name: string;
}

interface Ghost {
  root: HTMLElement;
  name: HTMLElement;
  note: HTMLElement;
}

const THRESHOLD_PX = 6;
const LIFT_PX = 14;
const CLICK_QUIET_MS = 250;

let ghost: Ghost | null = null;
let running = false;
let endedAt = 0;
const queued = new Map<string, Drop>();

export const justDragged = (): boolean => performance.now() - endedAt < CLICK_QUIET_MS;

function ghostNode(): Ghost {
  if (ghost) return ghost;
  const root = el(
    '<div class="fc-an-ghost" hidden aria-hidden="true" data-look="checking">' +
      '<span class="fc-an-ghost-dot"></span><span class="fc-an-ghost-name"></span><span class="fc-an-ghost-note"></span></div>',
  );
  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  ghost = { root, name: q(root, '.fc-an-ghost-name'), note: q(root, '.fc-an-ghost-note') };
  return ghost;
}

function hoverAt(ctx: SceneContext, x: number, y: number): Hover {
  const row = rowUnder(x, y);
  if (row) return { kind: 'row', id: row.objectId, time: row.time };
  if (document.elementFromPoint(x, y) !== ctx.view.canvas) return { kind: 'none' };
  const id = resolveTarget(ctx, ctx.view.pickAt(x, y), x, y);
  return id ? { kind: 'view', id } : { kind: 'miss' };
}

function judge(ctx: SceneContext, hover: Hover, info: ClipInfo | null, failed: boolean): { look: Look; note: string } {
  if (failed) return { look: 'bad', note: t('This animation could not be read.') };
  if (!info) return { look: 'checking', note: t('Checking the skeleton...') };
  if (hover.kind === 'none' || hover.kind === 'miss') return { look: 'bad', note: t('Drop it on a character or on its timeline row.') };
  if (!boneNames(ctx, hover.id)) return { look: 'bad', note: t('This object has no skeleton.') };
  if (!fits(ctx, hover.id, info)) return { look: 'bad', note: t('The skeleton does not match.') };
  return { look: 'ok', note: `${t('Add to')} ${ctx.store.object(hover.id)?.name ?? ''}`.trim() };
}

function finish(drop: Drop, info: ClipInfo): void {
  const { ctx } = drop;
  if (!ctx.store.has(drop.id)) return;
  if (!fits(ctx, drop.id, info)) {
    ctx.toast(MISMATCH(), 'warning', { key: 'anim-mismatch' });
    return;
  }
  const r = addClip(ctx, drop.id, drop.source, drop.name, info, drop.time);
  if (!r.ok) ctx.toast(r.reason, 'warning', { key: 'anim-room' });
}

function settle(drop: Drop, wait: Promise<ClipInfo>): void {
  const key = sourceKey(drop.source);
  queued.set(key, drop);
  wait.then(
    (info) => {
      if (queued.get(key) !== drop) return;
      queued.delete(key);
      finish(drop, info);
    },
    () => {
      if (queued.get(key) !== drop) return;
      queued.delete(key);
      drop.ctx.toast(`${t('Could not read an animation from')} ${drop.name}.`, 'error', { key: 'anim-read' });
    },
  );
}

export function startDrag(ctx: SceneContext, first: PointerEvent, source: ClipSource, name: string): void {
  if (first.button !== 0 || running) return;
  running = true;
  if (first.pointerType === 'mouse') first.preventDefault();
  const origin = { x: first.clientX, y: first.clientY };
  const wait = inspectClip(ctx.kit, source);
  let info: ClipInfo | null = null;
  let failed = false;
  let began = false;
  let hover: Hover = { kind: 'none' };
  let x = origin.x;
  let y = origin.y;
  wait.then(
    (value) => {
      info = value;
      if (began) paint();
    },
    () => {
      failed = true;
      if (began) paint();
    },
  );

  const paint = (): void => {
    const g = ghostNode();
    const verdict = judge(ctx, hover, info, failed);
    g.root.dataset.look = verdict.look;
    setText(g.note, verdict.note);
    g.root.style.translate = `${(x + LIFT_PX) / rootZoom()}px ${(y + LIFT_PX) / rootZoom()}px`;
    markRow(hover.kind === 'row' ? hover.id : null);
  };

  const begin = (): void => {
    began = true;
    const g = ghostNode();
    setText(g.name, name);
    setHidden(g.root, false);
    document.body.classList.add('is-clip-drag');
  };

  const cleanup = (): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    window.removeEventListener('keydown', key, true);
    if (ghost) setHidden(ghost.root, true);
    markRow(null);
    document.body.classList.remove('is-clip-drag');
    running = false;
    if (began) endedAt = performance.now();
  };

  const move = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
    if (!began) {
      if (Math.hypot(x - origin.x, y - origin.y) < THRESHOLD_PX) return;
      begin();
    }
    hover = hoverAt(ctx, x, y);
    paint();
  };

  const up = (e: PointerEvent): void => {
    x = e.clientX;
    y = e.clientY;
    const was = began;
    const at = was ? hoverAt(ctx, x, y) : ({ kind: 'none' } as Hover);
    cleanup();
    if (!was) return;
    if (at.kind === 'miss') {
      ctx.toast(t('Drop the animation on a character or on its row in the timeline.'), 'info', { key: 'anim-miss' });
      return;
    }
    if (at.kind === 'none') return;
    const drop: Drop = { ctx, id: at.id, time: at.kind === 'row' ? at.time : undefined, source, name };
    if (info) finish(drop, info);
    else if (!failed) settle(drop, wait);
    else ctx.toast(`${t('Could not read an animation from')} ${name}.`, 'error', { key: 'anim-read' });
  };

  const cancel = (): void => cleanup();

  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    cleanup();
  };

  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
  window.addEventListener('keydown', key, true);
}
