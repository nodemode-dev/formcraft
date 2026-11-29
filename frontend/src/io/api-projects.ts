import { request, type RequestOptions } from './api';

export type ProjectKind = 'storyboard' | 'canvas' | 'scene' | 'board' | 'edit';

export interface MediaRef { $media: string }

export type ProjectDoc = Record<string, unknown>;

export interface ProjectSummary {
  id: string;
  kind: ProjectKind;
  name: string;
  coverId: string | null;
  filePath: string | null;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
}

export interface Project<D = ProjectDoc> extends ProjectSummary { doc: D }

export interface NewProject<D = ProjectDoc> { kind: ProjectKind; name: string; doc: D }
export interface ProjectReplace<D = ProjectDoc> { name: string; doc: D }
export interface ProjectPatch { name?: string; coverId?: string | null; opened?: true }

export const listProjects = (kind?: ProjectKind, opts?: RequestOptions): Promise<{ projects: ProjectSummary[] }> =>
  request('GET', kind ? `/projects?kind=${encodeURIComponent(kind)}` : '/projects', undefined, opts);

export const createProject = <D = ProjectDoc>(body: NewProject<D>): Promise<Project<D>> => request('POST', '/projects', body);

export const getProject = <D = ProjectDoc>(id: string, opts?: RequestOptions): Promise<Project<D>> =>
  request('GET', `/projects/${encodeURIComponent(id)}`, undefined, opts);

export const saveProject = <D = ProjectDoc>(id: string, body: ProjectReplace<D>, opts?: RequestOptions): Promise<Project<D>> =>
  request('PUT', `/projects/${encodeURIComponent(id)}`, body, opts);

export const patchProject = <D = ProjectDoc>(id: string, patch: ProjectPatch): Promise<Project<D>> =>
  request('PATCH', `/projects/${encodeURIComponent(id)}`, patch);

export const deleteProject = (id: string): Promise<{ deleted: boolean }> => request('DELETE', `/projects/${encodeURIComponent(id)}`);

export const exportProject = (id: string, path: string | null = null, overwrite = false, remember = true): Promise<{ path: string }> =>
  request('POST', `/projects/${encodeURIComponent(id)}/export`, { path, overwrite, remember });

export const importProjectFile = (file: File): Promise<Project> => {
  const form = new FormData();
  form.append('file', file, file.name);
  return request('POST', '/projects/import', form);
};

export const importProjectPath = (path: string): Promise<Project> => request('POST', '/projects/import', { path });

export const putProjectCover = (id: string, image: Blob, fileName = 'cover.png'): Promise<Project> => {
  const form = new FormData();
  form.append('file', image, fileName);
  return request('PUT', `/projects/${encodeURIComponent(id)}/cover`, form);
};
