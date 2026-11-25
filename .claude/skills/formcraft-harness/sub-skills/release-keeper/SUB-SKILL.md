---
name: release-keeper
description: "Owns versions and release mechanics for formcraft: version sites, tauri.conf.json, the CI workflow, setup scripts, the updater, file associations, release notes, the .mcpb bundle and the skills archive contract. Load when a task bumps a version, edits setup/, .github/workflows, src-tauri config or CHANGELOG.md, or prepares a release."
---

# Release keeper

## Purpose

Keep the repo releasable by formcompiler without a human fix-up. Hand back a tree where every version site agrees and every verb formcompiler calls works.

## Preconditions

Read `references/packaging.md`. Read the `src-tauri/HASHOUT_LOG.md` entries for `tauri.conf.json`, `build.rs` and `capabilities`.

## Procedure

1. Bump every site together (list in `references/packaging.md`); run `./formcraft version` until it exits 0. The version is `v*.*.*` with one-digit patch, and the ref name must equal `tauri.conf.json`.
2. Edit `setup/` scripts by hand, one region each; both `formcraft` (LF) and `formcraft.bat` (CRLF) stay pinned by `.gitattributes`.
3. Tests exist and are run by `./formcraft test`; CI builds, type-checks and runs them in its `tests` job. Keep that job when editing the workflow.
4. Updater and licence resources are `tauri.conf.json` and `capabilities/default.json` regions; remember the window is a remote origin, so commands are allow-listed in `build.rs`.
5. Keep the three extension lists equal (`fcrft`).
6. A new top-level `.claude/skills` folder must pass `check_skills.py` before a release.
7. GPL repos (formcompiler, FormPortal) are not in this workspace: write prepared changes as descriptions in the planning sidecar, never as patches or code copied from them.
8. Commit identity and message form follow the harness laws; the orchestrator commits.
9. Log in the matching `HASHOUT_LOG.md` and `CHANGELOG.md` (`## x.y.z · date`).

## Gate

- `./formcraft version` exits 0.
- `bash -n` passes on edited shell scripts; the workflow YAML parses.
- `python3 setup/release_notes.py vX.Y.Z` prints the section.
- No signing secret, key or token is present in any file.

## Hands back

Sites changed, command output, anything only formcompiler can verify.

## Owned resources

- `references/packaging.md`, `references/verification.md`.
