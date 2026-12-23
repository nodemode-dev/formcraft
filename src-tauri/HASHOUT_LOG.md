# HASHOUT_LOG · shell · formcraft

Living log of all comment content, explainers, rationale, TODOs, and removed or not-ported code for the Tauri shell (`src-tauri/`, `frontend/public/splash.html`, `assets/formcraft_icon.*`). Source files stay comment-free per dev-rules `sub-skills/hashout-log/SUB-SKILL.md`; everything they would have said lives here, indexed. This file is also the compressed contextual map of the shell: read it first, then edit code surgically.

Current build version: v0.9.1
Last updated: 2026-11-02 · v0.8.0: the `mcp` hand-off, attaching to a running engine, the updater plugin and Updates commands, licence and `form-app.json` bundle resources, the `.fcrft` rank and exported type, and the owner's new icon. Before that, v0.7.0: `launch.rs` (find_family_app, launch_app_with_path for formcut and formvfx) with its handler, build and capability entries; v0.5.0 and v0.6.0 made no shell change. Before that, v0.4.0: the `core:window:allow-destroy` permission in `capabilities/default.json` for the window close guard (the Scene studio's unsaved prompt). Before that, v0.3.0 (W8): pick_open_path, the native open dialog behind Ctrl+O and the project import, and its three wiring places (ten app commands). Before that, F2: Tauri npm pins aligned with the crate (D-01), `FORMCRAFT_PARENT_PID` and the failure dialog that stayed on screen (D-02). Before that, E1: pick_save_path (native save dialog). Before that, wave 2: open_url, pick_folder, single instance, .fcrft open queue (agent C7); shell ported from the owner's formvis shell (agent B1)

Origin: the shell files below are ported and adapted from the owner's formvis shell (`src-tauri/`, Apache-2.0, same owner, Copyright 2026 NodeAgentc, Inc.). Only the parts formcraft needs were taken; the rest is listed under "Not ported" in `src/main.rs`.

---

## Org-navi-map

```
src-tauri/
├── Cargo.toml                    crate manifest, exact pins, per-OS native crates
├── Cargo.lock                    generated lock, commit it
├── build.rs                      app command allow list (remote origin needs allow-<name>), ten commands
├── tauri.conf.json               splash window, CSP, asset scope, bundle, file association
├── tauri.macos.conf.json         macOS bundle override: engine folder as a resource
├── entitlements.plist            macOS hardened-runtime entitlements for the frozen engine
├── capabilities/
│   └── default.json              window permissions and app command permissions; v0.4.0 adds core:window:allow-destroy (close guard)
├── linux/
│   ├── formcraft-project.xml     shared-mime-info definition of *.fcrft (deb, rpm and AppImage ship it)
│   └── formcraft.desktop         desktop entry template (Exec with %F) for the deb, rpm and AppImage
├── binaries/.gitkeep             sidecar folder (frozen engine lands here, git-ignored)
├── icons/                        generated from assets/formcraft_icon.svg (png, ico, icns)
├── HASHOUT_LOG.md                this file
└── src/
    ├── main.rs                   builder, boot thread, main window build, exit hook
    ├── engine.rs                 engine attach, spawn, port read, stop, engine_info
    ├── external.rs               open_url (https, allow-listed hosts), pick_folder, pick_save_path and pick_open_path (native dialogs)
    ├── instance.rs               single-instance plugin, one running window per data folder
    ├── opens.rs                  .fcrft open queue, open-paths event, take_open_paths, bring_forward
    ├── packaged.rs               where the frozen engine sits in a bundle
    ├── reveal.rs                 splash timing, reveal, splash rounding, app_ready
    ├── traffic_lights.rs         macOS lights in the 38 px row, set_window_title
    ├── text_edit.rs              macOS edit-action bridge for focused text fields
    ├── window_state.rs           window.json: size, place, maximised
    └── file_manager.rs           reveal_path: show a file in the OS file manager
frontend/public/splash.html       splash card page (owned by the shell)
assets/formcraft_icon.svg         icon master (1024 viewBox, macOS template margin)
assets/formcraft_icon.png         the master rendered at 1024
```

---

## Table of contents

