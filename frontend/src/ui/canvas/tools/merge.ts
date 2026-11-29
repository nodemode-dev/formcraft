import { unionBounds } from '../../../engine/canvas/geometry';
import { newImageNode } from '../../../engine/canvas/nodes';
import type { CanvasNode } from '../../../engine/canvas/types';
import { importMediaFiles } from '../../../io/api';
import { t } from '../../i18n';
import { reason } from '../base/util';
import type { CanvasContext } from '../context';
import { composeNodes, fontsReady, mediaIds } from '../stage/render';

const KEY = 'canvas-merge';
const MAX_SIDE = 8192;

async function rasterise(ctx: CanvasContext, nodes: readonly CanvasNode[], name: string, label: string): Promise<boolean> {
  const box = unionBounds(nodes);
  if (!box || box.width < 1 || box.height < 1) return false;
  const x0 = Math.floor(box.x);
  const y0 = Math.floor(box.y);
  const w = Math.min(MAX_SIDE, Math.ceil(box.x + box.width) - x0);
  const h = Math.min(MAX_SIDE, Math.ceil(box.y + box.height) - y0);
  const images = ctx.stage.images;
  await Promise.all([images.ready(mediaIds(nodes as CanvasNode[])), fontsReady(nodes)]);
  const make = (): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new Error(t('The canvas could not be encoded.'));
    g.setTransform(1, 0, 0, 1, -x0, -y0);
    return { c, g };
  };
  const out = make();
  const layer = make();
  const plain = nodes.map((n) => ({ ...n, blend: undefined }) as CanvasNode);
  composeNodes(out.g, {
    g: layer.g,
    flush: () => {
      out.g.save();
      out.g.setTransform(1, 0, 0, 1, 0, 0);
      out.g.drawImage(layer.c, 0, 0);
      out.g.restore();
    },
    clear: () => {
      layer.g.save();
      layer.g.setTransform(1, 0, 0, 1, 0, 0);
      layer.g.clearRect(0, 0, w, h);
      layer.g.restore();
    },
  }, plain, images, null, ctx.store.size);
  const blob = await new Promise<Blob | null>((resolve) => out.c.toBlob(resolve, 'image/png'));
  out.c.width = 0;
  layer.c.width = 0;
  if (!blob) throw new Error(t('The canvas could not be encoded.'));
  const res = await importMediaFiles([new File([blob], `${name}.png`, { type: 'image/png' })]);
  const media = res.items[0];
  if (!media) throw new Error(t('Upload failed. Please try again.'));
  const ids = nodes.map((n) => n.id);
  if (ids.some((id) => !ctx.store.node(id))) {
    ctx.toast(t('The layers changed while they were being merged, so nothing was merged.'), 'warning', { key: KEY });
    return false;
  }
  const node = newImageNode(media.id, { x: x0, y: y0, width: w, height: h });
  return !!ctx.store.replaceNodes(ids, { ...node, name }, label);
}

export async function mergeDown(ctx: CanvasContext): Promise<void> {
  const store = ctx.store;
  const sel = store.selectedNodes();
  if (!sel.length) return;
  const all = store.nodes;
  const top = sel.length === 1 ? all.indexOf(sel[0]) : -1;
  const pick = sel.length > 1 ? sel : top > 0 ? [all[top - 1], all[top]] : [];
  if (pick.length < 2) {
    ctx.toast(t('There is no layer below to merge into.'), 'info', { key: KEY });
    return;
  }
  if (pick.some((n) => n.locked)) {
    ctx.toast(t('Unlock the layers first.'), 'info', { key: KEY });
    return;
  }
  try {
    await rasterise(ctx, pick as CanvasNode[], t('Merged'), 'Merge down');
  } catch (err) {
    ctx.toast(reason(err, t('The layers could not be merged.')), 'error', { key: KEY });
  }
}

export async function mergeVisible(ctx: CanvasContext): Promise<void> {
  const pick = ctx.store.nodes.filter((n) => !n.hidden && !n.locked);
  if (pick.length < 2) {
    ctx.toast(t('There is nothing to merge yet.'), 'info', { key: KEY });
    return;
  }
  try {
    await rasterise(ctx, pick as CanvasNode[], t('Merged'), 'Merge visible');
  } catch (err) {
    ctx.toast(reason(err, t('The layers could not be merged.')), 'error', { key: KEY });
  }
}
