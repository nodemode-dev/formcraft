import { Emitter } from '../../../engine/emitter';
import { cycleShape, isSizedTool, sizeRange, stepSize, type SizedTool } from '../../../engine/canvas/geometry';
import { BRUSH_SIZE, ERASER_SIZE, MASK_SIZE, SHAPE_COLOUR, TEXT_FONTS, TEXT_SIZE, TEXT_WEIGHTS, type CanvasTool, type ShapeKind, type TextNode } from '../../../engine/canvas/types';

export type MaskMode = 'add' | 'erase';
export type TextStyle = Pick<TextNode, 'font' | 'size' | 'weight' | 'colour' | 'align' | 'lineHeight'>;

type ToolEvents = {
  tool: [tool: CanvasTool, previous: CanvasTool];
  change: [];
};

export class ToolState {
  tool: CanvasTool = 'select';
  shape: ShapeKind = 'rect';
  brushColour = '#000000';
  brushOpacity = 1;
  brushSize: number = BRUSH_SIZE.initial;
  eraserSize: number = ERASER_SIZE.initial;
  maskSize: number = MASK_SIZE.initial;
  maskMode: MaskMode = 'add';
  shapeColour: string = SHAPE_COLOUR;
  text: TextStyle = { font: TEXT_FONTS[0], size: TEXT_SIZE.initial, weight: 400, colour: '#000000', align: 'left', lineHeight: 1.2 };
  railOpen = true;

  setTextStyle(patch: Partial<TextStyle>): void {
    const next = { ...this.text, ...patch };
    const weights = TEXT_WEIGHTS[next.font] ?? [400];
    if (!weights.includes(next.weight)) next.weight = weights.reduce((a, b) => (Math.abs(b - next.weight) < Math.abs(a - next.weight) ? b : a));
    next.size = Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, Math.round(next.size) || TEXT_SIZE.initial));
    next.lineHeight = Math.min(4, Math.max(0.5, next.lineHeight || 1.2));
    if (JSON.stringify(next) === JSON.stringify(this.text)) return;
    this.text = next;
    this.emitter.emit('change');
  }

  setColour(colour: string): void {
    this.brushColour = colour;
    this.shapeColour = colour;
    this.text = { ...this.text, colour };
    this.emitter.emit('change');
  }

  setRail(open: boolean): void {
    if (open === this.railOpen) return;
    this.railOpen = open;
    this.emitter.emit('change');
  }

  private readonly emitter = new Emitter<ToolEvents>();
  private canMask: () => boolean = () => false;
  private onDenied: (() => void) | null = null;

  on<K extends keyof ToolEvents>(event: K, fn: (...args: ToolEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  bindMask(allowed: () => boolean, denied: () => void): void {
    this.canMask = allowed;
    this.onDenied = denied;
  }

  get maskAllowed(): boolean {
    return this.canMask();
  }

  setTool(next: CanvasTool): boolean {
    if (next === 'mask' && !this.canMask()) {
      this.onDenied?.();
      return false;
    }
    if (next === this.tool) return true;
    const prev = this.tool;
    this.tool = next;
    this.emitter.emit('tool', next, prev);
    this.emitter.emit('change');
    return true;
  }

  pressShape(): void {
    if (this.tool === 'shape') {
      this.shape = cycleShape(this.shape);
      this.emitter.emit('change');
      return;
    }
    this.setTool('shape');
  }

  setShape(kind: ShapeKind): void {
    this.shape = kind;
    if (this.tool !== 'shape') this.setTool('shape');
    else this.emitter.emit('change');
  }

  sizeOf(tool: SizedTool): number {
    return tool === 'brush' ? this.brushSize : tool === 'eraser' ? this.eraserSize : this.maskSize;
  }

  setSize(tool: SizedTool, value: number): void {
    const r = sizeRange(tool);
    const v = Math.min(r.max, Math.max(r.min, Math.round(Number.isFinite(value) ? value : r.initial)));
    if (this.sizeOf(tool) === v) return;
    if (tool === 'brush') this.brushSize = v;
    else if (tool === 'eraser') this.eraserSize = v;
    else this.maskSize = v;
    this.emitter.emit('change');
  }

  step(direction: 1 | -1): boolean {
    if (!isSizedTool(this.tool)) return false;
    this.setSize(this.tool, stepSize(this.tool, this.sizeOf(this.tool), direction));
    return true;
  }

  setBrush(colour: string, opacity: number): void {
    const o = Math.min(1, Math.max(0, opacity));
    if (colour === this.brushColour && o === this.brushOpacity) return;
    this.brushColour = colour;
    this.brushOpacity = o;
    this.emitter.emit('change');
  }

  setShapeColour(colour: string): void {
    if (colour === this.shapeColour) return;
    this.shapeColour = colour;
    this.emitter.emit('change');
  }

  setMaskMode(mode: MaskMode): void {
    if (mode === this.maskMode) return;
    this.maskMode = mode;
    this.emitter.emit('change');
  }

  revalidate(): void {
    if (this.tool === 'mask' && !this.canMask()) {
      const prev = this.tool;
      this.tool = 'select';
      this.emitter.emit('tool', this.tool, prev);
    }
    this.emitter.emit('change');
  }
}
