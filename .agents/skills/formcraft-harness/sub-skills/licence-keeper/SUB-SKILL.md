---
name: licence-keeper
description: "Clears and records licences for formcraft: every dependency, model weight, font, sound, image and downloaded program, in NOTICE and LICENSES.md. Load when a task adds, upgrades or removes a package, crate, npm module, font, asset or bundled binary, or when the licence policy is in question."
---

# Licence keeper

## Purpose

Nothing ships unrecorded. Hand back a dependency decision with its licence, its place in the bundle and its obligation written where `NOTICE` and `LICENSES.md` expect it.

## Preconditions

Read the head of `LICENSES.md` (house rules, contents) and `NOTICE`.

## Procedure

1. Read the licence from the package metadata (`cargo metadata --locked`, `npm view`, PyPI JSON), not from memory.
2. Apply the policy: GPL stays out of the distributed app; AGPL nowhere; LGPL only as a separate replaceable binary (ffmpeg is downloaded at first run); MPL files stay unedited; CC BY is credited; CC NC and ND never; fonts need an open licence (SIL OFL).
3. Check the release age: no version newer than two weeks; pin exactly (`frontend/package.json`, `backend/requirements*.txt` with Linux and Windows markers, `src-tauri/Cargo.toml`).
4. Record in `LICENSES.md` the row item, version, licence, where it ships and obligation, in the right section (shell, engine, window, build tools, system libraries, downloaded programs, family code, original assets, catalogue data, starter pack). Add licence text blocks for a new licence. Update the "Version" header lines.
5. Add or amend the `NOTICE` paragraph when the obligation needs attribution.
6. A new transitive native wheel needs a check on every platform formcompiler builds (macOS, Windows, Linux).
7. Prefer no new dependency: hand-written code in the repo's own style is usually cheaper than a licence row.

## Gate

- Every new item has a row and a licence read from metadata.
- Lockfiles agree with the pins; `npm audit` and the engine self-check show nothing new.
- The studied application's name appears in no record.

## Hands back

The decision per item (accepted or refused with the rule), the rows added, the files edited with regions.

## Owned resources

- `references/packaging.md` for what ships in the bundle.
