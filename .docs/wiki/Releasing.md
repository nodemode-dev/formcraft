# Releasing

formcraft builds nothing for release in its own repository. formcompiler (nodemode-dev/formcompiler) builds, signs and drafts every release from its registry entry for formcraft (apps/formcraft.json in formcompiler), and a private publishing pipeline puts the published files on the download store (https://dl.formai.studio) and in the catalogue that FormPortal and https://formai.tools/download/ read. This repository's job is to land a version bump on main with CI green. The branch rules are in `.docs/BRANCHING.md`.

## The release flow

1. **The work.** Work branches land on main through pull requests, each merged with a merge commit, never squashed ([[Development-Workflow]]).
2. **The release commit.** The last commit of a series is `chore(release): X.Y.Z, <summary>`. It changes every version site at once (the table below) and adds the release's section to `CHANGELOG.md`.
3. **The pull request.** The owner's `fpush` (or `formpr`) signs the commits, opens the pull request and merges it with a merge commit when CI passes.
4. **The build.** The owner runs `formai-build`. It offers formcraft when the version on main is new and, once confirmed, creates or moves the branch `compile_vX.Y.Z` to main's head. The same can be done by hand with `git push origin main:refs/heads/compile_vX.Y.Z`. formcompiler's watch workflow runs every hour and its tick workflow starts the watch every 15 minutes, so the release starts within minutes.
5. **The gate.** formcompiler's release workflow checks that the ref names the version, that the commit is on main, that the version is above the highest published one, that `src-tauri/tauri.conf.json` reads the same version, and that `ci.yml` passed on that exact commit. It waits up to 45 minutes for checks that are still running.
6. **The builds.** In contract mode formcompiler runs `./formcraft install`, `./formcraft install-desktop` and `./formcraft desktop build --config FILE` on macOS (Apple silicon and Intel), Linux x64 and Windows x64, plus the experimental android extra, which runs `setup/build_android "$FORMCOMPILER_VERSION"` on ubuntu-24.04 with Python 3.13, Java 17 and the `aarch64-linux-android` Rust target (see [[Android]]). An experimental extra that fails does not block the desktop release. formcompiler also makes the Windows portable zip and the Linux Flatpak from the build.
7. **The draft.** formcompiler drafts the release `vX.Y.Z` on nodemode-dev/formcraft, tagged at the gated commit, with a SHA256SUMS.txt checksum list, `form-app.json` and `formcraft-skills-v<version>.zip`. The release text is the version's `CHANGELOG.md` section. The owner reviews the draft and publishes it; a published release is never overwritten, so a fix needs a new version.

formcompiler holds the Apple and Windows signing identities, the updater key and the Android release key (`FORMAI_ANDROID_KEYSTORE`, `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS`, `FORMAI_ANDROID_KEY_PASSWORD`); none of them live here. Without them macOS builds are signed ad hoc, Windows builds are unsigned and the APK is signed with the debug key.

## Version sites

Every release commit changes the same set. `./formcraft version` (which runs `setup/versions.py`) lists the sites and exits 1 when any disagree; CI runs it too.

| File | What changes |
| --- | --- |
| `src-tauri/tauri.conf.json` | `version`. formcompiler and the Android build read the version here |
| `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` | the shell crate |
| `native/Cargo.toml`, `native/Cargo.lock` | the character engine's crates (two entries in the lock file) |
| `frontend/package.json`, `frontend/package-lock.json` | `version` (two fields in the lock file) |
| `backend/app/core/config.py` | `VERSION` |
| `setup/form-app.json`, `setup/mcpb/manifest.json` | the agent block and the Claude Desktop bundle manifest |
| `README.md` | the version badge and the status badge |
| `backend/HASHOUT_LOG.md`, `frontend/HASHOUT_LOG.md` | the current-version line |
| `LICENSES.md` | its version header line |
| `CHANGELOG.md` | the release's section, `## X.Y.Z · date`, newest first, with Added, Changed, Fixed and Improved written for the people who use the app |

A pre-release suffix such as `0.15.0-beta.1` is accepted; formcompiler treats `-beta.N` and `-rc.N` as the beta channel, which never reaches the update feed.

## CI

`.github/workflows/ci.yml` runs on pushes to `main` and `compile_v*`, on `compile_v*` tags and on pull requests. A cancelled run on main or a compile branch would count as a refusal, so only pull request runs are cancelled by a newer push.

| Job | Runs on | Steps |
| --- | --- | --- |
| `check` | ubuntu, macOS, Windows | `npm ci`, `npm run typecheck` and `npm run build` in `frontend/`, the engine's requirements, `backend/formcraft_engine.py --selfcheck`, `setup/versions.py`, and `.claude/skills/check_skills.py` |
| `tests` | ubuntu | `npm test` (vitest) in `frontend/`, `python -m pytest` in `backend/`, and `setup/notices.py --check` (the third-party notices cover what ships) |
| `android-start` | ubuntu, Python 3.13 | only `backend/requirements_android.txt`, then `setup/android_start_check` starts the engine twice, the second time after a kill |
| `characters` | ubuntu, macOS, Windows | `setup/form3d.py` fetches the pinned form3d and checks it, `cargo clippy` in `native/`, then the Python module is built and imported |
| `install` | ubuntu | `./formcraft install`, then the engine self-check from the virtual environment it made in `backend/` |

No job here builds the APK; that is done only by formcompiler's extra, or by hand.

## Build locally

```shell
./formcraft install
./formcraft install-desktop
./formcraft desktop build
python3 setup/package_desktop.py linux-tar    # a tarball of the deb's files, Linux only
setup/build_android 0.20.1                     # the APK, see the Android page
```

`desktop build` builds the window, freezes the engine with PyInstaller (it runs `--selfcheck` on the result), copies it beside the shell and runs `tauri build`. `LICENSE`, `NOTICE`, `LICENSES.md`, `THIRD-PARTY-NOTICES.txt`, the LGPL 2.1 text and `setup/form-app.json` ship inside the bundle, and so do `assets/starter/` and `assets/demos/`, through `bundle.resources` in `src-tauri/tauri.conf.json`.

## Notes and the MCP bundle

- `python3 setup/release_notes.py v0.20.1` prints the `CHANGELOG.md` section for a version, without its heading.
- `python3 setup/mcpb.py` packs one `.mcpb` per platform and architecture, the Claude Desktop bundle, from the built engine (`--binary`, `--platform`, `--arch`, `--out`) with `setup/mcpb/manifest.json`. It is not part of the release.
- `setup/form-app.json` is the agent block (`formcraft mcp`) that formcompiler's generated `form-app.json` can supersede.

## The updater

`src-tauri/tauri.conf.json` carries an empty `plugins.updater.pubkey` and an endpoint on formcompiler's `formcraft-updates` release. formcompiler writes the public key only when `TAURI_UPDATER_PUBKEY` is set, and signs the updater files with `TAURI_SIGNING_PRIVATE_KEY`. Until both are in place Preferences, Updates cannot check, and FormPortal or the download page is the way to update.

## Checklist before the release commit

1. `./formcraft version` reports agreement on the new version.
2. `CHANGELOG.md` has a `## X.Y.Z · date` section and `setup/release_notes.py` prints it.
3. `LICENSES.md`, `NOTICE` and `THIRD-PARTY-NOTICES.txt` cover every new dependency; `python3 setup/notices.py --check` passes.
4. `ci.yml` is green on the pull request.
5. For a first try of something risky, use a beta version such as `0.15.0-beta.1`.

## Contract

- The version file, the compile branch name and formcompiler's registry must agree, or the release is refused at the gate.
- The file-extension lists (`tauri.conf.json`, the registry's `project_extensions`, FormPortal's catalogue) stay equal: `.fcrft` everywhere.
- Nothing signs, notarises, tags or pushes a release from this repository.
