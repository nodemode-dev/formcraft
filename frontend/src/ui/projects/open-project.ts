import { ApiError } from '../../io/api';
import { importProjectFile, importProjectPath, type Project } from '../../io/api-projects';
import { delayedIndicator, el } from '../dom';
import { t, tn } from '../i18n';
import { inDesktop, invokeHost } from '../prefs';
import { toast } from '../toasts';
import { showProject } from './session';

type Opened = Project & { copyOf?: string | null };

const BUSY_KEY = 'project-open-busy';
const EXTENSION = /\.fcrft$/i;

let running = 0;
let stopBusy: (() => void) | null = null;
let dismissBusy: (() => void) | null = null;
let picker: HTMLInputElement | null = null;

function beginBusy(): void {
  running++;
  if (running > 1) return;
  stopBusy = delayedIndicator(
    () => {
      dismissBusy = toast(t('Opening project...'), 'info', { key: BUSY_KEY, ms: 0 });
    },
    () => {
      dismissBusy?.();
      dismissBusy = null;
    },
  );
}

function endBusy(): void {
  running = Math.max(0, running - 1);
  if (running > 0) return;
  stopBusy?.();
  stopBusy = null;
}

const reason = (err: unknown): string => (err instanceof ApiError ? err.message : t('The project could not be opened.'));

async function bring(load: () => Promise<Opened>): Promise<Opened | null> {
  beginBusy();
  try {
    return await load();
  } catch (err) {
    toast(reason(err), 'error', { key: `project-open-failed:${reason(err)}` });
    return null;
  } finally {
    endBusy();
  }
}

async function openEach<T>(items: readonly T[], load: (item: T) => Promise<Opened>): Promise<void> {
  let last: Project | null = null;
  let added = 0;
  for (const item of items) {
    const project = await bring(() => load(item));
    if (!project) continue;
    last = project;
    added++;
    if (project.copyOf) {
      const text = t('{name} is already in your projects, so this one was added as {copy}.');
      const shown = text.replace('{name}', () => project.copyOf ?? '').replace('{copy}', () => project.name);
      toast(shown, 'info', { key: `project-copy:${project.id}` });
    }
  }
  if (!last) return;
  if (added > 1) toast(tn(added, 'Added {n} project. Opening the last one.', 'Added {n} projects. Opening the last one.'), 'info', { key: 'project-open-many' });
  await showProject(last);
}

export const isProjectFile = (file: File): boolean => EXTENSION.test(file.name);

export async function openProjectPaths(paths: readonly string[]): Promise<void> {
  const list = Array.from(new Set(paths.filter((p) => typeof p === 'string' && EXTENSION.test(p))));
  if (list.length) await openEach(list, importProjectPath);
}

export async function openProjectFiles(files: readonly File[]): Promise<void> {
  const list = files.filter(isProjectFile);
  if (list.length) await openEach(list, importProjectFile);
}

export function openDroppedProjects(files: readonly File[]): File[] {
  void openProjectFiles(files);
  return files.filter((f) => !isProjectFile(f));
}

function filePicker(): HTMLInputElement {
  if (picker) return picker;
  const input = el<HTMLInputElement>('<input type="file" accept=".fcrft" hidden tabindex="-1" aria-hidden="true">');
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void openEach([file], importProjectFile);
  });
  document.body.appendChild(input);
  picker = input;
  return input;
}

async function pickPath(): Promise<string | null> {
  const picked = await invokeHost<string | null>('pick_open_path', {
    title: t('Open project'),
    filters: [{ name: t('formcraft project'), extensions: ['fcrft'] }],
  });
  return typeof picked === 'string' && picked ? picked : null;
}

export async function openProject(): Promise<void> {
  if (!inDesktop()) {
    filePicker().click();
    return;
  }
  let path: string | null;
  try {
    path = await pickPath();
  } catch (err) {
    toast(typeof err === 'string' && err ? err : reason(err), 'error', { key: 'project-pick-failed' });
    return;
  }
  if (path) await openProjectPaths([path]);
}
