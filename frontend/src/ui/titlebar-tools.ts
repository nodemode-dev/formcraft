import { AGENTS_ID, agentActivity, onAgentActivity } from '../dock-adapter';
import { commands, type Command } from '../engine/commands';
import { shortcuts } from '../engine/shortcuts';
import { el, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText, setTitle } from './dom';
import { onLanguage, t } from './i18n';
import { icon } from './icons';
import { JobsPopover } from './jobs-popover';
import { registerMissing } from './menus';
import { TEXT_EDITS } from './native-menu';
import { isLightTheme, onThemeChange, readChoice, setTheme } from './themes';
import { onWindowResize } from './typing';
import '../styles/titlebar.css';

const MAX_RESULTS = 8;
const POP_WIDTH = 340;
const SEARCH_ID = 'search-commands';

interface Hit {
  cmd: Command;
  label: string;
}

function rank(label: string, needle: string): number {
  if (!needle) return 0;
  const at = label.indexOf(needle);
  if (at < 0) return -1;
  if (at === 0) return 0;
  return label[at - 1] === ' ' ? 1 : 2;
}

export class TitleTools {
  private readonly theme: HTMLButtonElement;
  private readonly search: HTMLButtonElement;
  private readonly agents: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly shell: HTMLButtonElement;
  private readonly gear: HTMLButtonElement;
  private readonly pop: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly rows: HTMLElement[] = [];
  private readonly empty: HTMLElement;
  private hits: Hit[] = [];
  private picked = 0;
  private back: HTMLElement | null = null;
  private frame = 0;

  constructor(host: HTMLElement) {
    this.theme = el<HTMLButtonElement>(
      `<button class="cv-tt-btn" type="button" data-tt="theme"><span class="cv-tt-sun">${icon('sun', 16)}</span><span class="cv-tt-moon" hidden>${icon('moon', 16)}</span></button>`,
    );
    this.search = el<HTMLButtonElement>(`<button class="cv-tt-btn" type="button" data-tt="search" aria-haspopup="dialog" aria-expanded="false">${icon('search', 16)}</button>`);
    this.agents = el<HTMLButtonElement>(
      `<button class="cv-tt-btn cv-tt-agents" type="button" data-tt="agents" aria-pressed="false">${icon('agent', 16)}<span class="cv-tt-run" aria-hidden="true"></span><span class="cv-tt-badge" aria-hidden="true" hidden></span></button>`,
    );
    this.badge = q(this.agents, '.cv-tt-badge');
    this.shell = el<HTMLButtonElement>(`<button class="cv-tt-btn" type="button" data-tt="terminal" aria-pressed="false">${icon('terminal', 16)}</button>`);
    this.gear = el<HTMLButtonElement>(`<button class="cv-tt-btn" type="button" data-tt="settings" data-prefs-open aria-haspopup="dialog" aria-expanded="false">${icon('settings', 16)}</button>`);
    const jobsBtn = el<HTMLButtonElement>(
      `<button class="cv-tt-btn cv-tt-jobs" type="button" data-tt="jobs" aria-haspopup="dialog" aria-expanded="false">${icon('viewList', 16)}<span class="cv-tt-ring" aria-hidden="true"></span><span class="cv-tt-badge" aria-hidden="true" hidden></span></button>`,
    );
    host.append(this.theme, this.search, jobsBtn, this.agents, this.shell, this.gear);
    new JobsPopover(jobsBtn);

    this.pop = el(
      `<div class="cv-search-pop" role="dialog" hidden>` +
        `<input class="cv-search-input" type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="cv-search-list" autocomplete="off" spellcheck="false">` +
        `<div class="cv-search-results" id="cv-search-list" role="listbox"></div></div>`,
    );
    this.input = q<HTMLInputElement>(this.pop, '.cv-search-input');
    const list = q(this.pop, '.cv-search-results');
    for (let i = 0; i < MAX_RESULTS; i++) {
      const row = el(`<div class="cv-search-item" id="cv-search-opt-${i}" role="option" aria-selected="false" hidden><span class="cv-search-label"></span><span class="cv-search-keys"></span></div>`);
      this.rows.push(row);
      list.append(row);
    }
    this.empty = el('<div class="cv-search-empty" hidden></div>');
    list.append(this.empty);
    document.getElementById('overlay-root')?.append(this.pop);

    this.theme.addEventListener('click', () => setTheme(isLightTheme(readChoice().theme) ? 'studio' : 'light'));
    this.search.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    this.agents.addEventListener('click', () => void commands.run(AGENTS_ID));
    this.shell.addEventListener('click', () => void commands.run('view-terminal'));
    this.gear.addEventListener('click', () => void commands.run('settings'));
    this.input.addEventListener('input', () => {
      this.picked = 0;
      this.fill();
    });
    this.input.addEventListener('keydown', (e) => this.key(e));
    this.pop.addEventListener('pointerdown', (e) => {
      if (e.target !== this.input) e.preventDefault();
    });
    list.addEventListener('pointermove', (e) => {
      const i = this.rows.indexOf((e.target as Element).closest<HTMLElement>('.cv-search-item') as HTMLElement);
      if (i >= 0 && i !== this.picked) {
        this.picked = i;
        this.mark();
      }
    });
    list.addEventListener('click', (e) => {
      const i = this.rows.indexOf((e.target as Element).closest<HTMLElement>('.cv-search-item') as HTMLElement);
      if (i >= 0) this.run(i);
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.isOpen) return;
        const target = e.target as Node;
        if (!this.pop.contains(target) && !this.search.contains(target)) this.close(false);
      },
      true,
    );
    window.addEventListener('blur', () => this.close(false));
    onWindowResize(() => this.close(false), () => undefined);

