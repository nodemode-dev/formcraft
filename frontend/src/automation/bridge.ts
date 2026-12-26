import { ApiError } from '../io/api';
import { answerBridge, nextBridge, type BridgeAnswer, type BridgeCall, type BridgeItem } from '../io/api-agents';
import { onRegained } from '../io/events';
import { activeProjectId } from '../ui/projects/file-commands';
import { handleApproval, withdrawApproval } from './approvals';
import { ToolError, asArgs, getTool, validate } from './tool';

const WAIT_SECONDS = 25;
const SILENT_MS = (WAIT_SECONDS + 5) * 1000;
const PROJECT_CHECK_MS = 1000;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
const TEXT_MAX = 200000;

async function execute(call: BridgeCall): Promise<BridgeAnswer> {
  const tool = getTool(call.tool);
  if (!tool) return { ok: false, error: { code: 'unknown_tool', message: `The window has no tool "${call.tool}".` } };
  const args = asArgs(call.args);
  const bad = validate(tool.inputSchema, args);
  if (bad) return { ok: false, error: { code: 'invalid_arguments', message: bad } };
  try {
    const result = await tool.run(args, { client: call.client });
    return { ok: true, result: { ...result, text: result.text.length > TEXT_MAX ? `${result.text.slice(0, TEXT_MAX)}...` : result.text } };
  } catch (err) {
    if (err instanceof ToolError) return { ok: false, error: { code: err.code, message: err.message } };
    if (err instanceof ApiError) return { ok: false, error: { code: err.code, message: err.message } };
    console.error('[agents] tool', call.tool, err);
    return { ok: false, error: { code: 'tool_failed', message: err instanceof Error && err.message ? err.message : 'The tool failed.' } };
  }
}

const BYE_URL = '/api/agents/bridge/bye';

function sayBye(): void {
  try {
    if (navigator.sendBeacon?.(BYE_URL)) return;
  } catch {
    void 0;
  }
  void fetch(BYE_URL, { method: 'POST', keepalive: true }).catch(() => undefined);
}

export function startBridge(): () => void {
  let stopped = false;
  let generation = 0;
  let ctrl: AbortController | null = null;
  let chain: Promise<void> = Promise.resolve();

  const post = async (id: string, answer: BridgeAnswer): Promise<void> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await answerBridge(id, answer);
        return;
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) return;
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }
    }
  };

  const dispatch = (item: BridgeItem): void => {
    if (item.kind === 'approval') {
      void handleApproval(item);
      return;
    }
    if (item.kind === 'withdraw') {
      withdrawApproval(item.id);
      return;
    }
    if (item.kind === 'call') {
      chain = chain.then(async () => {
        if (!stopped) await post(item.id, await execute(item));
      });
    }
  };

  const sleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

  const loop = async (gen: number): Promise<void> => {
    let failures = 0;
    while (!stopped && gen === generation) {
      ctrl = new AbortController();
      since = performance.now();
      try {
        sent = await activeProjectId();
        const item = await nextBridge(WAIT_SECONDS, { signal: ctrl.signal }, sent);
        failures = 0;
        if (item && !stopped && gen === generation) dispatch(item);
      } catch (err) {
        if (stopped || gen !== generation) break;
        if (err instanceof DOMException && err.name === 'AbortError') continue;
        await sleep(BACKOFF_MS[Math.min(failures++, BACKOFF_MS.length - 1)]);
      }
    }
  };

  let sent: string | null = null;
  let since = 0;
  const offRegained = onRegained(() => { if (!stopped) ctrl?.abort(); });
  const watch = window.setInterval(() => {
    if (stopped || !ctrl) return;
    const polling = ctrl;
    if (performance.now() - since > SILENT_MS) polling.abort();
    void activeProjectId().then((id) => {
      if (id !== sent && polling === ctrl) polling.abort();
    });
  }, PROJECT_CHECK_MS);

  const start = (): void => {
    stopped = false;
    generation += 1;
    void loop(generation);
  };

  const stop = (): void => {
    stopped = true;
    ctrl?.abort();
  };

  const leave = (): void => {
    if (stopped) return;
    stop();
    sayBye();
  };
  const back = (e: PageTransitionEvent): void => {
    if (e.persisted && stopped) start();
  };
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', back);
  start();
  return () => {
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', back);
    window.clearInterval(watch);
    offRegained();
    stop();
  };
}
