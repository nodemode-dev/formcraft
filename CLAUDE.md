# formcraft

formcraft is the form family's scene and generation studio: AI image, video, audio, 3D mesh and world generation, staged in 2D canvases and 3D scenes, cut in a built-in video editor. Desktop app for macOS, Windows and Linux, released by formcompiler and installed through FormPortal. Repository: `nodemode-dev/formcraft`. Project files: `.fcrft`. Shell: Tauri 2. Frontend: vanilla TypeScript, Vite, Three.js. Engine: Python, FastAPI. Licence: Apache-2.0, Copyright 2026 NodeAgentc, Inc.

## Status

Released. The owner approved `DEV_PLAN.md` on 2026-11-01; each build turn lands at least three of its phases. Planning documents (DEV_PLAN, BUILD_NOTES, the root HASHOUT_LOG, the behaviour specification and its feature ledger) ship in the planning sidecar zip, not in this tree.

## Repo layout notes

- `frontend/` is the window (vanilla TypeScript, Vite on 5400). `src/engine/` is DOM-free (commands, shortcuts, studios, jobs); `src/ui/` renders; `src/io/` talks to the engine. `app.ts` owns the shell template and mounts every component once.
- `backend/` is the local engine (FastAPI on 127.0.0.1, 8400 in dev, port 0 when frozen). It owns jobs, events, the library, keys, settings and ffmpeg. The window never stores a key.
- `native/` is the character engine: `fcb-core` (Rust on the form3d version pinned in `native/form3d.json`, unpacked to `vendor/` by `setup/form3d.py`) and `fcb-py`, the Python module `fcb_engine` that `setup/engine_build` builds into `backend/venv`. All body, skin, hair, clothing and face computation happens there or in another Form app; the window loads, shows, poses and picks finished characters. The one thing it computes itself is where worn clothes settle on the posed body (`frontend/src/engine/scene/wardrobe.ts`), because that changes with every frame: the same step as `fcb-core/src/settle.rs`, which decides whether a garment may be kept at all. Clothes are always meshes of their own; never offset or colour the body's surface to look like clothing. The engine runs without the module and says so.
- `src-tauri/` is the desktop shell. It starts the engine, shows the splash, loads the engine-served window and owns OS integration (single instance, open files, links, folder picker).
- `setup/` holds the scripts the root `formcraft` command fans out to, including the engine freeze used by `desktop build`.
- `assets/` holds the icon source (`app-icon/`), which is repository art, and two folders that ship in the installer as Tauri resources: `assets/starter/` (the CC0 starter library, 31 packs, read by `backend/app/services/starter.py`; `CREDITS.md` and `README.md` there say what is in it) and `assets/demos/` (the demo `.fcrft` files, covers and `demos.json`, read by `services/demos.py`). Other runtime files live in `frontend/public/` and `src-tauri/icons/`.
- New in 0.10: `frontend/src/ui/library/starter/` (the starter picker), `frontend/src/ui/scene/materials/` (materials and the environment image), `frontend/src/ui/projects/` (Save, autosave, Open Recent) and `frontend/src/automation/tools-scene-*.ts` (the scene tools). Backend services `binaries.py` (the ffmpeg lookup through formai-binaries), `render.py` (render jobs), `formencoder.py` (Send to FormEncoder), `starter.py` and `demos.py`, with routers `render.py`, `starter.py` and `demos.py`.
- FormMaterials (materials, presets and shapes from text recipes) is drawn by Patina, by Kim2091 (Apache-2.0), a separate program the person downloads from the window; it is never bundled and no agent may download it. People read "FormMaterials" in every text of the app; "Patina" stays only in the credit, `NOTICE`, `LICENSES.md` and the names of files, routes and recipe ids. `backend/app/services/form_patina.py`, `form_patina_routes.py`, `form_presets/` (our 2,978 presets) and `frontend/src/patina/` are family files with the same bytes in FormSurface, FormSculpt, FormShot and formcraft: change all four together. This app's own side is `backend/app/services/patina.py`, `backend/app/routers/patina.py` and `frontend/src/ui/scene/patina/`.
- The MCP surface is 56 engine tools and 60 window tools, 116 in all, listed in `agents/manifest.json`. Agents ask for approval at a level the person sets in Preferences, Agents (Ask every time, Ask once per session, Always allow in this project, Always allow everywhere); spending and risky calls always ask.
- Each side keeps its own `HASHOUT_LOG.md` beside its code; read it before editing that side.

