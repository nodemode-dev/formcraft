# Command map

## Contents

- The registry
- Id families
- Action tables and shortcut surfaces
- Metadata for agents
- Rules for a new command

## The registry

`frontend/src/engine/commands.ts` exports the `commands` singleton (class `Commands`). A `Command` has `id`, `label` (string or function), `keys`, `run()`, `enabled()`, `checked()` and `group`. The registry offers `register` (accepts one or an array, throws on a duplicate id, returns an unregister function), `get`, `all`, `label`, `enabled`, `checked`, `run(id)` (returns false when the command is unknown or its gate is closed; failures emit `error`), `refresh` and `on('change' | 'error')`.

v0.8.0 adds optional metadata fields and `run(id, params?)`, backwards compatible. Existing call sites are not edited one by one: the word table lives in `frontend/src/engine/command-meta.ts`, keyed by id.

## Id families

About 190 ids exist with every studio mounted. A studio's ids exist only after its lazy bridge has mounted.

| Family | Registered in | Examples |
| --- | --- | --- |
| Shell | `app.ts` (about 27) | `new`, `open`, `quit`, `home`, `settings`, `about`, `theme-toggle`, `shortcuts`, `library`, `studio-[id]`, `page-[id]`, `tool-[id]` |
| Menus and edit basics | `ui/menus.ts` | `menus-in-window`, `upload-files`, `browse-library`, undo, redo, cut, copy, paste, select all |
| Status | `ui/status.ts` | `jobs-toggle` |
| Importer | `ui/importer.ts` | `import` |
| Scene | `ui/scene/chrome/commands.ts`, `ui/scene/timeline/commands.ts`, `ui/scene/panels/index.ts` | `scene.mode`, `scene.save`, `scene.new`, `scene.open`, `scene.keyframe` |
| Board | `ui/board/shell/commands.ts`, `ui/board/canvas/keys.ts` | `board.*` (about 18) |
| Canvas | `ui/canvas/tools/commands.ts`, `ui/canvas/files/commands.ts` | `canvas.*` |
| Edit | `ui/edit/commands.ts` | 5 file commands plus 33 `edit.*` ids; in v0.7.0 the 33 were inert (`run` did nothing, `enabled` false); v0.8.0 makes them call the live actions in `ui/edit/timeline/keys.ts` |
| Storyboard | `ui/tools/storyboard/index.ts` | tool commands |

Naming: lowercase, dot-separated studio prefix (`scene.`, `board.`, `canvas.`, `edit.`), kebab-case for shell ids. Ids are public once an agent can call them: never rename one, add a new id and keep the old.

## Action tables and shortcut surfaces

| Table | File | Size |
| --- | --- | --- |
| Scene actions | `frontend/src/engine/scene/actions.ts` | about 50, with gate terms |
| Canvas actions | `frontend/src/engine/canvas/actions.ts` | 13 plus tools; `defineCanvasShortcuts` |
| Board actions | `frontend/src/engine/board/actions.ts` | 30 |
| Edit actions | `frontend/src/engine/edit/actions.ts` | `EDIT_ACTIONS`, 33, built with `act(id, label, group, keys)` |

`frontend/src/engine/shortcuts.ts` holds one rebindable registry: surfaces `global`, `create`, `canvas`, `scene`, `board`, `edit`; presets `standard` and `blender`; storage key `formcraft.shortcuts` (only the preset and overrides, never defaults); `ShortcutDef`, `resolve`, `adopt`, `define`, `shadows()` (a studio action that shadows a global one is not a conflict). Keys are physical codes: `Mod+KeyN`, `Shift+ArrowRight`.

## Metadata for agents

Fields: `description`, `when`, `params` (JSON Schema, default `{}`), `mutates`, `risky`, `studio`. `risky` commands (delete, overwrite, export over a file, pack install) ask in the window; with no window they are refused. `mutates` commands run inside one undo step.

## Rules for a new command

1. Register once, at the place the surface mounts, and keep the returned unregister function if the surface can unmount.
2. Give it a stable id, a label, a group, keys only if a shortcut makes sense, `enabled()` for every closed gate, and metadata in `command-meta.ts`.
3. A command calls the same function the UI control calls. Never fork a second code path for agents.
4. The label passes through `t()` at render time; ids never do.
5. Add the shortcut to the surface's action table, not to the command, when it is rebindable.
