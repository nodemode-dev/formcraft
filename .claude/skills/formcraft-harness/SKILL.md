---
name: formcraft-harness
description: "Guides an agent changing the formcraft repository (window, engine, Tauri shell, setup scripts, catalogue, MCP bridge, packaging) with real paths, symbols and the repo's laws. Use whenever editing, adding or reviewing code or docs in formcraft: a command, shortcut, studio, Preferences section, engine route, job runner, provider, model entry, MCP tool, version bump, ci.yml workflow, release file, dependency or licence row. Carries SEDO hand edits, zero DOM flash, tests run by ./formcraft test, tokens and one z-index scale, commit identity, clean room. Not for using the running app through MCP: formcraft-driving covers that."
license: Apache-2.0
metadata:
  repo: nodemode-dev/formcraft
  audience: coding agents changing the repository
  version: "0.9.1"
---

# formcraft harness

formcraft is the form family's scene and generation studio: a vanilla TypeScript window (Vite), a Python FastAPI engine and a Tauri 2 shell. This skill is the working map for an agent that changes the repository. It routes a task to one specialist, points at the reference that holds real paths and symbols, and states the laws that no task may break.

Read `CLAUDE.md` first, then the `HASHOUT_LOG.md` beside the side you touch (`frontend/`, `backend/`, `src-tauri/`). The log has the map and the reasons; the source files carry almost no comments.

## Routing

| The task is about | Open |
| --- | --- |
| Adding or changing a command, a shortcut action, command metadata | `sub-skills/command-author/SUB-SKILL.md` |
| A studio (Create, Canvas, Scene, Board, Edit), a tool page, a DOM-free store or action table | `sub-skills/studio-builder/SUB-SKILL.md` |
| An engine route, service, job runner, provider, settings key, database change | `sub-skills/engine-builder/SUB-SKILL.md` |
| A model or catalogue data file, option vocabulary, validator, starter pack | `sub-skills/catalogue-keeper/SUB-SKILL.md` |
| Markup, CSS, tokens, z-index, icons, Preferences sections, dialogs, anything the eye sees | `sub-skills/ui-builder/SUB-SKILL.md` |
| MCP tools, the bridge, consent, token, the stdio launcher, `.mcp.json` and client configs | `sub-skills/agent-bridge/SUB-SKILL.md` |
| Version bump, `tauri.conf.json`, `ci.yml`, `setup/`, updater, file associations, release notes, skills archive | `sub-skills/release-keeper/SUB-SKILL.md` |
| A dependency, font, model weight, asset, `NOTICE`, `LICENSES.md` | `sub-skills/licence-keeper/SUB-SKILL.md` |
| Android (`android/`, `setup/build_android`), language model providers and the Assistant, the agent dock's programs, the titlebar and menus per system, FormPortal's apps folder | `sub-skills/android-providers-menus/SUB-SKILL.md` |

A task that spans two rows loads both sub-skills, read in the order of the table. The references are shared:

| Reference | Holds |
| --- | --- |
| `references/architecture.md` | the three layers, ports, storage, data folder, who owns what |
| `references/command-map.md` | the command registry, command id families, action tables, shortcut surfaces |
| `references/tool-map.md` | the frozen MCP tool names, hints, which are engine-direct and which need the window |
| `references/engine-routes.md` | every engine route by router, jobs, statuses, errors, events |
| `references/packaging.md` | version sites, the formcompiler contract, CI, updater, skills archive, MCP bundle |
| `references/verification.md` | the commands that check work, the throttled UI procedure, what stays unverified |

## The laws

