import { request } from '../../io/api';
import type { ProjectSummary } from '../../io/api-projects';
import { t } from '../i18n';
import { toast } from '../toasts';
import { showProject } from './session';
import { projectStore } from './store';

export interface Demo { id: string; title: string; blurb?: string; studio?: string; minutes?: number; cover?: string }

let cached: Promise<Demo[]> | null = null;

export function listDemos(): Promise<Demo[]> {
  cached ??= request<{ demos?: Demo[] } | Demo[]>('GET', '/demos')
    .then((raw) => (Array.isArray(raw) ? raw : raw?.demos ?? []).filter((d) => d && typeof d.id === 'string' && typeof d.title === 'string'))
    .catch(() => {
      cached = null;
      return [];
    });
  return cached;
}

export async function openDemo(id: string): Promise<boolean> {
  try {
    const res = await request<{ project?: ProjectSummary } & Partial<ProjectSummary>>('POST', `/demos/${encodeURIComponent(id)}/open`);
    const p = res.project ?? (res.id && res.kind ? (res as ProjectSummary) : null);
    if (!p) throw new Error(t('This demo could not be opened.'));
    projectStore.upsert(p);
    return await showProject(p);
  } catch (err) {
    toast(err instanceof Error ? err.message : t('This demo could not be opened.'), 'error', { key: 'demo-open' });
    return false;
  }
}

export async function openDemoFor(studio: string): Promise<boolean> {
  const list = await listDemos();
  const pick = list.find((d) => d.studio === studio) ?? list[0];
  if (!pick) {
    toast(t('No demo is installed.'), 'info', { key: 'demo-open' });
    return false;
  }
  return openDemo(pick.id);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-demo-for]') : null;
    if (b?.dataset.demoFor) void openDemoFor(b.dataset.demoFor);
  });
}
