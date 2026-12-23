import '../styles/agents.css';
import {
  getAgentActivity,
  getAgentsState,
  putAgentsState,
  rotateAgentToken,
  stopAgents,
  type AgentActivity,
  type AgentGrant,
  type AgentLevel,
  type AgentsPatch,
  type AgentsState,
} from '../io/api-agents';
import { ApiError } from '../io/api';
import { checkRow } from './controls';
import { confirmAction } from './dialogs';
import { el, isMac, patchList, q, setAttr, setClass, setDisabled, setText, setValue } from './dom';
import { onLanguage, t } from './i18n';
import { icon } from './icons';
import { toast } from './toasts';

const POLL_MS = 1500;
const SHOWN_CALLS = 30;
const POLICIES: ReadonlyArray<readonly [AgentLevel, string]> = [
  ['ask', 'Ask every time'],
  ['session', 'Ask once per session'],
  ['project', 'Always allow in this project'],
  ['allow', 'Always allow everywhere'],
  ['deny', 'Deny'],
];
const SPEND_DEFAULT = 1;
const FLAVOURS = ['claude', 'codex', 'cursor', 'antigravity', 'grok'] as const;
type Flavour = (typeof FLAVOURS)[number];
const FLAVOUR_LABEL: Record<Flavour, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', antigravity: 'Antigravity', grok: 'Grok' };
const FLAVOUR_NOTE: Record<Flavour, string> = {
  claude: 'Run the first line once in a terminal. To share it with a project, put the JSON in a file named .mcp.json at the project root.',
  codex: 'Add this to ~/.codex/config.toml, or to .codex/config.toml in a trusted project. The longer start time covers the first launch.',
  cursor: 'Add this to ~/.cursor/mcp.json, or to .cursor/mcp.json in a project.',
  antigravity: 'Add this to ~/.gemini/config/mcp_config.json, then restart Antigravity.',
  grok: 'Grok Build reads the same file as Claude Code: put this in a file named .mcp.json in the folder you open it in.',
};

const DEFAULT_COMMAND = isMac ? '/Applications/formcraft.app/Contents/MacOS/formcraft' : 'formcraft';

function button(english: string, kind: string, withIcon?: string): HTMLButtonElement {
  const b = el<HTMLButtonElement>(`<button class="cv-btn${kind ? ` cv-btn-${kind}` : ''}" type="button">${withIcon ? icon(withIcon, 14) : ''}<span class="fc-lbl"></span></button>`);
  const label = q(b, '.fc-lbl');
  label.dataset.en = english;
  setText(label, t(english));
  return b;
}

function note(english: string): HTMLElement {
  const p = el('<p class="cv-note"></p>');
  p.dataset.en = english;
  setText(p, t(english));
  return p;
}

export function snippet(flavour: Flavour, command: string): string {
  const cmd = command.trim() || 'formcraft';
  const quoted = /\s/.test(cmd) ? `"${cmd}"` : cmd;
  const json = JSON.stringify({ mcpServers: { formcraft: { type: 'stdio', command: cmd, args: ['run', 'mcp'] } } }, null, 2);
  if (flavour === 'claude') return `claude mcp add --transport stdio formcraft -- ${quoted} run mcp\n\n${json}`;
  if (flavour === 'codex') return `[mcp_servers.formcraft]\ncommand = ${JSON.stringify(cmd)}\nargs = ["run", "mcp"]\nstartup_timeout_sec = 30\ntool_timeout_sec = 120`;
  if (flavour === 'antigravity') return JSON.stringify({ mcpServers: { formcraft: { command: cmd, args: ['run', 'mcp'] } } }, null, 2);
  return json;
}

const clock = (when: string | number): string => {
  const d = new Date(typeof when === 'number' ? when * 1000 : when);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour12: false });
};

const toneOf = (status: string): string => (/^(ok|done|success|succeeded)$/i.test(status) ? 'ok' : /(error|fail|denied|deny|cancel|timeout|refus|stopped)/i.test(status) ? 'bad' : '');

interface ClientRow {
  name: string;
  policy: AgentLevel;
  calls: number | null;
  lastSeen: string | number | null;
}

export class AgentsPanel {
  readonly access: HTMLElement[];
  readonly clients: HTMLElement[];
  readonly grants: HTMLElement[];
  readonly activity: HTMLElement[];
  readonly setup: HTMLElement[];

