import { placeAt, placeFit } from '../engine/canvas/geometry';
import { newImageNode } from '../engine/canvas/nodes';
import type { CanvasNode } from '../engine/canvas/types';
import { getMedia } from '../io/api';
import { setBaseMedia } from '../ui/canvas/base/base-image';
import { canvasHandle } from './access';
import { ADDS, READ_ONLY, ToolError, defineTools, json, num, obj, round, str } from './tool';

function row(n: Readonly<CanvasNode>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: n.id, kind: n.kind, x: round(n.x, 1), y: round(n.y, 1), rotation: round(n.rotation, 1) };
  if (n.kind === 'image' || n.kind === 'shape' || n.kind === 'model') {
    out.width = round(n.width * n.scaleX, 1);
    out.height = round(n.height * n.scaleY, 1);
  }
  if (n.kind === 'image') out.media = n.asset.$media;
  if (n.kind === 'shape') {
    out.shape = n.shape;
    out.fill = n.fill;
  }
  if (n.kind === 'line') out.points = n.points.length / 2;
  if (n.locked) out.locked = true;
  return out;
}

export function registerCanvasTools(): void {
  defineTools([
    {
      name: 'canvas_state',
      title: 'Read the canvas',
      description:
        'Summarise the open page of the Canvas studio: the base picture (library item or blank size), canvas size in pixels, background, aspect, the objects on the page in stacking order (id, kind, position, size, rotation), the selection, the number of mask strokes and generated result sets, and unsaved changes. Opens the Canvas studio when it is not open.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'canvas',
      run: async () => {
        const { store } = await canvasHandle();
        const base = store.base;
        return json({
          base: base ? (base.kind === 'media' ? { media: base.$media, width: base.width, height: base.height } : { blank: true, width: base.width, height: base.height }) : null,
          size: store.size,
          background: store.background,
          aspect: store.aspect,
          nodes: store.nodes.map(row),
          selected: store.selected,
          maskStrokes: store.mask.length,
          results: store.results.length,
          pendingResults: store.pending.length,
          unsaved: store.dirty,
          canUndo: store.canUndo,
          canRedo: store.canRedo,
        });
      },
    },
    {
      name: 'canvas_add_image',
      title: 'Add a library picture to the canvas',
      description:
        'Put a library image on the canvas as a picture object, centred and fitted to the page unless x and y are given (the position of its centre, in canvas pixels). When the canvas has no base picture yet, the image becomes the base picture instead. One undo step.',
      inputSchema: obj({ mediaId: str('Library item id of an image.'), x: num('Centre x in canvas pixels.'), y: num('Centre y in canvas pixels.'), maxWidth: num('Widest it may be placed, in canvas pixels (with x and y; default 512).', { minimum: 8 }) }, ['mediaId']),
      annotations: ADDS,
      studio: 'canvas',
      run: async (args) => {
        const ctx = await canvasHandle();
        let media;
        try {
          media = await getMedia(String(args.mediaId));
        } catch {
          throw new ToolError('not_found', `No library item with id "${String(args.mediaId)}".`);
        }
        if (media.kind !== 'image') throw new ToolError('invalid_arguments', `Only images can go on the canvas; this item is ${media.kind}.`);
        const { store } = ctx;
        if (!store.base) {
          if (!(await setBaseMedia(ctx, media.id))) throw new ToolError('load_failed', 'The picture could not be set as the base picture.');
          return json({ role: 'base', media: media.id, size: store.size }, 'The canvas had no base picture, so the image is now the base.');
        }
        const nw = media.width || 512;
        const nh = media.height || 512;
        const { width, height } = store.size;
        const hasPoint = typeof args.x === 'number' && typeof args.y === 'number';
        const rect = hasPoint ? placeAt(nw, nh, { x: args.x as number, y: args.y as number }, typeof args.maxWidth === 'number' ? args.maxWidth : 512) : placeFit(nw, nh, width, height, 0.85);
        const made = store.addNodes([newImageNode(media.id, rect)], true);
        if (!made.length) throw new ToolError('not_added', 'The picture could not be added.');
        return json({ role: 'object', added: row(made[0]) }, 'Added the picture.');
      },
    },
  ]);
}
