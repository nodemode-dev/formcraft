import type { CanvasNode, LineNode, MaskStroke, ShapeNode, TextNode } from '../../../engine/canvas/types';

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
    g.globalAlpha = n.opacity * g.globalAlpha;
    g.strokeStyle = n.colour;
  }
  g.stroke();
}

export interface Area {
  width: number;
  height: number;
}

function polyPath(points: readonly number[]): Path2D {
  const p = new Path2D();
  p.moveTo(points[0], points[1]);
  for (let i = 2; i + 1 < points.length; i += 2) p.lineTo(points[i], points[i + 1]);
  p.closePath();
  return p;
}

export function fillFeathered(g: Surface2D, path: Path2D, rule: CanvasFillRule, feather: number, span: number): void {
  if (!(feather > 0)) {
    g.fill(path, rule);
    return;
  }
  const m = g.getTransform();
  const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const d = span + feather * 8;
  g.save();
  g.shadowColor = typeof g.fillStyle === 'string' ? g.fillStyle : '#000000';
  g.shadowBlur = feather * scale;
  g.shadowOffsetX = m.a * d;
  g.shadowOffsetY = m.b * d;
  g.translate(-d, 0);
  g.fill(path, rule);
  g.restore();
}

function regionPath(points: readonly number[], invert: boolean, around: { x: number; y: number; w: number; h: number }): Path2D {
  const p = new Path2D();
  if (invert) p.rect(around.x, around.y, around.w, around.h);
  p.addPath(polyPath(points));
  return p;
}

function fillRegion(g: Surface2D, n: ShapeNode, area: Area | null): void {
  const pts = n.points ?? [];
  if (pts.length < 6) return;
  const f = n.feather ?? 0;
  const pad = f * 3 + 2;
  const w = area?.width ?? n.width;
  const h = area?.height ?? n.height;
  const around = { x: -n.x - pad, y: -n.y - pad, w: w + pad * 2, h: h + pad * 2 };
  if (n.erase) {
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 1;
    g.fillStyle = '#000000';
  } else g.fillStyle = n.fill;
  fillFeathered(g, regionPath(pts, n.invert === true, around), 'evenodd', f, Math.abs(n.x) + Math.abs(n.y) + w + h + pad * 4);
}

const TEXT_MEASURE: { g: CanvasRenderingContext2D | null } = { g: null };

export const fontOf = (n: Pick<TextNode, 'weight' | 'size' | 'font'>): string => `${n.weight} ${n.size}px "${n.font}"`;

export function textLines(text: string): string[] {
  return text.split(/\r?\n/);
}

export function measureText(n: Pick<TextNode, 'weight' | 'size' | 'font' | 'text' | 'lineHeight'>): { width: number; height: number } {
  TEXT_MEASURE.g ??= document.createElement('canvas').getContext('2d');
  const g = TEXT_MEASURE.g;
  const lines = textLines(n.text);
  let width = 0;
  if (g) {
    g.font = fontOf(n);
    for (const line of lines) width = Math.max(width, g.measureText(line).width);
  }
  return { width: Math.max(1, Math.ceil(width)), height: Math.max(1, lines.length * n.size * n.lineHeight) };
}

function fillText(g: Surface2D, n: TextNode): void {
  g.font = fontOf(n);
  g.fillStyle = n.colour;
  g.textBaseline = 'middle';
  g.textAlign = n.align;
  const x = n.align === 'center' ? n.width / 2 : n.align === 'right' ? n.width : 0;
  const step = n.size * n.lineHeight;
  textLines(n.text).forEach((line, i) => g.fillText(line, x, (i + 0.5) * step));
}

export function fontsOf(nodes: readonly CanvasNode[]): string[] {
  const out = new Set<string>();
  for (const n of nodes) if (n.kind === 'text') out.add(fontOf({ weight: n.weight, size: 16, font: n.font }));
  return Array.from(out);
}

