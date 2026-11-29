import type { CanvasNode, LineNode, MaskStroke, ShapeNode } from '../../../engine/canvas/types';

export type Surface2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const MASK_RGB = '39, 187, 245';
export const MASK_ALPHA = 0.54;

export interface ImageLookup {
  image(media: string): CanvasImageSource | null;
}

export type Override = Partial<Pick<CanvasNode, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY'>> & { width?: number; height?: number };
export type Overrides = ReadonlyMap<string, Override>;

const RAD = Math.PI / 180;

export function applied(node: CanvasNode, over: Overrides | null): CanvasNode {
  const o = over?.get(node.id);
  return o ? ({ ...node, ...o } as CanvasNode) : node;
}

export function strokePath(g: Surface2D, points: readonly number[]): void {
  const n = points.length / 2;
  g.beginPath();
  g.moveTo(points[0], points[1]);
  if (n === 2) {
    g.lineTo(points[2], points[3]);
    return;
  }
  for (let i = 1; i < n - 1; i++) {
    const cx = points[i * 2];
    const cy = points[i * 2 + 1];
    g.quadraticCurveTo(cx, cy, (cx + points[i * 2 + 2]) / 2, (cy + points[i * 2 + 3]) / 2);
  }
  g.lineTo(points[(n - 1) * 2], points[(n - 1) * 2 + 1]);
}

function strokeLine(g: Surface2D, n: LineNode): void {
  if (n.points.length < 4) return;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = n.size;
  strokePath(g, n.points);
  if (n.erase) {
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 1;
    g.strokeStyle = '#000000';
  } else {
    g.globalAlpha = n.opacity;
    g.strokeStyle = n.colour;
  }
  g.stroke();
}

function fillShape(g: Surface2D, n: ShapeNode): void {
  g.fillStyle = n.fill;
  g.beginPath();
  if (n.shape === 'circle') g.ellipse(n.width / 2, n.height / 2, Math.max(0, n.width / 2), Math.max(0, n.height / 2), 0, 0, Math.PI * 2);
  else if (n.shape === 'triangle') {
    g.moveTo(n.width / 2, 0);
    g.lineTo(n.width, n.height);
    g.lineTo(0, n.height);
    g.closePath();
  } else g.rect(0, 0, n.width, n.height);
  g.fill();
}

export function drawNode(g: Surface2D, node: CanvasNode, images: ImageLookup): void {
  g.save();
  g.translate(node.x, node.y);
  if (node.rotation) g.rotate(node.rotation * RAD);
  g.scale(node.scaleX, node.scaleY);
  if (node.kind === 'line') strokeLine(g, node);
  else if (node.kind === 'shape') fillShape(g, node);
  else {
    const src = images.image(node.kind === 'image' ? node.asset.$media : node.render.$media);
    if (src) g.drawImage(src, 0, 0, node.width, node.height);
  }
  g.restore();
}

export function drawNodes(g: Surface2D, nodes: readonly CanvasNode[], images: ImageLookup, over: Overrides | null = null): void {
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  for (const n of nodes) if (!n.hidden) drawNode(g, applied(n, over), images);
}

export function hasErase(nodes: readonly CanvasNode[]): boolean {
  for (const n of nodes) if (n.kind === 'line' && n.erase) return true;
  return false;
}

export function drawMaskStrokes(g: Surface2D, strokes: readonly MaskStroke[], colour = '#ffffff'): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of strokes) {
    if (s.points.length < 4) continue;
    g.save();
    g.lineWidth = s.size;
    g.globalAlpha = 1;
    g.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
    g.strokeStyle = colour;
    strokePath(g, s.points);
    g.stroke();
    g.restore();
  }
}

export function mediaIds(nodes: readonly CanvasNode[]): string[] {
  const out = new Set<string>();
  for (const n of nodes) {
    if (n.kind === 'image') out.add(n.asset.$media);
    else if (n.kind === 'model') out.add(n.render.$media);
  }
  return Array.from(out);
}