- [Cargo.toml](#cargo-toml)
- [build.rs](#build-rs)
- [tauri.conf.json](#tauri-conf-json)
- [tauri.macos.conf.json](#tauri-macos-conf-json)
- [entitlements.plist](#entitlements-plist)
- [capabilities/default.json](#capabilities-default-json)
- [src/main.rs](#src-main-rs)
- [src/engine.rs](#src-engine-rs)
- [src/external.rs](#src-external-rs)
- [src/instance.rs](#src-instance-rs)
- [src/opens.rs](#src-opens-rs)
- [src/packaged.rs](#src-packaged-rs)
- [src/reveal.rs](#src-reveal-rs)
- [src/traffic_lights.rs](#src-traffic-lights-rs)
- [src/text_edit.rs](#src-text-edit-rs)
- [src/window_state.rs](#src-window-state-rs)
- [src/file_manager.rs](#src-file-manager-rs)
- [frontend/public/splash.html](#splash-html)
- [assets/formcraft_icon.svg](#formcraft-icon)

---

## Cargo.toml {#cargo-toml}

### Cargo.toml · [dependencies] exact pins
- refers-to: Cargo.toml :: [dependencies], [build-dependencies]
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Every direct dependency is pinned with `=`, per the build rules. formvis ships tauri 2.11.6 with tauri-build 2.6.3 and tauri-plugin-dialog 2.7.3; a fresh resolve of those three with no lock file pulled a newer `tauri-runtime` whose monitor calls return `Result`, and `tauri` 2.11.6 failed with 19 type errors. Resolved by moving the trio to the matching newest set: tauri 2.12.5, tauri-build 2.7.4, tauri-plugin-dialog 2.8.4 (checked clean). `Cargo.lock` is committed so transitive crates stay put. objc2 stays at 0.6.4 and objc2-app-kit and objc2-foundation at 0.3.2, as formvis.

F2 (verifier defect D-01): the crate pin has two npm partners that `tauri build` compares it with: `@tauri-apps/api` (a dependency of `frontend/package.json`) and `@tauri-apps/cli` (a devDependency there, and the fallback `FORMCRAFT_TAURI_CLI_VERSION` in `setup/lib.sh` and `setup/install_desktop.bat`). All three must share the crate's major and minor. They were 2.11.1 and 2.11.4 against the crate's 2.12.5, which stopped every `desktop build` after the frontend build and engine freeze with "Found version mismatched Tauri packages". They are now both 2.12.4 (the newest 2.x on npm; npm has no 2.12.5) and the real build passed with the crate at 2.12.5, so the check tolerates a patch difference. When the crate pin moves, move the three npm-side pins with it. See `frontend/HASHOUT_LOG.md`, package.json entry.

### Cargo.toml · tauri features
- refers-to: Cargo.toml :: tauri features
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`macos-private-api` is required by the transparent splash window (`macOSPrivateApi` in the config). `protocol-asset` is required by `app.security.assetProtocol.enable` (tauri-build refuses the config without it). formvis' `devtools` feature (Web Inspector in release builds, private macOS API) is not enabled: debug builds already have the inspector, and the private API matters for the Mac App Store.

### Cargo.toml · [target.'cfg(target_os = "macos")'.dependencies]
- refers-to: Cargo.toml :: objc2, objc2-app-kit, objc2-foundation features
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Features are the ones the ported code touches: NSWindow, NSButton, NSControl, NSView, NSResponder, NSColor, objc2-core-foundation (title bar buttons, alpha, splash mask) and NSGeometry (frames). formvis' NSDocumentController, NSString and NSURL features served only its recent-documents list, which is not ported. The macOS-only code (reveal.rs set_seen and round_splash, traffic_lights.rs, text_edit.rs) was type-checked and clippy-checked from Linux with `cargo check --target aarch64-apple-darwin`, the C compiler for objc2-exception-helper stubbed out (a check never links it); it has never been run on a Mac. Checking the macOS or Windows target also needs `src-tauri/engine/` (macOS) or `binaries/formcraft-engine-<triple>.exe` (Windows) to exist, as any build does.

### Cargo.toml · crates formvis has that formcraft does not
- refers-to: Cargo.toml :: dependencies not carried over
- kind: alternative
- logged: v0.1.0 · 2026-11-01

Not carried over: tauri-plugin-shell (the engine is started with std::process, no sidecar API needed), tauri-plugin-updater (release phase, DEV_PLAN item "updater keys"; the compiler contract wants `plugins.updater` present before the first release build), fontdb, x11-dl, webkit2gtk, gtk, windows-sys, formvis-render (Type tool, display profile, renderer recovery, recent documents, native GPU renderer).

### Cargo.toml · tauri-plugin-single-instance, rust-version
- refers-to: Cargo.toml :: tauri-plugin-single-instance, package.rust-version
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Wave 2 (C7) added `tauri-plugin-single-instance =2.5.5` (Apache-2.0 OR MIT, tauri-apps/plugins-workspace, the same plugin formvis uses). Newest stable of the 2.x line when added (2.5.5, published 2026-10-28; 3.0.0-alpha.* skipped); it needs tauri ^2.12, which the lock already had. Adding it to `Cargo.lock` added 38 packages and changed none: the plugin, tracing-attributes, and on Linux only the zbus tree (zbus 5.19.0, zvariant, async-io and friends, rustix) for the D-Bus hand-off. All 38 are MIT, Apache-2.0 or both (rustix and linux-raw-sys: Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT). On macOS and Windows the plugin adds only itself and tracing-attributes to what links. `hermit-abi`, `tempfile` and `uds_windows` sit in the lock but are not linked on any of the three shipped targets (`cargo tree --target ... -e normal`). `rust-version` moved from 1.77.2 to 1.90: tauri 2.12.5 (already locked) and the plugin both declare 1.90, so 1.77.2 had been untrue since wave 1; std::path::absolute (1.79) and Option::is_none_or (1.82) are used. No opener plugin: `open_url` goes through the OS (external.rs), which keeps the tree free of the opener plugin's own permissions and crates.

### Cargo.toml · [profile.release]
- refers-to: Cargo.toml :: [profile.release], [profile.release.build-override]
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Copied from formvis. Not stripped: on the owner's Mac (rustc 1.97.1) the release profile's strip also reached the derive crates Cargo builds for the compiler itself, and a stripped derive library loses the data rustc reads it by, so the next crate failed with E0463 "can't find crate for zerofrom_derive" although the file was there. Release builds carry no debug information either way. The derive crates and build scripts run inside the compiler and are never stripped, whatever the release profile says.

---

## build.rs {#build-rs}

### build.rs · APP_COMMANDS
- refers-to: build.rs :: APP_COMMANDS
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The window shows the page the engine serves on 127.0.0.1, which Tauri treats as a remote origin: commands reach it only through a capability with a remote URL list, and an app command needs a generated `allow-<name>` permission. Adding a command means: the name here, the `allow-` permission in `capabilities/default.json`, the function in `generate_handler!`. Ten commands now (nine before v0.3.0, which added `pick_open_path`; see the wiring entry below): `app_ready`, `set_window_title`, `text_edit`, `engine_info`, `reveal_path`, and from wave 2 `open_url`, `pick_folder`, `take_open_paths`, and from E1 `pick_save_path` (name in `APP_COMMANDS`, `allow-pick-save-path` in the capability, the function in `generate_handler!`). A check from the page (origin `http://127.0.0.1:8290`): all eight answer; `plugin:dialog|open` is refused with "not allowed" (no dialog permission is granted), and `plugin:shell|open` with "Plugin not found".

### build.rs, capabilities/default.json, src/main.rs · pick_open_path wiring
- refers-to: build.rs :: APP_COMMANDS; capabilities/default.json :: permissions; src/main.rs :: invoke_handler
- kind: explainer
- logged: v0.3.0 · 2026-11-01

One name in each of the three lists (see the entry under src/external.rs): `pick_open_path` in `APP_COMMANDS`, `allow-pick-open-path` in the capability, `external::pick_open_path` in `generate_handler!`. The earlier text "nine commands" is ten now. A check from the page: `pick_open_path` answers; `plugin:dialog|open` is still refused.

---

## tauri.conf.json {#tauri-conf-json}

### tauri.conf.json · app.windows[0] (splash)
- refers-to: tauri.conf.json :: app.windows
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Exactly formvis' splash window: 360 by 200, no decorations, centred, transparent, no shadow, built hidden. It is shown only after `reveal::round_splash` has masked it, so no square frame can show first. `url: splash.html` is served from `build.frontendDist` (`../frontend/dist`), which gets the file from `frontend/public/` through Vite.

### tauri.conf.json · app.security.csp
- refers-to: tauri.conf.json :: app.security.csp
- kind: rationale
- logged: v0.1.0 · 2026-11-01

This CSP applies to pages Tauri serves itself (the splash and the embedded build); the main window loads a remote origin, so the engine's own response headers govern that page (since E1 the engine sends a Content-Security-Policy on every HTML response, see `backend/HASHOUT_LOG.md` app/core/window.py; its `connect-src` is `'self'` only, so the first IPC call from the window falls back from Tauri's custom protocol to `postMessage` with one console warning, and every command still works). No `unsafe-eval`, no `unsafe-inline`: Tauri adds hashes for the inline `<style>` and `<script>` of embedded HTML at build time, which is what lets the splash keep its inline style and hook. `connect-src` is `'self'`, the Tauri IPC schemes and `http://127.0.0.1:*` (the engine on a random port); `img-src` and `media-src` also allow blob, data and the asset protocol. `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'none'`.

### tauri.conf.json · app.security.assetProtocol
- refers-to: tauri.conf.json :: app.security.assetProtocol.scope
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Scope is `$DATA/formcraft/**` only, never a wildcard. `$DATA` is `~/.local/share` on Linux, `~/Library/Application Support` on macOS and `%APPDATA%` on Windows, the three default data folders in the brief. A data folder moved with `FORMCRAFT_DATA_DIR` is added at run time by `engine.rs` `publish` (it asks the engine for `dataDir` and calls `allow_directory`).

### tauri.conf.json · bundle
- refers-to: tauri.conf.json :: bundle
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`externalBin: binaries/formcraft-engine` is the onefile frozen engine on Linux and Windows (formvis' split); its stem differs from the product name `formcraft` as FormPortal requires. tauri-build checks that `binaries/formcraft-engine-<target triple>` exists even for `cargo check`, so `./formcraft desktop dev` and CI need the frozen engine or an empty placeholder file of that name. `macOS.minimumSystemVersion` 14.0 is formvis' value, kept for family parity (formcompiler reads it as the deployment target); lower it only if an older macOS must be supported. `fileAssociations`: `.fcrft`, name "formcraft project", role Editor, mime `application/x-formcraft-project` (Linux needs a mime type). `createUpdaterArtifacts` false; formcompiler turns it on only when its signing key is set. No `plugins.updater` and no `resources` entry yet: the updater plugin is not compiled in, and the licences folder does not exist yet; both belong to the release phase.

---

## tauri.macos.conf.json {#tauri-macos-conf-json}

### tauri.macos.conf.json · bundle
- refers-to: tauri.macos.conf.json :: bundle.externalBin, bundle.resources
- kind: rationale
- logged: v0.1.0 · 2026-11-01

On macOS the engine is a PyInstaller one-folder build shipped as `Resources/engine` and started by path; a onefile build unpacked about a gigabyte to a new temporary folder at every launch (about 13 s to the first screen on the owner's Mac against about 1.2 s for the folder build). The folder is `src-tauri/engine`, written by `setup/freeze_backend` and git-ignored.

---

## entitlements.plist {#entitlements-plist}

### entitlements.plist · the two cs keys
- refers-to: entitlements.plist :: com.apple.security.cs.*
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The engine is a PyInstaller build: Python's native libraries are not always signed with the app's team, so the hardened runtime must allow loading them (`disable-library-validation`) and their executable pages (`allow-unsigned-executable-memory`).

---

## capabilities/default.json {#capabilities-default-json}

### capabilities/default.json · permissions
- refers-to: capabilities/default.json :: permissions, remote.urls
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`remote.urls` is `http://127.0.0.1:*` because the engine binds a random port (the desktop engine takes port 0). The window permissions are formvis' set: they cover the caption buttons on Windows and Linux (minimise, maximise, unmaximise, toggle, is-maximized, close, start-dragging, set-decorations), the title text and a size request. `core:default` already holds the event permissions the page uses. The ten `allow-*` entries are the app commands (v0.3.0 added `allow-pick-open-path`, see the wiring entry under build.rs; wave 2 added `allow-open-url`, `allow-pick-folder`, `allow-take-open-paths`; E1 added `allow-pick-save-path`, granted to the engine origin like `pick_folder`, still with no `dialog:*` permission for the page). formvis' dialog, shell, updater and native-renderer permissions are not granted: the dialog plugin is used from Rust only (the failure message, and `pick_folder`), so `dialog:allow-open` stays ungranted and a page cannot reach the plugin's own open command; there is no shell-open permission either, `open_url` is the only way out to a browser. `single-instance` has no commands and so no permission. The `open-paths` event needs no grant to send; listening to it uses `core:event:default`, already in `core:default`.

### capabilities/default.json · core:window:allow-destroy (close guard)
- refers-to: capabilities/default.json :: permissions ("core:window:allow-destroy"); frontend/src/app.ts :: guardClose
- kind: rationale
- logged: v0.4.0 · 2026-11-01

The Scene studio can hold unsaved work, so the window registers a close-requested handler (`getCurrentWindow().onCloseRequested` in `frontend/src/app.ts :: guardClose`) that asks the scene whether it may close (`sceneReadyToClose`: a clean or never-loaded scene answers at once, a dirty one shows Save, Discard changes and Cancel). In `@tauri-apps/api` 2.12.4 (`window.js`, `onCloseRequested`) the wrapper awaits the handler and then calls `this.destroy()` unless the handler called `preventDefault()`. So when nothing is unsaved, or the person chose to discard, the page itself destroys the window, and that command needs its own permission: `core:window:allow-close` only asks the window to close (which raises the close-requested event again) and does not cover `destroy`. `core:window:allow-destroy` was added to the permission list next to `allow-close`, granted to the engine origin like the other window permissions. Without it the destroy call would be refused for the remote origin and the window would stay open after the person had agreed to close (reasoned from the capability model, not run). `window_state.rs` still flushes the window memory on `CloseRequested` and on `Destroyed`, so the saved size and place are written on both paths. Not run: a real Tauri window with an unsaved scene on any platform; the close flow was driven only in the page.

---

## src/main.rs {#src-main-rs}

### src/main.rs · boot, open_main
- refers-to: src/main.rs :: boot, open_main, fail
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Boot runs on its own thread because starting the engine blocks (up to the 120 s limit) and the dialog's `blocking_show` must never run on the main thread. The window is built after the engine reports its port, hidden (macOS: on screen at alpha 0, see reveal.rs) with the page's dark background `#0a0a0a`; the page tokens' dark background must equal that colour or a frame of another colour shows before the page paints. `disable_drag_drop_handler`: Tauri's own handler otherwise takes dropped files and the page never sees a drop event (formvis 1.86.1). The splash is not closed on success: `reveal::show_main` closes it, only a failure path closes it here.

### src/main.rs · on_navigation
- refers-to: src/main.rs :: open_main, WebviewWindowBuilder::on_navigation
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Added over formvis: the main window may only navigate inside the engine origin (`http://127.0.0.1:<port>`). A link to a web page would otherwise replace the whole app with that page, with the app commands reachable only by its capability URL list. External links go through the `open_url` command with its allow list (wave 2, src/external.rs).

### src/main.rs · main window visibility on Windows and Linux
- refers-to: src/main.rs :: open_main (`visible(reveal::BUILD_VISIBLE)`)
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

`reveal::BUILD_VISIBLE` is formvis' constant, kept as it is: false on macOS only. On Windows and Linux the main window is built visible, with the dark background, because a hidden web view there (WebView2, WebKitGTK) can stop its animation frames and the page's reveal runs through them (`revealApp` waits two frames before it calls `app_ready`), which would leave only the 20 s fallback. Consequence, as in formvis: between the engine's port line and `app_ready` the dark main window covers the splash card on those two systems. A smoke run on Linux under a virtual display showed exactly this (splash alone while the engine started, then the dark window, then the page). If the owner wants the splash to stay on top there, the lever is `set_always_on_top(true)` on the splash for non-macOS in `round_splash`; Wayland ignores it.

### src/main.rs · failure dialog
- refers-to: src/main.rs :: fail
- kind: explainer
- logged: v0.1.0 · 2026-11-01

An engine that does not start (no port line, early exit, 120 s limit) or a window that cannot be built hides the splash, shows a native error dialog with the reason, then closes the splash, stops the engine and exits with code 1. formvis only said "failed to start"; the reason sentence is added so a dev run says what to set. The reason is also printed to stderr first, so a terminal launch shows it even if no dialog can be drawn.

F2 (verifier defect D-02, the silent exit): the splash used to be closed before the dialog. The splash is the only window at that point, and Tauri ends the app when its last window closes, so the event loop stopped while the boot thread was still waiting for the dialog (which is queued onto the main thread, `show_message_dialog` runs `run_on_main_thread`). `RunEvent::Exit` ran at once, the process left within 3 ms of the engine's exit and no dialog was ever drawn; strace of the AppImage under a virtual display showed the exit hook (`window.json` flushed, then `engine::stop`'s `kill`) within 3 ms of the engine's exit, and no window other than the splash was ever mapped. After the fix the same run mapped a 698 by 198 dialog 1.6 s after launch showing the engine's own sentence, and the shell left when OK was clicked. The splash is now only hidden (a hidden window still keeps the loop alive) and closed after the dialog returns. Rule: on the failure path never close the last window before the dialog has been answered.

### src/main.rs · wave 2 wiring
- refers-to: src/main.rs :: main (plugin, manage, invoke_handler, setup, app.run), open_main (on_page_load)
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`instance::plugin()` is the first `.plugin(...)` of the builder (the plugin must come first). `opens::Queue` is managed state. The handler list gained `external::open_url`, `external::pick_folder` and `opens::take_open_paths`. In `setup`, the launch arguments are pushed into the queue before the boot thread starts. The main window's `on_page_load` also calls `opens::hold` on `Started` (a reload makes the queue wait for the next `app_ready`). In the `app.run` closure a `#[cfg(target_os = "macos")]` statement turns `RunEvent::Opened { urls }` (Finder double-click, drop on the Dock icon) into pushed paths and brings the window forward; it is a separate `if let` and not a `match` arm, because on the other systems a `match` with one arm trips clippy's `single_match`.

### src/main.rs · not ported from formvis
- refers-to: src/main.rs :: removed formvis items
- kind: alternative
- logged: v0.1.0 · 2026-11-01

Left in formvis (`src-tauri/src/main.rs`), not needed by this turn's brief: launch runs (`LaunchRun`, `take_pending_runs`, `runs_from_args`: `--command`, `--action`, `--script`); formvis' pattern of marking the page ready by `take_pending_opens` (formcraft's queue is released by `app_ready`, see src/opens.rs; the open queue, launch arguments, second-launch hand-off and macOS `RunEvent::Opened` were ported in wave 2); exit gate and quit handshake (`ExitGate`, `RestartAfterExit`, `confirm_exit`, `ask_page_to_quit`, `formvis://exit-requested`; needed with unsaved projects); updater (`check_for_update`, `install_update`, `FoundUpdate`); system fonts, native renderer, display profile and window zoom commands; Linux display server and graphics backend choices; `note_recent_document`; `pick_image_path` and `file_dialog_report` (formcraft's `pick_folder` has no "dialog closed at once" report yet); renderer crash recovery in window_state.rs (`watch_renderer`, `on_renderer_stopped`, `crash_loop`, `shell_choice`, the plain restart page; it needs the webkit2gtk crate on Linux); `integration.rs` (AppImage launcher entries, first run); `display.rs`; `native.rs`; `packaged.rs` `command_line`, `launcher`, `hand_over` (mcp and agents modes); portable Windows web view data; `--no-skin` and `--user-data-dir` and `--portable` arguments.

---

## src/engine.rs {#src-engine-rs}

### src/engine.rs · start, start_dev, start_packaged
- refers-to: src/engine.rs :: start, start_dev, start_packaged
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Dev (`FORMCRAFT_DEV=1`): if `http://127.0.0.1:8290/api/health` answers `{"ok": true}` the shell attaches to that engine and never kills it (`./formcraft boot` owns it); otherwise it spawns `python formcraft_engine.py` (the same entry the frozen engine is built from, so the dev engine claims the data folder and prints the uvicorn line exactly like the packaged one) from `backend/` with `FORMCRAFT_DEV=1`, `FORMCRAFT_PORT=8290` and `FORMCRAFT_WATCH_PARENT=1` (the engine exits if the shell dies without running its exit hook), using `FORMCRAFT_PYTHON`, else `backend/venv` (or `.venv`), else the system python. The backend folder is `FORMCRAFT_BACKEND_DIR`, else the first `backend/` holding `formcraft_engine.py` found walking up from the manifest folder (debug builds only; a release binary must not embed the build path), the working folder and the executable. Packaged: the frozen engine is started by path (packaged.rs) with `FORMCRAFT_PORT=0` and the port is read from its uvicorn line. Standard library only for the process and the health call, so the shell needs no HTTP crate and no shell plugin.

### src/engine.rs · PORT_LINE
- refers-to: src/engine.rs :: PORT_LINE, pump
- kind: rationale
- logged: v0.1.0 · 2026-11-01

formvis matched any `http://127.0.0.1:PORT` in the output; formcraft's pattern is `running on http://127.0.0.1:(\d+)`, uvicorn's own line, so a log line that merely mentions another local address (a dev proxy, a provider mock) cannot be taken for the port. Both pipes are read to the end for the life of the process, after the port is found too: a pipe nobody drains blocks the engine once its buffer fills. In debug builds the lines are echoed to the shell's stderr.

### src/engine.rs · stop
- refers-to: src/engine.rs :: stop, terminate
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Asked to stop first (formvis 1.86.2): the frozen engine is a launcher with the server as its child, and a forced kill reaches only the launcher, which then can neither stop the server nor remove the gigabyte it unpacked. SIGTERM is passed on to the server; it gets a second and a half (polled with `try_wait`, since an unreaped child still answers `kill -0`) before the forced kill. `kill` is the system command, as formvis does it, to avoid a libc dependency. Windows: forced kill only.

### src/engine.rs · run, FORMCRAFT_PARENT_PID, tail
- refers-to: src/engine.rs :: run, pump (the `tail` argument)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

F2 (verifier defect D-02). `run` sets `FORMCRAFT_PARENT_PID` to `std::process::id()` for every engine it spawns, dev or packaged. The frozen engine is the PyInstaller bootloader plus a child that runs the server; the child's own parent is the bootloader, which outlives a shell killed hard, so the engine's old `getppid` watch never fired and the two processes (and `engine.lock`) outlived the shell. The engine now follows the shell's pid itself (see `backend/HASHOUT_LOG.md`, `watch_parent`); the shell's only part is passing it. `std::process::id()` is the shell binary's own pid (under the AppImage the runtime execs `AppRun`, which execs the binary, so it is the `formcraft` process, not a launcher). `pump` also keeps the last non-empty line either pipe printed before the port line (at most 300 characters, in an `Arc<Mutex<String>>` shared by both pipe threads, no longer updated once that pipe has found the port). When both pipes close before a port is seen, the error text is "The engine stopped before it was ready." plus that line, so a refused start says why in the dialog (for example "formcraft is already running on <folder> (engine process N)." or a Python traceback's last line) instead of only that it stopped.

### src/engine.rs · http_get, json_body
- refers-to: src/engine.rs :: http_get, json_body, healthy, reported_data_dir
- kind: explainer
- logged: v0.1.0 · 2026-11-01

A one-shot HTTP/1.1 GET over `TcpStream` to 127.0.0.1 with `Connection: close` and short timeouts. The JSON is cut from the first `{` to the last `}` of the body so a chunked response (chunk size lines around the payload) still parses. `reported_data_dir` asks `/api/capabilities` for `dataDir` (8 tries, 150 ms apart) so the shell never has to repeat the engine's data folder rules; if the call fails it falls back to `FORMCRAFT_DATA_DIR` or `<data dir>/formcraft`.

### src/engine.rs · engine_info
- refers-to: src/engine.rs :: engine_info, Addr
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Returns `{port, dataDir}` (camelCase) to the page. Error "The engine is not running." only before `publish` has run, which is before the main window exists.

---

## src/external.rs {#src-external-rs}

### src/external.rs · open_url, checked, open
- refers-to: src/external.rs :: open_url, checked, HOSTS, open, browser
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Opens a link in the default browser, only when it is an https link whose host is exactly one of seven: `fal.ai`, `www.fal.ai`, `docs.fal.ai`, `platform.worldlabs.ai`, `docs.worldlabs.ai`, `worldlabs.ai`, `github.com` (the list in `_WAVE2.md`; a new host is one more entry in `HOSTS`). The text is parsed with `tauri::Url` and the parsed, re-serialised form is what the OS receives, so what was checked is what is opened: a tab or newline hidden in the input is dropped by the parser, the scheme and host are lower-cased, a space is escaped, a backslash after the host is read as a slash (as a browser does). Refused, each with its own plain sentence: over 2048 bytes; not parseable (`//host/path`, a bare host, an option-looking string, empty); a scheme other than https (javascript, file, ftp, http); a host not in the list (`github.com.evil.example`, `evilgithub.com`, `api.github.com`, an IP address, a trailing dot, and `https://github.com@evil.example/` whose real host is evil.example); a login (`user:pw@`) or a port other than the default (`:443` is dropped by the parser and passes). The host check runs first, so an off-list site is always reported as that. A wrong argument type is refused by Tauri before the function runs. Opening: macOS `open <url>`; Windows `rundll32.exe url.dll,FileProtocolHandler <url>` (no shell, so `&` in a query is safe; no console window); elsewhere `xdg-open <url>`. The process is spawned and reaped on a thread by `file_manager::launch` (made `pub`), whose error text is replaced by "The web browser could not be opened." Not the opener plugin: the OS call is three lines per system, adds no crate and no plugin permission, and keeps the allow list in one place (see the Cargo.toml entry). The Windows and macOS branches were compiled and clippy-checked from Linux, never run.

Verified on Linux under Xvfb, called from a page served at the engine origin through `__TAURI_INTERNALS__.invoke`, with a stub `xdg-open` first on PATH that logged its argument: of 35 calls, 11 were accepted (the seven hosts, an uppercase `HTTPS://GitHub.COM/Some Path`, `https://github.com:443/x`, a URL with spaces around it, `https://GITHUB.com\x`) and the stub received exactly their normalised forms (`https://github.com/Some%20Path`, `https://github.com/x`, `https://github.com/trim`, `https://github.com/x`); the 20 refused links and the 2 bad argument types never reached it; `plugin:dialog|open` was refused as not allowed and `plugin:shell|open` as an unknown plugin.

### src/external.rs · pick_folder, dialog_title
- refers-to: src/external.rs :: pick_folder, dialog_title
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Returns the chosen folder as an absolute path, or null when the person cancels. It uses the dialog plugin's Rust API (`blocking_pick_folder`), so the page is granted no `dialog:*` permission. The command is async and the blocking call runs on the runtime's blocking pool (`spawn_blocking`): never on the main thread (the dialog needs the main loop free) and without holding an async worker for the length of the dialog. `set_parent(main window)` makes it modal on macOS and Windows; rfd documents parent support as Windows, macOS and Linux with the XDG portal only, so with the GTK backend (the Linux default here) the dialog is a separate top-level window and not modal. `set_can_create_directories(true)` lets the person make a folder. The title is the page's text with control characters removed, cut to 120 characters, "Choose a folder" when nothing is left. A path that is not UTF-8 comes back with replacement characters. formvis' "the dialog closed at once, show a report" fallback (`dialog_report`) is not ported.

Verified under Xvfb with openbox, driving the real GTK dialog with xdotool: Escape returned `null`; a title of only control characters opened a dialog named "Choose a folder"; Home, the location bar with `<folder>/`, then Open returned `<folder>`. GTK's file chooser starts in its Recent view, where Open stays disabled until a real folder is current; that is GTK's behaviour. Screenshots: `/home/claude/work/build/shots/C7_pick_folder_cancel.png`, `C7_pick_folder_choose.png`.

### src/external.rs · pick_save_path, suggested_name
- refers-to: src/external.rs :: pick_save_path, suggested_name, SAVE_TITLE_DEFAULT, NAME_LIMIT
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`pick_save_path(title, default_name)` shows the native save dialog and returns the chosen file as an absolute path, or null when the person cancels. Built exactly like `pick_folder` (dialog plugin's Rust API, no `dialog:*` permission for the page, `spawn_blocking` so the main loop stays free, parent window set, `set_can_create_directories(true)`). The engine, not the shell, writes the file: the dialog only picks a path, and the page sends it to `POST /api/media/{id}/download` as `path`, with `overwrite` true because the system dialog has already asked the person about replacing a file (rfd 0.17.2 turns GTK's replace confirmation on; the macOS and Windows save panels ask by themselves). Whether the page really sends `overwrite: true` is the frontend's call. `default_name` is the page's suggestion: only the part after the last `/` or `\`, control characters removed, 200 characters at most, trimmed; when nothing is left the dialog opens with no name. The title goes through the same `dialog_title` clean-up (control characters out, 120 characters), and "Save file" replaces the folder dialog's default text when nothing is left. The dialog adds no file-type filter, so an extension typed by the person is kept; GTK does append the suggested extension when the typed name is only a stem. A path that is not UTF-8 comes back with replacement characters.

Verified under Xvfb with openbox and a debug build, with a one-page scratch window served by a scratch engine (outside the repo) that called `__TAURI_INTERNALS__.invoke('pick_save_path', {title: 'Probe save', defaultName: '../probe_name.png'})`: the dialog opened titled "Probe save" with the name `probe_name.png` (the `../` dropped, the stem pre-selected); typing a full path and pressing Enter returned that absolute path; Escape returned `null`. The call was accepted through `allow-pick-save-path`. `cargo check --locked`, `cargo clippy --locked -- -D warnings` and `cargo build --locked` (debug) finished with no warning, run with `CARGO_TARGET_DIR` in a scratch folder and an empty sidecar placeholder that was removed afterwards, so the repo gained no `target`, `gen` or `permissions` folder. Not run: macOS, Windows.

### src/external.rs · pick_open_path, OpenFilter, clean_filters
- refers-to: src/external.rs :: pick_open_path, OpenFilter, clean_filters, OPEN_TITLE_DEFAULT, FILTER_LIMIT, EXTENSION_LIMIT, EXTENSION_LEN
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`pick_open_path(title, filters)` shows the native open dialog and returns the chosen file as an absolute path, or null when the person cancels. Built exactly like `pick_save_path` (dialog plugin's Rust API so the page is granted no `dialog:*` permission, `spawn_blocking` so the main loop stays free, `set_parent(main window)`); it has no `set_can_create_directories` (nothing is created) and picks one file. `filters` is a list of `{name, extensions}` from the page. The shell does not trust it: at most 8 filters, at most 16 extensions each, an extension is kept only if it is 1 to 12 ASCII letters or digits (a leading dot and spaces are dropped), the name has control characters removed and is cut to 120 characters ("Files" when nothing is left), a filter with no valid extension is dropped, and a list that ends up empty simply means no filter. Each extension is added in its lower-case and upper-case spelling: rfd's GTK filter matches the case literally, so a project named `TRIP.FCRFT` stayed out of the list until the upper-case pattern was added (the shell's own `opens.rs` accepts `.fcrft` in any case, so the dialog should too; a mixed-case name such as `Trip.FcRft` is still hidden by GTK, and is reachable by typing the name). macOS and Windows filters are case-insensitive, so the extra spelling is harmless there. Title: control characters out, 120 characters, "Open file" when empty (same clean-up as the save dialog). A path that is not UTF-8 comes back with replacement characters. The three places that name the command: `build.rs` `APP_COMMANDS` (now ten), `capabilities/default.json` (`allow-pick-open-path`, granted to the engine origin like `pick_folder` and `pick_save_path`), `main.rs` `generate_handler!`.

Verified on Linux under Xvfb with openbox and a session bus (`dbus-run-session`), debug build, the real window served by a scratch engine on 8290 with the projects router, driven with xdotool: Ctrl+O opened the GTK dialog titled "Open project" with the filter "formcraft project" (a folder with `cover.png`, `broken.fcrft`, `harbour.fcrft`, `second.fcrft` and `UPPER.FCRFT` listed the four project files and hid the picture); Escape closed it, nothing was imported and no toast showed; Ctrl+L, a typed path and Return returned the path, the engine imported it and the window showed Storyboard; a file passed on the command line at launch was imported through the `open-paths` event and opened Storyboard; a second launch with a file handed it to the running window and exited. Screenshots: `/home/claude/work/build/shots/W8_desktop_os_open.png`, `W8_desktop_open_dialog.png`, `W8_desktop_filter_listing.png`, `W8_desktop_after_choose.png`. `cargo check --locked` and `cargo clippy --locked -- -D warnings` clean, `cargo build --locked` (debug) built, all with `CARGO_TARGET_DIR` in a scratch folder. Not run: macOS, Windows.

---

## src/instance.rs {#src-instance-rs}

### src/instance.rs · plugin, dbus_id, data_folder
- refers-to: src/instance.rs :: plugin, dbus_id, data_folder
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One running formcraft per data folder. `tauri-plugin-single-instance` is registered first in `main`, as the plugin asks: it acts inside `Builder::build`, before any window or the setup hook, so a second process creates no window and starts no engine (its only output in a smoke run was GTK's accessibility warning; it exited 0 after about 0.5 s). The callback gets the second launch's arguments and working folder and does `opens::push(opens::from_args(args, cwd))` then `opens::bring_forward`; a second launch with no files only brings the window forward. On Linux the plugin keys on a D-Bus name, so formvis' fix is repeated: the name carries an FNV-1a hash of the data folder, `ai.nodemode.formcraft.d<16 hex>.SingleInstance`, so a launch with another `FORMCRAFT_DATA_DIR` is its own instance (the engine claims the data folder, so one shell per folder is the right unit). `data_folder` copies the engine's rule from `backend/app/core/config.py`: `FORMCRAFT_DATA_DIR` (with `~/`), else `$XDG_DATA_HOME/formcraft` when absolute, else `~/.local/share/formcraft`, made absolute and canonicalised when it exists; if the engine's rule changes, change this with it. macOS (a socket in the temp folder) and Windows (a named mutex and a message window) are keyed by the app identifier only, as in formvis. Without a D-Bus session bus a Linux launch simply runs without hand-off (the plugin logs a warning), so any test of this needs a session (`dbus-run-session`).

Verified on Linux (Xvfb, `dbus-run-session`, debug build, dev engine from `backend/venv`): a second launch exited 0 in 0.45 s and the first stayed up with no new window and no second engine; three further launches (one with a relative path resolved against its own folder, a `file://` URI and a duplicate; one with a path after the page was ready; one with no files) each reached the first and exited 0 in under 0.7 s; a launch with a different `FORMCRAFT_DATA_DIR` stayed up as its own instance with its own bus name while the first was running, and received only its own argument; after both exited gracefully the bus names were gone and a new launch became the primary again.

---

## src/opens.rs {#src-opens-rs}

### src/opens.rs · Queue, push, release, hold, take_open_paths
- refers-to: src/opens.rs :: Queue, Inner, push, release, hold, take_open_paths, EVENT
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Contract. `.fcrft` paths from the command line (the first launch, read in `setup`), from a second launch (the single-instance callback) and from macOS open-file events (`RunEvent::Opened`) wait in `Queue` until the page calls `app_ready`. `app_ready` (reveal.rs) waits out the splash as before, then calls `opens::release`, which marks the page ready and emits one `open-paths` event to the main window whose payload is a string array of everything waiting. From then on each arrival is emitted at once as its own event. `take_open_paths()` returns and clears whatever is still waiting, for a page that would rather ask. A path is delivered once, by whichever comes first, the event or the command. For the page (the integrator, `app.ts`): register the `open-paths` listener before `app_ready` is called (`revealApp` is the last step of boot), or call `take_open_paths` before it; a listener registered after `app_ready` returned misses the first batch, because nothing is kept once it has been emitted. The main window's `PageLoadEvent::Started` calls `hold`, so a reload puts the queue back to waiting and the next `app_ready` releases it: a launch that arrives while the page reloads is not lost.

Which arguments count. argv[0] and anything starting with `-` are skipped; a `file://` URI is turned into a path (percent-decoded); a relative path is resolved against the second launch's working folder (the first launch's own folder for the first); only existing files whose name ends in `.fcrft`, in any letter case, pass; the path is made absolute with `std::path::absolute` (no symlink resolution, no `\\?\` prefix on Windows); duplicates are dropped; at most 64 wait at a time. The page opens the files; the shell checks nothing about their content.

`bring_forward` unminimises, shows and focuses the main window, but only after `reveal::shown()` is true (set at the end of `show_main`), so a launch during the splash cannot defeat the reveal (on macOS the window is on screen at alpha 0 until then). The emit happens after the lock is released: calling into the runtime while holding a lock the main thread also takes (`take_open_paths` is a main-thread command) is a deadlock waiting for a runtime change; the price is that two arrivals within microseconds could be emitted in swapped order, which does not matter for opening documents.

Verified (Linux, Xvfb, openbox, a test page at the engine origin that listened with `plugin:event|listen` and reported through the engine's access log): launch arguments `one.fcrft`, a missing `.fcrft`, a `.txt` that exists, `--flag`, `with space.FCRFT` queued only the two real project files; a second launch 4 s later (relative `two.fcrft`, a `file://` `three.fcrft`, a duplicate `one.fcrft`) was queued, and with `app_ready` held back 7 s no event arrived until it was called, then one event carried the four paths in arrival order; a launch after `app_ready` arrived as its own event 0.5 s after it started. `take_open_paths` called before `app_ready` returned both queued paths and `app_ready` then emitted nothing; called after, it returned an empty array. Reload: with the page reloading, a minimised window and a second launch, the window went from Iconic to Normal and became the active window, and the event came only after the new page's `app_ready`. The real frontend (`frontend/dist`, no listener yet) started, revealed, survived a second launch with a path, and closed gracefully with the engine stopped. The macOS `Opened` branch was compiled and clippy-checked from Linux, never run on a Mac.

---

## src/packaged.rs {#src-packaged-rs}

### src/packaged.rs · engine_program
- refers-to: src/packaged.rs :: engine_program
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Looks for `formcraft-engine` (`.exe` on Windows) in `../Resources/engine/` (macOS bundle), `engine/` beside the binary (where `tauri dev` copies resources), then beside the binary itself (where the bundler installs the onefile sidecar with the target triple stripped). The one-folder engine starts at once; the onefile one unpacked about a gigabyte to a new temporary folder at every launch (formvis DEV_PLAN 37.53). formvis' mcp and agents hand-over modes are not ported.

---

## src/reveal.rs {#src-reveal-rs}

### src/reveal.rs · module
- refers-to: src/reveal.rs :: whole file
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Copied from formvis unchanged in behaviour (owner's 2.6 s, formvis 1.96.0). The splash stays up until the window has drawn its first real content and at least `SPLASH_MIN` has passed since launch; then its bar completes and the window appears whole, in one step. Until then the main window exists but cannot be seen: on macOS it is on screen at alpha 0 and lets clicks through, since a hidden window's web view stops its animation frames and the page renders through them; elsewhere it is created hidden. Both windows carry the page's dark background, so no white frame shows at any point. Only change: the hook the shell calls on the splash is `formcraftSplashDone`, in `show_main` here and in `splash.html`.

### src/reveal.rs · mark_launch, BUILD_VISIBLE, conceal
- refers-to: src/reveal.rs :: mark_launch, BUILD_VISIBLE, conceal
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`mark_launch` is called first thing in `main`, so the minimum counts from launch. `BUILD_VISIBLE` is false on macOS: the main window is built hidden and `conceal` puts it on screen at alpha 0, in that order on the main thread, so no opaque frame can show first. `conceal` also shows the window after `FALLBACK` (20 s) if the page never says it is ready; a page that failed to load must not leave the person with only the splash.

### src/reveal.rs · app_ready
- refers-to: src/reveal.rs :: app_ready, show_main
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The page calls it once its first content is painted (`dom.ts` `revealApp`, one frame after `body.app-ready`). It is `#[tauri::command(async)]` because `show_main` sleeps out the remainder of `SPLASH_MIN` and the bar finish; a plain command would block the main thread.

### src/reveal.rs · shown, app_ready (wave 2)
- refers-to: src/reveal.rs :: SHOWN, shown, app_ready
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`SHOWN` is set at the end of `show_main`, after the main window has been shown and focused (`REVEALED` is set at its start, before the sleep, so it cannot tell whether the reveal is finished). `shown()` gates `opens::bring_forward`. `app_ready` now calls `opens::release` after `show_main` returns: the window is visible before a waiting project is handed to the page, and the page has had the splash minimum to register its `open-paths` listener. A second call to `app_ready` (a reloaded page) returns from `show_main` at once and releases the queue again.

### src/reveal.rs · round_splash
- refers-to: src/reveal.rs :: round_splash
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The page draws a rounded card, but on macOS the window and the web view still painted a square behind it (formvis 1.96.1). The window is made non-opaque with a clear background and its content layer is masked to the 16 px radius, so whatever lies outside the rounded rectangle is cut away, the web view included; then the splash is shown. Keep the CSS radius in `splash.html` equal to `RADIUS`. Elsewhere the splash, built hidden, is shown as it is.

---

## src/traffic_lights.rs {#src-traffic-lights-rs}

### src/traffic_lights.rs · module
- refers-to: src/traffic_lights.rs :: place, inset
- kind: rationale
- logged: v0.1.0 · 2026-11-01

macOS: the window's lights are centred in the page's 38 px title row (`ROW`; the title bar is an overlay, main.rs); `LEFT` 14 plus three buttons gives the page's 78 px traffic width. Tao's own `traffic_light_position` is not used (formvis 1.95.9): it sizes the title bar container to the button height plus y and moves the buttons sideways only, so they kept the system's height whatever y said, and it reapplies that from its view's drawRect. Here the container is the whole row and every button's origin is set on both axes, after each moment AppKit lays the title bar out again (title, page load, resize, focus, theme, scale), and once more 120 ms later. `set_window_title` sets the title and then places the lights again, since AppKit lays the title bar out anew.

---

## src/text_edit.rs {#src-text-edit-rs}

### src/text_edit.rs · text_edit
- refers-to: src/text_edit.rs :: text_edit, send
- kind: rationale
- logged: v0.1.0 · 2026-11-01

macOS: the menu bar's Edit items are app commands with Cmd+Z, Cmd+X, Cmd+C, Cmd+V and Cmd+A, so the menu took those keys before a focused text field could (formvis 1.96.2: Cmd+V did nothing in the key field; the context menu's Paste worked). While a field has focus the page calls this instead of the command, and the standard edit action goes to the first responder, the web view, which edits the field exactly as the context menu does, with no clipboard prompt. A no-op on other systems. Actions: undo, redo, cut, copy, paste, select-all.

---

## src/window_state.rs {#src-window-state-rs}

### src/window_state.rs · module
- refers-to: src/window_state.rs :: Place, load, restore, remember, flush, track
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The main window between launches: size, position and maximised state, kept in `window.json` in the app's config folder. `load` drops a size under 200 px and a position whose title bar would land off every attached screen (the window is then sized to 90 percent of the screen and centred, as on a first run); the maximised state stays. Writes are throttled to one per 2 s while moving or resizing; `flush` writes what is kept for a close or exit between two throttled writes. formvis' interface zoom (`ui_zoom`, `Place.zoom`) is not ported.

### src/window_state.rs · track, is_none_or (wave 2)
- refers-to: src/window_state.rs :: track
- kind: explainer
- logged: v0.1.0 · 2026-11-01

One expression changed: `kept.written.map_or(true, ...)` became `kept.written.is_none_or(...)`, because clippy 1.97 rejects the first form (`unnecessary_map_or`) and the wave-2 gate is zero clippy warnings. Same behaviour; needs Rust 1.82, covered by the new `rust-version` 1.90.

---

## src/file_manager.rs {#src-file-manager-rs}

### src/file_manager.rs · launch is pub (wave 2)
- refers-to: src/file_manager.rs :: launch
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`launch` (spawn with null stdio, reap on a thread, never wait) became `pub` so `external::open_url` uses the same code for the browser; its error text is the file manager's, which `open_url` replaces. Nothing else in this file changed.

### src/file_manager.rs · reveal_path
- refers-to: src/file_manager.rs :: reveal_path, reveal
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Shows an existing file or folder in the OS file manager and never opens or runs it. The path is canonicalised first (an absolute path cannot be read as an option by `open`, and a missing path is an error). macOS: `open -R`. Windows: `explorer.exe /select,"path"` through `raw_arg` (explorer exits 1 even on success, so the status is ignored; the `\\?\` prefix canonicalisation adds is removed). Linux: the `org.freedesktop.FileManager1.ShowItems` D-Bus call through `dbus-send` (selects the file in Files, Dolphin, Nautilus and the like), else `xdg-open` on the containing folder. No new crate. The launcher process is spawned and reaped on its own thread (`launch`), never waited for by the command: `xdg-open` can stay alive for as long as the program it started runs, and a first smoke run that waited for it held the page's call open until that program closed. `dbus-send` is waited for (it answers or fails in at most 5 s, `--reply-timeout`). `#[tauri::command(async)]` so nothing here blocks the main thread.

---

## frontend/public/splash.html {#splash-html}

### frontend/public/splash.html · card and hook
- refers-to: frontend/public/splash.html :: style, svg, formcraftSplashDone
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The formvis card with the numbers unchanged: body is the card (`#0a0a0a`, 1 px border at 9 percent white, 16 px radius), 72 by 72 icon, "Starting formcraft", a 180 by 3 px bar whose fill animates `transform: scaleX` only, from 0.04 to 0.92 over 2.6 s on `cubic-bezier(0.25, 0.6, 0.35, 1)`; `window.formcraftSplashDone` freezes the fill at its current transform and runs it to full in 0.2 s (called by `reveal::show_main`). The inline SVG is the icon master drawn with `viewBox="100 100 824 824"` (the tile only, without the macOS margin) and `splash-` id prefixes. The bar gradient uses the icon's floor colours: `#12C9E8`, `#19DB9C` at 36 percent, `#9BEA45` at 70 percent, `#FFD23F`. The inline `<style>` and `<script>` run under a CSP without `unsafe-inline` because Tauri hashes inline blocks of embedded HTML at build time; the page must stay a single file with its style and script inline. Since v0.20.1 (2026-12-23) the same script cancels `contextmenu`, so a right-click on the splash opens no browser menu; the page has no text field to spare.

---

## assets/formcraft_icon.svg {#formcraft-icon}

### assets/formcraft_icon.svg · design and outputs
- refers-to: assets/formcraft_icon.svg :: whole file; src-tauri/icons/*
- kind: explainer
- logged: v0.1.0 · 2026-11-01

An original mark: a stage seen from the audience. A cream proscenium arch stands on the back edge of a flared gradient floor, a warm spotlight falls from the arch's header, and one isometric cube (three cream tones) stands on the floor with a soft shadow, on the family's dark tile (`#1C1C22` to `#0A0A0D`, faint rim light, mint bloom). It stands for the studio's Scene and Create sides at once (a frame, a lit stage, a 3D object). No letters, no sparkle. Icon colours, for the frontend accent to be chosen against: cyan `#12C9E8`, mint `#19DB9C`, lime `#9BEA45`, gold `#FFD23F`, cream `#F3EFE7`; the shell's dark background is `#0a0a0a`. The master keeps the macOS template margin (tile 824 of 1024 at 100 px); `assets/formcraft_icon.png` is that render. Outputs under `src-tauri/icons/` were rendered from the SVG with rsvg-convert and Pillow: `32x32.png`, `128x128.png`, `128x128@2x.png` (256) and `icon.png` (512) are the tile filling the canvas (`viewBox` 100 100 824 824); `icon.ico` holds 16, 24, 32, 48, 64, 128 and 256 filled sizes; `icon.icns` uses the margin and a soft drop shadow (ic07 to ic14: 128 to 1024 and the 16 and 32 retina sizes). Regenerate by rendering the SVG again with the same sizes; no Tauri CLI is needed. Not produced: Windows Store (MSIX) tile logos.

---

## F4 v0.3.0 fixes {#f4-v030-fixes}

### linux/formcraft-project.xml, linux/formcraft.desktop, tauri.conf.json · bundle.linux (D-09)
- refers-to: linux/formcraft-project.xml; linux/formcraft.desktop; tauri.conf.json :: bundle.linux.deb, bundle.linux.rpm, bundle.linux.appimage, bundle.fileAssociations; src/opens.rs :: push
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Two things stopped a double-click on a `.fcrft` from opening it on Linux. The bundler wrote `MimeType=application/x-formcraft-project` from `fileAssociations`, but nothing told the system what that type is, so a `.fcrft` (a zip) was seen as `application/zip` and the association never matched; and the entry's `Exec=formcraft` carried no argument, so even a launch from the file manager started the app with no path (the shell reads paths from `argv` and `file://` addresses, `src/opens.rs`, and hands them to a running window through the single-instance plugin).

`linux/formcraft-project.xml` is a shared-mime-info package file: type `application/x-formcraft-project`, comment "formcraft project", `sub-class-of application/zip` (tools that open archives still list it), glob `*.fcrft` (the name decides, a renamed zip is not claimed), icon `formcraft` (the icon the bundler installs in the hicolor theme). `bundle.linux.deb.files`, `rpm.files` and `appimage.files` each map `/usr/share/mime/packages/formcraft.xml` to it, so the package manager's shared-mime-info trigger refreshes the database on install (Debian: dpkg trigger on `/usr/share/mime/packages`; Fedora: file trigger). `linux/formcraft.desktop` is the bundler's default entry as a Handlebars template (`categories`, `comment`, `exec`, `icon`, `name`) with `Exec={{exec}} %F` and a fixed `MimeType=application/x-formcraft-project;`: `%F` is the list of local files the file manager selected, and the shell takes several paths at once. `deb.desktopTemplate` and `rpm.desktopTemplate` point at it; there is no AppImage key, the AppImage bundler reads the deb one (the AppDir shows `Exec=formcraft %F`). The mime type is written in the template and in `fileAssociations` both, so a second file type would be added in both places.

Checked here, after `./formcraft desktop build` (frontend, frozen engine, release build; three bundles): the deb unpacked with `dpkg-deb -x` holds `usr/share/mime/packages/formcraft.xml` and `usr/share/applications/formcraft.desktop` with `Exec=formcraft %F` (the v0.2.0 deb unpacked earlier had `Exec=formcraft` and no mime file); the AppImage's AppDir holds the same two files (the XML is byte-identical to the source); the rpm's header lists both paths and its gzip payload holds the same desktop entry. `update-mime-database` on a scratch copy of the XML wrote `application/x-formcraft-project:*.fcrft` into `globs2`, and `gio info` with that database reported `standard::content-type: application/x-formcraft-project` for a real `.fcrft`. `cargo check` was clean.

Not run: installing a package on a desktop and double-clicking (the container has no desktop session or file manager), and the rpm installed on Fedora. An AppImage that is run without a launcher integration (AppImageLauncher, appimaged) does not register the type or the entry by itself; the shell has no integration code yet (see the formvis `integration.rs` item above), so for the AppImage the double-click works only where such a tool installs the AppDir's entry and mime file.

## v0.7.0 launching family apps {#launch-v070}

Map rows: `src/launch.rs` (new: `find_family_app`, `launch_app_with_path`); `src/main.rs` (`mod launch;` and the two commands in the handler list); `build.rs` (`APP_COMMANDS`); `capabilities/default.json` (`allow-find-family-app`, `allow-launch-app-with-path`).

### src/launch.rs · find_family_app, launch_app_with_path
- refers-to: src-tauri/src/launch.rs :: find_family_app, launch_app_with_path
- kind: rationale
- logged: v0.7.0 · 2026-11-02

The Edit studio's "Open in formcut" and "Send to formvfx" are file level (sidecar DEV_PLAN_edit decision D10): native project interchange with those apps is unspecified and waits for an analyst. Only `formcut` and `formvfx` are accepted; any other name is refused. The path is canonicalised and must be an existing file before anything starts. Search: macOS `/Applications` and `~/Applications` `<app>.app`, started with `open -a`; Windows `%LOCALAPPDATA%\Programs\<app>\<app>.exe` with `CREATE_NO_WINDOW`; Linux PATH, `~/.local/bin`, `/opt/<app>`, `/opt/<app>/bin`, `/usr/local/bin`, `/usr/bin`. The child is spawned and reaped on a thread so the command returns at once. The handler list lives in `main.rs`, not `lib.rs`. `cargo check` could not run offline in this turn; `launch.rs` was compiled and run standalone with rustc only.

## v0.8.0 shell, updater and icon {#shell-updater-v080}

Map rows: `src/main.rs` (`mod updater;`, early `mcp` dispatch, updater plugin, two commands); `src/packaged.rs` (`run_mcp`); `src/engine.rs` (`start_packaged` attaches; `attachable`, `announced`, `pid_alive`, `read_json`, `PORT_FILE`, `LOCK_FILE`); `src/updater.rs` (new: `app_restart`, `updater_ready`); `build.rs`; `capabilities/default.json`; `tauri.conf.json`; `Cargo.toml`, `Cargo.lock`; `icons/*` (regenerated).

### src/main.rs, src/packaged.rs · formcraft mcp hand-off
- refers-to: src-tauri/src/main.rs :: main; src-tauri/src/packaged.rs :: run_mcp
- kind: rationale
- logged: v0.8.0 · 2026-11-02

When argv[1] is `mcp`, `main` calls `packaged::run_mcp` before `reveal::mark_launch`, the builder and `opens::push`, and exits with its code. It runs the sibling engine (`engine_program()`) with `mcp` and the rest of the arguments, stdio inherited, returning the child's code (128 plus the signal when killed). In a dev build with no engine program it runs `setup/mcp_stdio.py` with `FORMCRAFT_PYTHON`, `backend/venv`, `backend/.venv` or `python3`; with neither it prints one stderr line and returns 2. The shell writes nothing to stdout. Unchecked: a Windows release build is a windows-subsystem executable, so redirected pipes need a real client.

### src/engine.rs · attach to a healthy engine
- refers-to: src-tauri/src/engine.rs :: start_packaged, attachable
- kind: rationale
- logged: v0.8.0 · 2026-11-02

Packaged start reads `<data folder>/engine.port` (a port, or JSON with `port` and optionally `pid`), takes the pid from it or `engine.lock`, and attaches when the pid is alive and `/api/health` answers. An attached engine is not owned, so quitting the app leaves it to whoever started it (decision D2).

### Updater, licence resources, file association
- refers-to: src-tauri/Cargo.toml; src-tauri/tauri.conf.json :: plugins.updater, bundle.createUpdaterArtifacts, bundle.resources, bundle.fileAssociations; src-tauri/src/updater.rs
- kind: rationale
- logged: v0.8.0 · 2026-11-02

`tauri-plugin-updater` =2.14.0 (2026-10-14; 2.14.1 is under two weeks old) under a desktop-only target table. `Cargo.lock` grew from 450 to 497 packages and cargo 1.97 rewrote it to lock format 4. `plugins.updater` carries an empty `pubkey` and the placeholder endpoint `https://github.com/nodemode-ai/formcompiler/releases/download/formcraft-updates/latest.json`; formcompiler merges the real key and endpoint. `updater_ready` reads the pubkey so the window can say a build without a key cannot install updates. `app_restart` flushes the window, stops the engine and calls `AppHandle::restart`, avoiding `tauri-plugin-process`. The window is a remote origin, so the capability lists the two updater permissions and the two commands. `LICENSE`, `NOTICE` and `LICENSES.md` ship under `licenses/` via the map form of `resources` (the macOS override still merges); the LGPL text and the written offer are not files yet and are a release gap. `fcrft` gained `rank: Owner` and a macOS `exportedType` (`ai.nodemode.formcraft.project`). Checked: `cargo check` clean (one existing warning, `named_entry` unused on Linux), so `launch.rs` compiles under cargo for the first time; tauri-build needed an empty placeholder sidecar for the check, removed afterwards; a debug build passed arguments, stdin and an exit code through `formcraft mcp`.

### icons · the owner's new icon
- refers-to: src-tauri/icons/*; assets/formcraft_icon.png
- kind: change
- logged: v0.8.0 · 2026-11-02

The owner supplied a new 1024 by 1024 icon (with its own transparent margin). `assets/formcraft_icon.png` is now that master; the six bundle files (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, `icon.icns`, `icon.ico`) were generated from it with the Tauri CLI's `icon` command, keeping only the files `bundle.icon` lists. The vector master `assets/formcraft_icon.svg` is removed, so the design notes in the `assets/formcraft_icon.svg` section above describe the retired icon.

### setup/freeze_backend · the macOS engine ships flat {#flatten-engine}
- kind: change
- logged: v0.8.3 · 2026-11-25

formcompiler's first build of 0.8.3 (2026-11-23) was refused by Apple's notary on both Macs: `Resources/engine/_internal/Python` and `_internal/Python.framework/Python`, "The signature of the binary is invalid". Tauri copies `bundle.resources` one file at a time, so a linked file arrives as a plain copy and a linked folder is left out; PyInstaller links both paths to the framework's library, and a copy of a framework library keeps a signature bound to that framework. `flatten_engine` now runs on the one-folder engine before `sign_engine`: it copies the library to `_internal/Python`, removes the framework, replaces every remaining link with a copy, and refuses an engine that still holds a link, a `.framework` or a Mach-O linking `Python.framework`. It is formvis's `flatten_engine` with `fc_die`; formvis notarizes with it.

### tauri.conf.json · the third-party notices ship with the licences {#notices-resource}
- refers-to: src-tauri/tauri.conf.json :: bundle.resources; setup/freeze_backend, setup/freeze_backend.bat
- kind: change
- logged: v0.11.0 · 2026-11-29

`../THIRD-PARTY-NOTICES.txt` is installed as `licenses/THIRD-PARTY-NOTICES.txt`, beside `LICENSE`, `NOTICE`, `LICENSES.md` and `LGPL-2.1.txt`. Both freeze scripts also pass `--add-data` for it to the engine root, so the frozen engine serves it at `/api/notices` for About formcraft. See the backend log, `notices-v0110`.

### windows/hooks.nsh · the installer ends a running engine {#nsis-engine-stop}
- refers-to: src-tauri/windows/hooks.nsh (new); src-tauri/tauri.conf.json :: bundle.windows.nsis.installerHooks
- kind: fix
- logged: v0.13.0 · 2026-12-11

An engine left running (a window that did not quit cleanly, or a hard kill that left the engine no time for its own teardown) held `formcraft-engine.exe` and its folder open, so the NSIS installer stopped with a file-in-use error. `windows/hooks.nsh`, wired through `bundle.windows.nsis.installerHooks`, runs `"$SYSDIR\taskkill.exe" /F /T /IM formcraft-engine.exe` before install and before uninstall, pops its exit code and waits 800 ms. `formcraft-engine.exe` is the one engine name on Windows (`externalBin` and `packaged::ENGINE`). The MSI is unchanged.

### src/system_wayland.rs · the AppImage starts on Wayland desktops {#system-wayland}
- refers-to: src-tauri/src/system_wayland.rs (new, from FormVis 2.10.1); src-tauri/src/main.rs :: main
- kind: fix
- logged: v0.13.0 · 2026-12-11

The AppImage carries libwayland-client, -cursor, -egl and -server from the machine it was built on; on a newer system the Mesa EGL driver needs the newer libwayland-client and WebKitGTK stops with "Could not create default EGL display: EGL_BAD_PARAMETER". `use_system_wayland()` runs first in `main()` on Linux, after the `mcp` subcommand (which exits and opens no window): inside an AppImage, when the system has its own copies, it starts the program once more with them in `LD_PRELOAD`, which the web view's processes inherit. `FORMCRAFT_BUNDLED_WAYLAND=1` keeps the AppImage's own copies. deb, rpm and Flatpak are not affected. The file is FormVis's with the variable and the message prefix renamed; its module notes are FormVis's own and kept as they are, like the shared finder's.

### src/desktop_entry.rs · the AppImage adds itself to the applications menu {#desktop-entry}
- refers-to: src-tauri/src/desktop_entry.rs (new, the family file); src-tauri/src/main.rs :: DESKTOP, desktop_entry_status, desktop_entry_set, main; src-tauri/build.rs :: APP_COMMANDS; src-tauri/capabilities/default.json
- kind: feature
- logged: v0.13.0 · 2026-12-11

On Linux, inside an AppImage, `desktop_entry::sync` in `setup` (after the Wayland restart in `main`) writes `~/.local/share/applications/ai.nodemode.formcraft.desktop` with the app's icons the first time it starts and keeps the entry pointing at the AppImage when the file moves; the deb and rpm install their own entry, so it does nothing there. `DESKTOP` names the bundle identifier, FormCraft, the catalogue summary and `Graphics;2DGraphics;3DGraphics;`. `desktop_entry_status` reports the outcome of this start (added, updated, kept, off, failed or none), whether this is an AppImage, whether the entry is on and its path; `desktop_entry_set(on)` removes or writes it and keeps the choice in the config folder. Off Linux both commands answer `{ "outcome": "none", "appimage": false, "enabled": false, "path": "" }`. The page is a remote origin to Tauri, so both are listed in `build.rs` and allowed in the capability.

### src/ui_scale.rs · the interface size is the window's page zoom {#ui-scale}
- refers-to: src-tauri/src/ui_scale.rs (new, the family file); src-tauri/src/main.rs :: open_main, main; src-tauri/build.rs :: APP_COMMANDS; src-tauri/capabilities/default.json
- kind: feature
- logged: v0.13.0 · 2026-12-11

`ui_scale_get` and `ui_scale_set` keep the interface size in `ui-scale.json` in the app's config folder (50 to 200 %) and set every web view's zoom; `ui_scale::apply` runs first in the main window's `on_page_load`, before the existing handler, so the engine-served page gets the saved zoom as it loads, a reload included. Both commands are listed in `build.rs` and allowed in the capability with `core:webview:allow-set-webview-zoom`, because the page is a remote origin to Tauri.

### src/launch.rs · named_entry only where it is used {#named-entry-cfg}
- refers-to: src-tauri/src/launch.rs :: named_entry
- kind: fix
- logged: v0.13.0 · 2026-12-11

`named_entry` serves the macOS and Windows `locate` only, so every Linux build warned that it was never used. It now carries `#[cfg(any(target_os = "macos", windows))]`; `cargo check` on Linux is clean.

### src/formportal_paths.rs · FormPortal's apps folder {#formportal-paths}
- refers-to: src-tauri/src/formportal_paths.rs :: portal_root, apps_folder, install_path, program; src-tauri/src/launch.rs :: found
- kind: feature (contract C1)
- logged: v0.14.0 · 2026-12-15

FormCut and FormVFX are looked for where FormPortal installed them first: the install path in `installed.json` (stable, beta, nightly), then FormPortal's apps folder for the product (`app_folders`, `apps_folder`, `<root>/apps`), then the places `locate` searched before. On macOS the hit is the `.app` bundle that `open -a` takes; on Windows the `.exe`; on Linux the program or its AppImage.

### src/titlebar.rs · the titlebar decided when the window is built {#titlebar-mode}
- refers-to: src-tauri/src/titlebar.rs :: mode, desktop_titlebar, script; src-tauri/src/main.rs :: open_main; src-tauri/src/engine.rs :: data_dir; capabilities/default.json
- kind: feature (contract C4)
- logged: v0.14.0 · 2026-12-15

Windows and Linux build the main window without decorations, so formcraft's own titlebar is the only one; on Linux `window.desktopTitleBar` in the engine's `settings/settings.json` keeps the desktop's titlebar. The mode reaches the page as `window.__FORMCRAFT_TITLEBAR__` through an initialization script, so the boot script can set the classes before the first paint, and a change applies at the next start, never after load. macOS keeps its overlay title bar and traffic lights and only the global menu bar. `core:window:allow-start-resize-dragging` lets the page's edges resize the undecorated window.

### src/packaged.rs · mcp_words
- refers-to: src/packaged.rs :: mcp_words; src/main.rs :: main; tauri.windows.conf.json
- kind: feat
- logged: v0.20.0 · 2026-12-21

`formcraft run mcp` and `formcraft --mcp` are handed to the engine like `formcraft mcp`, with whatever follows them, `--check` included. Only the exact pair `run mcp` is taken, so a file named `run` still opens. `tauri.windows.conf.json` carries the engine's folder `formcraft-engine-files`; `tauri.conf.json` lists its resources as a map, so Tauri merges the two.

### src/window_store.rs, src/main.rs :: open_main · the window's own storage lasts {#window-store}
- refers-to: src/window_store.rs (from FormPath); src/main.rs :: open_main; build.rs :: APP_COMMANDS; capabilities/default.json :: allow-window-store-set
- kind: fix
- logged: v0.20.0 · 2026-12-21

The page's localStorage belongs to its port and the engine takes a new one at each start, so the theme, the side panel's width, the dock's size and the place of a moved dialog were lost at every restart. The script puts the saved entries back before any page script and copies every later change to `window-store.json` in the config folder. No secret is in localStorage: the window key is kept in memory and session storage only.
