# Architecture

formcraft is three programs that talk over loopback HTTP: a window written in vanilla TypeScript, an engine written in Python with FastAPI, and a shell that hosts them (Tauri 2 on macOS, Windows and Linux, a Kotlin WebView app on Android). Agents reach the same engine through an MCP endpoint, and tools that need the studios are bridged to the open window.

## The parts

| Part | Where | Job |
| --- | --- | --- |
| Window | `frontend/` | the studios, the library, Preferences, the agent dock; DOM-free stores and registries under `frontend/src/engine/`. See [[Frontend-Shell]] and [[Studio-Internals]] |
| Engine | `backend/` | the library, jobs, generation through fal and World Labs, projects, render and encode, settings, keys, the MCP server. See [[Engine]] |
| Desktop shell | `src-tauri/` | starts the engine as a sidecar, shows the window, native menus and dialogs, file opening, single instance, updater. See [[Desktop-Shell]] |
| Android shell | `android/` | Chaquopy runs the engine inside the app, a WebView shows the window. See [[Android]] |
| MCP launcher | `setup/mcp_stdio.py` (run by `./formcraft mcp`) | stdio for agent programs, forwarded to the engine's `/mcp`. See [[Agents-and-MCP]] |
| Agent bridge | `frontend/src/automation/` | runs the window tools (Scene, Canvas, Board, Edit, commands) that agents call |
| Agent dock | `frontend/src/dock/`, `frontend/src/dock-adapter.ts` | the family's shared dock: terminals, agent programs, the Assistant |
| Skills | `.claude/skills/` | `formcraft-driving` (use the app through MCP) and `formcraft-harness` (change this repository) |
| Assets | `assets/` | the CC0 starter library and the demo projects, shipped as resources on the desktop |
| Scripts | `setup/` | install, boot, build, freeze, package, Android build, notices, versions, agents |

## Top-level folders

| Folder | What lives there |
| --- | --- |
| `frontend/` | Vite project: `frontend/src/`, `frontend/tests/` (vitest), `index.html`, `vite.config.ts` |
| `backend/` | `backend/app/` (the FastAPI package), `formcraft_engine.py` (the desktop entry and `--selfcheck`), `formcraft_android.py` (the Android entry), `backend/tests/` (pytest), the requirements files |
| `src-tauri/` | the Rust shell crate, `tauri.conf.json`, the Linux MIME and desktop files, icons, entitlements |
| `android/` | the Gradle project, with the Kotlin shell in `android/app/src/main/java/ai/nodemode/formcraft/` |
| `setup/` | every script the root command `./formcraft` calls, plus `build_android` |
| `agents/` | `manifest.json`, the tool list the agent setups and skills read |
| `assets/` | `assets/starter/`, `assets/demos/`, the app icon |
| `docs/` | `TESTING.md` and pictures for the README |
| `.github/workflows/` | `ci.yml` and `wiki.yml` |
| `.docs/` | this wiki and `BRANCHING.md` |

## How an action flows

Taking a generation as the example:

1. You press Generate on the Image page. The page calls the engine's `/api/plan` and `/api/costs/estimate` through `frontend/src/io/api.ts` to show the estimate, then `/api/generate`.
2. The engine (`backend/app/routers/generate.py`) plans the provider call with `backend/app/planner/`, checks the key, and creates a job in the SQLite job store (`backend/app/services/jobs.py`).
3. A runner in `backend/app/services/generation.py` uploads inputs, submits to the provider (`backend/app/providers/fal.py` or `worldlabs.py`), polls and downloads the result into the content-addressed library.
4. Progress is pushed to the window over server-sent events (`/api/events`, `backend/app/services/events.py`), and the feed, the Jobs list and the library update in place.

A studio action (move a clip, key a transform) never goes to the engine until it is saved: it is a command in `frontend/src/engine/commands.ts` that changes a DOM-free store, with one undo step. Saving a project sends the document to `/api/projects`.

An agent's call arrives at `POST /mcp` (`backend/app/routers/mcp.py`). Engine tools run in the engine. Window tools are queued, and the window picks them up by long-poll (`frontend/src/automation/bridge.ts`) and runs the same command the menus run.

## Ports and security

In development the window runs on Vite at 5400 (preview 5401) and the engine on 127.0.0.1:8400. The desktop app lets the engine pick a free port. The engine binds to loopback only, and `backend/app/core/local_guard.py` refuses requests whose Host or Origin is not the window's. A window key (`backend/app/core/window_key.py`, `frontend/src/io/window-key.ts`) is a random key the engine makes at start and hands out once; routes that only the window may call (starting a generation or a job, saving or removing a fal or World Labs key, and parts of the terminal, agents, providers and settings routes) need it in the `x-formcraft-window-key` header and answer "Only the formcraft window can do this." without it.

## Related

[[Home]] · [[Getting-Started]] · [[Development-Workflow]]