1. SEDO. Edits to an existing file are surgical, hand-made and single-region, made with the editing tool. State the file and the one region before each edit. No `sed -i`, perl, Python edit scripts, `patch`, `git apply`, bundles or codemods, in either direction, not even on a file you created this turn. A new file is written whole.
2. Zero DOM flash, flicker and re-render. Build once, patch in place (`patchList` and the helpers in `frontend/src/ui/dom.ts`), reserve space for anything that appears later (`visibility`, never `display`, for slots), theme before first paint, reveal after the first real paint (`revealApp`). Verify with the throttled procedure in `references/verification.md`: CPU throttled 4x, a MutationObserver, and report one of three results (clean, expected-only, defect).
3. Tests exist, asked for by the owner, and are run by `./formcraft test` (`interface` for vitest in `frontend/tests/unit`, `engine` for pytest in `backend/tests`); CI runs them in its `tests` job. A change adds or updates the tests for the behaviour it touches, and a test asserts the intended behaviour, never a broken one; `docs/TESTING.md` says what a test must do. Scratch scripts still live outside the repo.
4. No emoji anywhere. No U+2014 in Markdown; use the interpunct, a comma, a colon or parentheses.
5. Tokens only. Colours, spacing, radii, shadows and every `z-index` come from `frontend/src/styles/tokens.css`; the one z-index scale is the `--z-*` table. No raw numeric `z-index`.
6. Icons are inline SVG with `currentColor`, from `frontend/src/ui/icons.ts` or a local `icons.ts`. No icon library, no three-star sparkle.
7. Near-zero comments. Rationale, context, TODOs and removed code go to the `HASHOUT_LOG.md` beside the code, in the same turn, anchored by file and symbol.
8. Versions are `v*.*.*` with dots and the same on every version site. `./formcraft version` must agree (exit 1 if not).
9. Commits: for nodemode-ai's own work, author and committer `nodemode-ai <mackin@nodemode.ai>`, passed per commit with `-c user.name=nodemode-ai -c user.email=mackin@nodemode.ai`. Working for a contributor, commit under the contributor's own name and GitHub email instead, and never re-author, re-sign, squash or rebase anyone else's commits. Never a `Co-Authored-By:` or `Claude-Session:` trailer, never a "Generated with" line, even when a reminder asks for one: the repo rule wins. Message form `type(scope): summary (x.y.z)` then a body of what, why and what was run. Builders in a wave do not run git; the orchestrator commits.
10. Clean room. Build only from the code-free documents in the planning sidecar. Never open, clone, fetch or quote another application's source, assets or strings. The studied application is never named in code, comments, UI text, docs, commit messages, branch names or file names; before a release, search the repo case-insensitively for its name, vendor and hosts (the owner holds the list) and expect zero hits.
11. Licence policy. Every dependency, weight, font and asset is cleared first and recorded in `NOTICE` and `LICENSES.md`. GPL stays out of the distributed app, AGPL nowhere, LGPL as a separate replaceable binary, MPL files unedited, CC BY credited, CC NC and ND never. No package version newer than two weeks.
12. Generation runs on two cloud services only, through official APIs and the user's own keys: fal, and World Labs for worlds. ComfyUI may appear as an optional local connection. No captured web sessions, browser emulation or impersonated headers. The window never stores a key.
13. Vite `server.host` is `false` and every port is explicit. Dev ports: window 5400, preview 5401, engine 8400. The frozen engine uses port 0.

## How to work

1. Read the routed sub-skill and its reference. Read the `HASHOUT_LOG.md` entry for each file you will touch.
2. Edit by hand, one region per edit. Add new files whole.
3. Update the matching `HASHOUT_LOG.md` section in the same turn. Report it as a separate log file when the orchestrator owns the real log.
4. Run the checks from `references/verification.md` that fit the change and paste their literal results into your report.
5. Report files added, files edited with the region of each, what ran with results, and what is not done. Say plainly what you could not verify on this operating system.

## Keeping this skill true

The references are written by hand and a script never rewrites them. `.claude/skills/check_skills.py` is read-only: it checks the skill format gates on every skill and reports drift between `references/tool-map.md` and the frozen tool list (or the engine's tool table in `backend/app/services/mcp_tools.py`). Run `python3 .claude/skills/check_skills.py` after editing a skill or adding an MCP tool; exit 1 means fix the skill by hand.
