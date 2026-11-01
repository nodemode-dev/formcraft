import type { Media } from '../../io/api';

export interface CanvasDropper {
  files(files: File[], x: number, y: number): Promise<boolean> | boolean;
  media(media: Media[], x: number, y: number): Promise<boolean> | boolean;
}

let canvas: CanvasDropper | null = null;

export const registerCanvasDrop = (drop: CanvasDropper | null): void => {
  canvas = drop;
};

export const canvasDrop = (): CanvasDropper | null => canvas;
