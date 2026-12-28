# Development workflow

How changes are made to formcraft: the conventions every change follows, the checks CI runs, and where the branch model lives. The branch table, the pull request flow and the release cut are in `.docs/BRANCHING.md`; the release itself is on [[Releasing]].

## Conventions

| Rule | What it means here |
| --- | --- |
| Surgical edits | an existing file is changed by hand, one region at a time. No patch, diff, `git apply`, `sed -i`, codemod or edit script |
| No comments in code | source files stay nearly comment-free. Rationale, context and removed code go in the `HASHOUT_LOG.md` beside the code, in the same change: `frontend/HASHOUT_LOG.md`, `backend/HASHOUT_LOG.md`, `src-tauri/HASHOUT_LOG.md`, `android/HASHOUT_LOG.md`. Read the log before editing that side |
| Versions with dots | `v*.*.*` everywhere, the same on every version site; `./formcraft version` checks them |
| Commits | nodemode-ai's own work has one author and committer, `nodemode-ai <mackin@nodemode.ai>`. A contributor, and any chat or agent working for one, commits under the contributor's own name and GitHub email, and nobody else's commits are re-authored, re-signed, squashed or rebased. No co-author, session or "Generated with" line. Form: `type(scope): summary (x.y.z)`, then a body with what changed, why, and what was run |
| Pull requests | merged into main with a merge commit through the owner's `fpush` or `formpr`, never squashed |
| Zero flash | build the interface once and patch it in place, theme before the first paint, reveal after the first real paint |
| Tokens and icons | colours, spacing and every `z-index` come from the tokens; icons are inline `currentColor` SVG, no icon libraries, no emoji |
| Licences | every dependency, model, font and asset is licence-cleared before it is added and recorded in `NOTICE` and `LICENSES.md`; `python3 setup/notices.py --check` checks the shipped notices |
| Clean room | formcraft is written from its own specification. No page, string or file names another application it was studied against |
| Wiki | a change to a subsystem's contract updates its page in `.docs/wiki/` in the same pull request |

The skills in `.claude/skills/` hold the same rules for coding agents: `formcraft-harness` (with sub-skills for commands, studios, the engine, the catalogue, the interface, the agent bridge, releases and licences) for changing the repository, and `formcraft-driving` for using the running app. `python3 .claude/skills/check_skills.py` checks them.

## Before opening a pull request

```shell
./formcraft selfcheck     # engine --selfcheck and the window's typecheck
./formcraft version       # every version site agrees
./formcraft test          # vitest and pytest; see docs/TESTING.md
```

On Windows use `formcraft.bat` with the same words.

## What CI runs

`.github/workflows/ci.yml` runs on pull requests, on pushes to main and `compile_v*`, and on `compile_v*` tags:

| Job | Checks |
| --- | --- |
| `check` (ubuntu, macOS, Windows) | `npm ci`, `npm run typecheck`, `npm run build`, the engine's requirements, `backend/formcraft_engine.py --selfcheck`, `setup/versions.py`, `.claude/skills/check_skills.py` |
| `tests` (ubuntu) | `npm test` in `frontend/`, `python -m pytest` in `backend/`, `setup/notices.py --check` |
| `android-start` (ubuntu) | `setup/android_start_check` with only the Android packages on Python 3.13 |
| `install` (ubuntu) | `./formcraft install` and the engine self-check from the installed environment |

`.github/workflows/wiki.yml` publishes `.docs/wiki/` to the GitHub wiki after a push to main that changes it.

CI does not run cargo, the Android build or a desktop package build; formcompiler does those at release time. A cancelled run on main or a compile branch counts as a refusal, so only pull request runs are cancelled by a newer push.

## Tests

The tests were asked for by the owner. `docs/TESTING.md` says what a test must do: it asserts the intended behaviour, never a broken one. Interface tests are in `frontend/tests/unit` (vitest with happy-dom); engine tests are in `backend/tests` (pytest).

## Related

[[Getting-Started]] · [[Architecture]] · [[Releasing]] · [[Troubleshooting]]
