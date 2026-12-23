# Desktop shell

The desktop shell is a Tauri 2 program in Rust. It shows a splash, starts the frozen engine, opens the window on the engine's address, and gives the window what a browser cannot: native dialogs, the macOS menu bar, file opening and the file manager, launching other Form apps, single instance, the window's own title bar on Windows and Linux, and the updater. It holds no app logic; the window and the engine do the work.

## Layout

| Path | What lives there |
| --- | --- |
| `src-tauri/src/main.rs` | the builder: plugins, the command list, setup, the boot thread, the failure dialog |
| `src-tauri/src/engine.rs` | starts the engine (a one-file sidecar on Linux, a program with its folder `formcraft-engine-files` beside it on Windows, a one-folder engine in the app's Resources on macOS), reads the port it prints, stops it with the app |
| `src-tauri/src/packaged.rs` | the packaged program's `mcp` hand-off, so the installed app can run `formcraft run mcp`, `formcraft mcp` and `formcraft --mcp` |
| `src-tauri/src/reveal.rs` | the splash and showing the main window only when the window says it is ready |
| `src-tauri/src/external.rs` | open a URL, the folder picker, the native save and open dialogs |
| `src-tauri/src/file_manager.rs` | Reveal in Finder, Show in Explorer, Show in Folder |
| `src-tauri/src/opens.rs`, `instance.rs` | `.fcrft` files from the command line and from the system, and single instance (a second launch hands its files to the first) |
| `src-tauri/src/launch.rs`, `formportal_paths.rs` | finding formcut, formvfx and FormEncoder where FormPortal installed them, and launching them with a file |
| `src-tauri/src/titlebar.rs`, `traffic_lights.rs` | the own title bar on Windows and Linux and the desktop-titlebar choice; the macOS window buttons |
| `src-tauri/src/ui_scale.rs`, `window_state.rs` | the interface size applied before the first paint, and the window's size and place |
| `src-tauri/src/desktop_entry.rs` | the Linux AppImage's applications-menu entry |
| `src-tauri/src/system_wayland.rs` | choosing the system Wayland library on Linux when it fits |
| `src-tauri/src/updater.rs`, `text_edit.rs` | restart after an update; the Edit menu's text commands |
| `src-tauri/tauri.conf.json`, `tauri.macos.conf.json` | the app config, bundle targets and resources; the macOS override that ships the engine folder |
| `src-tauri/capabilities/default.json`, `src-tauri/build.rs` | window permissions and the allow list of app commands |
| `src-tauri/linux/` | `formcraft-project.xml` (the `.fcrft` MIME type) and `formcraft.desktop` |
| `src-tauri/entitlements.plist` | macOS hardened-runtime entitlements for the frozen engine |
| `src-tauri/windows/hooks.nsh` | the NSIS installer hooks |

## How it works

At start the shell shows the splash, then a boot thread starts the engine with a free port and `FORMCRAFT_PARENT_PID` (so the engine exits with the shell) and waits for the line the engine prints with its address. It then loads the window from the engine, which serves the built window (the dist folder that `./formcraft build` writes in `frontend/`). Files handed to the app (command line, double-click, a second launch) are queued in `opens.rs` until the window takes them with `take_open_paths`.

`./formcraft freeze` produces the engine with PyInstaller; `./formcraft desktop build` copies it beside the shell and runs `tauri build`. On macOS the engine is a folder in Resources (`tauri.macos.conf.json`), flattened and signed file by file in formcompiler.

## The contract

1. A new app command is added in three places: the function, the `generate_handler!` list in `main.rs`, and the allow list in `src-tauri/build.rs` and `src-tauri/capabilities/default.json`. The window is served from the engine's origin, so a command not on the allow list is refused.
2. The shell never holds keys, settings or documents. It passes paths and events; the engine and the window own state.
3. Quitting goes through the window's unsaved-changes question, on every system and with every quit key.
4. Source files carry no comments; the reasoning lives in `src-tauri/HASHOUT_LOG.md`.

## Gotchas

- On macOS the menus are only in the system menu bar (since v0.14.0); on Windows and Linux the window draws the menus in its own title bar.
- The Linux titlebar choice applies from the next start, because the window decorations are set when the window is made.
- The updater stays inert until formcompiler writes the public key into the build (see [[Releasing]]).

## Related

[[Architecture]] · [[Engine]] · [[Releasing]]
