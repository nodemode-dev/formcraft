import type { Media } from '../../../io/api';

export type OutputKind = 'still' | 'video';
export type Phase = 'capturing' | 'recording' | 'saving' | 'stopping';
export type EncodePath = 'window' | 'engine';

export interface Artifact {
  readonly kind: OutputKind;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly via: EncodePath | null;
  readonly blob: Blob | null;
  readonly depth: DepthArtifact | null;
  readonly mask: DepthArtifact | null;
  media: Media | null;
  commit(): void;
}

export interface DepthArtifact {
  readonly name: string;
  readonly blob: Blob | null;
  media: Media | null;
}

export interface Run {
  readonly kind: OutputKind;
  readonly signal: AbortSignal;
  phase(phase: Phase, done?: number, total?: number): void;
}

export interface Finished {
  readonly blob: Blob | null;
  readonly media: Media | null;
}

export interface FrameSink {
  readonly path: EncodePath;
  add(rgba: Uint8ClampedArray, index: number): Promise<number>;
  finish(): Promise<Finished>;
  abort(): Promise<void>;
}

export class Cancelled extends Error {
  constructor() {
    super('The render was stopped.');
    this.name = 'Cancelled';
  }
}

export function isCancel(err: unknown): boolean {
  return err instanceof Cancelled || (err instanceof DOMException && err.name === 'AbortError');
}

export function checkRun(run: Run): void {
  if (run.signal.aborted) throw new Cancelled();
}

export class Stalled extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Stalled';
  }
}

export function guard<T>(work: Promise<T>, signal: AbortSignal | null, ms: number, stalled: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      work.catch(() => undefined);
      reject(new Cancelled());
      return;
    }
    const stop = (): void => {
      window.clearTimeout(timer);
      reject(new Cancelled());
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      reject(new Stalled(stalled));
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
    work.then(
      (value) => {
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        resolve(value);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        reject(err);
      },
    );
  });
}
