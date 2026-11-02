import { metaOf } from '../engine/command-meta';
import { commands } from '../engine/commands';
import { studios } from '../engine/studios';
import { postCatalogue, type Catalogue } from '../io/api-agents';
import { onHello } from '../io/events';
import { allTools, onToolsChange } from './tool';

const DEBOUNCE_MS = 600;
const RETRY_MS = [3000, 8000, 20000, 45000];

export function buildCatalogue(): Catalogue {
  return {
    tools: allTools().map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: t.annotations,
      studio: t.studio,
    })),
    commands: commands.all().map((cmd) => {
      const label = commands.label(cmd);
      const meta = metaOf(cmd, label);
      return {
        id: cmd.id,
        label,
        group: cmd.group ?? '',
        studio: meta.studio,
        description: meta.description,
        ...(meta.params ? { params: meta.params } : {}),
        mutates: meta.mutates,
        risky: meta.risky,
      };
    }),
  };
}

export function startCatalogue(): () => void {
  let timer = 0;
  let sent = '';
  let tries = 0;
  let stopped = false;
  let flying = false;

  const push = async (): Promise<void> => {
    timer = 0;
    if (stopped || flying) return;
    const body = buildCatalogue();
    const sig = JSON.stringify(body);
    if (sig === sent) return;
    flying = true;
    try {
      await postCatalogue(body);
      sent = sig;
      tries = 0;
    } catch {
      if (!stopped) timer = window.setTimeout(() => void push(), RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    } finally {
      flying = false;
    }
  };

  const queue = (): void => {
    if (stopped) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void push(), DEBOUNCE_MS);
  };

  const offs = [
    commands.on('change', queue),
    studios.on('register', queue),
    onToolsChange(queue),
    onHello(() => {
      sent = '';
      queue();
    }),
  ];
  queue();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    for (const off of offs) off();
  };
}
