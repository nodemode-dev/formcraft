# Architecture

## Contents

- Layers
- Ports, origins and processes
- Frontend layout
- Backend layout
- Shell layout
- Project format
- Storage and the data folder
- Extension points

## Layers

| Layer | Where | Owns |
| --- | --- | --- |
| Window | `frontend/` (vanilla TypeScript, Vite, Three.js) | the UI, the DOM-free studio engines and stores, the renderer. Never stores a key |
| Engine | `backend/` (Python, FastAPI) | jobs, events, the library, keys (OS keyring service `formcraft`), settings, ffmpeg, the catalogue, projects, and since v0.8.0 the MCP server and agent consent |
| Shell | `src-tauri/` (Tauri 2, Rust) | starts or attaches to the engine, splash, the engine-served window, single instance, open files, links, folder picker, updater |
| Scripts | `setup/` | the verbs the root `formcraft` and `formcraft.bat` fan out to, the engine freeze, packaging helpers |

The window talks to the engine only through `frontend/src/io/` (HTTP plus the SSE stream at `GET /api/events`). In dev the Vite proxy forwards `/api` to the engine; in a packaged app the engine serves the built window itself (`backend/app/core/window.py`, `WindowFiles`, with a per-page Content-Security-Policy).

## Ports, origins and processes

| Item | Value |
| --- | --- |
| Engine dev port | 8400 (`FORMCRAFT_PORT`); frozen engine uses port 0 and prints the uvicorn line the shell parses |
| Vite dev, preview | 5400, 5401 |
| Local guard | `backend/app/core/local_guard.py` `LocalGuard`: loopback client, Host and Origin check; accepts only the 5400 and 5401 origins plus the engine origin. A loopback client with no Origin passes |
| One engine per data folder | `backend/app/core/runtime.py`: `engine.lock` (pid, token, parent), `AlreadyRunning`, `FORMCRAFT_PARENT_PID` ties an engine to its parent; v0.8.0 adds `engine.port` |
| Scratch work | use ports other than 8400 and 5400 for scratch engines and Vite so the owner's session is never touched |

## Frontend layout

`frontend/src` has `main.ts` (language first, then `startApp`), `app.ts` (shell template, studio registration, minimal commands, hooks, mounts), `version.ts`, and:

| Folder | Role | Rule |
| --- | --- | --- |
| `engine/` | DOM-free: `commands.ts`, `shortcuts.ts`, `studios.ts`, `jobs.ts`, `models.ts`, `prompt-store.ts`, `handoff.ts`, `characters.ts`, `emitter.ts`, and the studio engines `canvas/`, `scene/`, `board/`, `edit/` | no DOM, no `document`, no `window`; testable by import alone |
| `io/` | `api.ts` (`request`, `ApiError`, model types), `events.ts` (`connectEvents`), `api-library.ts`, `api-projects.ts`, `api-edit.ts`, `api-characters.ts`, `api-covers.ts`, `api-media-meta.ts`; v0.8.0 adds `api-agents.ts` | the only code that calls `fetch` |
| `ui/` | rendering: `dom.ts` (patch helpers, `revealApp`), `icons.ts`, `themes.ts`, `i18n.ts`, `dialogs.ts`, `controls.ts`, `toasts.ts`, `menu.ts`, `menus.ts`, `prefs-dialog.ts`, `prefs.ts`, `status.ts`, `home.ts`, and folders per studio: `create/`, `canvas/`, `scene/`, `board/`, `edit/`, `library/`, `prompt/`, `projects/`, `tools/`, `feed/`, `lightbox/`, `panels/` | build once, patch in place |
| `styles/` | `tokens.css` and one stylesheet per surface | tokens only; CSS prefixes `cv-` (foundation) and `fc-` (formcraft) |
| `automation/` | v0.8.0: the window side of MCP (`catalogue.ts`, `bridge.ts`, `tools-*.ts`, `approvals.ts`) | no second code path: a tool calls what the UI calls |

Studios are registered in `app.ts` (`STUDIO_LIST`, `studios.register`): roots `create` (pages `image`, `video`, `audio`, `object`, `world`), `canvas`, `scene`, `board`, `edit` (kind `studio`); tools `angles`, `remove-background`, `remove-region`, `frame-extractor`, `background-change`, `storyboard`, `mesh-tools`; and `library`. Hosts are built once and toggled with `hidden`. Each studio's UI reaches its DOM-free store through a lazy bridge (`ui/scene/bridge.ts`, `ui/edit/bridge.ts`, `ui/board/bridge.ts`), which is also where studio commands are registered, so a studio's commands exist only after it has mounted.

