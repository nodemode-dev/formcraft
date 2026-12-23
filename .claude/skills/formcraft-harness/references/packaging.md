# Packaging and release

## Contents

- Version sites
- What formcompiler calls
- CI rules
- Updater
- File associations
- Licences in the bundle
- Skills archive and MCP bundle
- Signing

## Version sites

`./formcraft version` (`setup/versions.py`) checks every site and exits 1 on disagreement. Required: `src-tauri/tauri.conf.json` (`version`), `frontend/package.json`, `src-tauri/Cargo.toml`, `backend/app/core/config.py` (`VERSION`), `README.md` version badge. Optional: `frontend/package-lock.json` (two places), `src-tauri/Cargo.lock`, from v0.8.0 `setup/form-app.json` and `setup/mcpb/manifest.json`, and from v0.13.0 the `README.md` status badge (`status-Live%20--%20vX.Y.Z`). `frontend/src/version.ts` reads `package.json`. The patch is one digit. Each doc that carries "Current build version" or "Version" (the three `HASHOUT_LOG.md` files, `LICENSES.md`, `NOTICE`, `CHANGELOG.md`) moves with it. The ref name must equal the version in `tauri.conf.json`.

## What formcompiler calls

formcompiler lives outside this repo (`nodemode-ai/formcompiler`, GPL, never copied here). It calls only these verbs on the app repository:

| Call | Meaning |
| --- | --- |
| `./formcraft install` plus `install_args` (kept empty) | backend venv and frontend install |
| `./formcraft install-desktop` | Rust and system packages check, PyInstaller, Tauri CLI |
| `./formcraft desktop build --config FILE [--target TRIPLE]` | build frontend, freeze engine, `tauri build` with merged config (`call formcraft.bat` under cmd) |
| read `tauri.conf.json` | `version`, `productName`, `identifier`, `bundle.macOS.minimumSystemVersion` |
| check workflow | a success of `.github/workflows/ci.yml` on the release commit |
| skills | every folder under `.claude/skills` with a `SKILL.md` |
| notes | `python3 setup/release_notes.py vX.Y.Z` or the `CHANGELOG.md` section |
| assets | `python3 setup/mcpb.py` builds the `.mcpb` attachment |

formcompiler itself writes `latest.json`, `SHA256SUMS.txt`, `form-app.json`, the skills zip, the macOS updater archive rename, notarization, the release draft and the feed. Do not build those here.

## CI rules

`.github/workflows/ci.yml`: triggers `push` on `main` and `compile_v*` (branches and tags), `pull_request`, no `paths` filter; `permissions: contents: read`; concurrency cancels only pull request runs; one job `check` on a matrix of ubuntu, macos and windows (Node 22, Python 3.12): `npm ci`, `npm run typecheck`, `npm run build` in `frontend/`, `pip install -r backend/requirements.txt`, `formcraft_engine.py --selfcheck`, `setup/versions.py`, `check_skills.py` (skipped with a printed line when absent). No cargo, compileall, `bash -n`, YAML parse, release notes, text scan or tests in CI. No pytest, vitest, Playwright or `npm test`.

## Updater

`tauri-plugin-updater` (crate and `@tauri-apps/plugin-updater`), `plugins.updater` in `tauri.conf.json` with an empty `pubkey` and an endpoints placeholder, `bundle.createUpdaterArtifacts`, the capability entry, and an Updates section in Preferences (`ui/prefs-updates.ts`, `io/updater.ts`). The public key and endpoint are merged by formcompiler from its variables. The private key and password never touch this repo. `setup/package_desktop.py config` prints the `--config` JSON built from the environment.

## File associations

Three lists must stay equal: `tauri.conf.json` `fcrft` association, the registry `catalog.project_extensions` (`[".fcrft"]`) and `products.json`. Linux MIME and desktop files are in `src-tauri/linux/`. Open-by-argument is in `src-tauri/src/opens.rs` (`from_args`: absolute path, `.fcrft`, is a file, at most 64), second launch in `instance.rs`.

## Licences in the bundle

`LICENSE`, `NOTICE`, `LICENSES.md`, the LGPL text and the written offer ship as `bundle.resources` (target folder `licenses/`). The macOS override `tauri.macos.conf.json` also ships the engine folder; confirm both merge.

## Skills archive and MCP bundle

The release zips `formcraft-skills-vX.Y.Z.zip` from `.claude/skills` (skill folders at the top, `__pycache__`, `node_modules`, `.git`, `.DS_Store`, `Thumbs.db`, `.pyc` excluded, sorted entries dated 1980-01-01, a symlink leaving the folder stops the release). A loose file such as `check_skills.py` beside the skill folders is not a skill. Skill gates: name 64 characters or fewer and equal to the folder, description 1024 or fewer with no XML tag, no emoji, no U+2014, no archives, under 30 MB, at most 200 files, at most 67 media, exactly one `SKILL.md` per skill, sub-skills named `SUB-SKILL.md`, frontmatter keys limited to `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`.

The `.mcpb` (`setup/mcpb.py`, `setup/mcpb/manifest.json`) wraps `setup/mcp_stdio.py`; it is a release attachment only. On Windows it takes the folder `formcraft-engine-files` in with the program. Client configs at the repo root launch `./formcraft run mcp`.

## Signing

Signing keys, notarization and Apple or Windows credentials live in formcompiler secrets. Nothing in this repo reads or writes them.
