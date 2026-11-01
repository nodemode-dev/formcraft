# HASHOUT_LOG · backend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the engine side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.1.0
Last updated: 2026-11-01 · engine core (Phase 1 skeleton, Phase 3 jobs, events, media, costs, keys)

---

## Org-navi-map

```
backend/
├── HASHOUT_LOG.md                 this file
├── formcraft_engine.py            entry: --selfcheck, binds 127.0.0.1, prints the uvicorn line the shell parses
├── requirements.txt               exact pins, Linux and Windows markers
├── requirements_macos.txt         exact pins without the Linux and Windows lines
├── requirements_desktop.txt       PyInstaller pin (written by the scripts agent, not this side)
└── app/
    ├── __init__.py                Linux ctypes find_library guard
    ├── main.py                    FastAPI app, lifespan, routers, guard, dev CORS, static window
    ├── core/
    │   ├── config.py              VERSION, data folder, subfolders, ports, origins
    │   ├── db.py                  one SQLite file, WAL, schema table, migrations, backups
    │   ├── durable.py             atomic JSON with .bak and set-aside of damaged files
    │   ├── errors.py              ApiError and the {"error": {code, message}} handlers
    │   ├── local_guard.py         loopback client, Host and Origin guard
    │   └── runtime.py             switches, rotating log, one engine per data folder
    ├── routers/
    │   ├── system.py              /api/health, /api/capabilities
    │   ├── settings.py            /api/settings
    │   ├── keys.py                /api/keys
    │   ├── jobs.py                /api/jobs
    │   ├── events.py              /api/events (SSE)
    │   ├── media.py               /api/media
    │   └── costs.py               /api/costs/estimate
    └── services/
        ├── secrets.py             keyring "formcraft" with a 0600 file fallback
        ├── settings.py            downloadDir, namingScheme, autoDownload
        ├── events.py              in-process bus, bounded queues, SSE framing, heartbeat
        ├── jobs.py                SQLite job store, states, runner registry, dispatcher
        ├── builtin_runners.py     the import and wait kinds
        ├── media.py               content-addressed library, thumbnails, downloads
        ├── mediatypes.py          kind detection by content, MIME table, durations
        ├── thumbs.py              WebP thumbnails and neutral placeholders
        ├── naming.py              download naming scheme: validate and render
        └── costs.py               estimate contract (usd null until Phase 4)
```

---

## Table of contents

