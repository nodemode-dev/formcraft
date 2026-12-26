import { commands } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { studios, type Studio } from '../engine/studios';
import { el, escapeHtml, setAttr, setHidden, setText } from './dom';
import { onLanguage, relabel, t } from './i18n';
import { icon } from './icons';
import { onWindowResize } from './typing';

export const DESCRIBE: Record<string, string> = {
  create: 'Generate images, video, audio, 3D and worlds from a prompt.',
  image: 'Make a picture from a prompt or a reference.',
  video: 'Turn a prompt or a picture into a short clip.',
  audio: 'Make music, sound effects and voice.',
  object: 'Turn a picture into a textured 3D model.',
  world: 'Turn a picture into a 3D world you can walk through.',
  canvas: 'Compose and retouch pictures on a 2D canvas.',
  scene: 'Stage models, lights and cameras in 3D, then render a shot.',
  board: 'Gather references and ideas on a free-form board.',
  edit: 'Cut clips and sound together on a timeline.',
  angles: 'See one picture from a new camera angle.',
  'remove-background': 'Cut a subject out of its background.',
  'remove-region': 'Erase part of a picture and fill the gap.',
  'frame-extractor': 'Pull still frames out of a video.',
  'background-change': 'Put a subject in a new setting.',
  storyboard: 'Plan shots and lay them out in order.',
  'mesh-tools': 'Split a 3D model into parts or rebuild its mesh.',
  library: 'Everything you made or brought in, on this computer.',
};

export const MENU_ID = 'tool-menu';

interface Entry { cmd: string; s: Studio }

function commandOf(s: Studio): string {
  if (s.kind === 'tool') return `tool-${s.id}`;
  if (s.kind === 'library') return 'library';
  return s.parent ? `page-${s.id}` : `studio-${s.id}`;
}

function entries(): { left: Entry[]; right: Entry[] } {
  const left: Entry[] = [];
  for (const root of studios.roots().filter((s) => s.kind === 'studio')) {
    const pages = studios.pages(root.id);
    if (pages.length) for (const p of pages) left.push({ cmd: commandOf(p), s: p });
    else left.push({ cmd: commandOf(root), s: root });
  }
  const right = studios.all().filter((s) => s.kind === 'tool' || s.kind === 'library').map((s) => ({ cmd: commandOf(s), s }));
  return { left, right };
}

function row(e: Entry): string {
  const name = escapeHtml(e.s.label);
  const line = escapeHtml(DESCRIBE[e.s.id] ?? '');
  return (
    `<button class="fc-tm-item" type="button" role="menuitem" data-cmd="${escapeHtml(e.cmd)}"><span class="fc-tm-icon">${icon(e.s.icon, 18)}</span>` +
    `<span class="fc-tm-text"><span class="fc-tm-name" data-en="${name}">${escapeHtml(t(e.s.label))}</span><span class="fc-tm-line" data-en="${line}">${escapeHtml(t(DESCRIBE[e.s.id] ?? ''))}</span></span>` +
    `<kbd class="cv-key fc-tm-key" data-keys="${escapeHtml(e.cmd)}" hidden></kbd></button>`
  );
}

function col(title: string, list: Entry[]): string {
  return `<div class="fc-tm-col" role="group" aria-label="${escapeHtml(t(title))}"><div class="fc-tm-head" data-en="${escapeHtml(title)}">${escapeHtml(t(title))}</div>${list.map(row).join('')}</div>`;
}

class ToolMenu {
  readonly panel: HTMLElement;
  private back: HTMLElement | null = null;

