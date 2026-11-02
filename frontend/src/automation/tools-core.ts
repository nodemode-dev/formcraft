import { metaOf } from '../engine/command-meta';
import { commands } from '../engine/commands';
import { studios } from '../engine/studios';
import { getProject } from '../io/api-projects';
import { boardApi, boardLoaded } from '../ui/board';
import { canvasLoaded, canvasUnsaved } from '../ui/canvas/base/bridge';
import { editLoaded, editUnsaved } from '../ui/edit/bridge';
import { sceneLoaded, sceneUnsaved } from '../ui/scene/bridge';
import { showProject } from '../ui/projects';
import { mounted } from './access';
import { CHANGES, READ_ONLY, ToolError, bool, defineTools, int, json, obj, oneOf, str, type Args } from './tool';

function describeCommand(id: string): Record<string, unknown> {
  const cmd = commands.get(id);
  if (!cmd) throw new ToolError('unknown_command', `No command with id "${id}". Use commands_list to see the ids.`);
  const label = commands.label(cmd);
  const meta = metaOf(cmd, label);
  const on = commands.enabled(cmd);
  return {
    id: cmd.id,
    label,
    group: cmd.group ?? '',
    studio: meta.studio,
    description: meta.description,
    params: meta.params,
    mutates: meta.mutates,
    risky: meta.risky,
    enabled: on,
    checked: commands.checked(cmd),
    ...(cmd.keys?.length ? { keys: cmd.keys } : {}),
    ...(on ? {} : { disabledBecause: disabledHint(meta.studio) }),
  };
}

function disabledHint(studio: string): string {
  if (studio === 'global') return 'Its conditions are not met right now (a dialog may be open, or there is nothing to act on).';
  const root = studio === 'storyboard' ? 'storyboard' : studio;
  const open = studios.activeRoot === root || studios.active === root;
  if (root !== 'storyboard' && root in { edit: 1, scene: 1, canvas: 1, board: 1 } && !mounted(root as 'edit')) return `The ${root} studio is not open yet. Call studio_open with studio "${root}" first.`;
  return open ? 'Its conditions are not met right now (nothing selected, a busy state, or a tool already active).' : `The ${root} studio is not the active studio. Call studio_open with studio "${root}", then try again.`;
}

function listCommands(args: Args): Record<string, unknown> {
  const studio = typeof args.studio === 'string' ? args.studio : '';
  const group = typeof args.group === 'string' ? args.group.toLowerCase() : '';
  const query = typeof args.query === 'string' ? args.query.toLowerCase() : '';
  const only = args.enabledOnly === true;
  const limit = typeof args.limit === 'number' ? args.limit : 150;
  const rows = [];
  for (const cmd of commands.all()) {
    const label = commands.label(cmd);
    const meta = metaOf(cmd, label);
    if (studio && meta.studio !== studio) continue;
    if (group && (cmd.group ?? '').toLowerCase() !== group) continue;
    if (query && !`${cmd.id} ${label} ${meta.description}`.toLowerCase().includes(query)) continue;
    const enabled = commands.enabled(cmd);
    if (only && !enabled) continue;
    rows.push({ id: cmd.id, label, group: cmd.group ?? '', studio: meta.studio, enabled, mutates: meta.mutates, risky: meta.risky });
  }
  return { total: rows.length, shown: Math.min(rows.length, limit), commands: rows.slice(0, limit) };
}

async function studioState(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {
    active: studios.active,
    activeRoot: studios.activeRoot,
    studios: studios.roots().map((s) => ({ id: s.id, label: s.label, kind: s.kind, pages: studios.pages(s.id).map((p) => p.id) })),
  };
  const open: Record<string, unknown> = {
    edit: { mounted: editLoaded(), unsaved: editLoaded() ? editUnsaved() : false },
    scene: { mounted: sceneLoaded(), unsaved: sceneLoaded() ? sceneUnsaved() : false },
    canvas: { mounted: canvasLoaded(), unsaved: canvasLoaded() ? canvasUnsaved() : false },
    board: { mounted: boardLoaded(), unsaved: false },
  };
  if (boardLoaded()) {
    const ctx = await boardApi();
    if (ctx) open.board = { mounted: true, unsaved: ctx.store.dirty, items: ctx.store.items.length, view: ctx.store.view };
  }
  out.mounted = open;
  out.hint = 'Use edit_state, scene_state, canvas_state or board_state for the content of a studio. A studio that is not mounted opens when one of its tools is called.';
  return out;
}

