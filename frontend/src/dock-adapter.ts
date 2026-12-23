import type { DockAdapter, DockAgentStatus, DockChannel, DockProgram, DockState, DockTerminal, PtyKind } from './dock/adapter';
import { DOCK_KEY, dockTourSeen, setDockTourSeen } from './dock-tour';
import { Emitter } from './engine/emitter';
import { shortcuts } from './engine/shortcuts';
import { ApiError, request } from './io/api';
import { HEADER, ensureWindowKey, streamTicket, windowKey } from './io/window-key';
import { onAndroid } from './ui/android';
import { ASSISTANT_LABEL, mountAssistant } from './ui/assistant';
import { OLLAMA_LABEL, mountOllama } from './ui/ollama-tab';
import { TERMUX_LABEL, mountTermux } from './ui/termux';
import { isMac } from './ui/dom';
import { t } from './ui/i18n';
import { icon } from './ui/icons';

export const AGENTS_ID = 'view-agents';
export interface AgentActivity { running: boolean; requests: number }
const activity = new Emitter<{ change: [] }>();
const alive = new Set<string>();
let requests = 0;
let working = 0;

export const agentActivity = (): AgentActivity => ({ running: alive.size > 0 || working > 0, requests });
export const onAgentActivity = (fn: () => void): (() => void) => activity.on('change', fn);

export function setAgentRequests(count: number): void {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n === requests) return;
  requests = n;
  activity.emit('change');
}

export function setAgentWorking(on: boolean): void {
  const was = working > 0;
  working = Math.max(0, working + (on ? 1 : -1));
  if (was !== working > 0) activity.emit('change');
}

function mark(id: string, on: boolean): void {
  if (alive.has(id) === on) return;
  if (on) alive.add(id);
  else alive.delete(id);
  activity.emit('change');
}

export const DOCK_SIZES = { minHeight: 140, maxHeightShare: 0.7, defaultHeight: 280, minWidth: 460, maxWidthShare: 0.6, defaultWidth: 460, keepWidth: 440 };
const RIGHT_FROM = 900;
export const AGENTS_OFF = 'Agents are off. Turn them on in Preferences, Agents, then try again.';
export const KEY_HELD = 'Another window holds the formcraft engine\'s key, so this one cannot use the terminal. Use that window, or restart formcraft.';
export type OwnKind = 'antigravity' | 'grok' | 'opencode' | 'ollama';
const KINDS: Array<PtyKind | OwnKind> = ['shell', 'claude', 'codex', 'cursor', 'antigravity', 'grok', 'opencode', 'ollama', 'agent'];
const PROGRAMS = ['claude', 'codex', 'opencode', 'grok', 'cursor', 'antigravity', 'ollama'] as const;
const LABELS: Partial<Record<OwnKind, string>> = { opencode: 'OpenCode', ollama: 'Ollama' };
const ALL_AGENTS = 'Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama each get a button of their own here when they are on this computer, and More agents installs any that are missing.';

export interface DockHost {
  context(): string;
  openSettings(): void;
  openProviders(): void;
  layerOpen(): boolean;
  firstRun(): boolean;
}

export function showAssistant(dock: { isOpen(): boolean; toggle(on?: boolean, seed?: 'none'): void }): void {
  if (!dock.isOpen()) dock.toggle(true, 'none');
  const label = t(ASSISTANT_LABEL);
  const tab = Array.from(document.querySelectorAll<HTMLElement>('.ft-dock-tab.is-app')).find((x) => x.textContent?.trim() === label);
  tab?.click();
}

const call = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
  await ensureWindowKey();
  return request<T>(method, path, body);
};

