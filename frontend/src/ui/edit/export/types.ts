import type { Rational } from '../../../engine/edit/types';
import type { EditFormat, EditQuality } from '../../../io/api-edit';
import type { Media } from '../../../io/api';

export type ExportPath = 'window' | 'engine';

export interface ExportSettings {
  format: EditFormat;
  quality: EditQuality;
  audio: boolean;
  disk: boolean;
  library: boolean;
}

export interface ExportPlan extends ExportSettings {
  width: number;
  height: number;
  fps: Rational;
  frames: number;
  name: string;
  path: ExportPath;
  videoCodec: string;
  audioCodec: string | null;
}

export interface AudioSlice {
  start: number;
  left: Float32Array;
  right: Float32Array;
}

export interface Finished {
  blob: Blob | null;
  media: Media | null;
}

export interface ExportSink {
  readonly path: ExportPath;
  addFrame(canvas: OffscreenCanvas, index: number): Promise<void>;
  addAudio(slice: AudioSlice): Promise<void>;
  finish(): Promise<Finished>;
  abort(): Promise<void>;
}

export class Cancelled extends Error {
  constructor() {
    super('The export was stopped.');
    this.name = 'Cancelled';
  }
}

export const isCancel = (err: unknown): boolean => err instanceof Cancelled || (err instanceof DOMException && err.name === 'AbortError');

export interface Progress {
  percent: number;
  note: string;
}
