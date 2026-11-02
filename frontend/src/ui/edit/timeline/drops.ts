import { snapToFrame } from '../../../engine/edit/time';
import { currentScene } from '../../../engine/edit/tracks';
import { defaultMask } from '../../../engine/edit/masks';
import type { MaskKind, Tick } from '../../../engine/edit/types';
import { toast } from '../../toasts';
import { t } from '../../i18n';
import { DROP_MIME } from '../../canvas/base/place';
import type { Core } from './core';
import { clamp, rowAtY } from './model';
import { candidates, snapPoints } from './snapping';

export const FX_MIME = 'application/x-formcraft-edit-fx';
export const MASK_MIME = 'application/x-formcraft-edit-mask';

type Payload = { ids: string[]; effect?: string; mask?: MaskKind };

function parse(raw: string): Payload | null {
  try {
    const v: unknown = JSON.parse(raw);
    if (Array.isArray(v)) return { ids: v.filter((x): x is string => typeof x === 'string') };
    if (v && typeof v === 'object') {
      const o = v as { ids?: unknown; effect?: unknown; mask?: unknown };
      return {
        ids: Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string') : [],
        effect: typeof o.effect === 'string' ? o.effect : undefined,
        mask: typeof o.mask === 'string' ? (o.mask as MaskKind) : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function dropTimeAt(core: Core, clientX: number, shift = false): Tick {
  const x = core.point({ clientX, clientY: 0 }).x;
  let tk = snapToFrame(clamp(core.geo.t(x), 0, Number.MAX_SAFE_INTEGER), core.store.doc.fps);
  if (core.store.doc.view.snapping && !shift) {
    const hit = snapPoints([tk], candidates(currentScene(core.store.doc), core.playhead(), new Set()), core.geo.ppt);
    if (hit) tk = hit.at;
  }
  return tk;
}

export function attachDrops(core: Core): void {
  const host = core.scroll;
  const kinds = (e: DragEvent): string[] => Array.from(e.dataTransfer?.types ?? []);
  const wanted = (e: DragEvent): boolean => {
    const k = kinds(e);
    return k.includes(DROP_MIME) || k.includes(FX_MIME) || k.includes(MASK_MIME) || k.includes('Files');
  };
  const clear = (): void => {
    core.showDrop(null);
    core.markDrop(null);
    core.markTarget(null);
  };
  host.addEventListener('dragover', (e) => {
    if (!wanted(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    const k = kinds(e);
    const clip = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-clip');
    if (k.includes(FX_MIME) || k.includes(MASK_MIME)) {
      core.showDrop(null);
      core.markDrop(null);
      core.markTarget(clip?.dataset.id ?? null);
      return;
    }
    core.markTarget(null);
    const hit = rowAtY(core.rows, core.point(e).y);
    const tk = dropTimeAt(core, e.clientX, e.shiftKey);
    if (hit) {
      core.markDrop(hit.row.id);
      core.showDrop(core.geo.x(tk), hit.row.top, hit.row.base);
    } else {
      core.markDrop(null);
      core.showDrop(core.geo.x(tk), 0, Math.max(0, core.canvas.clientHeight));
    }
  });
  host.addEventListener('dragleave', (e) => {
    if (!(e.relatedTarget instanceof Node) || !host.contains(e.relatedTarget)) clear();
  });
  host.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    const k = kinds(e);
    const clipId = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-clip')?.dataset.id ?? null;
    const at = dropTimeAt(core, e.clientX, e.shiftKey);
    clear();
    const attach = (effect?: string, mask?: MaskKind): void => {
      if (!clipId) {
        toast(t('Drop it on a clip to attach it.'), 'info', { key: 'edit-attach' });
        return;
      }
      if (effect) core.store.addEffect(clipId, effect);
      if (mask) core.store.setMask(clipId, defaultMask(mask));
    };
    if (k.includes(FX_MIME)) {
      e.preventDefault();
      attach(dt.getData(FX_MIME));
      return;
    }
    if (k.includes(MASK_MIME)) {
      e.preventDefault();
      attach(undefined, dt.getData(MASK_MIME) as MaskKind);
      return;
    }
    if (!k.includes(DROP_MIME)) return;
    e.preventDefault();
    const payload = parse(dt.getData(DROP_MIME));
    if (!payload) return;
    if (payload.effect || payload.mask) attach(payload.effect, payload.mask);
    else if (payload.ids.length) void core.ctx.addMedia(payload.ids, at);
  });
}