- [formcraft_engine.py](#formcraft-engine)
- [requirements.txt and requirements_macos.txt](#requirements)
- [app/__init__.py](#app-init)
- [app/main.py](#app-main)
- [app/core/config.py](#app-core-config)
- [app/core/db.py](#app-core-db)
- [app/core/durable.py](#app-core-durable)
- [app/core/errors.py](#app-core-errors)
- [app/core/local_guard.py](#app-core-local-guard)
- [app/core/runtime.py](#app-core-runtime)
- [app/routers/*](#app-routers)
- [app/services/secrets.py](#app-services-secrets)
- [app/services/settings.py](#app-services-settings)
- [app/services/events.py](#app-services-events)
- [app/services/jobs.py](#app-services-jobs)
- [app/services/builtin_runners.py](#app-services-builtin-runners)
- [app/services/media.py](#app-services-media)
- [app/services/mediatypes.py](#app-services-mediatypes)
- [app/services/thumbs.py](#app-services-thumbs)
- [app/services/naming.py](#app-services-naming)
- [app/services/costs.py](#app-services-costs)

---

## formcraft_engine.py {#formcraft-engine}

### formcraft_engine.py · main
- refers-to: formcraft_engine.py :: main (port and server start)
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Port rule: FORMCRAFT_PORT wins when set (0 means a free port); otherwise 8290 when FORMCRAFT_DEV=1 and 0 in every other case. The shell reads the first `http://127.0.0.1:PORT` it sees on stdout or stderr, so nothing printed before the uvicorn line may contain that text. The data folder is claimed here (clean message, exit 2) and again in the lifespan so `python -m uvicorn app.main:app` is protected too. `timeout_graceful_shutdown=3` is a backstop; open event streams are ended by `events.close_on_signals`.

### formcraft_engine.py · watch_parent
- refers-to: formcraft_engine.py :: watch_parent (called from main)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Ported from formvis. It exits the engine when the process that started it is gone, and removes a leftover `_MEI` unpack folder of the one-file build. It runs only when frozen or when FORMCRAFT_WATCH_PARENT=1, not always as in formvis: in dev the parent is a short-lived shell in many launch styles (a backgrounded command, a supervisor), and an engine that dies two seconds after its launcher exits is wrong there. The Tauri shell can set FORMCRAFT_WATCH_PARENT=1 for a non-frozen engine.

### formcraft_engine.py · selfcheck
- refers-to: formcraft_engine.py :: selfcheck
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Imports the whole app as the server would (a data file or submodule left out of a frozen build fails here, not on the person's computer), registers the built-in runners, encodes a tiny WebP in memory and opens an in-memory SQLite. It writes nothing to any data folder. Exit 1 when WebP is missing or no runner registered. `python_multipart` is probed instead of the `multipart` alias because Starlette imports the former and a frozen build may not carry the alias.

### formcraft_engine.py · stdout and stderr guard
- refers-to: formcraft_engine.py :: main (the two `devnull` assignments)
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

A windowed frozen build on Windows can start with sys.stdout and sys.stderr set to None, which breaks uvicorn's default log configuration. Both are pointed at the null device in that case; the log file in `logs/` still gets everything.

---

## requirements.txt and requirements_macos.txt {#requirements}

### requirements.txt · pins
- refers-to: backend/requirements.txt :: whole file
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Direct pins are the family's formvis pins (fastapi 0.141.1, uvicorn 0.53.0, python-multipart 0.0.32, pillow 12.3.0, keyring 25.7.0) plus pydantic 2.14.2, so the engine runs on versions the family already ships. The rest of the resolved tree is pinned too so a rebuild is reproducible. Platform lines: SecretStorage, jeepney, cryptography, cffi and pycparser only on Linux (keyring's Secret Service backend); pywin32-ctypes and colorama only on Windows; importlib-metadata and zipp only below Python 3.12 (keyring needs them there). Checked by installing the file into fresh Python 3.11 and 3.12 environments and running `--selfcheck`.

Plain `uvicorn`, not `uvicorn[standard]` as in formvis: no WebSocket this turn, so uvloop, httptools, watchfiles, websockets, pyyaml and python-dotenv stay out of the shipped engine (fewer licences to list, a smaller frozen build). `--reload` in dev uses uvicorn's stat reloader.

`requirements_macos.txt` is the same tree without the Linux and Windows lines. The two files must be edited together.

---

## app/__init__.py {#app-init}

### app/__init__.py · find_library guard
- refers-to: app/__init__.py :: module top
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

Ported from formvis. On Linux `ctypes.util.find_library` falls back to `ld -t -o /dev/null -l<name>` when its compiler probe finds nothing, and a failed link removes its output file: run as root, a lookup for a missing library (a dependency probing for a macOS framework at import) deleted /dev/null. The fallback is switched off for this process before any dependency loads. The agent environments here run as root, so this matters.

---

## app/main.py {#app-main}

### app/main.py · lifespan
- refers-to: app/main.py :: lifespan
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Startup order: data folder layout, single-instance claim, log file, database open (migrations), event bus bound to the running loop, signal hook that ends event streams, built-in runners registered, job manager started (recovery then dispatcher), then three background sweeps (key store warm-up, leftover import partials, purge of library items deleted more than 30 days ago). Shutdown: end event streams, stop the job manager (running jobs are cancelled in memory but their rows are left as `running` on purpose, see jobs.py), close the database, stop logging, release the claim. Nothing touches the disk at import time, which is what lets `--selfcheck` run anywhere.

### app/main.py · middleware and docs
- refers-to: app/main.py :: app construction and add_middleware calls
- kind: rationale
- logged: v0.1.0 · 2026-11-01

CORS is added only when FORMCRAFT_DEV=1 and only for http://localhost:5290 and http://127.0.0.1:5290; the window is same-origin in every other case. LocalGuard is added last so it runs first. The OpenAPI pages are served only in dev at /api/docs and /api/openapi.json, and the redoc page never: they load scripts from a CDN, which a local studio should not do.

### app/main.py · static window
- refers-to: app/main.py :: mimetypes.add_type lines and the StaticFiles mount
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

Python's `mimetypes` takes types from the Windows registry over its own table, and some installers set `.js` to `text/plain`; WebView2 then refuses every module script. `.js`, `.mjs` and `.css` are pinned (plus `.wasm`, `.woff2`, `.svg`). The mount is last so every `/api` route wins; an unknown path under it answers the JSON 404 from errors.py. Not run on a Windows PC.

---

## app/core/config.py {#app-core-config}

### app/core/config.py · VERSION and platform_name
- refers-to: app/core/config.py :: VERSION, platform_name
- kind: explainer
- logged: v0.1.0 · 2026-11-01

VERSION is one of the version sites that must read 0.1.0. `/api/capabilities` reports `platform` as `macos`, `windows` or `linux` (not Node's `darwin` and `win32`); the brief fixed the key but not the values.

### app/core/config.py · data_dir
- refers-to: app/core/config.py :: data_dir, data_dir_source, platform_data_dir, ensure_layout
- kind: rationale
- logged: v0.1.0 · 2026-11-01

FORMCRAFT_DATA_DIR (made absolute, `~` expanded) overrides; otherwise `~/Library/Application Support/formcraft`, `%APPDATA%\formcraft`, `$XDG_DATA_HOME` (absolute only) or `~/.local/share/formcraft`. `data_dir_source` is therefore only `override` or `default`. formvis's portable mode and its pre-rename folder carry-over are not ported: formcraft has no earlier install to carry over and no portable build this turn. Subfolders `library/ thumbs/ downloads/ db/ settings/ logs/` are created by `ensure_layout` at startup, never at import.

---

## app/core/db.py {#app-core-db}

### app/core/db.py · schema versioning
- refers-to: app/core/db.py :: MIGRATIONS, _migrate, schema_version table
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The schema version lives in a one-row `schema_version` table inside `db/formcraft.sqlite3`; the file name never changes (the studied app put the version in the file name and discarded the file on a failed migration, which is the behaviour this design avoids). Rules for every future migration: add tables and columns, never drop or rewrite user data in place; a table rebuild copies rows first. Each migration runs in its own BEGIN IMMEDIATE transaction together with the version bump, so a failure rolls back and leaves the previous version. Before migrating a database that already has data, the file is copied with SQLite's online backup to `db/backups/formcraft-v<N>-<time>.sqlite3`; backups are not pruned. Verified with a throwaway second migration (kept rows, version 2, backup made) and a deliberately failing third (rolled back, version still 2).

### app/core/db.py · refusing a newer schema
- refers-to: app/core/db.py :: SchemaTooNew
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

A database whose version is higher than the build knows (a downgrade) stops the engine before anything is written. The shell then shows its "engine failed to start" dialog. Verified: the file was untouched afterwards.

### app/core/db.py · damaged file
- refers-to: app/core/db.py :: open_db, _set_aside
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A file SQLite cannot read at all (a plain `DatabaseError`, not an `OperationalError` such as a lock) is renamed with its `-wal` and `-shm` to `<name>.damaged-<time>` and a fresh database is started, so the app still opens. Library files stay in `library/`; only names, prompts and job history are lost until the set-aside file is repaired by hand.

### app/core/db.py · one connection
- refers-to: app/core/db.py :: _lock, tx, one, many, run
- kind: explainer
- logged: v0.1.0 · 2026-11-01

One shared connection (`check_same_thread=False`, autocommit with explicit BEGIN IMMEDIATE) behind an RLock, WAL and synchronous NORMAL. The loop thread and the worker threads that import files all go through it; every statement is short. WAL means a crash never leaves a half-written row.

### app/core/db.py · todo
- refers-to: app/core/db.py :: open_db
- kind: todo
- logged: v0.1.0 · 2026-11-01

Re-adopt orphan files from `library/` into a fresh database after a set-aside (kind detection already works on content, only the names and prompts are lost). Not built.

---

## app/core/durable.py {#app-core-durable}

### app/core/durable.py · read_json and write_json
- refers-to: app/core/durable.py :: read_json, write_json, set_aside
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Ported from formvis `localgen/durable.py` into `core/`. write_json writes a temp file beside the target and moves it into place, after keeping the file it replaces as `.bak`; read_json reads the file, else its `.bak`, else a copy of the default, and sets a damaged file aside as `<name>.damaged-<time>` instead of overwriting it. Change from the original: read_json takes `private`, so a restored credentials file keeps mode 0600.

---

## app/core/errors.py {#app-core-errors}

### app/core/errors.py · handlers
- refers-to: app/core/errors.py :: install
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Every error leaves the engine as `{"error": {"code": "<snake_case>", "message": "<plain sentence>"}}`: ApiError, request validation (400, code `invalid_request`, message names the field and never echoes the value, so a bad key body does not leak the key into a message), framework HTTP errors (404 `not_found` and so on) and unexpected exceptions (500 `internal_error`, traceback in the log file only). Validation answers 400 rather than FastAPI's 422 so a client has one class of caller error.

---

## app/core/local_guard.py {#app-core-local-guard}

### app/core/local_guard.py · LocalGuard
- refers-to: app/core/local_guard.py :: LocalGuard._permitted, _loopback_client
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Family rule: this computer's own window only. Ported from formvis with two changes: the client address must be loopback too (127.0.0.0/8, ::1, IPv4-mapped; a missing client such as a unix socket passes), and the 403 body uses the error shape. Host must be 127.0.0.1, localhost or ::1 (stops DNS rebinding); a request with no Origin passes unless Sec-Fetch-Site says cross-site; an Origin passes when it is in the allowed list (dev ports 5290 and 5291, tauri://localhost, http://tauri.localhost) or equals the request's own http origin. Verified with foreign Host, foreign Origin, cross-site fetch, same-origin and tauri origins.

---

## app/core/runtime.py {#app-core-runtime}

### app/core/runtime.py · claim
- refers-to: app/core/runtime.py :: claim, release, AlreadyRunning
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Two engines on one data folder would both run the same queued jobs and both write the database. `engine.lock` in the data folder holds the engine's pid; a lock whose process is gone (including after SIGKILL) is replaced. Verified: a second start exits 2 with a plain message; after SIGKILL the next start replaces the stale lock.

### app/core/runtime.py · switches and log
- refers-to: app/core/runtime.py :: apply_switches, start_logging
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Trimmed from formvis: `--user-data-dir`, `--port` and `--log-level` (each also as `--name=value`) become FORMCRAFT_DATA_DIR, FORMCRAFT_PORT and FORMCRAFT_LOG_LEVEL. The log is `logs/formcraft-engine.log`, about a megabyte each, three older files kept, and it receives the `formcraft` and `uvicorn` loggers. Keys are never logged; no route logs a request body.

---

## app/routers/* {#app-routers}

### app/routers/media.py · import
- refers-to: app/routers/media.py :: import_media, _import_all
- kind: rationale
- logged: v0.1.0 · 2026-11-01

POST /api/media/import takes multipart `file` parts or JSON `{"paths": [...]}`. The brief gives no place for per-file errors, so: if at least one file imports, the response lists those items and each failure goes out as a `warning` event; if none import, the first failure becomes the error response (so the caller is not told twice). Uploads are streamed from Starlette's spooled temp file into the library in 1 MiB chunks; paths are read from disk by the engine and must be absolute regular files.

### app/routers/media.py · file and thumb headers
- refers-to: app/routers/media.py :: read_file, read_thumb, FILE_HEADERS
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

The window is served from the engine's own origin, so a file opened directly must not run script there. File responses carry `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`; only image, video, audio and model kinds are `inline`, everything else is `attachment` with `application/octet-stream`; SVG and HTML are never given their own type. Content-addressed bytes are immutable, so files and real thumbnails cache for a year; placeholders cache for 5 minutes because Phase 7 replaces them with real video frames. Range requests work (verified 206).

### app/routers/jobs.py · cancel
- refers-to: app/routers/jobs.py :: cancel_job
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Cancel on a finished job returns the job unchanged (idempotent), so a click that races a completion shows the truth instead of an error. Unknown kinds are rejected at creation (`unknown_kind`) so nothing waits in the queue forever for a runner that does not exist; Phase 4 registers provider kinds before the frontend can ask for them.

### app/routers/events.py · stream
- refers-to: app/routers/events.py :: event_stream
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` keep proxies from buffering the stream. No gzip middleware exists on purpose (it would buffer SSE). There is no event id or replay: a reconnecting client gets `hello` and must re-list jobs and media.

### app/routers/system.py · capabilities
- refers-to: app/routers/system.py :: capabilities
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`keyStore` is `file` whenever the system password store is unavailable or any key still lives in the file, `system` only when the store works and the file holds nothing. In this Linux container the keyring backend is the fail backend, so the file fallback is what runs.

---

## app/services/secrets.py {#app-services-secrets}

### app/services/secrets.py · store and fallback
- refers-to: app/services/secrets.py :: _store, get, put, delete, status
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Ported from formvis. Keys go to the system password store through keyring (service `formcraft`, username = provider); where there is none (keyring's fail and null backends) they go to `settings/keys.json` at mode 0600. A key found in the file while a store exists is moved to the store and removed from the file after a read-back. A store that raises leaves the key in the file, so a key is never lost. Routes only ever return `{set, last4}`; `get` is for the provider clients of Phase 4 and nothing else.

### app/services/secrets.py · no backup of the key file
- refers-to: app/services/secrets.py :: _file_save
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

The generic durable write keeps a `.bak`, which for credentials kept the previous key (and a deleted key) in plaintext after DELETE. `_file_save` writes without a backup and removes any old `keys.json.bak`. Losing the file costs the person pasting their keys again. Found while verifying DELETE.

### app/services/secrets.py · last4
- refers-to: app/services/secrets.py :: status
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`last4` is shown only for keys of at least 8 characters (the same minimum the PUT route enforces), so a short value is never mostly disclosed. The status is cached in memory and cleared on put and delete; the keyring is warmed in a background thread at startup because the first lookup can take a while on Linux.

---

## app/services/settings.py {#app-services-settings}

### app/services/settings.py · download folder
- refers-to: app/services/settings.py :: default_download_dir, _check_dir, update
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`downloadDir` empty in `settings/settings.json` means the OS Downloads folder: `~/Downloads` on macOS, `%USERPROFILE%\Downloads` on Windows (not the known-folder API; todo if someone relocates it), the `XDG_DOWNLOAD_DIR` line of `user-dirs.dirs` on Linux. When that folder and its parent are both missing the engine falls back to the data folder's `downloads/`. GET returns the effective path; PUT with an empty string resets to the default. A custom folder is created and write-tested when saved. Unknown keys and wrong types answer 400 (`unknown_setting`, `invalid_setting`) so the Preferences row can show the message.

---

## app/services/events.py {#app-services-events}

### app/services/events.py · bounded queues
- refers-to: app/services/events.py :: EventBus._deliver, _drop, QUEUE_SIZE
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Each subscriber has a 256-item queue. A subscriber that falls behind has its backlog discarded and its stream ended; the browser's EventSource reconnects, receives `hello` and the frontend reloads jobs and media. Dropping the oldest instead would let a client run on silently with gaps. `job` events carry the full job, so the only loss that matters is a missed one, which the reload repairs. Verified in-process: a never-reading subscriber was dropped while a reading one received all 300 events.

### app/services/events.py · heartbeat
- refers-to: app/services/events.py :: EventBus.stream
- kind: explainer
- logged: v0.1.0 · 2026-11-01

A `: heartbeat` comment goes out every 15 seconds on a fixed cadence, even when events are flowing (verified at 20 s, 35 s, 50 s with a job running). Subscription happens before `hello` is yielded so nothing published in between is lost. `publish` is safe from worker threads (it hops to the loop) and does nothing before the loop is bound.

### app/services/events.py · close_on_signals
- refers-to: app/services/events.py :: close_on_signals
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

uvicorn waits for open connections before it runs the lifespan shutdown, and an event stream never closes by itself, so Ctrl+C hung in dev (`uvicorn --reload`, which setup/boot_backend uses) and the desktop engine waited out its graceful timeout. The lifespan wraps SIGINT, SIGTERM and SIGBREAK: it ends every stream, then calls uvicorn's own handler. Verified both through `formcraft_engine.py` and through `python -m uvicorn app.main:app --reload`, with a stream attached (about 1.6 to 1.9 s to full exit).

---

## app/services/jobs.py {#app-services-jobs}

### app/services/jobs.py · states
- refers-to: app/services/jobs.py :: TRANSITIONS, transition
- kind: rationale
- logged: v0.1.0 · 2026-11-01

queued -> running, cancelled, failed (failed only for a kind with no runner); running -> succeeded, failed, cancelled, timed_out, queued (retry or resume). The four end states have no way out (a finished job is never silently changed to another end state). Every change is one UPDATE guarded by `status IN (allowed sources)` and publishes the full job after commit; a transition that lost a race returns None and nothing is published.

### app/services/jobs.py · timeout
- refers-to: app/services/jobs.py :: JobManager._start_ready, _execute
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`timeoutSec` (1 second to 7 days, default 1800) is a run budget: `timeoutAt` is set when the job starts running, so waiting behind other jobs does not spend it. It is enforced with `asyncio.timeout` around the runner, which cancels it, so a timed-out runner stops like a cancelled one. A `TimeoutError` raised by the runner itself is a `failed` job with category `timeout`, not `timed_out`.

### app/services/jobs.py · cancel
- refers-to: app/services/jobs.py :: JobManager.cancel, JobContext.cancel_flag
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Queued: cancelled in the database at once. Running: the context's thread-safe `cancel_flag` is set (worker threads check it between chunks), then the asyncio task is cancelled and awaited for up to 5 seconds; a runner that swallows the cancel is recorded cancelled anyway and logged. Verified: a 30 s wait job produced no event after its cancel (about 25 ms round trip), and a 3 GiB import cancelled mid-copy left no partial file and no library row.

### app/services/jobs.py · restart rule
- refers-to: app/services/jobs.py :: recover
- kind: rationale
- logged: v0.1.0 · 2026-11-01

At start every `running` row becomes `queued` when its runner is `resumable`, else `failed` with category `interrupted` and the message "The engine stopped while this job was running."; `queued` rows are picked up again. A graceful shutdown does not write anything for running jobs: their rows stay `running` and the next start applies the same rule, so SIGTERM, SIGKILL and a power cut all behave identically. Verified with SIGTERM and SIGKILL (wait jobs failed as interrupted, a queued import ran, a simulated crashed import resumed with attempts 2 and succeeded).

### app/services/jobs.py · attempts and retry
- refers-to: app/services/jobs.py :: RetryableJobError, JobManager._execute
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`attempts` counts how many times a runner was started. A runner raises RetryableJobError to ask for another go: below its `max_attempts` the job returns to `queued` with a `retry_at` time (the dispatcher sleeps until the earliest one), otherwise it fails. Both built-in runners have `max_attempts` 1; provider runners of Phase 4 will use it. Not reachable from a built-in kind, so it is covered by reading, not by a run.

### app/services/jobs.py · progress
- refers-to: app/services/jobs.py :: JobContext.progress
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Progress is stored and sent only when a runner reports it, at most about every 0.4 s and always at 1.0, so the brief's "only when truly known" holds: `progress` is null for a job whose runner never reports, and set to 1.0 on success only. Context methods are for the loop thread.

### app/services/jobs.py · concurrency
- refers-to: app/services/jobs.py :: MAX_CONCURRENT
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Four jobs run at once; the rest wait in `queued` in creation order. Verified: a fifth job stayed queued, and cancelling it left attempts at 0.

---

## app/services/builtin_runners.py {#app-services-builtin-runners}

### app/services/builtin_runners.py · wait
- refers-to: app/services/builtin_runners.py :: WaitRunner
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Owner-visible demo of progress, cancel and timeout: sleeps `payload.seconds` (0.1 to 3600) in 0.5 s steps and reports elapsed over total, which is real. Not resumable, so a restart marks it interrupted.

### app/services/builtin_runners.py · import
- refers-to: app/services/builtin_runners.py :: ImportRunner
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Imports `payload.paths` one at a time in a worker thread with the cancel flag. Resumable because import is idempotent (same bytes, same id, existing item returned), so a restart simply runs it again. Results are stored as each file lands. All files failing makes the job `failed` with category `import_failed`; a partial failure succeeds and the failures go out as `warning` events.

---

## app/services/media.py {#app-services-media}

### app/services/media.py · content addressing
- refers-to: app/services/media.py :: ingest, _place
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The id is the first 32 hex characters of the SHA-256 of the bytes; the file is `library/<first two>/<id>.<ext>` and the row holds names, kind, MIME, size, dimensions and duration. Bytes are streamed to `library/.tmp/<uuid>.part` while hashing, then moved into place, so a crash leaves at most a partial that the next start sweeps. Importing bytes that already exist returns the existing item and publishes nothing; if the row exists but the file is gone, the new copy restores it; if the file exists but the row does not (a crash between the two steps, or an adopted orphan), the row is added. The first name an item had is kept. Limit 4 GB per file.

### app/services/media.py · delete
- refers-to: app/services/media.py :: delete, purge_trash
- kind: rationale
- logged: v0.1.0 · 2026-11-01

DELETE hides the item (`deleted_at`) and drops its cached thumbnails but keeps the bytes for 30 days; re-importing the same bytes brings it back with a new `createdAt`, and `purge_trash` at startup removes bytes and row after 30 days. The spec calls this a server soft delete, and a generated image the person paid for should survive a misclick. The brief only fixes the response `{"deleted": true}`.

### app/services/media.py · download
- refers-to: app/services/media.py :: download, _save_unique, _target_dir
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Copies to a hidden `.part` file in the target folder, then publishes it under its final name with a hard link, which fails if the name exists, so two downloads can never overwrite each other and the final name only appears complete. A name in use gets ` (1)`, ` (2)` and so on. Where hard links are unsupported (some network and FAT volumes) it falls back to an exists check and replace. Executable and library extensions (`.exe .dll .so .dylib .bat .sh .app .msi ...`) are refused with `unsafe_file_type`. `index` and `count` parameters exist for Phase 4's multi-file auto-download; the route uses 1 and 1.

### app/services/media.py · add_generated
- refers-to: app/services/media.py :: add_generated
- kind: todo
- logged: v0.1.0 · 2026-11-01

The seam Phase 4 provider runners call with a result file or bytes, a job id and a prompt (source `generated`). Nothing calls it yet.

### app/services/media.py · todo
- refers-to: app/services/media.py :: thumbnail
- kind: todo
- logged: v0.1.0 · 2026-11-01

Thumbnails of items purged after 30 days are removed with the delete; there is no sweep for orphan thumbnails of a lost database. Video frame thumbnails arrive with Phase 7.

---

## app/services/mediatypes.py {#app-services-mediatypes}

### app/services/mediatypes.py · detect
- refers-to: app/services/mediatypes.py :: detect
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Kind comes from the bytes (first 64 KiB), not the extension: PNG, JPEG, GIF, WebP, BMP, TIFF, ICO, AVIF and HEIC are images; ISO-BMFF brands split video (mp4, mov, 3gp), audio (m4a) and image (avif, heic); Matroska/WebM, AVI, FLV, ASF, MPEG-PS and Ogg Theora are video; MP3 (ID3 or frame sync), ADTS AAC, WAV, FLAC, AIFF, AMR and Ogg are audio; GLB, glTF JSON, FBX, ASCII STL, USD, Collada and PLY are models, and a PLY whose header has `f_dc_0` (or opacity plus scale_0 plus rot_0) is a splat. Formats with no usable signature fall back to the extension together with a content check: `.obj` must look like OBJ text, binary `.stl` must match its triangle count size, `.splat` must be a multiple of 32 bytes, `.spz` must be gzip, `.usdz` must be a zip, `.ksplat` by extension. Everything else is `other` with `application/octet-stream`, stored as `.bin` in the library so a file is never executable by name; downloads restore the original extension.

### app/services/mediatypes.py · dimensions and durations
- refers-to: app/services/mediatypes.py :: media_info, iso_info, wav_duration, flac_duration, image_size
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Image size comes from Pillow's header read and swaps width and height for EXIF orientations 5 to 8. MP4, MOV, 3GP and M4A durations come from the `mvhd` box and MP4/MOV frame size from the first video `tkhd`; WAV from the data chunk over the byte rate; FLAC from STREAMINFO. Everything else reports null (not a guess): MP3, Ogg and WebM need a frame scan or an EBML parser and wait for the video editor phase. Verified: PNG and JPEG sizes, a 3.0 s WAV, a 1280 by 720 7.5 s MP4.

---

## app/services/thumbs.py {#app-services-thumbs}

### app/services/thumbs.py · make and bucket_for
- refers-to: app/services/thumbs.py :: make, bucket_for
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`w` (64 to 1024, default 256) is clamped, then rounded up to the next of 64, 96, 128, 192, 256, 384, 512, 768, 1024 so the cache holds at most nine sizes per image. The image is fitted into w by 2w (width-led, tall pictures capped) and never enlarged, EXIF-rotated, JPEG decoded at reduced size, and saved as WebP quality 80 with alpha kept; 16-bit modes are scaled to 8 bits. Files live at `thumbs/<id>_<size>.webp` and are written atomically. A picture Pillow cannot read gets the image placeholder and is not cached.

### app/services/thumbs.py · placeholder
- refers-to: app/services/thumbs.py :: placeholder, _glyph
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Video, audio, model, splat and other items get a square neutral grey WebP with a simple line glyph per kind, drawn at 4x and reduced for smooth edges and held in a 64-entry in-memory cache. No font is needed. Phase 7 replaces the video one with a real frame.

---

## app/services/naming.py {#app-services-naming}

### app/services/naming.py · tokens and rules
- refers-to: app/services/naming.py :: validate_scheme, render
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`default` renders `{model}_{YYYY}-{MM}-{DD}-{HH}-{mm}-{SS}` in local time. Custom tokens are the spec's nine plus `{name}` (the original file stem): `{model} {date} {YYYY} {YY} {MM} {DD} {HH} {mm} {SS} {batch_index}`. `{date}` is YYYY-MM-DD (the spec lists it beside the single-field tokens without defining it). `{model}` is the job's model slug, or the file stem when the item has no model (an import), then `formcraft`. A model slug writes a `p` between digits as a dot. A multi-file save appends `_<index>` when the template lacks `{batch_index}`. A template is rejected when empty, longer than 200, containing `..`, an unknown token, a stray brace, or any of `\ / : * ? " < > | backtick % '` or a control character, or when it would render empty; rendered names are cleaned the same way, capped at 200, and a Windows device name gets a leading underscore.

---

## app/services/costs.py {#app-services-costs}

### app/services/costs.py · estimate
- refers-to: app/services/costs.py :: estimate
- kind: todo
- logged: v0.1.0 · 2026-11-01

The contract only: `{"usd": null, "exact": false, "basis": "no price table yet"}` for every model. Phase 4 fills price tables from the providers' published pricing and sets `exact` when a table row is exact.
