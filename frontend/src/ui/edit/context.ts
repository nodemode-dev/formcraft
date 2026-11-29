import type { EditStore } from '../../engine/edit/store';
import type { Tick } from '../../engine/edit/types';

export interface Transport {
  readonly playing: boolean;
  readonly playhead: Tick;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(t: Tick): void;
  onTick(fn: (t: Tick) => void): () => void;
  readonly range: { in: Tick | null; out: Tick | null };
  readonly looping: boolean;
  setRange(inPoint: Tick | null, outPoint: Tick | null): void;
  setLoop(on: boolean): void;
  onState(fn: () => void): () => void;
}

export interface PreviewApi {
  invalidate(): void;
  snapshotPng(): Promise<Blob | null>;
  onRender(fn: () => void): () => void;
}

export interface EditContext {
  readonly store: EditStore;
  readonly transport: Transport;
  readonly preview: PreviewApi;
  readonly exporting: () => boolean;
  addMedia(mediaIds: string[], at?: Tick): Promise<void>;
  openExport(): void;
  setStatus(text: string): void;
}

export type Dispose = () => void;

export type SlotMount = (slot: HTMLElement, ctx: EditContext) => void | Dispose | Promise<void | Dispose>;
