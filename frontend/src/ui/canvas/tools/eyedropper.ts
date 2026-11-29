import type { Point } from '../../../engine/canvas/geometry';
import type { CanvasStore } from '../../../engine/canvas/store';
import type { ImageCache } from '../stage/images';
import { composeNodes, fontsReady, mediaIds } from '../stage/render';

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');

function surface(): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } | null {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  return g ? { c, g } : null;
}

export async function sampleCanvas(store: CanvasStore, images: ImageCache, p: Point): Promise<string | null> {
  const base = store.base;
  const size = store.size;
  if (!base || p.x < 0 || p.y < 0 || p.x >= size.width || p.y >= size.height) return null;
  const nodes = store.nodes.slice();
  const want = mediaIds(nodes);
  if (base.kind === 'media') want.push(base.$media);
  await Promise.all([images.ready(want), fontsReady(nodes)]);
  const out = surface();
  const layer = surface();
  if (!out || !layer) return null;
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  const content = store.content;
  for (const s of [out.g, layer.g]) s.setTransform(1, 0, 0, 1, -x, -y);
  out.g.fillStyle = store.background;
  out.g.fillRect(content.x, content.y, content.width, content.height);
  if (base.kind === 'media') {
    const img = images.image(base.$media);
    if (img) out.g.drawImage(img, content.x, content.y, content.width, content.height);
  }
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
      layer.g.clearRect(0, 0, 1, 1);
      layer.g.restore();
    },
  }, nodes, images, null, size);
  const d = out.g.getImageData(0, 0, 1, 1).data;
  if (d[3] === 0) return null;
  return `#${hex2(d[0])}${hex2(d[1])}${hex2(d[2])}`;
}
