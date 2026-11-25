# Verification

## Contents

- Commands
- Throttled UI procedure
- Scratch work
- Unverifiable here
- The report

## Commands

| Check | Command |
| --- | --- |
| Frontend types | `cd frontend && npx tsc --noEmit` (or `npm run typecheck`) |
| Frontend build | `cd frontend && npm run build` (tsc then Vite) |
| Engine syntax | `python3 -m py_compile` on each changed file; `python3 -m compileall -q backend/app backend/formcraft_engine.py setup` |
| Engine self-check | `cd backend && python formcraft_engine.py --selfcheck` |
| Both of the above | `./formcraft selfcheck` |
| Shell | `cd src-tauri && cargo check --locked` (needs WebKitGTK dev packages on Linux; say so if missing) |
| Versions | `./formcraft version` |
| Shell scripts | `bash -n setup/script` |
| Catalogue | `app/catalogue/validate.py` runs at load and in `--selfcheck` |
| Skills | `python3 .claude/skills/check_skills.py` |
| Text rules | search changed Markdown for U+2014 and every changed file for emoji |

Tests exist and are run by `./formcraft test` (`./formcraft test interface` for vitest, `./formcraft test engine` for pytest); `docs/TESTING.md` says what a test must do.

## Throttled UI procedure

Run it for any change that touches the DOM. Use a scratch harness outside the repo.

1. Build (`npm run build`) and serve it from a scratch engine or Vite on a port other than 5290 and 8290 (the guard accepts only the 5290 and 5291 origins, so run the check from those origins on a free machine or ask the owner).
2. In Chromium over CDP set `Emulation.setCPUThrottlingRate` to 4.
3. Attach a `MutationObserver` (childList, attributes, characterData, subtree) to the touched subtree and the overlay root, and a layout-shift observer.
4. Perform the interaction at least three times: open, close, reopen, switch studio, scroll, resize.
5. Read the records and report exactly one of three results:
   - clean: no childList records inside the touched subtree after the first build, no same-value attribute writes, no characterData writes, no layout shift;
   - expected-only: the only records are ones the foundation is documented to make (for example the scrim `hidden` toggle), listed with counts;
   - defect: any flash, re-render or shift; fix it and run the procedure again.
6. Check identity: a host element survives a studio switch (same node), a list patch keeps surviving rows (no remove and re-add).

## Scratch work

Scratch scripts, engines and Vite servers live in `/home/claude/work/scratch/[agent]/`, never in the repo. Engines run on ports other than 8290; Vite on ports other than 5290. A scratch engine uses its own `FORMCRAFT_DATA_DIR` so the owner's library is never touched. A mocked provider replaces fal and World Labs because no keys exist on the build machine.

## Unverifiable here

State plainly, per operating system, what was not run: macOS dmg, notarization, NSIS registration, file associations on a real desktop, the updater against a live feed, a real client over Windows pipes, any call to a paid provider. A claim of "works" needs the command and its output.

## The report

Files added; files edited with the region of each edit; commands run with literal results; what is not done. Keep it short and factual.
