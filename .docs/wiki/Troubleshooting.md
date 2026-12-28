# Troubleshooting

Start with the engine log: formcraft-engine.log in the logs folder of the data folder (Help, Show Logs Folder opens it) (Preferences, Library and Files shows where it is). It rotates at about one megabyte and keeps three files.

## Starting up

| Symptom | Cause and fix |
| --- | --- |
| `./formcraft boot` stops with a port in use | another process holds 8400 or 5400. Stop it, or set `FORMCRAFT_PORT` and `FORMCRAFT_VITE_PORT`. The local guard only accepts the 5400 and 5401 window origins |
| "Another formcraft is already running on this data folder" | one engine owns a data folder, tracked by a lock file (engine.lock) in it. Close the other window, or point `FORMCRAFT_DATA_DIR` somewhere else for a second copy |
| `boot --desktop` refuses | it attaches to the engine on 8400, so unset `FORMCRAFT_PORT` |
| Installer says Python or Node is too old | Python 3.11 and Node 20.19 (or 22.12) are the minimum. `./formcraft_oc_install --check` lists what is missing |
| Desktop build cannot find WebKitGTK | install the packages listed in [[Getting-Started]]; `./formcraft install-desktop` checks them |
| `boot` uses ports 5290 or 8290 in an old note | since v0.13.0 the window runs on 5400 (preview 5401) and the engine on 8400, so formcraft and FormCAD can run from source at the same time |
| The window is blank in a browser | the engine is not running, or the page was opened on a port other than 5400 or 5401 |

## Generation

| Symptom | Cause and fix |
| --- | --- |
| Generate is disabled or says no key | add a key in Preferences, Connections and press Test. See [[Manual-Providers-and-Keys]] |
| Connections says "Stored in a file only you can read" | the computer has no system keyring the engine can use. The key works, kept in an encrypted file, and moves to the keyring by itself once one is available |
| formcraft says the keys file cannot be opened | the encrypted keys file (v0.14.0 and later) could not be decrypted, usually because its separate key is missing or changed. The message names both files: restore the key file it names, or remove the keys file it names and save your keys again in Preferences, Connections |
| The Assistant says to choose a model or has no address | set the provider, its model and key in Preferences, Providers, and turn on the Assistant there. See [[Manual-Agents-and-Assistant]] |
| A run fails with a balance or content message | the provider refused; the Jobs list in the status bar explains it in plain words |
| A run was made, but formcraft could not download it | press Fetch again on the card or in the Jobs list. It asks for the finished result and does not pay for a new one. Run again on the card starts, and bills, a new run |
| A model or a choice you used before is gone | the provider stopped offering it, so runs with it always failed. Recreate restores the rest of the request |
| Generate waits for a choice | the model does not offer the size or length you asked for and Preferences, Generation is set to Stop and tell me |
| A job stays queued after a restart | jobs recover after a restart without being sent twice; check the status bar's Jobs list, then the log |

## Media and editing

| Symptom | Cause and fix |
| --- | --- |
| Export or Record says an encoder is missing | on Linux the bundled LGPL ffmpeg has no H.264 encoder. Install a system ffmpeg with one, or export WebM |
| A recording stops with a message about a step | the message names the step (the encoder, posing a frame, drawing a frame, or the engine taking frames) and offers Retry. Check Preferences, Rendering for the ffmpeg in use, and the engine log |
| A recording is stuck on Stopping | it should return within about two seconds with the scene as it was. If it does not, close and open the window, and send the engine log with the report |
| Also save depth and mask says only the main video was recorded | the depth and mask videos need the engine's encoder. Check Preferences, Rendering |
| Save does nothing, or says the file could not be written | the message says why. Choose another folder with Save As, or check that the folder exists and you may write to it. Save a Copy never changes the project's file |
| formcraft offers to restore unsaved changes at start | it closed without saving a scene or canvas. Restore opens the work as a new project named "(recovered)" |
| ffmpeg is downloading at first start | expected once; it is checked file by file. A dev engine only downloads with `FORMCRAFT_FFMPEG_AUTO=1` |
| An `.fcrft` will not open | the message names the problem, for example not a formcraft file or unsupported. Files from a newer formcraft may not open in an older one |
| Another app's FBX looks wrong | FBX converts to GLB on upload; mark it as object, character, creature, set or animation |

