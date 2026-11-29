export const BOARD_FORMAT = 1;
export const BOARD_HISTORY_LIMIT = 50;
export const NOTE_COLOUR = '#6384F4';
export const GRID_STEP = 32;

export type BoardView = 'grid' | 'canvas';
export type Density = 'compact' | 'cozy' | 'comfortable';

export const DENSITY: Readonly<Record<Density, { width: number; gap: number; min: number; max: number }>> = {
  compact: { width: 164, gap: 10, min: 2, max: 14 },
  cozy: { width: 216, gap: 14, min: 1, max: 10 },
  comfortable: { width: 280, gap: 20, min: 1, max: 8 },
};

export type ItemKind = 'image' | 'video' | 'note' | 'link' | 'colour';

export interface BoardItem {
  id: string;
  kind: ItemKind;
  asset: { $media: string } | null;
  text: string;
  url: string;
  title: string;
  colour: string;
  caption: string;
  tags: string[];
  rating: number;
  section: string | null;
  createdAt: string;
}

export interface Section {
  id: string;
  name: string;
  collapsed: boolean;
}

export type NodeKind = 'image' | 'video' | 'text' | 'group' | 'arrow';

export interface BoardNode {
  id: string;
  kind: NodeKind;
  asset: { $media: string } | null;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  parent: string | null;
  locked?: boolean;
  from?: string;
  to?: string;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface BoardDoc {
  format: typeof BOARD_FORMAT;
  view: BoardView;
  density: Density;
  sections: Section[];
  items: BoardItem[];
  nodes: BoardNode[];
  viewport: Viewport;
  snapping: boolean;
}

export type BoardEvents = {
  reset: [];
  items: [];
  sections: [];
  nodes: [];
  view: [];
  selection: [];
  history: [];
  dirty: [dirty: boolean];
};