  constructor(private readonly anchor: HTMLElement) {
    const { left, right } = entries();
    this.panel = el(
      `<div class="fc-tm" role="menu" tabindex="-1" aria-label="${escapeHtml(t('All studios and tools'))}" hidden>` +
        `<div class="fc-tm-top"><button class="fc-tm-home" type="button" data-cmd="home">${icon('home', 16)}<span data-en="Home">${escapeHtml(t('Home'))}</span><kbd class="cv-key" data-keys="home" hidden></kbd></button>` +
        `<span class="fc-tm-hint" data-en="Every studio and tool. Search commands finds them too.">${escapeHtml(t('Every studio and tool. Search commands finds them too.'))}</span></div>` +
        `<div class="fc-tm-cols">${col('Studios', left)}${col('Tools', right)}</div></div>`,
    );
    document.getElementById('overlay-root')?.appendChild(this.panel);
    this.panel.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
      if (!id) return;
      this.close(false);
      void commands.run(id);
    });
    this.panel.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('pointerdown', (e) => {
      if (this.isOpen && !this.panel.contains(e.target as Node) && !this.anchor.contains(e.target as Node)) this.close(false);
    }, true);
    onWindowResize(() => this.close(false), () => undefined);
    shortcuts.on('change', () => this.paintKeys());
    onLanguage(() => relabel(this.panel));
    this.paintKeys();
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    this.back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const r = this.anchor.getBoundingClientRect();
    const top = r.height ? r.bottom + 4 : 40;
    this.panel.style.left = `${Math.max(4, Math.round(r.left))}px`;
    this.panel.style.top = `${Math.round(top)}px`;
    setAttr(this.anchor, 'aria-expanded', 'true');
    setHidden(this.panel, false);
    const active = this.panel.querySelector<HTMLElement>(`[data-cmd="${CSS.escape(activeCmd())}"]`);
    for (const n of Array.from(this.panel.querySelectorAll<HTMLElement>('.fc-tm-item'))) n.classList.toggle('is-active', n === active);
    (active ?? this.panel.querySelector<HTMLElement>('.fc-tm-item'))?.focus({ preventScroll: true });
  }

  close(restore = true): void {
    if (!this.isOpen) return;
    setHidden(this.panel, true);
    setAttr(this.anchor, 'aria-expanded', 'false');
    if (restore && this.back?.isConnected) this.back.focus({ preventScroll: true });
    this.back = null;
  }

  private paintKeys(): void {
    for (const k of Array.from(this.panel.querySelectorAll<HTMLElement>('[data-keys]'))) {
      const label = shortcuts.label(k.dataset.keys ?? '');
      setText(k, label);
      setHidden(k, !label);
    }
  }

  private onKey(e: KeyboardEvent): void {
    const items = Array.from(this.panel.querySelectorAll<HTMLElement>('button[data-cmd]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n]?.focus();
    }
  }
}

function activeCmd(): string {
  const s = studios.get(studios.active);
  return s ? commandOf(s) : '';
}

let menu: ToolMenu | null = null;

export function mountToolMenu(anchor: HTMLElement): void {
  if (menu) return;
  menu = new ToolMenu(anchor);
  setAttr(anchor, 'aria-haspopup', 'menu');
  setAttr(anchor, 'aria-expanded', 'false');
  commands.register({ id: MENU_ID, label: 'All studios and tools...', group: 'Go', description: 'Open the menu of every studio and tool', run: () => menu?.toggle() });
  const label = (): void => {
    const keys = shortcuts.label(MENU_ID);
    const name = t('All studios and tools');
    anchor.title = keys ? `${name} (${keys})` : name;
    setAttr(anchor, 'aria-label', name);
    for (const b of Array.from(document.querySelectorAll<HTMLElement>('.fc-sw[data-studio]'))) {
      const s = studios.get(b.dataset.studio ?? '');
      if (!s) continue;
      const k = shortcuts.label(commandOf(s));
      const line = DESCRIBE[s.id] ? `\n${t(DESCRIBE[s.id])}` : '';
      b.removeAttribute('data-en-title');
      b.title = `${t(s.label)}${k ? ` (${k})` : ''}${line}`;
    }
  };
  label();
  shortcuts.on('change', label);
  onLanguage(label);
}