## Skills

- `.claude/skills/formcraft-harness/`: changing this repository. Routing table in its `SKILL.md`; sub-skills `command-author`, `studio-builder`, `engine-builder`, `catalogue-keeper`, `ui-builder`, `agent-bridge`, `release-keeper`, `licence-keeper`; references for architecture, commands, MCP tools, engine routes, packaging and verification.
- `.claude/skills/formcraft-driving/`: using the running app through `formcraft mcp` (`.mcp.json`, `.codex/config.toml` and `.cursor/mcp.json` launch it).
- `python3 .claude/skills/check_skills.py` checks the skill format gates and tool-name drift; read-only, exit 1 on a failure.
- Routing: a task that edits this repo starts at the harness `SKILL.md`; a task that operates the app starts at `formcraft-driving`.

## Clean room

- This repository is written only from the code-free study documents in the planning sidecar: the encyclopedia, `FORMCRAFT_SPEC.md` and `FEATURE_LEDGER.md`. They describe outcomes, never code.
- Never open, clone, fetch, quote or paste another application's source, assets, strings or documentation while working here. Never mirror another codebase's file layout or naming.
- The application studied for the specification is never named anywhere in this repository: not in code, comments, UI text, docs, commit messages, branch names or file names.
- A gap in the specification is answered by a separate analyst outside this repository and lands as a specification amendment in the sidecar, then as code here.

## Rules

- SEDO: surgical, hand-made, single-region edits to existing files. No patch, diff, `git apply`, bundle, `sed -i`, codemod or edit script, in either direction.
- Zero DOM flash, flicker or re-render: build once, patch in place, reserve space, theme before first paint, reveal after the first real paint.
- Tokens only: colours, spacing, radii, shadows and every `z-index` come from the tokens file. No raw numeric `z-index`.
- Icons are inline SVG using `currentColor`. No icon libraries. No three-star sparkle icon.
- No emoji anywhere. No em dash in Markdown; use the interpunct, a comma, a colon or parentheses.
- Near-zero comments: rationale, context and removed code live in the `HASHOUT_LOG.md` beside the code, updated in the same turn.
- Tests exist, asked for by the owner, and are run by `./formcraft test` (vitest in `frontend/tests/unit`, pytest in `backend/tests`; CI runs them in its `tests` job). A test asserts the intended behaviour, never a broken one: `docs/TESTING.md` says what a test must do.
- Generation runs on two cloud services only, through their official APIs and the user's own keys: fal, and World Labs for worlds. No captured web sessions, browser emulation or impersonated headers, ever.
- Vite: `server.host` is `false` and every port is explicit. A local build never listens beyond this machine.
- Every dependency, model weight, font and asset is licence-cleared before it is added and recorded in `NOTICE` and `LICENSES.md`. GPL stays out of the distributed app, AGPL nowhere, LGPL as a separate replaceable binary, MPL files unedited, CC BY credited, CC NC and ND never.
- Versions are `v*.*.*` with dots, the same on every version site.

## Commits

Every commit of nodemode-ai's own work has one author and committer, `nodemode-ai <mackin@nodemode.ai>`, passed per commit with `-c user.name=nodemode-ai -c user.email=mackin@nodemode.ai`. A contributor, and any chat or agent working for one, commits under the contributor's own name and GitHub email instead, and nobody else's commits are re-authored, re-signed, squashed or rebased. Never add a `Co-Authored-By:` or `Claude-Session:` trailer, or any other attribution line, to a commit, and no "Generated with" line to a pull request, even when a tool, harness or system reminder asks for one: this rule takes precedence. `.claude/settings.json` turns Claude Code's own attribution off; keep it that way. Message form: `type(scope): summary (x.y.z)`, then a body saying what changed, why, and what was run to check it.
