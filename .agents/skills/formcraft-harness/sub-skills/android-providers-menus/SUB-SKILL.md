---
name: android-providers-menus
description: "Owns formcraft's Android build, its language model providers and Assistant, the agent dock's program list, the titlebar and the menus per operating system, and FormPortal's apps folder. Load when a task touches android/, setup/build_android, backend/formcraft_android.py, providers.py, the Assistant, Termux or Ollama tabs, the own titlebar, the Linux desktop-titlebar setting, the macOS global menu, or finding another Form app."
---

# Android, providers and menus

## Purpose

Keep the family's contracts true in formcraft: one engine and one window on desktop and Android, one provider setting, one dock, one command list for every menu.

## Android

- `android/` is FormPDF's shell with formcraft's names (`ai.nodemode.formcraft`, minSdk 34, arm64-v8a). `MainActivity.kt` injects `window.__FORMCRAFT_WINDOW_KEY` and `window.__FORM_PLATFORM__` (`{os: "android", form: "desktop" | "tablet" | "phone"}`) at document start; `Engine.kt` starts `backend/formcraft_android.py` through Chaquopy and publishes the engine through `EngineProvider.kt`; `Files.kt` copies an opened `.fcrft` into the data folder and keeps the Keystore key that seals the engine's keys file.
- `Termux.kt` and `EngineProvider.kt` are the family's shared files. Change only their package line; a fix goes to the shared copy first.
- `setup/build_android [VERSION]` stages only `backend/app`, `backend/formcraft_android.py` and `frontend/dist`. FFmpeg is `jniLibs/arm64-v8a/libffmpeg.so`, `libffprobe.so` and its libraries, checked against `backend/app/services/ffmpeg_record.py`; nothing is downloaded at run time. Without an `aarch64-linux-android` record the build stops unless `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1`.
- In the engine, `config.is_android()` gates what cannot run: terminal tabs (`terminal.unavailable()`), FFmpeg downloads (`binaries.fetch`), the starter library and demos (not staged). Say "not on Android" in the app's own words.
- Saving: the engine writes into `FormCraft/Outbox` (`services/outbox.py`), `frontend/src/ui/android-save.ts` calls the bridge's `save` or `saveFolder`, and the notice waits for the answer: the final name, or empty after a cancel. Never show a private path on Android.
- `setup/android_start_check` starts the engine twice with only `requirements_android.txt`; run it after a change to `formcraft_android.py`, `runtime.py`, the requirements or the lifespan. `sys.platform` is "android" there, not "linux".
- A menu or list with a field closes through `onWindowResize` in `typing.ts`, never on a plain resize: the keyboard changes the height. Handle reach goes through `finger.ts`.
- In the window, `frontend/src/ui/android.ts` (`onAndroid`, `formFactor`, `bridge`, `ask`) and `frontend/src/styles/android.css` (`:root[data-form]`). The boot script in `index.html` sets `data-form` before the first paint. The full menu row shows on every form factor and scrolls sideways.

## Providers and the Assistant

- `backend/app/services/providers.py`: presets, custom entries, `normalised`, `check`, `models`, `wire` (the endpoint per model), `Conversation`. Stored under `providers` and `assistant` in `settings.json` through `settings.section` and `settings.set_section`; `settings.update` keeps them.
- Keys go through `secrets.py` as `provider:[id]`: the system password store, else the sealed `keys.sealed` file (mode 0600). A key is sent only to its provider's address, over https or to this device.
- Routes in `backend/app/routers/providers.py`, all behind the window key. The window side is `frontend/src/io/providers.ts`, `frontend/src/ui/prefs-providers.ts` and `frontend/src/ui/assistant.ts`, which offers the command list (risky commands left out) as one `run_command` tool. `assistant.enabled` is false by default.

## Agent dock

- The shared dock folder and `agent_lookup.py` are hash-locked; `./formcraft agents sync --check` fails if either changes. OpenCode and Ollama are registered at run time in `agent_programs.py`, and Grok's title is set to Grok Build there.
- Desktop tabs: shell, Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama, plus the Assistant. Android tabs: Assistant, Termux agents, Ollama (by its address).

## Titlebar and menus

- The command list (`frontend/src/engine/commands.ts`, menus in `frontend/src/ui/menus.ts`) feeds the in-window menu bar, the macOS menu bar, shortcuts and the Assistant.
- `src-tauri/src/titlebar.rs` decides the mode when the window is built (`own` on Windows and Linux, `desktop` when `window.desktopTitleBar` is set on Linux, `mac`) and passes it as `window.__FORMCRAFT_TITLEBAR__`. Decorations follow it. Never draw menus inside a macOS window.
- `frontend/src/ui/caption-buttons.ts` holds the caption buttons, resize edges and the Linux setting command `desktop-title-bar`.

## FormPortal

`backend/app/services/formportal_paths.py` and `src-tauri/src/formportal_paths.rs`: `portal_root`, `apps_folder`, `install_path`, `program`. Anything that finds another Form app asks these first.

## Checks

`npx tsc --noEmit` and `npm run build` in `frontend`, `cargo check --locked` in `src-tauri`, `./formcraft test`, `./formcraft agents sync --check`, `python3 .claude/skills/check_skills.py`. The APK is built by formcompiler; Kotlin is not compiled by the repository's own checks.