  private readonly master = checkRow('Let outside agents use formcraft', (v) => void this.apply({ allowed: v }));
  private readonly status = el('<p class="fc-ag-status" role="status"></p>');
  private readonly tokenPath = el('<span class="fc-ag-path"></span>');
  private readonly copyPath = button('Copy path', 'ghost');
  private readonly rotate = button('Rotate token', 'ghost');
  private readonly clientList = el('<ul class="fc-ag-list"></ul>');
  private readonly grantList = el('<ul class="fc-ag-list"></ul>');
  private readonly spendOn = checkRow('Allow spending without asking', (v) => void this.apply({ spend: { on: v, limitUsd: this.spendLimit() } }));
  private readonly spendAmount = el<HTMLInputElement>('<input class="cv-input" type="number" min="0.01" max="1000" step="0.01" inputmode="decimal">');
  private readonly projectNote = el('<p class="cv-note"></p>');
  private readonly callList = el('<ul class="fc-ag-list"></ul>');
  private readonly stop = button('Stop running calls', 'ghost');
  private readonly tabs = el('<div class="fc-ag-tabs" role="tablist"></div>');
  private readonly command = el<HTMLInputElement>('<input class="cv-input" type="text" spellcheck="false" autocomplete="off">');
  private readonly flavourNote = el('<p class="cv-note"></p>');
  private readonly code = el('<pre class="fc-ag-snippet"></pre>');
  private readonly copyCode = button('Copy', 'ghost', 'copy');
  private state: AgentsState | null = null;
  private calls: AgentActivity[] = [];
  private flavour: Flavour = 'claude';
  private seq = 0;
  private was = false;
  private last = 0;
  private failed = false;

