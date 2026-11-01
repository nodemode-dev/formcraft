# HASHOUT_LOG · backend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the engine side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.1.0
Last updated: 2026-11-01 · E1 (Phase 3 gaps): `askLocation` setting, save-dialog downloads (`path`, `overwrite`), batch download (inline or as a `download` job), auto-download on job success, CSP on the served window. Before that, wave 2 (C6): ffmpeg found or fetched the family way, ffprobe fill-in of durations and sizes, video poster frames, `ffmpeg` in capabilities. Before that: engine core (Phase 1 skeleton, Phase 3 jobs, events, media, costs, keys)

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
    │   ├── runtime.py             switches, rotating log, one engine per data folder
    │   └── window.py              WindowFiles: static window with a per-page Content-Security-Policy (inline hashes)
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
        ├── settings.py            downloadDir, namingScheme, autoDownload, askLocation
        ├── events.py              in-process bus, bounded queues, SSE framing, heartbeat
        ├── jobs.py                SQLite job store, states, runner registry, finalizers, dispatcher
        ├── builtin_runners.py     the import, wait and download kinds, and the auto-download finalizer
        ├── media.py               content-addressed library, thumbnails, downloads, ffprobe fill-in and backfill
        ├── mediatypes.py          kind detection by content, MIME table, durations
        ├── thumbs.py              WebP thumbnails, video poster frames, neutral placeholders
        ├── ffmpeg_record.py       release and per-file SHA-256 pins for the ffmpeg download (the family record, copied)
        ├── ffmpeg_fetch.py        find ffmpeg (shared folder, PATH, sibling apps), first-run download, capabilities status
        ├── ffmpeg_run.py          ffprobe summary and one-frame ffmpeg run, both time-limited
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
- [app/core/window.py](#app-core-window)
- [app/routers/*](#app-routers)
- [app/services/secrets.py](#app-services-secrets)
- [app/services/settings.py](#app-services-settings)
- [app/services/events.py](#app-services-events)
- [app/services/jobs.py](#app-services-jobs)
- [app/services/builtin_runners.py](#app-services-builtin-runners)
- [app/services/media.py](#app-services-media)
- [app/services/mediatypes.py](#app-services-mediatypes)
- [app/services/thumbs.py](#app-services-thumbs)
- [app/services/ffmpeg_record.py, ffmpeg_fetch.py, ffmpeg_run.py](#app-services-ffmpeg)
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

Ported from formvis. It exits the engine when the process that started it is gone, and removes a leftover `_MEI` unpack folder of the one-file build. It runs only when frozen, when FORMCRAFT_WATCH_PARENT=1 or when FORMCRAFT_PARENT_PID is set, not always as in formvis: in dev the parent is a short-lived shell in many launch styles (a backgrounded command, a supervisor), and an engine that dies two seconds after its launcher exits is wrong there. The Tauri shell sets FORMCRAFT_WATCH_PARENT=1 for a non-frozen engine.

F2 (verifier defect D-02): the original rule compared `os.getppid()`. A frozen one-file engine is two processes, the PyInstaller bootloader and its child, and the child's parent is the bootloader, which stays alive when the shell is killed hard (`kill -9`, a crash, the OS reaping it), so the watcher never fired, both processes lived on and the stale `engine.lock` blocked the next launch. Now the shell passes its own pid in FORMCRAFT_PARENT_PID (set for every engine it spawns, dev or packaged) and the watcher follows that pid: the engine leaves when `runtime.alive(shell)` is false (zombies count as gone) or when the shell's start-time token read at startup no longer matches (a reused pid, Linux only, `runtime.identity`). The old rule stays as a second condition (leave when the direct parent changes, which covers the bootloader being killed on its own) and as the only rule when the variable is absent. A watcher with the variable set also runs when the engine's direct parent is pid 1. Poll every 1 s (was 2 s), so the engine is gone within about 1 s of the shell. Before `os._exit` the thread calls `runtime.release` so the lock file goes with the engine instead of waiting to be found stale. POSIX only, as before: on Windows the engine still has no parent watch (the variable is passed there too and the lock fields are written, but nothing follows the pid yet); that gap is still open, and none of this was run on Windows or macOS. Checked on Linux with a stand-in shell and a two-level launcher (a scratch script, not in the repo): the child was gone 0.1 s after the shell's SIGKILL. With the real AppImage built from this tree (Xvfb and openbox, software-render WebKit flags, scratch FORMCRAFT_DATA_DIR): the shell passed its own pid (the lock showed `parent` equal to the `formcraft` pid); `kill -9` of the shell left no engine process 0.3 to 1.0 s later in five timed runs (bootloader and child both gone, `engine.lock` removed by the engine on its way out, the AppImage mount gone); relaunching straight after the kill, or a second later, opened the window in 2.7 s each time; a lock naming a live foreign program (`sleep`) was replaced and the window opened; a lock naming a live engine with no shell record was refused and the shell showed its dialog with "formcraft is already running on <folder> (engine process N)."; Alt+F4 still stopped shell and engine in 1.9 s.

### formcraft_engine.py · selfcheck
- refers-to: formcraft_engine.py :: selfcheck
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Imports the whole app as the server would (a data file or submodule left out of a frozen build fails here, not on the person's computer), registers the built-in runners, encodes a tiny WebP in memory and opens an in-memory SQLite. It writes nothing to any data folder. Exit 1 when WebP is missing or no runner registered. `python_multipart` is probed instead of the `multipart` alias because Starlette imports the former and a frozen build may not carry the alias.

Wave 2 (C6) adds `certifi` to the probed modules and two fields: `tls_bundle` (certifi's `cacert.pem` exists, which is what the ffmpeg download verifies the server with when `SSL_CERT_FILE` is not set; a frozen build that dropped the file now fails here instead of failing the first download on a Mac) and `ffmpeg` (the same four fields capabilities reports, plus `release` and `pinned`, whether the record has pins for this machine). Exit 1 also when `tls_bundle` is false. The ffmpeg lookup runs the found program once with `-version` and writes nothing.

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

Wave 2 (C6) adds `certifi==2026.10.23` (MPL-2.0, shipped unedited as the package with its `cacert.pem`) to both files. The ffmpeg download uses the standard library's `urllib` rather than formvis's `httpx` (which would also add httpcore), so certifi is the only new package; a frozen macOS engine has no system certificate path that Python knows, which is what certifi is for. PyInstaller's certifi hook collects `cacert.pem`; not frozen in this container, so `--selfcheck` is the guard (see its entry).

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

Startup order: data folder layout, single-instance claim, log file, database open (migrations), event bus bound to the running loop, signal hook that ends event streams, built-in runners registered, job manager started (recovery then dispatcher), then four background tasks (key store warm-up, leftover import partials, purge of library items deleted more than 30 days ago, and `ffmpeg_fetch.start(media.backfill_probe)`, see the ffmpeg section). Shutdown: end event streams, stop the job manager (running jobs are cancelled in memory but their rows are left as `running` on purpose, see jobs.py), close the database, stop logging, release the claim. Nothing touches the disk at import time, which is what lets `--selfcheck` run anywhere.

### app/main.py · middleware and docs
- refers-to: app/main.py :: app construction and add_middleware calls
- kind: rationale
- logged: v0.1.0 · 2026-11-01

CORS is added only when FORMCRAFT_DEV=1 and only for http://localhost:5290 and http://127.0.0.1:5290; the window is same-origin in every other case. LocalGuard is added last so it runs first. The OpenAPI pages are served only in dev at /api/docs and /api/openapi.json, and the redoc page never: they load scripts from a CDN, which a local studio should not do.

### app/main.py · static window
- refers-to: app/main.py :: mimetypes.add_type lines and the StaticFiles mount
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

Python's `mimetypes` takes types from the Windows registry over its own table, and some installers set `.js` to `text/plain`; WebView2 then refuses every module script. `.js`, `.mjs` and `.css` are pinned (plus `.wasm`, `.woff2`, `.svg`). The mount is last so every `/api` route wins; an unknown path under it answers the JSON 404 from errors.py. Not run on a Windows PC. E1: the mount is `WindowFiles` (app/core/window.py), `StaticFiles` plus the Content-Security-Policy header on HTML.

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

F2 (verifier defect D-02, the launch that exited silently): a lock whose pid is alive was always trusted, so a pid reused by another program, or an engine whose shell was gone, refused every later launch. The lock now holds `{pid, started, token, parent, parent_token}`. `token` is the process start time (field 22 of `/proc/<pid>/stat`, Linux only, `identity()`); `parent` is the shell pid from FORMCRAFT_PARENT_PID (0 when absent) with its own token. `claim` refuses only when the recorded pid is alive AND is still the process that wrote the lock (`token` equal; with no token, a legacy lock or a non-Linux machine, the process command line must contain "formcraft" on Linux, and anywhere else it is taken to be an engine). So a lock naming a different program, or the same pid number reborn, is replaced. When the owner is a verified engine whose recorded shell is gone (not alive, or the pid now has another start time) it is an orphan: `_retire` sends SIGTERM and waits up to 4 s, then SIGKILL and waits up to 2 s, and only then does `claim` take the lock; if the orphan cannot be stopped the launch refuses as before. This covers the second between a hard kill of the shell and the old engine's own watcher firing. An orphan is only ever signalled after its token matched, so a recycled pid is never killed. A live engine with a live shell still refuses, with the same message (the shell now shows it in its dialog). Not eligible for the orphan path: a legacy lock without token or parent (engines of the build before this fix), and macOS and Windows, which have no `identity` (they get the live-owner rule and the command line rule above). `alive` lost its underscore because the parent watch in `formcraft_engine.py` uses it too. Checked here with a scratch script that is not in the repo: foreign live pid with legacy lock replaced; token mismatch replaced; live legacy engine refused; live engine with live shell refused; live engine with dead shell retired in 0.1 s and replaced; six kinds of damaged lock file (empty, `[]`, `null`, wrong types, bad JSON) replaced.

### app/core/runtime.py · switches and log
- refers-to: app/core/runtime.py :: apply_switches, start_logging
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Trimmed from formvis: `--user-data-dir`, `--port` and `--log-level` (each also as `--name=value`) become FORMCRAFT_DATA_DIR, FORMCRAFT_PORT and FORMCRAFT_LOG_LEVEL. The log is `logs/formcraft-engine.log`, about a megabyte each, three older files kept, and it receives the `formcraft` and `uvicorn` loggers. Keys are never logged; no route logs a request body.

---

## app/core/window.py {#app-core-window}

### app/core/window.py · WindowFiles, policy, policy_for
- refers-to: app/core/window.py :: WindowFiles, policy, policy_for
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The Tauri `csp` in `tauri.conf.json` never reached the main window (it loads the engine's page as a remote origin), so the engine now sends the policy itself, on every HTML response of the served window (`index.html`, and `splash.html` which the build also copies into `dist`). `WindowFiles` is `StaticFiles` that adds one header to a `FileResponse` whose path ends in `.html` or `.htm`; JS, CSS, fonts and images are untouched and keep the types pinned in `main.py`. Media files keep their own `Content-Security-Policy: sandbox` (`routers/media.py`), JSON answers carry none.

The policy: `default-src 'self'`; `script-src 'self'` plus the SHA-256 of every inline `<script>` body (a script with a `src` attribute is skipped; a JSON or module block is hashed too, harmless); `style-src 'self'` plus the SHA-256 of every inline `<style>` body, with no `unsafe-inline` and no `unsafe-eval`; `img-src 'self' data: blob:`; `media-src 'self' blob:`; `font-src 'self' data:`; `connect-src 'self'`; `worker-src 'self' blob:`; `object-src 'none'`; `base-uri 'none'`; `frame-ancestors 'none'`; `form-action 'none'`. Hashes are over the text exactly as a browser parses it (CRLF and lone CR become LF first), found with a regular expression, so an inline script that itself contains the text `</script` or sits inside an HTML comment is not handled; the build's own page has neither. The result is cached per file with its mtime and size and recomputed when either changes, so a rebuilt `dist` needs no engine restart; the check is one `stat` per request. A 304 answer does not repeat the header (the browser keeps the one from the stored 200).

Checked: both pages' hashes equal an independent computation (hashlib on the extracted bodies); `index.html` answers one hash for its inline style and one for its inline script and not for the `src` module script; a changed page gets a new policy on the next request; CRLF text hashes as LF; a page without inline blocks gets plain `'self'`. Chromium (Playwright 1.63, headless) loads the built window from the engine, runs the inline theme script and mounts the app, with no blocked script, style element, font, image or fetch. Open item for the frontend: every remaining violation is `style-src-attr`, i.e. inline `style="..."` attributes written through `innerHTML` (the `icon()` span in `ui/icons.ts` line 82 and the theme swatches in `ui/themes.ts` line 138 at the time of writing: 344 and then 365 reports at start). Styles set through the CSSOM (`el.style.x`, `setProperty`, `cssText`) are allowed and unaffected. Those two sites need a class or a CSSOM write before the console is clean; `unsafe-inline` was not added to hide them.

Shell note, found under Xvfb with the debug build: Tauri's first IPC call from the page tries `ipc://localhost/<command>` through `fetch`, which `connect-src 'self'` blocks (one `securitypolicyviolation` and one console warning), and Tauri then switches to its `postMessage` channel for good (`customProtocolIpcFailed` in its `ipc-protocol.js`); every command still answered. Adding `ipc: http://ipc.localhost` to `connect-src` would remove that one report; the contract says `connect-src 'self'`, so it was left as written.

### app/core/window.py · policy · style attributes and the IPC origin
- refers-to: app/core/window.py :: policy (the style-src-attr and connect-src lines)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Two follow-ups from the entry above, decided by the orchestrator. `style-src-attr 'unsafe-inline'` now allows inline `style="..."` attributes only: the family's shell code writes sizes, aspect ratios and swatch colours that way through its build-once templates (icons, theme swatches, size tiles), and rewriting every site for this turn would trade a real flash risk for a theoretical one. Style attributes cannot run script; `<style>` elements stay hash-only through `style-src`, and `script-src` stays hash-only. `connect-src` gains `ipc: http://ipc.localhost`, the origins Tauri's IPC uses, so the first command no longer logs a violation before falling back to `postMessage`.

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

Wave 2 (C6) adds `ffmpeg: {"available": bool, "version": str|null, "source": "path"|"shared"|"none", "downloading": bool}`, from `ffmpeg_fetch.status()`. `source` is `shared` for the family folder and for the formcut and formencoder folders, `path` for an ffmpeg on PATH. The first call after a start may run `ffmpeg -version` once (the route is a plain `def`, so it runs in the thread pool); the result is remembered per file. Nothing else in the response changed.

### app/routers/media.py · download (path, overwrite)
- refers-to: app/routers/media.py :: DownloadBody, download_media; app/services/media.py :: download, _exact_target, _guard_exact, _save_exact
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Body is `{"dir": str|null, "path": str|null, "overwrite": bool}`, answer `{"path": str}`. `overwrite` is a strict boolean (the string "true" is a 400, like the settings). Without `path` nothing changed: the download folder (or `dir`) and the naming scheme, never overwriting. With `path` (an absolute file path from the host's save dialog) the bytes are saved exactly there and `dir` is ignored. The rules for an exact path: it must be absolute and have a file name, with no control characters; its folder must exist and be writable (the engine does not create folders for a path the person chose); a folder in its place is refused; a name ending in an executable extension (the same list as the library's, checked after trailing dots and spaces are dropped, so `run.SH.` counts as `.sh`) is refused as `unsafe_file_type`; a path inside the data folder is refused unless it is under `downloads/` (a save over `library/`, `db/` or `settings/` would corrupt content addressing or the database). A file that exists is a 409 `file_exists` unless `overwrite` is true. The copy goes to a hidden `.part` file in the same folder first. Without overwrite it is published with a hard link (fails if the name appeared meanwhile, so two saves cannot overwrite each other; where links are unsupported it falls back to an exists check and a replace); with overwrite it is one `os.replace`, so a reader never sees a half-written file and a symlink at the target is replaced, not followed. Verified with curl: new path saved and bytes equal to the library file; same path again 409 with `overwrite` absent and false; `overwrite` true replaced the content; string overwrite 400; relative path, missing folder, folder target, `.exe`, `run.SH.`, a path in `library/`, a control character 400; a path under `data/downloads` allowed; a name without an extension allowed; unknown id 404.

### app/routers/media.py · download-batch
- refers-to: app/routers/media.py :: BatchBody, download_batch, _download_inline; app/services/builtin_runners.py :: DownloadRunner
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`POST /api/media/download-batch {"ids": [str], "dir": str|null}`: 1 to 500 ids (anything else is a 400 `invalid_request`), saved with the naming scheme, never overwriting. The folder is resolved and checked first (`media.resolve_dir`), so a bad `dir` is one 400 and not one failure per file. Duplicate ids are saved once. Up to 3 ids as given: saved on the spot, answer `{"saved": [{"id", "path"}], "failed": [{"id", "message"}]}` (an unknown id or an unsafe type is a `failed` entry, the route still answers 200). More than 3 ids as given: a job of kind `download` is created with `payload {"ids", "dir"}` (the resolved folder) and the answer is `{"jobId": str}`. The index and count passed to the naming scheme are the position and the number of distinct ids, so the default scheme gives `<model>_<time>_1`, `_2` and so on and files saved in the same second do not collide into ` (1)`.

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

### app/services/settings.py · askLocation
- refers-to: app/services/settings.py :: KEYS, _stored, get, update
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`askLocation` (bool, default false) is stored beside `autoDownload` and validated the same way (a non-boolean, including 1 and "yes", is a 400 `invalid_setting`; an old settings file without the key reads as false). The engine only stores it: the window reads it and, when it is on, asks the host for a save path (`pick_save_path`) and sends it as `path` to the download route. Auto-download ignores it on purpose: a dialog per generated file while nobody is watching would stall the job, so auto-saved files always go to the download folder with the naming scheme.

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

### app/services/jobs.py · finalizers, Runner.auto_download, record_payload
- refers-to: app/services/jobs.py :: add_finalizer, JobManager._execute, Runner.auto_download, record_payload, JobContext.record
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A finalizer is an async function `(ctx, runner)` that runs after a runner returns normally and before the job is moved to `succeeded`. It sits inside the same `try` as the runner (but outside the run-budget timeout), so a `JobError` it raises fails the job with that category and message, a cancel during it ends the job `cancelled`, and a finalizer never runs for a job whose cancel was requested. `jobs.py` knows nothing about downloads: `builtin_runners.register_all` adds the auto-download finalizer. `Runner.auto_download` (default true, so Phase 4's provider runners get it) is false for `import` and `download`, which is how "import jobs never auto-download" holds even when an import returns an item that was generated earlier (same bytes, same id, source `generated`). `record_payload` and `JobContext.record` write one key of the job's payload in a transaction and update the in-memory copy; they publish no event (the next progress or state event carries the payload), so a 500-file job does not send 500 full jobs.

### app/services/jobs.py · record of saves
- refers-to: app/services/builtin_runners.py :: auto_download, _save_generated, DownloadRunner.run
- kind: rationale
- logged: v0.1.0 · 2026-11-01

What a job has already saved is `payload.saved`, a list of `{"id", "path"}`, written after each file. A job that runs again (a resumable runner after an engine restart, or a runner's own retry) reads it and skips those ids, so the same media is never saved twice by one job. Verified with a scratch runner in a copy outside the repo: the engine was killed with `os._exit` right after the first of three auto-saves; after the restart the job ran a second attempt and finished with three saved files in the folder, the first one not repeated. The one window left is a crash between the file landing and the record being written, which can save that one file twice (the second gets ` (1)`); closing it would need the save and the record in one step.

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

### app/services/builtin_runners.py · download
- refers-to: app/services/builtin_runners.py :: DownloadRunner
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Kind `download`, payload `{"ids": [str], "dir": str|null}` (1 to 500 ids), created by `POST /api/media/download-batch` for more than 3 ids and also available through `POST /api/jobs`. It saves each distinct id with the naming scheme in a worker thread, passing the job's cancel flag down into the copy loop (a cancel stops inside the file being copied, the hidden `.part` is removed and nothing half-written appears), and reports `progress` as files done over files total, which is real. Results are left empty on purpose: `results` means media a job produced, and a download job produces files outside the library. What happened is in the payload: `saved` (`{"id", "path"}`) and `failed` (`{"id", "message"}`), updated after every file. Resumable (it skips ids already in `saved` or `failed`). Every id failing makes the job `failed` with category `download_failed` and the first message (plus "and N more"); a partial failure succeeds and one `warning` event names the count and the first reason. Verified: six 200 MB files reported progress 0, 1/3, 1/2, 2/3, 5/6 and 1 on the event stream (events are throttled to one per 0.4 s, so a fast job shows fewer steps: 150 small files showed 0 and 1); a cancel after three of six 200 MB files left three complete files and no partial; one unknown id among four succeeded with the failure listed; four unknown ids failed with `download_failed`.

### app/services/builtin_runners.py · auto_download
- refers-to: app/services/builtin_runners.py :: auto_download, _save_generated
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Registered as a finalizer (see jobs.py). When the job's runner allows it, the job has results and the `autoDownload` setting is on at that moment, every result whose media row is `generated` (deleted rows and imports are skipped) is saved to the download folder with the naming scheme, the index and count being the position among the generated results, before the job becomes `succeeded`: a client that sees `succeeded` can rely on the files being there and on `payload.saved` listing them. A failed save (`ApiError` or an OS error) raises `JobError("download_failed", reason)`, so the job ends `failed` with the engine's own sentence (for example "That download folder cannot be created."); files saved before the failure stay and stay recorded. `askLocation` is not consulted (see settings.py). Verified with a scratch runner in a copy outside the repo: setting off, no files; setting on, three generated results saved as `<model>_<time>_1` to `_3`; an import job whose file had the bytes of an item generated earlier saved nothing; a job with two generated results and one imported result saved two; a runner that retried once saved its two results once; a download folder replaced by a file failed the job with category `download_failed`.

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

Copies to a hidden `.part` file in the target folder, then publishes it under its final name with a hard link, which fails if the name exists, so two downloads can never overwrite each other and the final name only appears complete. A name in use gets ` (1)`, ` (2)` and so on. Where hard links are unsupported (some network and FAT volumes) it falls back to an exists check and replace. Executable and library extensions (`.exe .dll .so .dylib .bat .sh .app .msi ...`) are refused with `unsafe_file_type`. `index` and `count` parameters exist for multi-file saves; the single route uses 1 and 1, the batch route and auto-download pass the position and the total. E1: the copy loop is `_copy_to` (shared, checks a cancel flag between 1 MiB chunks and raises `ImportCancelled`), `download` takes keyword `path`, `overwrite` and `cancel`, and the exact-path branch is described under routers/media.py · download (path, overwrite); `resolve_dir` is the public form of `_target_dir`.

### app/services/media.py · add_generated
- refers-to: app/services/media.py :: add_generated
- kind: todo
- logged: v0.1.0 · 2026-11-01

The seam Phase 4 provider runners call with a result file or bytes, a job id and a prompt (source `generated`). Nothing in the engine calls it yet; auto-download is the first consumer of its output (a generated result), exercised with a scratch runner that calls it.

### app/services/media.py · todo
- refers-to: app/services/media.py :: thumbnail
- kind: todo
- logged: v0.1.0 · 2026-11-01

Thumbnails of items purged after 30 days are removed with the delete; there is no sweep for orphan thumbnails of a lost database.

### app/services/media.py · video thumbnails
- refers-to: app/services/media.py :: thumbnail
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Wave 2 (C6): a video gets a poster frame through `thumbs.poster`, cached like an image thumbnail at `thumbs/<id>_<size>.webp` and served with the year-long immutable header. When ffmpeg is missing, cannot read the file, or the frame cannot be read, `thumbnail` returns the neutral placeholder as before with `stable` false, so the 5-minute header lets a poster replace it soon after ffmpeg arrives (a window that already cached the placeholder keeps it for up to 5 minutes; the `changed` library event from the backfill is the cue for the frontend to reload that tile). Other kinds are untouched. The existing thumbnail route, query and response are unchanged.

### app/services/media.py · _fill and backfill_probe
- refers-to: app/services/media.py :: _fill, backfill_probe, _place
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`_place` calls `_fill` after the byte-level reader, so ffprobe runs only for a video or audio item that still lacks a duration (or, for video, a size). MP4, MOV, M4A, WAV and FLAC therefore never start a process; MP3, Ogg and WebM (and any Matroska or AVI) do when ffprobe exists. Only nulls are filled; a value the byte reader found is never replaced. Audio never takes a width or height (an MP3 with cover art has a video stream marked as an attached picture, which the summary ignores).

An item imported while ffmpeg was missing keeps nulls, and the first import on a fresh install can easily beat the background download. `backfill_probe` (newest 300 rows of kind video or audio with a null duration, or a video with a null size) runs once ffmpeg is known at start and once after a successful download; each changed row gets a `library` event with op `changed`. Verified with a 6 s delayed mirror: items imported during the download had nulls, three `changed` events arrived about 5 s later, and a restart with ffmpeg present filled five older items.

Known gaps, not built: a file ffprobe cannot read is tried again at every start (bounded by the 300-row limit and the 20 s limit per file); the codec ffprobe reports is not stored because `Media` has no field for it and the contract fixes the shape (the summary from `ffmpeg_run.probe` has `videoCodec`, `audioCodec` and `container` for the editor phase); an audio-only WebM is still classified `video` by `mediatypes.detect` (its duration is filled, its thumbnail is the video placeholder); an MP4 whose `tkhd` box carries the unrotated size while its display matrix turns it (as `ffmpeg -display_rotation` writes) keeps the byte reader's size, whereas ffprobe's summary swaps width and height for 90 and 270 degrees.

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

Image size comes from Pillow's header read and swaps width and height for EXIF orientations 5 to 8. MP4, MOV, 3GP and M4A durations come from the `mvhd` box and MP4/MOV frame size from the first video `tkhd`; WAV from the data chunk over the byte rate; FLAC from STREAMINFO. Everything else reports null (not a guess): MP3, Ogg and WebM need a frame scan or an EBML parser, so this module leaves them null and `media._fill` asks ffprobe when it exists (wave 2). Verified: PNG and JPEG sizes, a 3.0 s WAV, a 1280 by 720 7.5 s MP4.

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

Video, audio, model, splat and other items get a square neutral grey WebP with a simple line glyph per kind, drawn at 4x and reduced for smooth edges and held in a 64-entry in-memory cache. No font is needed. The video one is the fallback for `poster` (below).

### app/services/thumbs.py · poster
- refers-to: app/services/thumbs.py :: poster, poster_time
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The frame is taken at 10 percent of the duration, never later than 3 seconds, and at 0 when the duration is unknown. ffmpeg is asked for one PNG on a pipe, scaled down to the bucket width (never enlarged) and converted to rgb24, and Pillow writes the WebP with the same fit, quality and alpha rules as `make`. PNG rather than WebP out of ffmpeg because the pinned LGPL build is configured with libvpx and libopus only, so it has no WebP encoder. If no frame comes back at that time (a clip shorter than its container says, a keyframe oddity) the run is repeated at 0. Returns None when ffmpeg is missing (silent) or no frame can be read; the second case is logged once and remembered for 10 minutes per file (4096 entries at most) so a broken video in a grid does not start a process on every request. At most two ffmpeg frame runs go at once; a browser opens about six connections to the engine, so this only queues, it cannot starve the other routes.

---

## app/services/ffmpeg_record.py, ffmpeg_fetch.py, ffmpeg_run.py {#app-services-ffmpeg}

### ffmpeg_record.py · release and pins
- refers-to: app/services/ffmpeg_record.py :: RELEASE, FILES
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Copied byte for byte from formvis `backend/app/ffmpeg_record.py` (Apache-2.0, same owner). Release `7.1.5-2`. Compared file by file, all four targets (macOS aarch64 and x86_64, Linux x86_64, Windows x86_64): formvis's table equals the `ffmpeg-licence.json` that formcut and formencoder carry in `src-tauri/binaries` and the one in the formcut-binaries repo; all three records say release `7.1.5-2`, written 2026-09-22T19:12:48Z. That is the only release any of them carries, so it is also the newest they agree on. Whether the repository holds a newer tag could not be asked from here (the GitHub API refused this session and the releases page was not readable); the live release `ffmpeg-7.1.5-2` answered anonymously and its `SHA256SUMS` lists the four archives and the source tarballs.

The tag is `ffmpeg-<release>` and the archive is `ffmpeg-lgpl-<release>-<triple>.tar.gz` with the whole release name, rebuild number included (`ffmpeg-lgpl-7.1.5-2-x86_64-unknown-linux-gnu.tar.gz`, SHA-256 `ada734c3620f7976e97c4f5a89460e2bdaaa144e7dcf38d03d04e902c8dbad9a`, 12.2 MB, about 28 MB installed). The binaries README writes `<version>` in that name, which is the FFmpeg version only for a first build. To move to a newer release: copy the new `ffmpeg_record.py` from formvis, and check it against the new `ffmpeg-licence.json` the same way.

### ffmpeg_fetch.py · where ffmpeg comes from
- refers-to: app/services/ffmpeg_fetch.py :: locate, _in_folder, _on_path, _family_folders, base_dir, shared_folder
- kind: rationale
- logged: v0.1.0 · 2026-11-01

What the family actually does, read from the code: formvis installs into `<per-person base>/formcut-binaries/ffmpeg-<release>` (Application Support on macOS, `%LOCALAPPDATA%` on Windows, `$XDG_DATA_HOME` or `~/.local/share` on Linux); its log says the same two files are identical in formvfx, formwav, formlit, formpromo and formDAM (formvfx's copy checked). formcut reads and downloads into `<base>/formcut/ffmpeg` (plus its bundle folders). formencoder downloads into `<base>/formencoder/ffmpeg` and its Rust locator (`native/fencoder-io/src/ffmpeg.rs`) reads, in order, its own folder, then `<base>/formcut/ffmpeg`, then PATH. Neither formcut nor formencoder reads the `formcut-binaries` folder, and formvis reads neither of theirs, so there are two groups: the formvis family on `formcut-binaries`, and formcut with formencoder on `formcut/ffmpeg`.

formcraft installs into the formvis folder (the brief names formvis's fetch as the one to port) and reads from both groups, so a person who has any of the family apps already has a copy it will find and no second download starts. A copy that formcraft downloads is not seen by formcut or formencoder; they would need `formcut-binaries/ffmpeg-*` added to their candidate lists (not touched here). The folder is the same path, with the same plain names and layout, as formvis's: formvis's own `prefer()` accepted a folder this engine installed. The lookup order is: the pinned folder, any other `ffmpeg-*` folder beside it (a newer family release than this build pins is better than a second download), `ffmpeg` on PATH, then the formcut and formencoder folders. The first one whose program runs `-version` wins; a program that does not run is skipped, so a broken ffmpeg on PATH falls through instead of failing every thumbnail. `source` is `path` for PATH and `shared` for all the others. The family folders come before PATH, as in formvis (its `prefer()` puts the folder first on PATH), so a known build beats whatever a package manager left; a person who wants theirs used can remove the folder.

Differences from formvis, deliberate: PATH is not changed (the engine will spawn more programs; each call carries its own program path, and on Windows its own environment with the `lib-*` folders first, since a DLL is not found through a relative path there); the plain names `ffmpeg` and `ffprobe` are made once after an install, not at every start; `ffprobe` is taken from the same folder as ffmpeg, else from PATH.

### ffmpeg_fetch.py · fetch
- refers-to: app/services/ffmpeg_fetch.py :: fetch, _download, _install, _tls
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Same install as formvis: the archive is unpacked with tarfile's `data` filter into a scratch folder beside the target, every pinned file for this machine must be present with its SHA-256, only then are the files copied into a staged folder (plus the licence documents, which always come from the archive) and the staged folder is moved into place in one rename. A missing or different file raises and the scratch folder is deleted: nothing is placed, not even the files that matched. If the target appeared meanwhile (formvis or another formcraft finished first) the staged copy is dropped and the existing folder is used. Programs get mode 0755 on Linux and macOS. The download stops at 300 MB. Only http and https addresses are accepted, and `FORMCRAFT_FFMPEG_RELEASE` replaces the release URL base for a mirror (the hashes still decide, so a mirror cannot change what is installed); formvis reads `FORMCUT_FFMPEG_RELEASE`, formcraft has its own name.

`urllib` with a context that verifies the server: the file named by `SSL_CERT_FILE` when set (what `httpx` and `curl` also honour, and what a corporate or sandbox proxy needs), else certifi's bundle, else the system store. Proxy variables are honoured by urllib itself. Verified that without `SSL_CERT_FILE` the certifi context is the one in use and that it rejects this container's re-signing proxy, i.e. verification is on.

### ffmpeg_fetch.py · start and the auto switch
- refers-to: app/services/ffmpeg_fetch.py :: start, auto_enabled, _run, _tell
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`start` is called once from the lifespan, in an executor thread. If ffmpeg is found it only calls the `ready` callback (media's backfill). If not, a frozen engine downloads in a daemon thread named `ffmpeg-fetch`; an engine that is not frozen downloads only when `FORMCRAFT_FFMPEG_AUTO=1`, and `FORMCRAFT_FFMPEG_AUTO=0` turns it off in a frozen build. Any other value means the default for the build. `downloading` in capabilities is true from the decision to the end of the install, then false; `ready` runs after that so capabilities never says available and downloading together. A failure logs the reason, publishes one `warning` event in plain words ("formcraft could not install ffmpeg, so video and audio previews stay basic (...)"; a window not yet connected misses it, events are not replayed) and leaves `downloading` false. Nothing retries inside the process; the next start tries again. Checked: frozen with no variable is on, frozen with 0 is off, not frozen with 0 or no variable is off, not frozen with 1 is on.

### ffmpeg_run.py · probe
- refers-to: app/services/ffmpeg_run.py :: probe, summarise
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`ffprobe -show_format -show_streams -of json`, 20 s limit, no console window on Windows, stdin closed. The summary has `durationSec` (container duration, else the longest stream duration, rounded to milliseconds), `width` and `height` of the first video stream that is not an attached picture (swapped when its rotation is 90 or 270, from side data or the old `rotate` tag), `videoCodec`, `audioCodec` and `container`. Anything unreadable gives None. A PATH ffmpeg with no ffprobe anywhere gives None here (thumbnails still work, they need only ffmpeg); formcut's fallback of reading ffmpeg's own report is not ported.

### ffmpeg_run.py · frame
- refers-to: app/services/ffmpeg_run.py :: frame
- kind: explainer
- logged: v0.1.0 · 2026-11-01

One frame at a seek time (before `-i`, so the seek is by index), first video stream only, scaled to at most the given width with an even height, rgb24, written as a PNG to a pipe. 20 s limit; two runs at a time. Retried once at 0 s when the first attempt gives no frame.

### Checked here (container, Linux x86_64, Python 3.13)
- refers-to: app/services/ffmpeg_fetch.py, ffmpeg_run.py, media.py, thumbs.py
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Real download by the engine with `FORMCRAFT_FFMPEG_AUTO=1`, PATH emptied and a scratch `XDG_DATA_HOME`: capabilities went from downloading to `{available: true, version: "7.1.5", source: "shared", downloading: false}` within about two seconds (12.2 MB through this container's proxy); all 12 installed files and both licence documents matched `ffmpeg-licence.json`; the plain `ffmpeg` and `ffprobe` links were made; `ffmpeg -version` reports 7.1.5 with a configure line holding `--disable-gpl --disable-nonfree --enable-libvpx --enable-libopus`, and `ffmpeg -L` prints the LGPL text. A copy of the archive with one byte changed in `libswscale.so.8`, and the good archive with the pin of the last file (`libva.so.2`) changed, were each refused with the file named and left no folder and no scratch folder; the untouched archive installed afterwards, and a second fetch over an existing install changed nothing. Samples made with the downloaded ffmpeg (Opus and Vorbis in Ogg, VP9 and Opus in WebM, an audio-only WebM, MPEG-4 in MP4, a rotated MP4, WAV; the MP3 was made with the system ffmpeg because the LGPL build has no MP3 encoder): after import the MP3, both Oggs and the WebMs had durations (3.239, 2.506, 3.5, 6.008, 4.258), the WebM its 320 by 180, the formerly null items of the response now filled and no key added or removed. Posters: a 10 s clip with a time-dependent red channel gave the 1.0 s frame; a 60 s clip gave the 3.0 s frame (red 10, against 0 at 0 s and 23 at 6 s); a 640 by 360 clip gave 256 by 144; the rotated clip came out portrait (256 by 456); an audio-only WebM and a damaged file gave the placeholder with the 5-minute header, the real posters the year-long one. With no ffmpeg and no variable the engine downloaded nothing and made no folder, capabilities said `none`, all video thumbnails were the placeholder and the same files had null durations. With a 6 s delayed mirror: items imported during the download had nulls and placeholders, capabilities said downloading, then three `changed` library events and real durations and posters followed. A mirror answering 404 after 4 s: downloading true, then false, one `warning` event with the sentence above, the reason in the log, the engine healthy, nothing left in the per-person folder. Other lookups: formcut and formencoder folders found and no download started with auto on; a family release other than the pinned one found; shared before PATH; PATH alone (system ffmpeg 6.1.1) with its ffprobe from another folder; PATH ffmpeg with no ffprobe (probe None, poster fine); a non-running `ffmpeg` skipped. `python formcraft_engine.py --selfcheck` exits 0 with and without ffmpeg. Not run: macOS, Windows (including `lib-*` on PATH), a frozen build.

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
