import { Emitter } from '../../engine/emitter';
import { studios } from '../../engine/studios';
import { ApiError } from '../../io/api';
import { patchProject, type ProjectKind, type ProjectSummary } from '../../io/api-projects';
import { t } from '../i18n';
import { toast } from '../toasts';
import { kindDef } from './kinds';
import { projectStore, summaryOf } from './store';

export type ProjectOpener = (project: ProjectSummary) => void | Promise<void>;

const openers = new Map<string, ProjectOpener>();
const pending = new Map<string, ProjectSummary>();
const emitter = new Emitter<{ shown: [project: ProjectSummary] }>();

export function registerProjectOpener(kind: ProjectKind, fn: ProjectOpener): () => void {
  openers.set(kind, fn);
  return () => {
    if (openers.get(kind) === fn) openers.delete(kind);
  };
}

export function takePendingProject(kind: ProjectKind): ProjectSummary | null {
  const found = pending.get(kind) ?? null;
  pending.delete(kind);
  return found;
}

export const onProjectShown = (fn: (project: ProjectSummary) => void): (() => void) => emitter.on('shown', fn);

export async function showProject(project: ProjectSummary): Promise<boolean> {
  const def = kindDef(project.kind);
  if (!def.ready || !def.studio || !studios.get(def.studio)) {
    toast(t('This project needs {studio}, which arrives in a later phase.').replace('{studio}', t(def.label)), 'info', { key: `project-later:${project.kind}` });
    return false;
  }
  const summary = summaryOf(project);
  try {
    await patchProject(project.id, { opened: true });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      projectStore.remove(project.id);
      toast(t('That project is no longer there.'), 'warning', { key: 'project-gone' });
      return false;
    }
    toast(t('The project could not be marked as opened.'), 'warning', { key: 'project-opened-failed' });
  }
  projectStore.upsert(summary);
  pending.set(project.kind, summary);
  studios.activate(def.studio);
  emitter.emit('shown', summary);
  const open = openers.get(project.kind);
  if (open) {
    pending.delete(project.kind);
    await open(summary);
  }
  return true;
}