## Backend layout

| Folder | Role |
| --- | --- |
| `backend/formcraft_engine.py` | entry: `--selfcheck`, binds 127.0.0.1, prints the uvicorn line |
| `app/main.py` | FastAPI app, lifespan (runners, catalogue, provider clients), router list |
| `app/core/` | `config.py` (`VERSION`, data folder, ports, origins), `db.py` (SQLite, WAL, migrations), `durable.py` (atomic JSON), `errors.py` (`ApiError`, `{"error": {code, message}}`), `local_guard.py`, `runtime.py`, `window.py` |
| `app/routers/` | thin HTTP: one file per area (the engine-routes reference lists them) |
| `app/services/` | logic: `jobs.py`, `events.py`, `generation.py`, `library.py`, `media.py`, `projects.py`, `settings.py`, `secrets.py`, `costs.py`, `characters.py`, `pack.py`, `maskvideo.py`, `sounds.py`, ffmpeg and encode modules; v0.8.0 adds `agents.py`, `mcp_protocol.py`, `mcp_tools.py` |
| `app/planner/` | the request-to-ProviderCall pipeline: `plan()` and `estimate()` |
| `app/providers/` | `fal.py`, `worldlabs.py`, `http.py`, `base.py` |
| `app/catalogue/` | `data/*.json` (audio, image, mesh, utility, video, world), `validate.py`, `vocab.py` |
| `app/pack/` | the starter pack manifest and sets |

Job statuses are six: `queued`, `running`, `succeeded`, `failed`, `cancelled`, `timed_out`; the last four are terminal (`services/jobs.py` `STATUSES`, `TERMINAL`). Jobs run in lanes (`LANE_LIMITS`, runner `lane`, default `local`).

## Shell layout

`src-tauri/src/`: `main.rs` (builder, boot thread, window build, exit hook; v0.8.0 dispatches the `mcp` argument before the builder), `engine.rs` (attach, spawn, port read, stop), `packaged.rs` (where the frozen engine sits), `external.rs` (open_url, folder and file pickers), `instance.rs` (single instance), `opens.rs` (`.fcrft` open queue), `reveal.rs`, `traffic_lights.rs`, `text_edit.rs`, `window_state.rs`, `file_manager.rs`, `launch.rs` (launching family apps). App commands are allow-listed in `build.rs` and `capabilities/default.json` because the window is a remote origin.

## Project format

`.fcrft` is a zip of a manifest plus the document, schema 3. Kinds are `storyboard`, `scene`, `canvas`, `board`, `edit` (`services/projects.py` `KINDS`). The reader is hardened (symlinks and odd entries rejected, `unsupported_project_kind` for unknown kinds). Export is atomic: a hidden `.part` file then `os.replace`. Never rename a field; add fields and keep old readers working.

## Storage and the data folder

Browser storage keys all start `formcraft.` (`formcraft.language`, `formcraft.shortcuts`, `formcraft.studio`, `formcraft.prefs`, and others listed in `frontend/HASHOUT_LOG.md` under Storage keys), except `nodemode_ui_settings` for theme. Every read and write sits in try and catch and the app renders with storage blocked. Engine state lives in the data folder (`FORMCRAFT_DATA_DIR`): the SQLite file, `settings/settings.json`, `logs/formcraft-engine.log`, `engine.lock`, and the agent token file.

## Extension points

| To add | Touch | Sub-skill |
| --- | --- | --- |
| A command | `engine/commands.ts` registration plus `engine/command-meta.ts` metadata | command-author |
| A shortcut action | the surface's `actions.ts` and `defineShortcuts` | command-author |
| A studio or tool page | `engine/studios.ts`, `app.ts`, a `ui/[studio]/` folder, a lazy bridge | studio-builder |
| A Preferences section | `ui/prefs-dialog.ts` (one region per section) | ui-builder |
| An engine route | `app/routers/`, a service, `main.py` router list | engine-builder |
| A job runner | `services/builtin_runners.py` or `generation.py`, registered in the lifespan | engine-builder |
| A provider | `app/providers/` plus the catalogue | engine-builder, catalogue-keeper |
| A model | data only, `app/catalogue/data/*.json`, validated by `validate.py` | catalogue-keeper |
| An MCP tool | `services/mcp_tools.py` (engine-direct) or `frontend/src/automation/tools-*.ts` (window) | agent-bridge |