## Agents

| Symptom | Cause and fix |
| --- | --- |
| Every call is refused | "Let outside agents use formcraft" is off by default. Turn it on in Preferences, Agents |
| The client says the server did not start | run the same command in a terminal: `./formcraft mcp --where`. Raise the client's start-up timeout (Codex `startup_timeout_sec`) |
| The client shows no tools or a protocol error | something wrote to standard output. Only the launcher may; check that the path points at `formcraft`, not a wrapper script that prints |
| A tool answers `window_required` | it needs the open app. Open formcraft and keep its window running |
| `generate` refuses with a cost message | pass `acceptCostUsd` at or above the estimate from `plan_generation` |
| A tool waits and then says the call was not approved | the request card was denied or not answered for about two minutes. A client set to deny is refused at once with `client_denied` |
| Agent requests keep coming | set the agent's level in Preferences, Agents: Always allow in this project or Always allow everywhere. Spending and the risky calls (deleting, importing files into the library, overwriting) always ask. Turn on "Allow spending without asking" for `generate` up to an amount |
| "Always allow in this project" is greyed out | there is no project yet. Save or open a project first |
| The client was rejected after rotating the token | restart the client so `formcraft mcp` reads the new token file |

See [[Agents-and-MCP]] for the full setup.

## Updating

| Symptom | Cause and fix |
| --- | --- |
| Preferences, Updates cannot check | the build has no updater public key or feed yet. Update through FormPortal |
| An installed app will not open on macOS | the first run of an unsigned dev build is blocked by Gatekeeper; release builds are signed and notarised |

## Android

| Symptom | Cause and fix |
| --- | --- |
| `setup/build_android` stops while fetching the Chaquopy runtime | before v0.14.1 the build took it from Maven Central only, and many builds at once got 429 Too Many Requests. Since v0.14.1 `setup/android_wheels.py` falls back to Google's mirror and checks the pinned SHA-256 either way. A hash mismatch stops the build on purpose |
| `setup/build_android` stops at the FFmpeg step | the FFmpeg record named release 7.1.5-2, which has no Android build. v0.14.1 names 7.1.5-3. `FORMAI_ANDROID_ALLOW_MISSING_BINARIES=1` builds without FFmpeg, and the engine then says video is not available |
| The app stops with "the engine stopped before it served: 3" | versions before v0.21.0 took the lock left by an engine that Android had closed for a running one. Update to v0.21.0; the library, projects and keys stay. From v0.21.0 a failed start says its reason and has Try again |
| The app does not start and says the keys could not be opened | the engine's keys file is sealed with a key wrapped by the Android Keystore. If the Keystore entry is gone (for example after a restore to another device), the start fails with a plain message instead of making a new key over the old one. Clearing the app's data starts fresh, without the keys |
| The Termux agents tab shows two setup steps | allow FormCraft to run commands in Termux when Android asks, and put `allow-external-apps=true` in the Termux properties file (in the .termux folder of Termux's home), then restart Termux |
| A saved project is not in Downloads or Files | before v0.21.0 there was no Android save sheet, and saves stayed in the app's own storage. Since v0.21.0 Save opens Android's sheet; open the project again and save it to place a copy. See [[Manual-Android]] |
| A `.fcrft` shared from another app does not open | only `content:` addresses are accepted and the file is copied with a 4 GB limit; a `file:` link or a larger file is refused |

If none of this helps, open an issue with the version (`./formcraft version`), the operating system and the last lines of the engine log. Never paste a key.
