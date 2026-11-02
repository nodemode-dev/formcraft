---
name: command-author
description: "Adds or changes a formcraft command, shortcut action or command metadata so menus, shortcuts, the command palette and MCP agents all reach one catalogue. Load when a task registers a command id, binds a key, edits an action table, or touches engine/commands.ts or engine/command-meta.ts."
---

# Command author

## Purpose

Own the command registry and the shortcut tables. Hand back a command that appears in the right menu, responds to its key, reports closed gates, and describes itself well enough for an agent to call it.

## Preconditions

Read `references/command-map.md` for the registry, the id families and the action tables. Read the `engine/commands.ts` and `shortcuts.ts` entries in `frontend/HASHOUT_LOG.md`.

## Procedure

1. Find the function the UI control already calls. The command calls that function; it never forks a path.
2. Pick the id by family (`scene.`, `board.`, `canvas.`, `edit.` prefix, kebab-case for shell ids). Check `commands.get(id)` is free: `register` throws on a duplicate.
3. Register where the surface mounts (the lazy bridge for a studio: `ui/scene/bridge.ts`, `ui/edit/bridge.ts`, `ui/board/bridge.ts`). Keep the unregister function if the surface can unmount.
4. Give `label`, `group`, `enabled()` for every closed gate and `checked()` for toggles.
5. For a rebindable key, add the action to the surface table (`engine/scene/actions.ts`, `canvas/actions.ts`, `board/actions.ts`, `edit/actions.ts`) and let `shortcuts.ts` resolve it. Put no key literal in a UI file.
6. Add the metadata row in `engine/command-meta.ts`: `description`, `when`, `params` as JSON Schema, `mutates`, `risky`, `studio`.
7. Mutating commands run inside one undo step. Risky ones (delete, overwrite, export over a file) are flagged so the window asks.
8. Log the change in `frontend/HASHOUT_LOG.md`.

## Gate

- `npx tsc --noEmit` passes in `frontend/`.
- The id is unique, the metadata row exists, `enabled()` is false when the surface is not ready.
- No DOM work was added for the command itself; if a menu item changed, run the throttled procedure.

## Hands back

The files edited with the region of each, the id and its metadata, and the typecheck output.

## Owned resources

- `references/command-map.md` registry, ids, tables.
- `references/verification.md` typecheck and throttled procedure.