export async function fontsReady(nodes: readonly CanvasNode[]): Promise<void> {
  const specs = fontsOf(nodes);
  if (!specs.length || typeof document === 'undefined' || !document.fonts) return;
  await Promise.all(specs.map((s) => document.fonts.load(s).catch(() => [])));
}

function fillShape(g: Surface2D, n: ShapeNode, area: Area | null = null): void {
  if (n.shape === 'polygon') {
    fillRegion(g, n, area);
    return;
  }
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

export function drawNode(g: Surface2D, node: CanvasNode, images: ImageLookup, area: Area | null = null): void {
  g.save();
  g.translate(node.x, node.y);
  if (node.rotation) g.rotate(node.rotation * RAD);
  g.scale(node.scaleX, node.scaleY);
  g.globalAlpha = node.alpha ?? 1;
  if (node.blend && node.blend !== 'normal') g.globalCompositeOperation = node.blend;
  if (node.kind === 'line') strokeLine(g, node);
  else if (node.kind === 'shape') fillShape(g, node, area);
  else if (node.kind === 'text') fillText(g, node);
  else {
    const src = images.image(node.kind === 'image' ? node.asset.$media : node.render.$media);
    if (src) g.drawImage(src, 0, 0, node.width, node.height);
  }
  g.restore();
}

export function drawNodes(g: Surface2D, nodes: readonly CanvasNode[], images: ImageLookup, over: Overrides | null = null, area: Area | null = null): void {
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  for (const n of nodes) if (!n.hidden) drawNode(g, applied(n, over), images, area);
}

export interface PaintLayer {
  g: Surface2D;
  flush(): void;
  clear(): void;
}

export const blended = (n: Readonly<CanvasNode>): boolean => !!n.blend && n.blend !== 'normal';

export function composeNodes(g: Surface2D, layer: PaintLayer, nodes: readonly CanvasNode[], images: ImageLookup, over: Overrides | null, area: Area | null): void {
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  layer.g.imageSmoothingEnabled = true;
  layer.g.imageSmoothingQuality = 'high';
  let dirty = false;
  for (const raw of nodes) {
    if (raw.hidden) continue;
    const n = applied(raw, over);
    if (blended(n)) {
      if (dirty) {
        layer.flush();
        layer.clear();
        dirty = false;
      }
      drawNode(g, n, images, area);
    } else {
      drawNode(layer.g, n, images, area);
      dirty = true;
    }
  }
  if (dirty) layer.flush();
}

export function hasErase(nodes: readonly CanvasNode[]): boolean {
  for (const n of nodes) if ((n.kind === 'line' || n.kind === 'shape') && n.erase) return true;
  return false;
}

export function drawMaskStrokes(g: Surface2D, strokes: readonly MaskStroke[], colour = '#ffffff', area: Area | null = null): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of strokes) {
    if (s.points.length < 4) continue;
    g.save();
    g.lineWidth = s.size;
    g.globalAlpha = 1;
    g.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
    g.strokeStyle = colour;
    g.fillStyle = colour;
    if (s.fill) {
      const f = s.feather ?? 0;
      const pad = f * 3 + 2;
      const w = area?.width ?? 0;
      const h = area?.height ?? 0;
      fillFeathered(g, regionPath(s.points, s.invert === true, { x: -pad, y: -pad, w: w + pad * 2, h: h + pad * 2 }), 'evenodd', f, w + h + pad * 4);
    } else {
      strokePath(g, s.points);
      g.stroke();
    }
    g.restore();
  }
}

export function drawOutpaint(g: Surface2D, area: Area, content: { x: number; y: number; width: number; height: number }, colour: string): void {
  const p = new Path2D();
  p.rect(0, 0, area.width, area.height);
  p.rect(content.x, content.y, content.width, content.height);
  g.save();
  g.fillStyle = colour;
  g.fill(p, 'evenodd');
  g.restore();
}

export function mediaIds(nodes: readonly CanvasNode[]): string[] {
  const out = new Set<string>();
  for (const n of nodes) {
    if (n.kind === 'image') out.add(n.asset.$media);
    else if (n.kind === 'model') out.add(n.render.$media);
  }
  return Array.from(out);
}