async function openStudio(args: Args): Promise<Record<string, unknown>> {
  if (typeof args.projectId === 'string' && args.projectId) {
    let project;
    try {
      project = await getProject(args.projectId);
    } catch {
      throw new ToolError('not_found', `No project with id "${args.projectId}". Use projects_list to see the ids.`);
    }
    const shown = await showProject(project);
    if (!shown) throw new ToolError('open_failed', 'The project could not be opened in its studio.');
    return { opened: 'project', id: project.id, kind: project.kind, name: project.name, active: studios.active };
  }
  const id = String(args.studio ?? '');
  if (!studios.get(id)) throw new ToolError('unknown_studio', `No studio or page "${id}". Known ids: ${studios.all().map((s) => s.id).join(', ')}.`);
  studios.activate(id);
  return { opened: id, active: studios.active, activeRoot: studios.activeRoot };
}

export function registerCoreTools(): void {
  defineTools([
    {
      name: 'commands_list',
      title: 'List app commands',
      description:
        'List the commands of the open formcraft window (menus, shortcuts, studio actions). Each row has an id, label, group, studio, whether it can run right now, and whether it changes things or is risky. Studio commands appear after that studio has opened. Use command_describe for one command, command_run to run it.',
      inputSchema: obj({
        studio: oneOf(['global', 'scene', 'canvas', 'board', 'edit', 'storyboard'], 'Only commands of this studio.'),
        group: str('Only commands in this menu group, such as File or Edit.'),
        query: str('Only commands whose id, label or description contains this text.'),
        enabledOnly: bool('Only commands that can run right now.'),
        limit: int('Most rows to return.', { minimum: 1, maximum: 400 }),
      }),
      annotations: READ_ONLY,
      studio: 'core',
      run: async (args) => json(listCommands(args)),
    },
    {
      name: 'command_describe',
      title: 'Describe an app command',
      description: 'Describe one command: label, what it does, its parameters (a JSON Schema), whether it changes things or is risky, whether it can run now and, if not, why.',
      inputSchema: obj({ id: str('The command id from commands_list.') }, ['id']),
      annotations: READ_ONLY,
      studio: 'core',
      run: async (args) => json(describeCommand(String(args.id))),
    },
    {
      name: 'command_run',
      title: 'Run an app command',
      description:
        'Run one command by id, as if it were chosen from a menu or its shortcut were pressed. It does nothing when the command cannot run right now, and says why. Risky commands (quitting, starting a new project, exports) ask the person at the window first. Prefer the specific studio tools when one exists.',
      inputSchema: obj({ id: str('The command id from commands_list.'), params: { type: 'object', description: 'Parameters for commands that take them, see command_describe.', additionalProperties: true } }, ['id']),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      studio: 'core',
      run: async (args) => {
        const id = String(args.id);
        const info = describeCommand(id);
        if (!info.enabled) throw new ToolError('command_disabled', `Command "${id}" cannot run right now. ${String(info.disabledBecause ?? '')}`.trim());
        let failure: unknown = null;
        const off = commands.on('error', (failed, err) => {
          if (failed === id) failure = err;
        });
        let ran = false;
        try {
          ran = await commands.run(id, args.params && typeof args.params === 'object' ? (args.params as Record<string, unknown>) : undefined);
        } finally {
          off();
        }
        if (failure) throw new ToolError('command_failed', failure instanceof Error ? failure.message : String(failure));
        if (!ran) throw new ToolError('command_failed', `Command "${id}" did not run.`);
        return json({ id, ran: true, active: studios.active }, `Ran ${id}.`);
      },
    },
    {
      name: 'studio_state',
      title: 'Get the studio state',
      description: 'Show which studio and page is active, which studios are open in the window and whether each has unsaved changes. Start here before calling studio tools.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'core',
      run: async () => json(await studioState()),
    },
    {
      name: 'studio_open',
      title: 'Open a studio or project',
      description:
        'Switch the window to a studio or page (ids: create, image, video, audio, object, world, canvas, scene, board, edit, library, or a tool such as storyboard), or open a saved project by id in its studio. Switching only changes what the person sees.',
      inputSchema: obj({
        studio: str('Studio or page id, for example "scene".'),
        projectId: str('A project id from projects_list. Opens it in its own studio and replaces what that studio shows.'),
      }),
      annotations: CHANGES,
      studio: 'core',
      run: async (args) => {
        if (!args.studio && !args.projectId) throw new ToolError('invalid_arguments', 'Give studio or projectId.');
        return json(await openStudio(args), 'Opened.');
      },
    },
  ]);
}
