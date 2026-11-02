export type PackKind = 'character' | 'set' | 'sky';
export type PackState = 'missing' | 'partial' | 'installed';
export type Facing = '+z' | '-z' | '+x' | '-x';

export interface PackItem {
  id: string;
  kind: PackKind;
  name: string;
  description: string;
  bytes: number;
  installed: boolean;
  file: string;
  licence: string;
  author: string;
  source: string;
  credit: string;
  rig: string | null;
  facing: Facing;
  ground: 'min' | 'zero';
  scale: number | null;
  height: number | null;
  hideNodes: string[];
  walk: [number, number, number] | null;
}

export interface PackInfo {
  name: string;
  version: string;
  state: PackState;
  bytes: number;
  installedBytes: number;
  installing: boolean;
  items: PackItem[];
}

export const PACK_PREFIX = 'pack:';

export const isPackId = (id: string): boolean => id.startsWith(PACK_PREFIX);
export const packKey = (itemId: string): string => `${PACK_PREFIX}${itemId}`;
export const itemIdOf = (kitId: string): string => kitId.slice(PACK_PREFIX.length);
