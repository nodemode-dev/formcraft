import { onFilesDropped } from '../../../app';
import { studios } from '../../../engine/studios';
import { getMedia, type Media } from '../../../io/api';
import { t } from '../../i18n';
import type { CanvasContext } from '../context';
import { DROP_EVENT, DROP_MIME, dropFiles, dropMedia } from './place';

export interface CanvasDropDetail {
  ids?: string[];
  items?: Media[];
  clientX: number;
  clientY: number;
}

async function resolve(detail: CanvasDropDetail): Promise<Media[]> {
  if (detail.items?.length) return detail.items;
  const out: Media[] = [];
  for (const id of detail.ids ?? []) {
    try {
      out.push(await getMedia(id));
    } catch {
      continue;
    }
  }
  return out;
}

export function mountDrops(ctx: CanvasContext): void {
  const host = ctx.stage.el;
  const place = async (detail: CanvasDropDetail): Promise<void> => {
    const items = await resolve(detail);
    if (!items.length) return;
    const n = await dropMedia(ctx, items, detail.clientX, detail.clientY);
    if (n === 0 && ctx.store.base) ctx.toast(t('Drop onto the canvas page to add it.'), 'info', { key: 'canvas-drop-outside' });
  };
  host.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes(DROP_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  host.addEventListener('drop', (e) => {
    const raw = e.dataTransfer?.getData(DROP_MIME);
    if (!raw) return;
    e.preventDefault();
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : (parsed as { ids?: unknown })?.ids;
      if (Array.isArray(list)) ids = list.filter((x): x is string => typeof x === 'string');
    } catch {
      return;
    }
    void place({ ids, clientX: e.clientX, clientY: e.clientY });
  });
  ctx.root.addEventListener(DROP_EVENT, (e) => {
    const detail = (e as CustomEvent<CanvasDropDetail>).detail;
    if (detail && Number.isFinite(detail.clientX) && Number.isFinite(detail.clientY)) void place(detail);
  });
  onFilesDropped((files, x, y) => {
    if (studios.activeRoot !== 'canvas') return;
    const r = host.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    void dropFiles(ctx, files, x, y);
  });
}
