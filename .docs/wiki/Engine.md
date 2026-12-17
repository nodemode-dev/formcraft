# Engine

The engine is formcraft's Python program: a FastAPI app that owns the library, the jobs, generation through the providers, projects, recording and export, settings, keys and the MCP server. It runs on loopback only and is the same code on the desktop (frozen with PyInstaller, started by the Tauri shell) and on Android (run by Chaquopy inside the app). The window and agents are its only clients.

## Layout

| Path | What lives there |
| --- | --- |
| `backend/formcraft_engine.py` | the desktop entry: `--selfcheck`, binding to 127.0.0.1, the line the shell reads to learn the port |
| `backend/formcraft_android.py` | the Android entry: sets the data folder, port and FFmpeg folder, takes the sealing key, starts uvicorn in a thread |
| `backend/app/main.py` | the FastAPI app, its lifespan (runners, catalogue, provider clients), the routers under `/api`, `/mcp`, the guard and the static window |
| `backend/app/core/` | `config.py` (`VERSION`, data folder, ports, origins), `db.py` (one SQLite file with migrations), `durable.py` (atomic JSON writes), `errors.py`, `local_guard.py`, `runtime.py` (logging, one engine per data folder), `window.py`, `window_key.py` |
| `backend/app/routers/` | one router per area: `generate.py`, `plan.py`, `costs.py`, `jobs.py`, `events.py`, `media.py`, `folders.py`, `tags.py`, `characters.py`, `prompts.py`, `projects.py`, `scene.py`, `edit.py`, `render.py`, `keys.py`, `providers.py`, `settings.py`, `starter.py`, `demos.py`, `pack.py`, `terminal.py`, `agents.py`, `mcp.py`, `system.py`, `models.py` |
| `backend/app/services/` | the work: `jobs.py` (the SQLite job store and dispatcher), `generation.py` (the runners), `library.py` and `media.py` (the content-addressed library), `projects.py` (the `.fcrft` format), `secrets.py` (keys), `providers.py` (language model providers for the Assistant), `binaries.py`, `ffmpeg_fetch.py`, `ffmpeg_record.py` (FFmpeg and its pinned hashes), `encode_sessions.py`, `edit_encode.py`, `render.py`, `starter.py`, `demos.py`, `agents.py`, `mcp_protocol.py`, `mcp_tools.py`, `formportal_paths.py` |
| `backend/app/providers/` | `fal.py`, `worldlabs.py`, the shared `http.py` client and `base.py` |
| `backend/app/planner/` | from a request to a provider call: options, inputs, routes, body, size and `pricing.py` for estimates |
| `backend/app/catalogue/` | the model catalogue as data (`backend/app/catalogue/data/`), `validate.py`, `vocab.py` |
| `backend/tests/` | the pytest suite (`./formcraft test engine`) |

## How it works

A request from the window passes `LocalGuard` (loopback client, Host and Origin of the window), then its router. Anything slow becomes a job: the router creates it in the job store, a runner does the work, and progress goes out as server-sent events on `/api/events`. Jobs survive a restart and are not sent to a provider twice. Media is stored once by content, with thumbnails and posters, in the data folder (`FORMCRAFT_DATA_DIR`, or the platform's application data folder).

Keys live in the system password store under the service name `formcraft`. Where there is none, `secrets.py` keeps them in an encrypted file whose key is kept outside the data folder; on Android that key is wrapped by the Android Keystore and handed to the engine at start. A file that does not decrypt is reported (`keys_unreadable`) and never overwritten.

FFmpeg is a separate program. `binaries.py` looks for a bundled copy, then the Form family download from formai-binaries (release 7.1.5-3, each file checked against `ffmpeg_record.py`), then a system copy, then one shared by another Form app. On Android it is the copy the APK carries in its native library folder, and nothing is downloaded.

The starter library is found at `FORMCRAFT_STARTER_DIR`, then the app's resource folder `starter`, then `assets/starter` in a clone; the demos the same way with `FORMCRAFT_DEMOS_DIR`, `demos` and `assets/demos`. The starter folder is kept out of the frozen engine on purpose, because the Linux and Windows engines unpack their data on every start.

## The contract

1. A provider client reaches only its own documented host, with the official API and the user's key. No impersonated headers and no browser emulation.
2. Key routes are never reachable by agents; `app_status` reports only whether a key exists. A key is never written to a project, a log or an environment variable.
3. Every write to disk goes through a temporary file and a rename. Never rename a field in a project manifest or document; add fields, and readers tolerate unknown ones.
4. The extension `.fcrft` and the MIME type application/x-formcraft-project match in `src-tauri/tauri.conf.json`, `src-tauri/linux/formcraft-project.xml` and formcompiler's registry entry.
5. Adding a model is a data change in `backend/app/catalogue/data/`, checked by `validate.py`. A new provider needs a catalogue file, a licence check, and rows in `LICENSES.md` and `NOTICE` if it adds a dependency.
6. Only CC0 1.0 content goes into `assets/starter/`; a pack needs `pack.json`, `LICENSE.txt` and a source. A demo is original work and opens without a key.
7. Errors are `ApiError` with a code and a plain message; the window and the agents show the message as it is.

## Gotchas

- One engine owns a data folder. A second one on the same folder stops with "Another formcraft is already running on this data folder".
- A dev engine downloads FFmpeg only with `FORMCRAFT_FFMPEG_AUTO=1`; a frozen engine downloads by default, and the Android engine never does.
- Generation has been checked against the providers' published schemas and a mock, not against the live services in CI.

## Related

[[Architecture]] · [[Agents-and-MCP]] · [[Manual-Projects-and-Files]] · [[Manual-Providers-and-Keys]]
