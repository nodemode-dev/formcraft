import type { BoardStore } from '../../../engine/board/store';
import type { BoardNode, Viewport } from '../../../engine/board/types';

export type PortEvent = 'nodes' | 'history' | 'reset' | 'view' | 'selection';

export interface CanvasPort {
  nodes(): readonly BoardNode[];
  viewport(): Viewport;
  snapping(): boolean;
  selection(): ReadonlySet<string>;
  canUndo(): boolean;
  canRedo(): boolean;
  commit(next: BoardNode[]): void;
  select(ids: readonly string[]): void;
  setViewport(v: Viewport): void;
  setSnapping(on: boolean): void;
  undo(): void;
  redo(): void;
  on(event: PortEvent, fn: () => void): () => void;
}

export function portFromStore(store: BoardStore): CanvasPort {
  return {
    nodes: () => store.nodes,
    viewport: () => store.viewport,
    snapping: () => store.snapping,
    selection: () => store.nodeSelection,
    canUndo: () => store.canUndo,
    canRedo: () => store.canRedo,
    commit: (next) => {
      store.edit((list) => {
        list.splice(0, list.length, ...next);
      });
    },
    select: (ids) => store.selectNodes(ids, 'set'),
    setViewport: (v) => store.setViewport(v),
    setSnapping: (on) => store.setSnapping(on),
    undo: () => void store.undo(),
    redo: () => void store.redo(),
    on: (event, fn) => store.on(event, fn),
  };
}