    registerMissing([
      { id: SEARCH_ID, label: 'Search Commands', group: 'Help', keys: ['Mod+KeyK'], run: () => this.open() },
    ]);

    const again = (): void => this.queue();
    commands.on('change', again);
    shortcuts.on('change', again);
    onLanguage(again);
    onThemeChange(again);
    onAgentActivity(again);
    this.refresh();
  }

  get isOpen(): boolean {
    return !this.pop.hidden;
  }

  private queue(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.refresh();
    });
  }

  refresh(): void {
    const light = isLightTheme(readChoice().theme);
    setHidden(q(this.theme, '.cv-tt-sun'), light);
    setHidden(q(this.theme, '.cv-tt-moon'), !light);
    setAttr(this.theme, 'aria-pressed', String(light));
    this.label(this.theme, t('Light or dark'));
    this.label(this.search, this.withKeys(t('Search commands'), SEARCH_ID));
    const act = agentActivity();
    const open = this.pressed(this.agents, AGENTS_ID);
    this.pressed(this.shell, 'view-terminal');
    setClass(this.agents, 'is-running', act.running);
    setHidden(this.badge, act.requests === 0);
    setText(this.badge, act.requests > 9 ? '9+' : String(act.requests));
    const notes = [act.running ? t('Agent running') : '', act.requests ? t(act.requests === 1 ? '1 request waiting' : '{n} requests waiting').replace('{n}', String(act.requests)) : ''].filter(Boolean);
    this.label(this.agents, `${this.withKeys(t(open ? 'Hide Agents' : 'Show Agents'), AGENTS_ID)}${notes.length ? `: ${notes.join(', ')}` : ''}`);
    this.label(this.shell, this.withKeys(t('Show Terminal'), 'view-terminal'));
    const prefs = commands.get('settings');
    this.label(this.gear, this.withKeys(t('Preferences'), 'settings'));
    setDisabled(this.gear, !prefs || !commands.enabled(prefs));
    const find = t('Search commands');
    setAttr(this.pop, 'aria-label', find);
    setAttr(this.input, 'aria-label', find);
    setAttr(this.input, 'placeholder', find);
    setText(this.empty, t('No matching commands'));
    if (this.isOpen) this.fill();
  }

  private withKeys(text: string, id: string): string {
    const keys = shortcuts.label(id);
    return keys ? `${text} (${keys})` : text;
  }

  private pressed(btn: HTMLElement, id: string): boolean {
    const cmd = commands.get(id);
    const on = !!cmd && commands.checked(cmd);
    setClass(btn, 'is-on', on);
    setAttr(btn, 'aria-pressed', String(on));
    setDisabled(btn as HTMLButtonElement, !cmd);
    return on;
  }

  private label(btn: HTMLElement, text: string): void {
    setTitle(btn, text);
    setAttr(btn, 'aria-label', text);
  }

  open(): void {
    if (this.isOpen) {
      this.input.focus();
      return;
    }
    const from = document.activeElement;
    this.back = from instanceof HTMLElement && from !== document.body ? from : this.search;
    const r = this.search.getBoundingClientRect();
    const width = Math.min(POP_WIDTH, window.innerWidth - 16);
    setStyleVar(this.pop, 'width', `${width}px`);
    setStyleVar(this.pop, 'left', `${Math.round(Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)))}px`);
    setStyleVar(this.pop, 'top', `${Math.round(r.bottom + 4)}px`);
    this.input.value = '';
    this.picked = 0;
    this.fill();
    setHidden(this.pop, false);
    setAttr(this.search, 'aria-expanded', 'true');
    this.input.focus();
  }

  close(restore = true): void {
    if (!this.isOpen) return;
    setHidden(this.pop, true);
    setAttr(this.search, 'aria-expanded', 'false');
    const back = this.back;
    this.back = null;
    if (restore && back?.isConnected) back.focus();
  }

  private hitsFor(needle: string): Hit[] {
    const out: Array<Hit & { score: number; at: number }> = [];
    commands.all().forEach((cmd, at) => {
      if (cmd.id === SEARCH_ID || TEXT_EDITS.has(cmd.id) || !commands.enabled(cmd)) return;
      const label = t(commands.label(cmd));
      if (!label) return;
      const score = rank(label.toLowerCase(), needle);
      if (score >= 0) out.push({ cmd, label, score, at });
    });
    out.sort((a, b) => a.score - b.score || a.at - b.at);
    return out.slice(0, MAX_RESULTS);
  }

  private fill(): void {
    this.hits = this.hitsFor(this.input.value.trim().toLowerCase());
    if (this.picked >= this.hits.length) this.picked = Math.max(0, this.hits.length - 1);
    this.rows.forEach((row, i) => {
      const hit = this.hits[i];
      setHidden(row, !hit);
      if (!hit) return;
      row.dataset.cmd = hit.cmd.id;
      setText(q(row, '.cv-search-label'), hit.label.replace(/\.\.\.$/, ''));
      setText(q(row, '.cv-search-keys'), shortcuts.label(hit.cmd.id));
    });
    setHidden(this.empty, this.hits.length > 0);
    this.mark();
  }

  private mark(): void {
    this.rows.forEach((row, i) => {
      const on = i === this.picked && i < this.hits.length;
      setClass(row, 'is-picked', on);
      setAttr(row, 'aria-selected', String(on));
    });
    setAttr(this.input, 'aria-activedescendant', this.hits.length ? `cv-search-opt-${this.picked}` : null);
  }

  private run(i: number): void {
    const hit = this.hits[i];
    if (!hit) return;
    this.close();
    void commands.run(hit.cmd.id);
  }

  private key(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const n = this.hits.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) {
        this.picked = (this.picked + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        this.mark();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.run(this.picked);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this.close();
    }
  }
}
