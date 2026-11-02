# Troubleshooting

Start with the engine log: `logs/formcraft-engine.log` in the data folder (Preferences, Library and Files shows where it is). It rotates at about one megabyte and keeps three files.

## Starting up

| Symptom | Cause and fix |
| --- | --- |
| `./formcraft boot` stops with a port in use | another process holds 8290 or 5290. Stop it, or set `FORMCRAFT_PORT` and `FORMCRAFT_VITE_PORT`. The local guard only accepts the 5290 and 5291 window origins |
| "Another formcraft is already running on this data folder" | one engine owns a data folder, tracked by `engine.lock`. Close the other window, or point `FORMCRAFT_DATA_DIR` somewhere else for a second copy |
| `boot --desktop` refuses | it attaches to the engine on 8290, so unset `FORMCRAFT_PORT` |
| Installer says Python or Node is too old | Python 3.11 and Node 20.19 (or 22.12) are the minimum. `./formcraft_oc_install --check` lists what is missing |
| Desktop build cannot find WebKitGTK | install the packages listed in [[Install]]; `./formcraft install-desktop` checks them |
| The window is blank in a browser | the engine is not running, or the page was opened on a port other than 5290 or 5291 |

## Generation

| Symptom | Cause and fix |
| --- | --- |
| Generate is disabled or says no key | add a key in Preferences, Connections and press Test. See [[Providers-and-keys]] |
| A run fails with a balance or content message | the provider refused; the Jobs list in the status bar explains it in plain words |
| Generate waits for a choice | the model does not offer the size or length you asked for and Preferences, Generation is set to Stop and tell me |
| A job stays queued after a restart | jobs recover after a restart without being sent twice; check the status bar's Jobs list, then the log |

## Media and editing

| Symptom | Cause and fix |
| --- | --- |
| Export or Record says an encoder is missing | on Linux the bundled LGPL ffmpeg has no H.264 encoder. Install a system ffmpeg with one, or export WebM |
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
| A tool waits and then says the call was not approved | the approval prompt in the window was denied or timed out after 120 seconds. A client set to deny is refused at once with `client_denied` |
| The client was rejected after rotating the token | restart the client so `formcraft mcp` reads the new token file |

See [[Agents-and-MCP]] for the full setup.

## Updating

| Symptom | Cause and fix |
| --- | --- |
| Preferences, Updates cannot check | the build has no updater public key or feed yet. Update through FormPortal |
| An installed app will not open on macOS | the first run of an unsigned dev build is blocked by Gatekeeper; release builds are signed and notarised |

If none of this helps, open an issue with the version (`./formcraft version`), the operating system and the last lines of the engine log. Never paste a key.
