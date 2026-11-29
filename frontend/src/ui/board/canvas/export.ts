import type { BoardNode } from '../../../engine/board/types';
import { t } from '../../i18n';
import { saveBlob } from '../../save-media';
import { toast } from '../../toasts';
import { Tree } from './geom';
import { MediaCache } from './media';
import { worldBox } from './ops';
import { Renderer } from './render';
import type { CanvasView } from './view';

const PAD = 32;
const MAX_SIDE = 8192;
const WAIT_MS = 12000;

function subtree(nodes: readonly BoardNode[], roots: readonly string[]): BoardNode[] {
  const keep = new Set(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) if (n.parent && keep.has(n.parent) && !keep.has(n.id)) {
      keep.add(n.id);
      grew = true;
    }
  }
  return nodes.filter((n) => keep.has(n.id)).map((n) => (roots.includes(n.id) ? { ...n, parent: null } : n));
}

export async function renderBoard(nodes: readonly BoardNode[], scale: number): Promise<Blob | null> {
  const tree = new Tree(nodes);
  const box = worldBox(tree, tree.top.map((n) => n.id));
  if (!box || !(box.w > 0) || !(box.h > 0)) return null;
  const w = box.w + PAD * 2;
  const h = box.h + PAD * 2;
  const s = Math.max(0.05, Math.min(scale, MAX_SIDE / w, MAX_SIDE / h));
  const canvas = document.createElement('canvas');
  let changed = (): void => undefined;
  const media = new MediaCache(() => changed());
  const r = new Renderer(canvas, media);
  r.resize(w, h, s);
  const state = { tree, vp: { x: PAD - box.x, y: PAD - box.y, zoom: 1 }, selection: new Set<string>(), hover: null, box: null, guides: [], marquee: null, lasso: null, editing: null, videos: new Map(), plain: true };
  const pending = (): boolean =>
    nodes.some((n) => (n.kind === 'image' || n.kind === 'video') && n.asset && media.get(n.asset.$media, n.kind === 'video', Math.max(n.width, n.height) * s) === null);
  const until = Date.now() + WAIT_MS;
  while (pending() && Date.now() < until) await new Promise<void>((done) => {
    changed = done;
    window.setTimeout(done, 250);
  });
  r.draw(state);
  media.dispose();
  return new Promise((done) => canvas.toBlob((b) => done(b), 'image/png'));
}

export async function exportBoard(view: CanvasView, scale: number, selectionOnly: boolean): Promise<void> {
  const all = view.nodes();
  const nodes = selectionOnly ? subtree(all, view.topSelection()) : all;
  if (!nodes.length) {
    toast(t('There is nothing on the board to export.'), 'info', { key: 'board-export' });
    return;
  }
  toast(t('Preparing the picture...'), 'info', { key: 'board-export' });
  try {
    const blob = await renderBoard(nodes, scale);
    if (!blob) throw new Error('empty');
    await saveBlob(blob, selectionOnly ? 'board-selection.png' : 'board.png', 'Export the board');
  } catch (err) {
    console.error('[board] export', err);
    toast(t('The picture could not be made.'), 'error', { key: 'board-export' });
  }
}
