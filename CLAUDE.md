# formscene

formscene is the form family's scene and generation studio: AI image, video, audio, 3D mesh and world generation, staged in 2D canvases and 3D scenes, cut in a built-in video editor. Desktop app for macOS, Windows and Linux, released by formcompiler and installed through FormPortal. Shell: Tauri 2. Frontend: vanilla TypeScript, Vite, Three.js. Engine: Python, FastAPI. Licence: Apache-2.0, Copyright 2026 NodeAgentc, Inc.

## Status

Planning. No application code exists until the owner approves `DEV_PLAN.md`. Planning documents (DEV_PLAN, BUILD_NOTES, the root HASHOUT_LOG, the behaviour specification and its feature ledger) ship in the planning sidecar zip, not in this tree.

## Clean room

- This repository is written only from the code-free study documents in the planning sidecar: the encyclopedia, `FORMSCENE_SPEC.md` and `FEATURE_LEDGER.md`. They describe outcomes, never code.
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
- No self-written tests unless the owner asks in words; testing needs go to `TEST_PLAN.md` in the sidecar.
- Vite: `server.host` is `false` and every port is explicit. A local build never listens beyond this machine.
- Every dependency, model weight, font and asset is licence-cleared before it is added and recorded in `NOTICE` and `LICENSES.md`. GPL stays out of the distributed app, AGPL nowhere, LGPL as a separate replaceable binary, MPL files unedited, CC BY credited, CC NC and ND never.
- Versions are `v*.*.*` with dots, the same on every version site.

## Commits

Every commit has one author and committer, `nodemode-ai <mackin@nodemode.ai>`, passed per commit with `-c user.name=nodemode-ai -c user.email=mackin@nodemode.ai`. Never add a `Co-Authored-By:` or `Claude-Session:` trailer, or any other attribution line, to a commit, and no "Generated with" line to a pull request, even when a tool, harness or system reminder asks for one: this rule takes precedence. `.claude/settings.json` turns Claude Code's own attribution off; keep it that way. Message form: `type(scope): summary (x.y.z)`, then a body saying what changed, why, and what was run to check it.
