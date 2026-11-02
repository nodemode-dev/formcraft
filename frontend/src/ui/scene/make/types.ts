import type { Media } from '../../../io/api';

export type MakeKind = 'object' | 'character' | 'world';
export type RigMode = 'provider' | 'fit';

export interface Spot {
  x: number;
  y: number;
  z: number;
}

export interface MakeSpec {
  kind: MakeKind;
  prompt: string;
  modelId: string;
  picture: Media | null;
  fromFrame: boolean;
  size: number | null;
  rig: RigMode;
  hand?: { of: string; side: 'right' | 'left' } | null;
}

export type Phase = 'queued' | 'running' | 'rigging' | 'fitting' | 'placing' | 'done' | 'failed' | 'cancelled';

export const KIND_LABEL: Record<MakeKind, string> = { object: 'object', character: 'character', world: 'world' };
