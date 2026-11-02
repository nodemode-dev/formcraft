import { blankBoard } from '../../engine/board/doc';
import { blankEdit } from '../../engine/edit/doc';
import { blankScene } from '../../engine/scene/doc';
import type { ProjectDoc, ProjectKind } from '../../io/api-projects';

export interface ProjectKindDef {
  kind: ProjectKind;
  label: string;
  icon: string;
  studio: string;
  blurb: string;
  ready: boolean;
}

export const KINDS: readonly ProjectKindDef[] = [
  { kind: 'storyboard', label: 'Storyboard', icon: 'storyboard', studio: 'storyboard', blurb: 'Shots in order with dialogue, action and timing.', ready: true },
  { kind: 'canvas', label: 'Canvas', icon: 'canvas', studio: 'canvas', blurb: 'Layers, brushes and retouching on a 2D page.', ready: true },
  { kind: 'scene', label: 'Scene', icon: 'scene', studio: 'scene', blurb: 'Models, lights and cameras staged in 3D.', ready: true },
  { kind: 'board', label: 'Board', icon: 'board', studio: 'board', blurb: 'References and ideas on a free-form board.', ready: true },
  { kind: 'edit', label: 'Edit', icon: 'edit', studio: 'edit', blurb: 'Clips and sound cut together on a timeline.', ready: true },
];

export function kindDef(kind: string): ProjectKindDef {
  const known = KINDS.find((k) => k.kind === kind);
  if (known) return known;
  const label = kind ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}` : 'Project';
  return { kind: kind as ProjectKind, label, icon: 'newFile', studio: '', blurb: '', ready: false };
}

export function blankDoc(kind: ProjectKind): ProjectDoc {
  if (kind === 'scene') return blankScene() as unknown as ProjectDoc;
  if (kind === 'board') return blankBoard() as unknown as ProjectDoc;
  if (kind === 'edit') return blankEdit() as unknown as ProjectDoc;
  return kind === 'storyboard' ? { version: 1, selected: null, shots: [] } : {};
}
