import { commands, type Command } from '../../engine/commands';
import { EDIT_ACTIONS } from '../../engine/edit/actions';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import { editApi, editExporting, editLoaded, onEditReady } from './bridge';

const GROUP = 'Edit file';

let liveActions: (() => Readonly<Record<string, () => void>> | null) | null = null;

function register(list: readonly Command[]): void {
  const fresh = list.filter((c) => !commands.get(c.id));
  if (fresh.length) commands.register(fresh);
}

export function registerEditCommands(): void {
  const idle = (): boolean => !editExporting();
  const table = (): Readonly<Record<string, () => void>> | null => (editLoaded() && idle() ? (liveActions?.() ?? null) : null);
  const listed: Command[] = EDIT_ACTIONS.map((a) => ({
    id: a.id,
    label: a.label,
    group: a.group,
    studio: 'edit',
    enabled: () => !!table()?.[a.id],
    run: () => table()?.[a.id]?.(),
  }));
  onEditReady(() => {
    void import('./timeline/keys').then((m) => {
      liveActions = m.liveEditActions;
      commands.refresh();
    });
  });
  const here = (): boolean => studios.rootOf(studios.active) === 'edit' && idle();
  const file = (id: string, label: string, run: () => Promise<unknown>, enabled: () => boolean = here): Command => ({
    id,
    label,
    group: GROUP,
    enabled,
    run: async () => {
      await run();
    },
  });
  const files = [
    file('edit-new', 'New edit', async () => (await editApi()).files.newEdit()),
    file('edit-save', 'Save edit', async () => (await editApi()).files.flush(), () => here() && editLoaded()),
    file('edit-revert', 'Revert edit to saved', async () => (await editApi()).files.revert(), () => here() && editLoaded()),
    file('edit-export-project', 'Export edit project file...', async () => (await editApi()).files.exportFile(), () => here() && editLoaded()),
    file('edit-export-video', 'Export video...', async () => (await editApi()).export.open(), () => here() && editLoaded()),
  ];
  register([...listed, ...files]);
  const defs = files.filter((c) => !shortcuts.has(c.id)).map((c) => ({ action: c.id, surface: 'edit' as const, keys: [], group: 'File' }));
  if (defs.length) shortcuts.define(defs);
}
