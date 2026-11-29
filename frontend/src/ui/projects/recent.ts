import '../../styles/projects.css';
import { ApiError, mediaThumbUrl } from '../../io/api';
import { deleteProject, type ProjectSummary } from '../../io/api-projects';
import { confirmAction } from '../dialogs';
import { el, patchList, q, setAttr, setHidden, setText, setTitle, swapMedia } from '../dom';
import { whenText } from '../home-files';
import { t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { filePathOf, saveStateOf } from './disk';
import { kindDef } from './kinds';
import { showProject } from './session';
import { projectStore } from './store';

const CLOCK_MS = 60000;

export interface RecentProjectsOptions {
  limit?: number;
  compact?: boolean;
}

let watchers = 0;

const stamp = (p: ProjectSummary): number => Math.max(Date.parse(p.openedAt ?? '') || 0, Date.parse(p.updatedAt) || 0);

export class RecentProjects {
  readonly root: HTMLElement;
  private readonly items: HTMLElement;
  private readonly empty: HTMLElement;
  private active = false;
  private clock = 0;

  constructor(private readonly opts: RecentProjectsOptions = {}) {
    this.root = el(
      `<div class="fc-rp${opts.compact ? ' is-compact' : ''}">` +
        `<div class="fc-rp-items" role="list"></div>` +
        `<p class="fc-rp-empty" hidden></p></div>`,
    );
    this.items = q(this.root, '.fc-rp-items');
    this.empty = q(this.root, '.fc-rp-empty');
    this.root.addEventListener('click', (ev) => {
      const target = ev.target instanceof Element ? ev.target : null;
      const card = target?.closest<HTMLElement>('.fc-rp-card');
      const project = card?.dataset.key ? projectStore.get(card.dataset.key) : undefined;
      if (!target || !project) return;
      if (target.closest('.fc-rp-del')) void this.remove(project);
      else if (target.closest('.fc-rp-open')) void showProject(project);
    });
    projectStore.start();
    projectStore.on(() => {
      if (this.active) this.render();
    });
    this.render();
  }

  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    window.clearInterval(this.clock);
    watchers = Math.max(0, watchers + (on ? 1 : -1));
    projectStore.watching(watchers > 0);
    if (on) {
      this.clock = window.setInterval(() => this.render(), CLOCK_MS);
      this.render();
    }
  }

  rerender(): void {
    if (this.active) this.render();
  }

  private async remove(project: ProjectSummary): Promise<void> {
    const ok = await confirmAction(
      'Delete project',
      t('Delete "{name}"? The pictures and clips it used stay in your library.').replace('{name}', project.name),
      'Delete',
      true,
    );
    if (!ok) return;
    try {
      await deleteProject(project.id);
      projectStore.remove(project.id);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('The project could not be deleted.'), 'error', { key: 'project-delete-failed' });
    }
  }

  private render(): void {
    const all = projectStore.entries();
    const rows = this.opts.limit ? all.slice(0, this.opts.limit) : all;
    patchList(this.items, rows, {
      key: (p) => p.id,
      create: (p) => this.card(p),
      update: (n, p) => this.fill(n, p),
    });
    const waiting = projectStore.state === 'idle' || projectStore.state === 'loading';
    let message = '';
    if (!rows.length) {
      if (projectStore.state === 'error') message = projectStore.error;
      else if (!waiting) message = 'No projects yet. Start one with New project.';
    }
    if (message) setText(this.empty, t(message));
    setHidden(this.empty, !message);
  }

  private card(p: ProjectSummary): HTMLElement {
    const n = el(
      `<div class="fc-rp-card" role="listitem"><button class="fc-rp-open" type="button">` +
        `<span class="fc-rp-thumb"><img class="fc-rp-img" alt="" decoding="async" draggable="false" hidden><span class="fc-rp-glyph"></span></span>` +
        `<span class="fc-rp-text"><span class="fc-rp-name"></span><span class="fc-rp-meta"></span></span></button>` +
        `<button class="cv-icon-btn fc-rp-del" type="button" data-en-title="Delete project" title="${t('Delete project')}" aria-label="${t('Delete project')}">${icon('trash', 14)}</button></div>`,
    );
    n.dataset.key = p.id;
    this.fill(n, p);
    return n;
  }

  private fill(n: HTMLElement, p: ProjectSummary): void {
    const def = kindDef(p.kind);
    setText(q(n, '.fc-rp-name'), p.name);
    const state = !filePathOf(p.id) ? 'Not saved to a file yet' : saveStateOf(p.id, false) === 'saved' ? 'Saved' : saveStateOf(p.id, false) === 'saving' ? 'Saving' : 'Edited';
    setText(q(n, '.fc-rp-meta'), `${t(def.label)} · ${whenText(stamp(p))}`);
    const save = n.querySelector<HTMLElement>('.fc-rp-save') ?? q(n, '.fc-rp-text').appendChild(el('<span class="fc-rp-save"></span>'));
    setText(save, t(state));
    setAttr(n, 'data-save', state === 'Saved' ? 'saved' : state === 'Not saved to a file yet' ? 'none' : 'edited');
    setTitle(q(n, '.fc-rp-open'), p.name);
    const glyph = q(n, '.fc-rp-glyph');
    if (glyph.dataset.icon !== def.icon) {
      glyph.dataset.icon = def.icon;
      glyph.innerHTML = icon(def.icon, 24);
    }
    const img = q<HTMLImageElement>(n, '.fc-rp-img');
    const cover = p.coverId ?? '';
    if (n.dataset.cover === cover) return;
    n.dataset.cover = cover;
    if (!cover) {
      setHidden(img, true);
      setHidden(glyph, false);
      setAttr(img, 'src', null);
      return;
    }
    swapMedia(img, mediaThumbUrl(cover))
      .then(() => {
        if (n.dataset.cover !== cover) return;
        setHidden(img, false);
        setHidden(glyph, true);
      })
      .catch(() => {
        if (n.dataset.cover !== cover) return;
        setHidden(img, true);
        setHidden(glyph, false);
      });
  }
}
