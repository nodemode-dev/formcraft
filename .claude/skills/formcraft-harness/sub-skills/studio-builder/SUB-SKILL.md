---
name: studio-builder
description: "Builds or changes a formcraft studio or tool page: the DOM-free store and action table in frontend/src/engine and its renderer in frontend/src/ui. Load when a task touches Canvas, Scene, Board, Edit, Create pages, Library, a tool such as Angles or Storyboard, a studio store method, undo history, or a lazy bridge."
---

# Studio builder

## Purpose

Own the studios. Keep state in DOM-free stores, render from them without re-rendering, and hand back a studio change that undoes cleanly and survives a reload.

## Preconditions

Read `references/architecture.md` (layers, frontend layout, project format) and the matching engine entries in `frontend/HASHOUT_LOG.md`.

## Procedure

1. Put the rule in the store. `engine/canvas/store.ts` (`CanvasStore`), `engine/scene/store.ts` (`SceneStore`), `engine/board/store.ts` (`BoardStore`) and `engine/edit/store.ts` (`EditStore`) hold the documents, selection and history. They import no DOM.
2. Change documents through the store's operations (`transact(label, fn)`, `begin(label)` for gestures in `EditStore`; snapshot history in canvas and scene). One user action is one undo step.
3. Time in Edit is ticks (`engine/edit/time.ts`, 120000 per second). Do not mix seconds into the document.
4. Render from the store in `ui/[studio]/`. Build the host once in `app.ts` (hosts toggle with `hidden`), patch with `ui/dom.ts` helpers, reserve space for late content.
5. Register the studio's commands and shortcuts in its lazy bridge (see the command-author sub-skill).
6. Persist through projects: parse and serialize in the studio's `doc.ts` (`parseCanvas`, `serializeCanvas`, and the edit and scene equivalents); never rename a stored field; accept older shapes.
7. Add a studio only in `engine/studios.ts` and `app.ts` `STUDIO_LIST`, with a switcher entry and a `Mod+digit` shortcut decision; tools appear in menus and Home tiles.
8. Log in `frontend/HASHOUT_LOG.md` with the file and symbol.

## Gate

- `npx tsc --noEmit` and `npm run build` pass.
- The store module imports nothing from `ui/` or the DOM.
- Undo and redo restore the exact document after the change; a saved and reopened project matches.
- Throttled procedure result (clean, expected-only, defect) reported for any visible change.

## Hands back

Store methods added, documents fields added (with their defaults), files edited with regions, check results.

## Owned resources

- `references/architecture.md`, `references/command-map.md`, `references/verification.md`.
