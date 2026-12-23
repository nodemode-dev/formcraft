# Studio internals

Each studio is a pair: a DOM-free document, store and action table under `frontend/src/engine/<studio>/`, and an interface under `frontend/src/ui/<studio>/` that renders the store and calls its actions. Keys, menus, the cheatsheet and the agent tools all go through the action table, so a studio behaves the same whether a person, a shortcut or an agent drives it. The user-facing descriptions are [[Manual-Studios]], [[Manual-Scene]] and [[Manual-Edit]].

## Layout

| Path | What lives there |
| --- | --- |
| `frontend/src/engine/scene/` | the scene document and store (`store.ts`, `store-base.ts`, `store-timeline.ts`), objects and the tree, the action table `actions.ts` (`SCENE_ACTIONS`), the timeline and keys (`timeline.ts`, `tl-core.ts`, `tl-keys.ts`, `tl-batch.ts`, `tl-strips.ts`), display state (`viewport.ts`), materials (`material.ts`, `env-map.ts`), bones and easing |
| `frontend/src/ui/scene/` | the viewport and navigation (`frontend/src/ui/scene/view/`), the docked columns and Reset layout (`frontend/src/ui/scene/panels/`), Capture and Record (`frontend/src/ui/scene/output/`), Material and Environment (`frontend/src/ui/scene/materials/`), poses, animation clips, worlds, shots and the generate bar |
| `frontend/src/engine/edit/` | the edit document, store and history, tracks, clips, keyframes and curves, masks, speed, transitions, effects, the action table `actions.ts` (`EDIT_ACTIONS`), and time in `time.ts` |
| `frontend/src/ui/edit/` | the studio: the assets panel, preview, properties, timeline and export folders, `commands.ts`, and the formcut and formvfx hand-off (`handoff.ts`) |
| `frontend/src/engine/canvas/` | the canvas document, nodes, geometry, history and actions |
| `frontend/src/ui/canvas/` | the stage, layers, tools, the generate bar, results and placed 3D models |
| `frontend/src/engine/board/` | the board document, layout, palette, search and actions |
| `frontend/src/ui/board/` | the grid, the free canvas, the inspector and Present |
| `frontend/src/ui/create/` | the Create pages, the model picker, the cost view and the cost confirmation |
| `frontend/src/ui/tools/` | the single-purpose tools: Angles, Remove background, Remove region, Frame extractor, Background change, Storyboard, Mesh tools |
| `frontend/src/ui/library/` | the Library studio, the floating Library window, folders, tags, characters, the virtual grid, the starter picker (`frontend/src/ui/library/starter/`) |
| `frontend/src/ui/projects/` | the File menu commands (`file-commands.ts`), writing a file (`disk.ts`), the recovery copy (`autosave.ts`), New Project |
| `frontend/src/automation/` | the agent tools per studio (`tools-scene*.ts`, `tools-edit.ts`, `tools-canvas.ts`, `tools-board.ts`, `tools-core.ts`) and the bridge to the engine |

## How it works

A studio action is an entry in its action table with an id, a label, a group, default keys and a gate. The studio registers each entry as a command, so the keys reach the shortcut registry, and the agent bridge exposes the same action as a tool. Running an action calls the store, which changes the document and pushes one undo step; the interface listens to the store and patches only what changed.

Scene recording renders each timeline frame in order and sends it to the engine's encode session (`/api/scene/encode`, `backend/app/services/encode_sessions.py`), so the video does not depend on how fast the window draws. Edit export does the same through `backend/app/routers/edit.py` and `backend/app/services/edit_encode.py`, or encodes in the window when it can.

### Characters

The Scene viewport is three.js (WebGL) and only loads, shows, poses and picks finished characters. Body shapes, skin weights, garments and hair are computed by form3d, the Form family's Rust engine, and never in the window. The exception is where worn clothes settle on the posed body: `frontend/src/engine/scene/wardrobe.ts` moves every cloth point that comes closer to the skin than its clearance straight out along the skin's normal, each time the bones move, and the body itself never changes. `native/crates/fcb-core/src/settle.rs` is the same step in Rust, used to fit and check garments. Hair is drawn by `frontend/src/ui/scene/objects/strands.ts` as ribbons that turn to the camera. A character is a model object whose details sit in its `data` record: `character` (how it was made), `parts`, `morphs` and `attach`, cleaned by `frontend/src/engine/scene/character.ts`. `frontend/src/ui/scene/rig/` holds the bone names of form3d's skeletons and fits the starter poses and motions to them, `frontend/src/ui/scene/objects/parts.ts` and `skin.ts` read the parts, shapes and weights of a file, and `frontend/src/ui/scene/hand/` attaches objects to bones.

## The contract

1. A scene or edit action goes through `SCENE_ACTIONS` or `EDIT_ACTIONS` with a label, group, keys and a gate, so Preferences, the cheatsheet and the agent catalogue see it.
2. An action calls the store, never the DOM, and is one undo step. Keys, menus and agents use the same action.
3. Edit time is stored in ticks, 120000 per second, so frame boundaries never drift.
4. Display state (wireframe, overlays, layout widths) belongs to the viewport, never to the document, except where the manual says it is saved with the scene.
5. Recording and export must always be stoppable: every wait has a limit, Stop returns within a moment, and an export left running when the window closes is stopped.

## Gotchas

- Window tools only work while the window is open and polling; an agent gets `window_required` otherwise.
- The Edit studio's Captions tab is a placeholder, and the WebGPU and Preview quality preferences are saved but not read.
- OBJ and STL are converted to GLB in the window and show in neutral grey; USDZ and DAE are stored but cannot be placed.

## Related

[[Frontend-Shell]] · [[Engine]] · [[Agents-and-MCP]]