  constructor(private readonly isOpen: () => boolean) {
    for (const f of FLAVOURS) {
      const b = el<HTMLButtonElement>(`<button class="fc-ag-tab" type="button" role="tab" data-flavour="${f}"></button>`);
      setText(b, FLAVOUR_LABEL[f]);
      this.tabs.append(b);
    }
    this.command.value = DEFAULT_COMMAND;
    this.command.setAttribute('aria-label', t('Program to start'));
    this.clientList.dataset.empty = t('No agent has connected yet.');
    this.callList.dataset.empty = t('No calls yet.');

    const tokenRow = el('<div class="fc-ag-bar"></div>');
    tokenRow.append(this.tokenPath, this.copyPath, this.rotate);
    const stopBar = el('<div class="fc-ag-bar"></div>');
    stopBar.append(this.stop);
    const cmdField = el('<label class="cv-field"><span></span></label>');
    const cmdLabel = q(cmdField, 'span');
    cmdLabel.dataset.en = 'Program';
    setText(cmdLabel, t('Program'));
    cmdField.append(this.command);
    const copyBar = el('<div class="fc-ag-bar"></div>');
    copyBar.append(this.copyCode);

    this.access = [
      this.master.el,
      note('Off by default. When on, agents you allow can read and change what is open in formcraft, and run generations with your keys. Risky steps still ask you here.'),
      this.status,
      tokenRow,
      note('Agents read this token file from your data folder. Rotating it signs every connected agent out until it starts again.'),
    ];
    this.clients = [this.clientList, this.projectNote, note('Agents are listed by the name they give when they connect. Reading never asks. Spending and deleting files outside the project always ask, whatever you choose here.')];
    const spendRow = el('<label class="cv-field"><span data-en="Up to, in dollars per run"></span></label>');
    setText(q(spendRow, 'span'), t('Up to, in dollars per run'));
    spendRow.append(this.spendAmount);
    this.spendAmount.value = SPEND_DEFAULT.toFixed(2);
    this.grantList.dataset.empty = t('Nothing is allowed yet.');
    this.grants = [this.grantList, this.spendOn.el, spendRow, note('Off by default. A generation that costs more than this still asks.')];
    this.spendAmount.addEventListener('change', () => {
      if (this.state?.spend?.on) void this.apply({ spend: { on: true, limitUsd: this.spendLimit() } });
    });
    this.grantList.addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('[data-key]');
      if (!(e.target as Element).closest('button') || !row?.dataset.key) return;
      const [client, scope, key] = JSON.parse(row.dataset.key) as [string, AgentGrant['scope'], string];
      void this.apply({ revoke: { client, scope, key } });
    });
    this.activity = [stopBar, this.callList];
    this.setup = [this.tabs, cmdField, this.flavourNote, this.code, copyBar];

    this.copyPath.addEventListener('click', () => void this.copy(this.state?.tokenPath ?? ''));
    this.copyCode.addEventListener('click', () => void this.copy(this.code.textContent ?? ''));
    this.rotate.addEventListener('click', () => void this.doRotate());
    this.stop.addEventListener('click', () => void this.doStop());
    this.command.addEventListener('input', () => this.paintSnippet());
    this.tabs.addEventListener('click', (e) => {
      const f = (e.target as Element).closest<HTMLElement>('[data-flavour]')?.dataset.flavour as Flavour | undefined;
      if (!f || f === this.flavour) return;
      this.flavour = f;
      this.paintSnippet();
    });
    this.clientList.addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const name = sel.closest<HTMLElement>('[data-key]')?.dataset.key;
      if (name) void this.apply({ level: { client: name, level: sel.value as AgentLevel } });
    });

    this.paintSnippet();
    this.paintState();
    window.setInterval(() => this.tick(), 300);
    onLanguage(() => {
      this.clientList.dataset.empty = t('No agent has connected yet.');
      this.callList.dataset.empty = t('No calls yet.');
      this.grantList.dataset.empty = t('Nothing is allowed yet.');
      this.paintState();
      this.paintSnippet();
    });
  }

  private visible(): boolean {
    return this.isOpen() && this.master.el.offsetParent !== null;
  }

  private tick(): void {
    const now = this.visible();
    const at = performance.now();
    if (now && (!this.was || at - this.last >= POLL_MS)) {
      this.last = at;
      void this.refresh();
    }
    this.was = now;
  }

  async refresh(): Promise<void> {
    const seq = ++this.seq;
    try {
      const [state, act] = await Promise.all([getAgentsState(), getAgentActivity().catch(() => ({ calls: this.calls }))]);
      if (seq !== this.seq) return;
      this.state = state;
      this.failed = false;
      this.calls = Array.isArray(act) ? act : act.calls;
    } catch {
      if (seq !== this.seq) return;
      this.state = null;
      this.failed = true;
    }
    this.paintState();
  }

  private spendLimit(): number {
    const v = Number.parseFloat(this.spendAmount.value);
    return Number.isFinite(v) && v > 0 ? Math.min(1000, Math.round(v * 100) / 100) : SPEND_DEFAULT;
  }

  private async apply(patch: AgentsPatch): Promise<void> {
    try {
      this.state = await putAgentsState(patch);
    } catch (err) {
      toast(err instanceof ApiError && err.message ? err.message : t('The setting could not be saved.'), 'error', { key: 'agents-save' });
    }
    this.paintState();
  }

  private async doRotate(): Promise<void> {
    const ok = await confirmAction('Rotate token', t('Agents that are connected stop working until they start again and read the new token.'), 'Rotate', true);
    if (!ok) return;
    try {
      const r = await rotateAgentToken();
      if (this.state) this.state = { ...this.state, tokenPath: r.tokenPath };
      toast(t('The token was rotated.'), 'success', { key: 'agents-rotate' });
    } catch (err) {
      toast(err instanceof ApiError && err.message ? err.message : t('The token could not be rotated.'), 'error', { key: 'agents-rotate' });
    }
    this.paintState();
  }

  private async doStop(): Promise<void> {
    try {
      await stopAgents();
      toast(t('Running agent calls were stopped.'), 'info', { key: 'agents-stop' });
    } catch (err) {
      toast(err instanceof ApiError && err.message ? err.message : t('The calls could not be stopped.'), 'error', { key: 'agents-stop' });
    }
    void this.refresh();
  }

  private async copy(text: string): Promise<void> {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(t('Copied'), 'success', { key: 'agents-copy' });
    } catch {
      toast(t('The text could not be copied.'), 'error', { key: 'agents-copy' });
    }
  }

  private clientRows(): ClientRow[] {
    const s = this.state;
    if (!s) return [];
    const seen = new Map<string, ClientRow>();
    const fallback = s.defaultPolicy ?? 'ask';
    for (const c of s.clients) seen.set(c.name, { name: c.name, policy: c.level ?? s.policies[c.name] ?? c.policy ?? fallback, calls: c.calls ?? null, lastSeen: c.lastSeen ?? null });
    for (const [name, policy] of Object.entries(s.policies)) if (!seen.has(name)) seen.set(name, { name, policy, calls: null, lastSeen: null });
    return Array.from(seen.values());
  }

  private paintState(): void {
    const s = this.state;
    const on = s?.allowed === true;
    this.master.set(on);
    const box = this.master.el.querySelector<HTMLInputElement>('input');
    if (box) setDisabled(box, !s);
    setClass(this.status, 'is-on', !!s?.windowConnected && on);
    setText(this.status, !s ? (this.failed ? t('The engine did not answer.') : '') :!on ? t('Agents are off. Nothing is exposed.') : s.windowConnected ? t('Agents are on. This window is connected, so studio tools work.') : t('Agents are on, but this window is not connected yet.'));
    setText(this.tokenPath, s?.tokenPath ?? '');
    setDisabled(this.copyPath, !s?.tokenPath);
    setDisabled(this.rotate, !s);
    setDisabled(this.stop, !s);

    patchList(this.clientList, this.clientRows(), {
      key: (c) => c.name,
      create: () => {
        const li = el(
          `<li class="fc-ag-client"><div><span class="fc-ag-client-name"></span><span class="fc-ag-client-meta"></span></div><select class="cv-input">${POLICIES.map(([v, l]) => `<option value="${v}" data-en="${l}">${t(l)}</option>`).join('')}</select></li>`,
        );
        return li;
      },
      update: (node, c) => {
        setText(q(node, '.fc-ag-client-name'), c.name);
        const parts = [c.calls !== null ? t('{n} calls').replace('{n}', String(c.calls)) : '', c.lastSeen ? `${t('Last seen')} ${clock(c.lastSeen)}` : ''].filter(Boolean);
        setText(q(node, '.fc-ag-client-meta'), parts.join(' - '));
        const select = q<HTMLSelectElement>(node, 'select');
        const projectOption = select.querySelector<HTMLOptionElement>('option[value="project"]');
        if (projectOption) projectOption.disabled = !s?.project;
        setValue(select, c.policy);
      },
    });
    setText(this.projectNote, s?.project ? t('This project: {name}').replace('{name}', s.project.name) : t('Open or save a project to allow an agent in it.'));

    patchList(this.grantList, s?.grants ?? [], {
      key: (g) => JSON.stringify([g.client, g.scope, g.key]),
      create: () => {
        const li = el('<li class="fc-ag-grant"><div><span class="fc-ag-client-name"></span><span class="fc-ag-client-meta"></span></div></li>');
        li.append(button('Revoke', 'ghost'));
        return li;
      },
      update: (node, g) => {
        setText(q(node, '.fc-ag-client-name'), `${g.client}: ${t(g.label)}`);
        const where = g.scope === 'project' ? t('Project: {name}').replace('{name}', g.project ?? '') : g.scope === 'session' ? t('Until FormCraft closes') : t('Everywhere');
        setText(q(node, '.fc-ag-client-meta'), where);
      },
    });
    const spend = s?.spend;
    this.spendOn.set(!!spend?.on);
    const spendBox = this.spendOn.el.querySelector<HTMLInputElement>('input');
    if (spendBox) setDisabled(spendBox, !s);
    if (spend?.on && document.activeElement !== this.spendAmount) setValue(this.spendAmount, spend.limitUsd.toFixed(2));

    const shown = this.calls.slice(0, SHOWN_CALLS);
    const counts = new Map<string, number>();
    const keyed = shown.map((c) => {
      const base = `${c.id ?? ''}|${c.at}|${c.client}|${c.tool}`;
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      return { c, key: n > 1 ? `${base}#${n}` : base };
    });
    patchList(this.callList, keyed, {
      key: (r) => r.key,
      create: () => el('<li class="fc-ag-call"><span class="fc-ag-call-time"></span><span class="fc-ag-call-what"></span><span class="fc-ag-call-status"></span><span class="fc-ag-call-ms"></span></li>'),
      update: (node, r) => {
        setText(q(node, '.fc-ag-call-time'), clock(r.c.at));
        setText(q(node, '.fc-ag-call-what'), `${r.c.client}: ${r.c.tool}`);
        const st = q(node, '.fc-ag-call-status');
        setText(st, r.c.status);
        setAttr(st, 'data-tone', toneOf(r.c.status) || null);
        setText(q(node, '.fc-ag-call-ms'), typeof r.c.ms === 'number' ? (r.c.ms >= 1000 ? `${(r.c.ms / 1000).toFixed(1)} s` : `${Math.round(r.c.ms)} ms`) : '');
      },
    });
  }

  private paintSnippet(): void {
    for (const b of Array.from(this.tabs.children) as HTMLElement[]) {
      const on = b.dataset.flavour === this.flavour;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-selected', String(on));
    }
    setText(this.flavourNote, t(FLAVOUR_NOTE[this.flavour]));
    setText(this.code, snippet(this.flavour, this.command.value));
  }
}