export function reserveDock(none: boolean): void {
  const html = document.documentElement;
  let s: Partial<DockState> = {};
  try {
    const raw = localStorage.getItem(DOCK_KEY);
    const own: unknown = raw ? JSON.parse(raw) : null;
    s = own && typeof own === 'object' ? own as Partial<DockState> : {};
  } catch { s = {}; }
  const z = DOCK_SIZES;
  const maxW = Math.min(window.innerWidth * z.maxWidthShare, window.innerWidth - z.keepWidth);
  const h = Math.round(Math.max(z.minHeight, Math.min(window.innerHeight * z.maxHeightShare, typeof s.h === 'number' ? s.h : z.defaultHeight)));
  const w = Math.round(Math.max(z.minWidth, Math.min(maxW, typeof s.w === 'number' ? s.w : z.defaultWidth)));
  const right = s.side === 'right' && window.innerWidth >= RIGHT_FROM && maxW >= z.minWidth;
  const want: Array<[string, string]> = [['data-ft-dock', s.open === true && !none ? 'open' : 'closed'], ['data-ft-dock-side', right ? 'right' : 'bottom'], ['data-ft-dock-h', String(h)], ['data-ft-dock-w', String(w)]];
  for (const [name, value] of want) if (html.getAttribute(name) !== value) html.setAttribute(name, value);
  const sizes: Array<[string, string]> = [['--ft-dock-size', `${h}px`], ['--ft-dock-wsize', `${w}px`]];
  for (const [name, value] of sizes) if (html.style.getPropertyValue(name) !== value) html.style.setProperty(name, value);
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function socketChannel(socket: WebSocket, ended: () => void = () => undefined): DockChannel {
  let data = (_chunk: string | Uint8Array): void => undefined;
  let exit = (): void => undefined;
  let closed = (): void => undefined;
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('message', (msg) => {
    if (typeof msg.data === 'string') { data(msg.data); return; }
    try { if ((JSON.parse(new TextDecoder().decode(msg.data as ArrayBuffer)) as { type?: string }).type === 'exit') { ended(); exit(); } } catch { return; }
  });
  socket.addEventListener('close', () => { ended(); closed(); });
  const send = (frame: string): void => {
    if (socket.readyState === WebSocket.OPEN) socket.send(frame);
    else if (socket.readyState === WebSocket.CONNECTING) socket.addEventListener('open', () => socket.send(frame), { once: true });
  };
  return {
    send: (chunk) => send(JSON.stringify({ type: 'input', data: chunk })),
    resize: (cols, rows) => send(JSON.stringify({ type: 'resize', cols, rows })),
    onData: (handler) => { data = handler; },
    onExit: (handler) => { exit = handler; },
    onClose: (handler) => { closed = handler; },
    close: () => socket.close(),
  };
}

interface EngineTerminal { id: string; title: string; kind?: string; alive?: boolean; tip?: unknown; status?: unknown }
const record = (x: EngineTerminal): DockTerminal<OwnKind> => {
  const out: DockTerminal<OwnKind> = {
    id: x.id, title: x.title, alive: x.alive !== false, kind: KINDS.find((k) => k === x.kind) ?? 'shell',
    ...(text(x.tip) ? { tip: text(x.tip) } : {}), ...(text(x.status) ? { status: text(x.status) } : {}),
  };
  mark(out.id, out.alive && out.kind !== 'shell');
  return out;
};
const mod = (e: KeyboardEvent): boolean => (isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
const agentsChord = (e: KeyboardEvent): boolean => {
  if (!shortcuts.has(AGENTS_ID)) return mod(e) && !e.altKey && !e.shiftKey && e.code === 'Backquote';
  const b = shortcuts.parse(e);
  return !!b && shortcuts.bindings(AGENTS_ID).includes(b);
};
const inDock = (e: KeyboardEvent): boolean => e.target instanceof Element && e.target.closest('.ft-dock') !== null;
const path = (id: string): string => `/terminal/${encodeURIComponent(id)}`;

export function formcraftDock(host: DockHost): DockAdapter<OwnKind> {
  const words = { app: 'formcraft', noun: 'project', start: './formcraft boot' };
  const assistantTab = { id: 'assistant', label: t(ASSISTANT_LABEL), icon: icon('agent', 14), mount: (box: HTMLElement) => mountAssistant(box, () => host.openProviders()) };
  const termuxTab = { id: 'termux', label: t(TERMUX_LABEL), icon: icon('terminal', 14), mount: mountTermux };
  const ollamaTab = { id: 'ollama', label: t(OLLAMA_LABEL), icon: icon('plug', 14), mount: (box: HTMLElement) => mountOllama(box, () => host.openProviders()) };
  return {
    words: { ...words, example: 'make a wide image of a lighthouse at dusk', lead: 'Ask Claude Code about this project' },
    strings: {
      tourPanelBody: 'This panel runs a terminal, and Claude Code and other AI programs that can work on your {noun} for you. It stays out of the way until you open it.',
      empty: 'No terminal is open. Start a shell with the plus button, or Claude Code with the agent button.',
      tourChatBody: 'Type what you want in this line, for example "{example}", and press Enter. Claude Code opens in a new tab and does it in {app}.',
      grok: 'Grok Build',
      tourClose: 'Skip',
      tourInstalledBody: `Claude Code is installed. The robot button here opens it; the first time, it may ask you to sign in. ${ALL_AGENTS}`,
      tourReadyBody: `Claude Code is installed and signed in. The robot button here opens it when you want it to take on a bigger job. ${ALL_AGENTS}`,
    },
    placement: {
      mode: 'own',
      storage: { key: DOCK_KEY },
      sizes: DOCK_SIZES,
      canDockRight: () => window.innerWidth >= RIGHT_FROM,
    },
    isDockChord: (e) => agentsChord(e) && !(host.layerOpen() && !inDock(e)),
    chordLabel: () => (shortcuts.has(AGENTS_ID) ? shortcuts.label(AGENTS_ID) : `${isMac ? 'Cmd' : 'Ctrl'}+\``),
    passKey: (e) => mod(e) && e.shiftKey && !e.altKey && e.code === 'Backquote',
    tabs: () => (onAndroid()
      ? { builtin: [], own: [assistantTab, termuxTab, ollamaTab] }
      : { builtin: ['shell', 'claude', 'codex', 'opencode', 'grok', 'cursor', 'antigravity', 'ollama'], own: [assistantTab] }),
    classes: { iconButton: 'cv-tt-btn', button: 'cv-btn', primaryButton: 'cv-btn-primary', input: 'cv-input', select: 'cv-input', note: 'cv-note' },
    t: (_key, english) => t(english.replace(/\{(app|noun|start)\}/g, (_m, name: 'app' | 'noun' | 'start') => words[name])),
    onTheme: (handler) => { document.addEventListener('nm:ui-settings-changed', handler); },
    keyHeaders: (): Record<string, string> => (windowKey() ? { [HEADER]: windowKey() } : {}),
    errors: {
      message: (err) => {
        if (!(err instanceof ApiError)) return null;
        if (err.code === 'agents_off') return t(AGENTS_OFF);
        return err.code === 'window_key_required' && !windowKey() ? t(KEY_HELD) : err.message;
      },
      kind: (err) => {
        if (err instanceof TypeError) return 'unreachable';
        if (!(err instanceof ApiError)) return null;
        if (err.status === 0) return 'unreachable';
        if (err.status === 403) return 'refused';
        if (err.status === 409) return 'notInstalled';
        if (err.status === 404 || err.status === 405) return 'oldEngine';
        return err.status === 502 || err.status === 503 || err.status === 504 ? 'unreachable' : null;
      },
    },
    firstRun: () => {
      if (dockTourSeen() || !host.firstRun()) return false;
      setDockTourSeen(true);
      return true;
    },
    terminal: {
      list: async () => {
        const out = (await call<{ terminals: EngineTerminal[] }>('/terminal')).terminals.map(record);
        for (const id of Array.from(alive)) if (!out.some((x) => x.id === id)) mark(id, false);
        return out;
      },
      open: async (kind, o) => {
        const size = { cols: o.cols, rows: o.rows };
        if (kind === 'shell') return record(await call<EngineTerminal>('/terminal', 'POST', size));
        if (kind !== 'claude') return record(await call<EngineTerminal>(`/agent/${kind}/open`, 'POST', size));
        const extra = o.prompt ? host.context() : '';
        const prompt = o.prompt && extra ? `${o.prompt} (${extra})` : o.prompt;
        return record(await call<EngineTerminal>('/agent/claude/open', 'POST', { ...size, ...(prompt ? { prompt } : {}), ...(o.resume ? { resume: o.resume } : {}) }));
      },
      restart: async (id) => { await call<EngineTerminal>(`${path(id)}/restart`, 'POST', {}); },
      close: async (id) => { await call<{ ok: boolean }>(path(id), 'DELETE'); mark(id, false); },
      channel: async (id) => {
        await ensureWindowKey();
        const ticket = await streamTicket();
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        return socketChannel(new WebSocket(`${proto}//${location.host}/api${path(id)}/stream?ticket=${encodeURIComponent(ticket)}`), () => mark(id, false));
      },
    },
    agentStatus: async () => {
      let said: Partial<Record<DockProgram | OwnKind, { installed?: unknown; version?: unknown; install?: unknown; signedIn?: unknown; said?: unknown }>> & { agentsAllowed?: unknown };
      try { said = await call('/agent/status'); } catch { return null; }
      const off = said.agentsAllowed === false ? t(AGENTS_OFF) : '';
      const out: DockAgentStatus<OwnKind> = {};
      for (const kind of PROGRAMS) {
        const s = said[kind];
        const note = off || (s?.installed !== true ? text(s?.said) : '');
        const label = kind === 'opencode' || kind === 'ollama' ? { label: t(LABELS[kind] ?? kind) } : {};
        if (s) out[kind] = { installed: s.installed === true, version: text(s.version) || null, install: text(s.install), signedIn: typeof s.signedIn === 'boolean' ? s.signedIn : null, ...label, ...(note ? { note } : {}) };
      }
      return out;
    },
    install: async (kind, o) => record(await call<EngineTerminal>('/agents/install', 'POST', { kind, cols: o.cols, rows: o.rows })),
    openSettings: () => host.openSettings(),
  };
}
