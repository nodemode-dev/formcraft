import '../../styles/projects.css';
import { commands } from '../../engine/commands';
import { ApiError } from '../../io/api';
import { createProject, type ProjectKind } from '../../io/api-projects';
import { Dialog } from '../dialogs';
import { el, escapeHtml, setAttr, setClass, setDisabled, setText } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { KINDS, blankDoc, kindDef } from './kinds';
import { showProject } from './session';

const NAME_MAX = 120;
const LAST_KEY = 'formcraft.newProject.last';

interface MakeDef { id: string; label: string; icon: string; blurb: string; page?: string; kind?: ProjectKind; ready: boolean }

const PAGE_MAKES: readonly MakeDef[] = [
  { id: 'image', page: 'image', label: 'Image', icon: 'image', blurb: 'Describe a picture and generate it.', ready: true },
  { id: 'video', page: 'video', label: 'Video', icon: 'video', blurb: 'Turn a prompt or a picture into a clip.', ready: true },
  { id: 'audio', page: 'audio', label: 'Audio', icon: 'audio', blurb: 'Make a song, a sound effect or a voice.', ready: true },
  { id: 'object', page: 'object', label: '3D model', icon: 'cube', blurb: 'Turn a picture into a textured model.', ready: true },
];

const fromKind = (kind: ProjectKind, label?: string): MakeDef => {
  const d = kindDef(kind);
  return { id: kind, kind, label: label ?? d.label, icon: d.icon, blurb: d.blurb, ready: d.ready };
};

const MAKES: readonly MakeDef[] = [
  ...PAGE_MAKES,
  fromKind('scene', '3D scene'),
  { id: 'world', page: 'world', label: 'World', icon: 'globe', blurb: 'Turn a picture into a world you can walk.', ready: true },
  ...(['canvas', 'board', 'edit', 'storyboard'] as const).filter((k) => KINDS.some((d) => d.kind === k)).map((k) => fromKind(k)),
];

function lastUsed(): string {
  try {
    return localStorage.getItem(LAST_KEY) ?? '';
  } catch {
    return '';
  }
}

function remember(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    return;
  }
}

const later = (label: string): string => t('Arrives with {studio}').replace('{studio}', t(label));
const defaultName = (def: MakeDef): string => t('Untitled {kind}').replace('{kind}', t(def.label).toLowerCase());

class NewProjectDialog extends Dialog {
  private readonly list = el('<div class="fc-np-kinds" role="radiogroup"></div>');
  private readonly input = el<HTMLInputElement>(`<input class="cv-input" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off">`);
  private readonly make: HTMLButtonElement;
  private readonly rows = new Map<string, HTMLButtonElement>();
  private def: MakeDef = MAKES[0];
  private edited = false;
  private busy = false;

  constructor() {
    super('New project', 640);
    for (const def of MAKES) {
      const row = el<HTMLButtonElement>(
        `<button class="fc-np-kind${def.ready ? '' : ' is-later'}" type="button" role="radio" aria-checked="false" data-kind="${def.id}"${def.ready ? '' : ' disabled'}>` +
          `<span class="fc-np-kind-icon">${icon(def.icon, 20)}</span>` +
          `<span class="fc-np-kind-text"><span class="fc-np-kind-title" data-en="${escapeHtml(def.label)}">${escapeHtml(t(def.label))}</span>` +
          `<span class="fc-np-kind-sub" data-en="${escapeHtml(def.blurb)}">${escapeHtml(t(def.blurb))}</span></span>` +
          `<span class="fc-np-kind-tag"${def.ready ? ' hidden' : ''}>${def.ready ? '' : escapeHtml(later(def.label))}</span></button>`,
      );
      this.rows.set(def.id, row);
      this.list.appendChild(row);
    }
    this.list.setAttribute('aria-label', t('Project type'));
    this.body.appendChild(this.list);
    this.field('Name', this.input);
    this.button('Cancel', 'ghost', () => this.close());
    this.make = this.button('Create', 'primary', () => void this.create());
    this.list.addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLButtonElement>('.fc-np-kind');
      if (row && !row.disabled) this.pick(row.dataset.kind ?? '');
    });
    this.list.addEventListener('dblclick', (e) => {
      const row = (e.target as Element).closest<HTMLButtonElement>('.fc-np-kind');
      if (row && !row.disabled) void this.create();
    });
    this.list.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const ready = MAKES.filter((k) => k.ready);
      if (ready.length < 2) return;
      e.preventDefault();
      const at = ready.findIndex((k) => k.id === this.def.id);
      const next = ready[(at + step + ready.length) % ready.length];
      this.pick(next.id);
      this.rows.get(next.id)?.focus();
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
    const last = MAKES.find((k) => k.id === lastUsed() && k.ready) ?? MAKES.find((k) => k.ready) ?? MAKES[0];
    this.pick(last.id);
    this.busyState(false);
    this.open(this.def.page ? this.rows.get(this.def.id) : this.input);
    if (!this.def.page) this.input.select();
  }

  private pick(id: string): void {
    this.def = MAKES.find((k) => k.id === id) ?? this.def;
    for (const [k, row] of this.rows) {
      const on = k === this.def.id;
      setAttr(row, 'aria-checked', String(on));
      setAttr(row, 'tabindex', on ? '0' : '-1');
      setClass(row, 'is-selected', on);
    }
    const page = !!this.def.page;
    this.input.disabled = page;
    setAttr(this.input, 'placeholder', page ? t('Results are kept in your library') : null);
    if (page) this.input.value = '';
    else if (!this.edited) this.input.value = defaultName(this.def);
    setText(this.make, t(page ? 'Open' : 'Create'));
  }

  private busyState(on: boolean): void {
    this.busy = on;
    setDisabled(this.make, on);
    setAttr(this.frame, 'aria-busy', on ? 'true' : null);
  }

  private async create(): Promise<void> {
    if (this.busy) return;
    const def = this.def;
    remember(def.id);
    if (def.page) {
      this.close();
      await commands.run(`page-${def.page}`);
      return;
    }
    if (!def.kind) return;
    const name = this.input.value.trim() || defaultName(def);
    this.busyState(true);
    try {
      const project = await createProject({ kind: def.kind, name, doc: blankDoc(def.kind) });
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
