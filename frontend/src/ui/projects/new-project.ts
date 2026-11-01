import '../../styles/projects.css';
import { ApiError } from '../../io/api';
import { createProject, type ProjectKind } from '../../io/api-projects';
import { Dialog } from '../dialogs';
import { el, escapeHtml, setAttr, setClass, setDisabled } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { KINDS, blankDoc, kindDef } from './kinds';
import { showProject } from './session';

const NAME_MAX = 120;

const later = (label: string): string => t('Arrives with {studio}').replace('{studio}', t(label));
const defaultName = (kind: ProjectKind): string => t('Untitled {kind}').replace('{kind}', t(kindDef(kind).label).toLowerCase());

class NewProjectDialog extends Dialog {
  private readonly list = el('<div class="fc-np-kinds" role="radiogroup"></div>');
  private readonly input = el<HTMLInputElement>(`<input class="cv-input" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off">`);
  private readonly make: HTMLButtonElement;
  private readonly rows = new Map<ProjectKind, HTMLButtonElement>();
  private kind: ProjectKind = 'storyboard';
  private edited = false;
  private busy = false;

  constructor() {
    super('New project', 460);
    for (const def of KINDS) {
      const row = el<HTMLButtonElement>(
        `<button class="fc-np-kind${def.ready ? '' : ' is-later'}" type="button" role="radio" aria-checked="false" data-kind="${def.kind}"${def.ready ? '' : ' disabled'}>` +
          `<span class="fc-np-kind-icon">${icon(def.icon, 20)}</span>` +
          `<span class="fc-np-kind-text"><span class="fc-np-kind-title" data-en="${escapeHtml(def.label)}">${escapeHtml(t(def.label))}</span>` +
          `<span class="fc-np-kind-sub" data-en="${escapeHtml(def.blurb)}">${escapeHtml(t(def.blurb))}</span></span>` +
          `<span class="fc-np-kind-tag"${def.ready ? ' hidden' : ''}>${def.ready ? '' : escapeHtml(later(def.label))}</span></button>`,
      );
      this.rows.set(def.kind, row);
      this.list.appendChild(row);
    }
    this.list.setAttribute('aria-label', t('Project type'));
    this.body.appendChild(this.list);
    this.field('Name', this.input);
    this.button('Cancel', 'ghost', () => this.close());
    this.make = this.button('Create', 'primary', () => void this.create());
    this.list.addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLButtonElement>('.fc-np-kind');
      if (row && !row.disabled) this.pick(row.dataset.kind as ProjectKind);
    });
    this.list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const ready = KINDS.filter((k) => k.ready);
      if (ready.length < 2) return;
      e.preventDefault();
      const at = ready.findIndex((k) => k.kind === this.kind);
      const next = ready[(at + (e.key === 'ArrowDown' ? 1 : ready.length - 1)) % ready.length];
      this.pick(next.kind);
      this.rows.get(next.kind)?.focus();
    });
    this.input.addEventListener('input', () => {
      this.edited = true;
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      void this.create();
    });
  }

  show(): void {
    if (this.isOpen) return;
    this.edited = false;
    this.pick(KINDS.find((k) => k.ready)?.kind ?? 'storyboard');
    this.input.value = defaultName(this.kind);
    this.busyState(false);
    this.open(this.input);
    this.input.select();
  }

  private pick(kind: ProjectKind): void {
    this.kind = kind;
    for (const [k, row] of this.rows) {
      const on = k === kind;
      setAttr(row, 'aria-checked', String(on));
      setAttr(row, 'tabindex', on ? '0' : '-1');
      setClass(row, 'is-selected', on);
    }
    if (!this.edited) this.input.value = defaultName(kind);
  }

  private busyState(on: boolean): void {
    this.busy = on;
    setDisabled(this.make, on);
    setAttr(this.frame, 'aria-busy', on ? 'true' : null);
  }

  private async create(): Promise<void> {
    if (this.busy) return;
    const name = this.input.value.trim() || defaultName(this.kind);
    this.busyState(true);
    try {
      const project = await createProject({ kind: this.kind, name, doc: blankDoc(this.kind) });
      this.close();
      await showProject(project);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('The project could not be created.'), 'error', { key: 'project-create-failed' });
    } finally {
      this.busyState(false);
    }
  }
}

let dialog: NewProjectDialog | null = null;

export function newProject(): void {
  dialog ??= new NewProjectDialog();
  dialog.show();
}
