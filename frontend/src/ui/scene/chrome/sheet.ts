import { commands } from '../../../engine/commands';
import { sceneAction } from '../../../engine/scene/actions';
import { PRESETS, shortcuts } from '../../../engine/shortcuts';
import { escapeHtml, setAttr, setHtml, setText } from '../../dom';
import { onLanguage, t } from '../../i18n';
import { icon } from '../../icons';
import { keycapsHtml } from '../../keyview';
import type { SceneContext } from '../context';
import { Popover } from './popover';
import { ownTab } from './widgets';

const ORDER = ['Camera', 'Mode', 'Transform', 'View', 'Selection', 'Edit', 'File', 'Timeline'];

interface Row {
  action: string;
  label: string;
  bindings: string[];
}

function label(action: string): string {
  const cmd = commands.get(action);
  if (cmd) return t(commands.label(cmd));
  return t(sceneAction(action)?.label ?? action);
}

function collect(): Array<{ group: string; rows: Row[] }> {
  const groups = new Map<string, Row[]>();
  for (const a of shortcuts.actions('scene')) {
    if (!a.bindings.length) continue;
    const name = a.group || 'Other';
    const rows = groups.get(name) ?? [];
    rows.push({ action: a.action, label: label(a.action), bindings: a.bindings });
    groups.set(name, rows);
  }
  const rank = (g: string): number => (ORDER.includes(g) ? ORDER.indexOf(g) : ORDER.length);
  return Array.from(groups, ([group, rows]) => ({ group, rows })).sort((a, b) => rank(a.group) - rank(b.group));
}

export class Sheet {
  private readonly pop: Popover;
  private readonly body: HTMLElement;
  private readonly meta: HTMLElement;
  private button: HTMLElement | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly ctx: SceneContext) {
    this.pop = new Popover(ctx.slots.modal, { label: t('Scene shortcuts'), role: 'dialog', align: 'start', sticky: true, onClose: () => this.announce() });
    this.pop.panel.classList.add('fc-scc-sheet');
    this.pop.panel.innerHTML =
      `<div class="fc-scc-sheet-head"><span class="fc-scc-sheet-title" data-en="Scene shortcuts">${escapeHtml(t('Scene shortcuts'))}</span>` +
      `<span class="fc-scc-sheet-meta"></span>` +
      `<button class="fc-scc-x" type="button" data-en-title="Close" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}">${icon('close', 14)}</button></div>` +
      `<div class="fc-scc-sheet-body"></div>`;
    this.body = this.pop.panel.querySelector('.fc-scc-sheet-body') as HTMLElement;
    this.meta = this.pop.panel.querySelector('.fc-scc-sheet-meta') as HTMLElement;
    this.pop.panel.querySelector('.fc-scc-x')?.addEventListener('click', () => this.close());
    ownTab(this.pop.panel);
    shortcuts.on('change', () => this.paint());
    onLanguage(() => this.paint());
  }

  get isOpen(): boolean {
    return this.pop.isOpen;
  }

  onToggle(fn: () => void): void {
    this.listeners.add(fn);
  }

  setAnchor(button: HTMLElement): void {
    this.button = button;
  }

  open(anchor?: HTMLElement): void {
    const trigger = anchor ?? this.button;
    if (!trigger || this.pop.isOpen) return;
    this.button = trigger;
    this.pop.open(trigger);
    this.paint();
    this.announce();
  }

  close(): void {
    this.pop.close(true);
  }

  toggle(anchor?: HTMLElement): void {
    if (this.pop.isOpen) this.close();
    else this.open(anchor);
  }

  private announce(): void {
    if (this.button) setAttr(this.button, 'aria-pressed', String(this.pop.isOpen));
    for (const fn of this.listeners) fn();
  }

  private paint(): void {
    const preset = PRESETS.find((p) => p.id === shortcuts.preset)?.label ?? '';
    setText(this.meta, t(preset));
    if (!this.pop.isOpen) return;
    const groups = collect();
    const key = `${shortcuts.isMac ? 'm' : 'p'}|${shortcuts.preset}|${JSON.stringify(groups)}`;
    const html = groups
      .map(
        (g) =>
          `<section class="fc-scc-sheet-group"><h3 class="fc-scc-sheet-gt">${escapeHtml(t(g.group))}</h3><ul class="fc-scc-sheet-list">` +
          g.rows
            .map((r) => `<li class="fc-scc-sheet-row"><span class="fc-scc-sheet-name">${escapeHtml(r.label)}</span><span class="fc-scc-sheet-keys">${r.bindings.map((b) => `<span class="fc-keyset">${keycapsHtml(b)}</span>`).join('')}</span></li>`)
            .join('') +
          '</ul></section>',
      )
      .join('');
    setHtml(this.body, html, key);
    this.pop.place();
  }
}
