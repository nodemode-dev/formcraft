# HASHOUT_LOG · backend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the engine side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.24.0
Last updated: 2026-11-02 · v0.8.0 engine MCP (dual-era protocol, 44 tools, consent, token, bridge, engine.port, the stdio launcher and mcp mode), the export preview, and the D1 fixes (bridge disconnects and bye, approval keys, withdrawals, root checks before asking, frozen launcher). Before that, B3 v0.7.0 engine (kind edit, /api/edit capability and export sessions with a POST cancel alias, GET /api/media/{id}/probe, /api/sounds with an original synthesised set) and its F2 fix. Before that, A1 v0.6.0 catalogue (Meshy rigging and character models, pages rig and character); W1 v0.6.0 engine (a finished world keeps all its assets and `meta.world`, POST /api/media/{id}/world/complete, the starter pack routes and install job). Before that, 2026-11-01 · E1 v0.5.0 engine (canvas and board project kinds, POST /api/media/mask-video, GET /api/media/{id}/frame). Before that, F5 v0.4.0 fixes (ASCII FBX stored as a 3D model with a start-up correction of earlier items, the FBX original found from its GLB in both link directions, a visible import unhides an identical hidden item). Before that, S5 v0.4.0 engine for the Scene studio: scene projects (kind `scene`, cover upload, role and meta carried in `.fcrft`), media migration 4 (`role`, `meta`), the H.264 encoder probe and the engine encode sessions, library 3D items as mesh-tool inputs in the planner. Before that, F2 v0.3.0 fixes (the mask edit colour in the catalogue, hidden media import, a private copy of a character's image, the sog extension). Before that, v0.3.0 library and projects engine: folders, tags, favourite and hidden flags, covers for 3D objects and worlds, characters with an avatar job, prompt history read from the jobs, the .fcrft project store with its hardened reader (schema 3), the mesh-tools page key, and a window policy that lets the 3D viewers run. Before that (v0.2.0), generation: provider clients for fal and World Labs with a key check, the model catalogue and the planner (request to provider call and price), POST /api/generate with the gen.* job runners, and job lanes so long generation jobs cannot block imports and downloads. Before that (v0.1.0), E1 (Phase 3 gaps): `askLocation` setting, save-dialog downloads (`path`, `overwrite`), batch download (inline or as a `download` job), auto-download on job success, CSP on the served window. Before that, wave 2 (C6): ffmpeg found or fetched the family way, ffprobe fill-in of durations and sizes, video poster frames, `ffmpeg` in capabilities. Before that: engine core (Phase 1 skeleton, Phase 3 jobs, events, media, costs, keys)

---

## Org-navi-map

```
backend/
├── HASHOUT_LOG.md                 this file
├── formcraft_engine.py            entry: --selfcheck (probes httpx, registers the runners including the character runner, reports the catalogue), binds 127.0.0.1, prints the uvicorn line the shell parses
├── requirements.txt               exact pins, Linux and Windows markers; httpx and httpcore added in 0.2.0
├── requirements_macos.txt         exact pins without the Linux and Windows lines
├── requirements_desktop.txt       PyInstaller pin (written by the scripts agent, not this side)
└── app/
    ├── __init__.py                Linux ctypes find_library guard
    ├── main.py                    FastAPI app, lifespan (registers the gen.* runners and the character runner, loads the catalogue, closes the provider clients), routers (folders, tags, characters, prompts and projects added in 0.3.0, scene in 0.4.0), encoder probe warm-up and encode sessions closed on shutdown (0.4.0), guard, dev CORS, static window
    ├── catalogue/
    │   ├── __init__.py            load and validate the data files, lookups, defaults, window_models (body of GET /api/models)
    │   ├── vocab.py               schema constants: groups, kinds, providers, pages (mesh-tools added in 0.3.0, background-change in 0.5.0, rig and character in 0.6.0), input names (maskVideo added in 0.5.0), generic option keys
    │   ├── validate.py            structural checks of a data file and of each entry; problems reject, notes only inform; 0.5.0: the edit polarity key is accepted on maskVideo as well as mask
    │   └── data/                  the catalogue JSON, one file per group (image, video, audio, mesh, world, utility), written by the research agents, not by this side; in 0.3.0 mesh.json puts its four mesh-input models on the page mesh-tools; in 0.6.0 it gains meshy-rigging (page rig) and meshy-7-1-character (page character), defaults rig and character set
    ├── core/
    │   ├── config.py              VERSION, data folder, subfolders, ports, origins
    │   ├── db.py                  one SQLite file, WAL, schema table, migrations (2: upload_cache, media_job index; 3: folders, media_folders, tags, media_tags, characters and projects tables, media favorite, hidden and cover_media_id columns; 4: media role and meta columns), backups
    │   ├── durable.py             atomic JSON with .bak and set-aside of damaged files
    │   ├── errors.py              ApiError and the {"error": {code, message}} handlers
    │   ├── local_guard.py         loopback client, Host and Origin guard
    │   ├── runtime.py             switches, rotating log, one engine per data folder
    │   └── window.py              WindowFiles: static window with a per-page Content-Security-Policy (inline hashes; 0.3.0: script-src gains 'wasm-unsafe-eval', connect-src gains blob: and data:)
    ├── planner/
    │   ├── __init__.py            plan() and estimate(): the whole request-to-ProviderCall pipeline
    │   ├── ctx.py                 strategy plus the warnings and errors collected on the way
    │   ├── words.py               plain wording for option labels, values and lists in messages
    │   ├── options.py             option coercion, nearest-value snapping, upgrade, downgrade, strict, requires, required, count split, wire values
    │   ├── inputs.py              media reading from the library, kind, type, size, length and count limits, required inputs; 0.4.0: 3D sources judged by stored extension, FBX original through meta.sourceId
    │   ├── routes.py              route choice by inputs, mapping failures, explanation of why none fits
    │   ├── body.py                provider body with dotted paths, nested route body, media placeholders, spread and merged list fields, seeds
    │   ├── size.py                derived width and height for models that take a pixel size instead of a ratio and a resolution
    │   └── pricing.py             estimate with Decimal, price rules, round up to the cent, basis wording
    ├── providers/
    │   ├── __init__.py            registry: get, all, configured, close (clients built on first use)
    │   ├── base.py                ProviderError, Submission, Status, Provider base (key read at call time, shared download)
    │   ├── http.py                one shared httpx client, TLS, bounded replies, URL rules, redirect-safe key-less downloads
    │   ├── fal.py                 fal: queue submit, status, result, cancel, CDN upload, key check, error classes
    │   └── worldlabs.py           World Labs Marble: media upload, generate, operations, worlds, start limiter, key check; 0.6.0: fetch_world, a fallback when full_res is missing
    ├── pack/
    │   ├── manifest.json          the pinned starter pack list (schema 1, items with files, url, sha256, bytes); 0.6.0: lists 18 items (5 KayKit characters and 8 Poly Haven skies downloaded from GitHub, 30.3 MB, plus 5 bundled sets, 6.2 MB; F2 v0.6.0 section)
    │   └── sets/                  the five bundled set glb files (kitchen, apartment, street, moonbase, tavern), served from here, no download (0.6.0, F2)
    ├── routers/
    │   ├── system.py              /api/health, /api/capabilities (0.4.0: videoEncode)
    │   ├── settings.py            /api/settings
    │   ├── keys.py                /api/keys, POST /api/keys/{provider}/check
    │   ├── jobs.py                /api/jobs
    │   ├── events.py              /api/events (SSE), POST /api/events/ping answered over the named stream (0.21.0)
    │   ├── android.py             /api/android/outbox and its media, project and drop routes, Android only (0.21.0)
    │   ├── window_store.py        PUT /api/window/store, Android only (0.21.0)
    │   ├── media.py               /api/media (source and jobId filters; 0.3.0: folder, tag, tagged, favorite, hidden and sort filters, PATCH, tags and cover routes; 0.4.0: role filter, role and meta in PATCH; 0.5.0: POST mask-video, GET frame; 0.6.0: POST {id}/world/complete)
    │   ├── pack.py                /api/pack: GET state, DELETE, POST install, GET file by manifest path or item id (0.6.0)
    │   ├── costs.py               /api/costs/estimate (body gains media counts and promptChars)
    │   ├── models.py              GET /api/models
    │   ├── plan.py                POST /api/plan
    │   ├── generate.py            /api/generate: plan, idempotent replay, 400 plan_invalid, 409 provider_not_configured, job creation
    │   ├── folders.py             /api/folders: list, create, read, patch, delete, items (add, remove, moveFrom)
    │   ├── tags.py                /api/tags: list, apply to many items, rename or merge, delete
    │   ├── characters.py          /api/characters: list, create (starts the character job), read, patch, delete, avatar, image (full image, 0.3.0 F2)
    │   ├── prompts.py             /api/prompts: distinct prompt history read from the gen.* jobs
    │   ├── projects.py            /api/projects: list, create, read, replace, patch, delete, export, import (JSON path or multipart file); 0.4.0: PUT cover, kind scene
    │   └── scene.py               /api/scene/encode: open a session, put frames, finish, cancel (0.4.0)
    └── services/
        ├── outbox.py              the Outbox of files that Android's own sheets place, swept at each start (0.21.0)
        ├── window_store.py        the kept copy of the window's settings and the script that puts it back (0.21.0)
        ├── form_patina.py         the family's FormMaterials: pinned download, runner, presets, shapes; form_patina_routes.py its routes (0.22.0)
        ├── form_presets/          2,978 presets of our own: one .pat and one .webp each, index.json with the shelves and lines (0.24.0)
        ├── patina.py              a FormMaterials preset or shape as library items (0.22.0)
        ├── secrets.py             keyring "formcraft" with a 0600 file fallback
        ├── settings.py            downloadDir, namingScheme, autoDownload, askLocation, strategy
        ├── events.py              in-process bus, bounded queues, SSE framing, heartbeat, collection helper for folder, tag, character and project changes (0.3.0)
        ├── jobs.py                SQLite job store, states, runner registry, finalizers, dispatcher with local and remote lanes
        ├── builtin_runners.py     the import, wait and download kinds, and the auto-download finalizer; 0.6.0: registers world.complete and pack-install
        ├── generation.py          gen.image, gen.video, gen.audio, gen.mesh, gen.splat runners: upload cache, submit, poll, download, resume, cancel; 0.6.0: a finished world keeps every asset (keep_world)
        ├── worlds.py              0.6.0: world assets (describe, keep, seal), meta.world, the world.complete runner and its start
        ├── pack.py                0.6.0: the starter pack (manifest, per-file state, resumable hash-checked download job, serving)
        ├── media.py               content-addressed library, thumbnails, downloads, ffprobe fill-in and backfill, source and job_id list filters; 0.3.0: folder, tag, favourite, hidden and sort filters, decorate with folders and tags, update, covers, detach on delete, thumbnail cache policy
        ├── mediatypes.py          kind detection by content, MIME table, durations
        ├── thumbs.py              WebP thumbnails, video poster frames, neutral placeholders
        ├── ffmpeg_record.py       release and per-file SHA-256 pins for the ffmpeg download (the family record, copied)
        ├── ffmpeg_fetch.py        find ffmpeg (shared folder, PATH, sibling apps), first-run download, capabilities status
        ├── ffmpeg_run.py          ffprobe summary and one-frame ffmpeg run, both time-limited; 0.4.0: first video stream with packet count; 0.5.0: frame_at, one frame with no fallback to time zero
        ├── maskvideo.py           still mask held for a video's length as a hidden MPEG-4 MP4, and the one-frame read for GET frame (0.5.0)
        ├── encoders.py            H.264 encoder profiles, the probe (a real test encode per candidate, cached per ffmpeg file), the ffmpeg command line (0.4.0)
        ├── encode_sessions.py     engine video encode sessions: ffmpeg fed raw RGBA frames on stdin, idle expiry, finish with ffprobe check and library import (0.4.0)
        ├── naming.py              download naming scheme: validate and render
        ├── library.py             folders (tree guard, memberships, counts), tags (spelling, merge, prune), prompt history query
        ├── characters.py          character rows, the avatar crop with Pillow, the local `character` job runner
        ├── projects.py            project store on the projects table, the .fcrft zip writer and the hardened reader; 0.4.0: kind scene, cover upload, role and meta in the manifest
        └── costs.py               estimate: delegates to the planner (usd null with a plain basis when no price is known)
```

---

## Table of contents

- [formcraft_engine.py](#formcraft-engine)
- [requirements.txt and requirements_macos.txt](#requirements)
- [app/__init__.py](#app-init)
- [app/main.py](#app-main)
- [app/catalogue/*](#app-catalogue)
- [app/core/config.py](#app-core-config)
- [app/core/db.py](#app-core-db)
- [app/core/durable.py](#app-core-durable)
- [app/core/errors.py](#app-core-errors)
- [app/core/local_guard.py](#app-core-local-guard)
- [app/core/runtime.py](#app-core-runtime)
- [app/core/window.py](#app-core-window)
- [app/planner/*](#app-planner)
- [app/providers/base.py](#app-providers-base)
- [app/providers/http.py](#app-providers-http)
- [app/providers/fal.py](#app-providers-fal)
- [app/providers/worldlabs.py](#app-providers-worldlabs)
- [app/providers/*](#app-providers-notes)
- [app/routers/*](#app-routers)
- [app/routers/keys.py](#app-routers-keys)
- [app/routers/models.py, plan.py](#app-routers-models-plan)
- [app/routers/generate.py](#app-routers-generate)
- [app/routers/folders.py, tags.py, characters.py, prompts.py](#app-routers-library)
- [app/routers/projects.py](#app-routers-projects)
- [app/routers/scene.py](#app-routers-scene)
- [app/services/secrets.py](#app-services-secrets)
- [app/services/settings.py](#app-services-settings)
- [app/services/events.py](#app-services-events)
- [app/services/jobs.py](#app-services-jobs)
- [app/services/builtin_runners.py](#app-services-builtin-runners)
- [app/services/generation.py](#app-services-generation)
- [app/services/media.py](#app-services-media)
- [app/services/mediatypes.py](#app-services-mediatypes)
- [app/services/thumbs.py](#app-services-thumbs)
- [app/services/ffmpeg_record.py, ffmpeg_fetch.py, ffmpeg_run.py](#app-services-ffmpeg)
- [app/services/encoders.py, encode_sessions.py](#app-services-encode)
- [app/services/naming.py](#app-services-naming)
- [app/services/costs.py](#app-services-costs)
- [app/services/library.py](#app-services-library)
- [app/services/characters.py](#app-services-characters)
- [app/services/projects.py](#app-services-projects)
- [v0.2.0 verification fixes](#v020-fixes)
- [F2 v0.3.0 fixes](#f2-v030-fixes)
- [S5 v0.4.0 engine checks](#s5-v040)
- [F5 v0.4.0 fixes: ASCII FBX is a 3D model, FBX original for the part-split model, a visible import shows a hidden twin](#f5-v040)
- [E1 v0.5.0 engine: canvas and board kinds, mask video, frame route](#e1-v050)
- [V1 v0.5.0 catalogue: video background change and video region removal models](#v1-v050)
- [W1 v0.6.0 engine: world assets, world completion, starter pack](#w1-v060)
- [A1 v0.6.0 catalogue: rigging and character models, starter pack sources](#a1-v060)
- [F2 v0.6.0 fixes: output fallbacks, cancelled runs are never stored, bundled pack sets](#f2-v060fix)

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

### formcraft_engine.py · selfcheck, httpx and catalogue
- refers-to: formcraft_engine.py :: selfcheck (the probed module list, generation.register_all, catalogue.load)
- kind: explainer
- logged: v0.2.0 · 2026-11-01

`httpx` joins the probed modules: the provider clients import it, and a frozen build that left it out would fail on the first generation instead of here. After the built-in runners the check registers the generation runners (so `runners` now lists the five `gen.*` kinds too) and loads the catalogue, then reports `catalogue: {"models": n, "rejected": n}`, the number of models that loaded and the number of rejected files and entries. The exit rule is unchanged (WebP, a registered runner, the TLS bundle). A catalogue that loads nothing does not fail the check, because the engine starts without catalogue data on purpose (see the catalogue section), but `models: 0` on a frozen build means the data files are not in the bundle.

### formcraft_engine.py · selfcheck, character runner
- refers-to: formcraft_engine.py :: selfcheck (characters.register_all)
- kind: explainer
- logged: v0.3.0 · 2026-11-01

The check now also calls `characters.register_all()` after `generation.register_all()`, so `runners` lists the `character` kind beside the built-in kinds and the five `gen.*` kinds, the same set the lifespan registers. The exit rule is unchanged. The avatar crop writes WebP, which the check already probes.

### formcraft_engine.py · selfcheck, routes and video encode
- refers-to: formcraft_engine.py :: selfcheck (info["routes"], info["video_encode"])
- kind: explainer
- logged: v0.4.0 · 2026-11-01

`routes` is the number of OpenAPI paths and was 40 before this build: the five new paths are `/api/projects/{project_id}/cover`, `/api/scene/encode`, `/api/scene/encode/{session_id}/frames`, `/api/scene/encode/{session_id}/finish` and `/api/scene/encode/{session_id}`, so a healthy build reports 45. `video_encode` is the same `{engine, encoder}` that `GET /api/capabilities` reports under `videoEncode`; it runs the encoder probe once (a few short test encodes, see encoders.py), writes nothing, and never changes the exit code: a machine whose ffmpeg has no usable H.264 encoder is a normal state (the window encodes with WebCodecs), not a broken build. The exit rule is still WebP, a registered runner and the TLS bundle. Importing `app.main` already imports the two new services and the scene router, so a frozen build that left one out fails here and not on the first recording.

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

### requirements.txt · httpx and httpcore
- refers-to: backend/requirements.txt, backend/requirements_macos.txt :: httpx, httpcore
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`httpx==0.28.1` and `httpcore==1.0.9` (BSD-3-Clause, the newest releases `pip index` offers on 2026-11-01). httpx needs `anyio`, `certifi`, `httpcore` and `idna`; httpcore needs `certifi` and `h11>=0.16`; all of those were already pinned in v0.1.0 (`h11==0.16.0` satisfies it), so only these two lines are new. No extras. `pip check` is clean. Checked on Python 3.13 only; the 3.11 and 3.12 environments were not rebuilt here. This supersedes the wave-2 remark above that httpx stays out: the provider clients need an async HTTP client. The ffmpeg download (`ffmpeg_fetch.py`) still uses the standard library's `urllib`.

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

### app/main.py · generation registrations
- refers-to: app/main.py :: lifespan, the router loop
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The router loop adds `models_router`, `plan` and `generate` after `costs`, all under `/api` and before the static window mount, so every `/api` route still wins over the window. In the lifespan, `generation.register_all()` follows `builtin_runners.register_all()` (the five kinds `gen.image`, `gen.video`, `gen.audio`, `gen.mesh`, `gen.splat`, so `POST /api/jobs` and the recovery pass know them before the job manager starts). `catalogue.load` runs in the executor just before `jobs.manager.start()`; it is also lazy, so the explicit call only moves the file reading off the first request, and a broken catalogue file never stops the engine (it is skipped and logged, see the catalogue section). On shutdown `providers.close()` is awaited after `jobs.manager.stop()` and before the database closes, so no running job still holds a request when the shared httpx client goes away. Everything else in the startup and shutdown order is unchanged.

### app/main.py · folders, tags, characters, prompts and projects
- refers-to: app/main.py :: imports, lifespan, the router tuple
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The routers import line gains `folders`, `tags`, `characters as characters_router` (the alias keeps the name free for the service module of the same name), `prompts` and `projects`, and the router tuple gains `folders.router`, `tags.router`, `characters_router.router`, `prompts.router` and `projects.router` after `generate.router`. All are mounted under `/api` and before the static window mount, so every `/api` route still wins over the window. In the lifespan, `characters.register_all()` follows `generation.register_all()` and runs before `jobs.manager.start()`, so `POST /api/jobs` and the recovery pass know the `character` kind: its runner is `resumable`, and a restart in the middle of an avatar crop re-queues it. The library, characters and projects windows were verified against scratch launchers that included these routers before this wiring existed (a scratch launcher outside the repository); `--selfcheck` lists the `character` kind (see its entry).

### app/main.py · scene router, encoder warm-up, encode shutdown
- refers-to: app/main.py :: imports, lifespan, the router tuple
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`scene.router` joins the tuple after `projects.router`, still under `/api` and before the window mount. The lifespan starts `encoders.warm` in the executor beside the ffmpeg fetch, so the first `GET /api/capabilities` does not pay for the test encodes (a cold call still works: it probes under a lock and answers). On shutdown `encode_sessions.shutdown()` runs right after the event streams end and before the job manager stops: it kills every open recording's ffmpeg and deletes the partial files, so a closed window or a quit never leaves an ffmpeg process waiting on a pipe. A crash (no shutdown) leaves `library/.tmp/*.part`, which `media.sweep_partials` removes at the next start, and the orphaned ffmpeg ends by itself when its stdin closes.

---

## app/catalogue/* {#app-catalogue}

### app/catalogue/__init__.py · load
- refers-to: app/catalogue/__init__.py :: load, _read, _settle_defaults
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Files are read in group order (image, video, audio, mesh, world, utility), anything else after them. A file that cannot be read or fails the header check is skipped whole and logged; a broken entry is skipped and logged and the rest of its file loads. The engine never fails to start over catalogue data. A duplicate id (compared after `normal_id`, which lowercases and turns dots and underscores into dashes) is rejected for the later entry, naming the file of the first. A default that names a missing model, or a model not offered on that page, falls back to the first `current` model on the page, with a note. Soft findings (a missing seed range, an unbounded input count, a `released` that is not YYYY-MM, which is dropped from the loaded entry) are notes, available through `report()`. Load is lazy on first use and also callable from the lifespan; the state is swapped in one assignment so a reload never shows a half-loaded catalogue.

### app/catalogue/__init__.py · window_models
- refers-to: app/catalogue/__init__.py :: _window_model, window_models
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The window gets what it needs to draw pickers and to explain a model, and nothing about the wire. Dropped: `fixed`, per-route `endpoint`, `media`, `options`, `fixed`, `body`; per-option `field`, `wire`, `routes`; the output `paths`. Kept: each route's `when`, plus `"prompt": false` only on a route that takes no prompt (so the prompt box can show the prompt as optional for image-only routes), and every option field as written including `required`. `available` is set per model from whether its provider has a key (`secrets.status()`), so the picker can show unavailable models with a way to add the key.

### app/catalogue/validate.py · check_model
- refers-to: app/catalogue/validate.py :: check_file, check_model
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Checks follow `_CATALOGUE_SCHEMA.md` with its amendments. A problem rejects the entry (wrong type, unknown group or provider or page, option key neither generic nor marked custom, route `when` naming an unknown input or option, price rule naming an unknown option, an empty `values` list). Accepted extensions beyond the first draft of the schema, all decided while loading the research agents' files: `requiredWithout: "prompt"` (a pseudo-input satisfied by a non-blank prompt, used by the mesh image-or-text models); `max` missing on an input (no limit, with a note); `field: null` on any option (a note, except for `count` and `resolution` where it is meaningful); optional `sizeRule` object on an entry; `routes[].prompt` boolean; `routes[].media.<input>` as either `{field, list}` or `{fields: [...]}`; `options[].required` boolean; dotted paths in `field` and in `fixed` keys; wire values of any JSON type; `inputs` inside price `when`.

### app/catalogue/data · files
- refers-to: app/catalogue/data/*.json
- kind: explainer
- logged: v0.2.0 · 2026-11-01

One JSON file per group: `image`, `video`, `audio`, `mesh`, `world`, `utility`. They are written and maintained by the research agents from the providers' public API documentation (endpoint names, field names, prices); this side only reads and validates them. Two corrections the planner work asked for are applied in the data: `minimax-music-3` carries `"required": true` on its lyrics option, and the `tripo-h3-1` multiview route has `when` `{"sourceImage": true, "views": {"min": 1}}`. The catalogue's FBX MIME type `application/vnd.autodesk.fbx` needs no change because the planner judges model files by extension (see planner/inputs.py).

### app/catalogue/vocab.py · PAGES, mesh-tools
- refers-to: app/catalogue/vocab.py :: PAGES; app/catalogue/data/mesh.json :: hunyuan-3d-3-1-part, hunyuan-3d-3-1-smart-topology, tripo-segment, tripo-remesh
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`PAGES` gains `mesh-tools`, and `mesh.json` puts the four models that take an existing mesh as input (`hunyuan-3d-3-1-part`, `hunyuan-3d-3-1-smart-topology`, `tripo-segment`, `tripo-remesh`) on that page instead of `object`. They cannot run from the 3D objects page (it has no mesh to give them), so `GET /api/models?page=object` no longer lists them and `?page=mesh-tools` does; they stay on that page until the mesh tools arrive. The window's `ui/create/solids.ts :: block` check for a model that needs a source mesh therefore never fires on the object page (the path stays as a guard). Moving the four back is a data change in `mesh.json` only: when the mesh tools page exists it reads `page=mesh-tools`.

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

### app/core/db.py · _migration_2
- refers-to: app/core/db.py :: _migration_2, MIGRATIONS
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Schema version 2: table `upload_cache` (see generation.py, upload cache) and index `media_job` on `media(job_id)`. Existing data is untouched; the engine's existing pre-migration backup (`backups/formcraft-v1-<stamp>.sqlite3`) is made before it runs. A copy of a version 1 database migrated to version 2 with its rows kept, both new objects present and a backup made.

### app/core/db.py · _migration_3
- refers-to: app/core/db.py :: _migration_3, MIGRATIONS
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One migration carries every table the library window and the projects engine need, so the schema moves 2 to 3 once. The existing runner copies the v2 file to `db/backups/formcraft-v2-<stamp>.sqlite3` first and runs the steps in one `BEGIN IMMEDIATE` transaction, so a failure leaves the v2 file as it was.

`folders` is a flat table with `parent_id` (`ON DELETE SET NULL`, so deleting a parent lifts the children to the top level without code). `media_folders` is many to many on purpose: an item can sit in several folders, and "move" is remove from `moveFrom` then add. `tags.name` is `UNIQUE COLLATE NOCASE`, which SQLite folds for ASCII only; the Unicode fold (`casefold`, so "Élan" and "ÉLAN" are one tag) is done in `library.tag_key` and checked before any insert, the column constraint is the backstop. `characters` has two columns beyond the contract, `status` and `job_id`, because the window needs `processing`, `ready` and `failed` and the row must find its job. `projects` is created here for `services/projects.py`; the library code never reads it.

Indexes: `media_folders_folder(folder_id, added_at)` serves the folder list and "recent four"; `media_favorite` is partial (`favorite = 1`) and `media_hidden` is a partial index on `id` (`hidden = 1`), both tiny because few rows are flagged; `media_cover` is partial on non-null covers so clearing a deleted cover finds its owners without a scan. Foreign keys cascade from media and folders, and the engine already turns `foreign_keys` on for its one connection. A v2 file moved to v3 kept every row of `jobs`, `media` and `upload_cache` byte for byte, and a v3 file started on an unmodified v0.2.0 engine is refused with `SchemaTooNew` and left unchanged (see the refusing-a-newer-schema entry above).

### app/core/db.py · _migration_4
- refers-to: app/core/db.py :: _migration_4, MIGRATIONS
- kind: rationale
- logged: v0.4.0 · 2026-11-01

Schema version 4 adds two nullable columns to `media`: `role TEXT` (one of object, character, creature, set, animation, or null; the vocabulary is enforced by the API, not by a CHECK, so a later role needs no table rebuild) and `meta TEXT` (a JSON object as text, null when unset, at most 64 KB; see services/media.py). A partial index `media_role` on non-null roles serves the `?role=` filter. Both columns are plain `ALTER TABLE ADD COLUMN`, so existing rows are untouched and read back as `role: null`, `meta: {}`. The runner makes the usual `db/backups/formcraft-v3-<stamp>.sqlite3` copy first. A schema-3 file built from the real migrations 1 to 3, with a row in it, opened on this build: version 4, backup written, the row readable and patchable. A v4 file started on a v0.3.0 engine is refused with `SchemaTooNew` (same rule as before).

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

### app/core/window.py · policy · wasm-unsafe-eval, blob: and data:
- refers-to: app/core/window.py :: policy
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Two directives changed for the 3D and splat viewers, `unsafe-eval` stays out:

- `script-src 'self' 'wasm-unsafe-eval'`: Spark compiles a WebAssembly module (splat decode and sort), and the Meshopt decoder inside `three` is WebAssembly too. Removing it makes the compile fail with a `script-src wasm-eval` violation and the splat load never settles (the 60 s guard in `splat-core.ts` now ends it). With the old policy the window's main thread stopped answering once a mesh job finished and its cover render started.
- `connect-src 'self' blob: data: ipc: http://ipc.localhost`: `blob:` is how `GLTFLoader` reads textures embedded in a GLB (it fetches a blob URL; without it the texture is silently dropped and the model renders untextured), `data:` is how it reads the buffers of a self-contained `.gltf` (without it the file fails: "could not be read"). Both were removed in turn against the real policy and each break was reproduced; neither is kept on a guess.

`worker-src 'self' blob:` was already present and is what Spark's workers need. No script is loaded from a CDN, no `unsafe-eval`, no `unsafe-inline` for scripts. `src-tauri/tauri.conf.json` still carries its own `csp` without `'wasm-unsafe-eval'`; per the first entry of this section that policy does not reach the main window (it loads the engine's page as a remote origin), so it was not changed. Open item: if the shell ever applies it to the served window, the same two changes are needed there.

### app/core/window.py · policy · style-src for the terminal dock
- refers-to: app/core/window.py :: policy (the style-src line)
- kind: rationale
- logged: v0.9.0 · 2026-11-25

Found in a real Chrome against the engine-served build: the dock's terminal (xterm 6, DOM renderer) writes its cell sizes, theme colours and scrollbar rules into `<style>` elements it creates and refills at run time, and the hash-only `style-src` blocked every one (one console error per write, about 20 when the dock opens; the terminal then drew in the page font with wrong cell widths). Such text cannot be hashed ahead of time and the library takes no nonce, so `style-src` is now `'self' 'unsafe-inline'`, the policy formmorpheus already serves to the same dock, and the per-page style hashes are gone (a hash beside `'unsafe-inline'` would switch it off again). `script-src` stays hash-only with no `unsafe-inline` and no `unsafe-eval`; the terminal's web socket is allowed by `connect-src 'self'` and was seen connecting.

---

## app/planner/* {#app-planner}

### app/planner/__init__.py · plan
- refers-to: app/planner/__init__.py :: plan
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Order of work: strategy (request value, then the setting, then `upgrade`), model lookup, page check, media read and required-input checks, route choice (and an explanation when none fits), prompt checks, option resolution, job split, the "nothing to go on" rule, cost, then the ProviderCall list. Problems are collected, not thrown: the result is always `{ok, model, provider, available, route, jobs, options, cost, warnings, errors}` and errors are `{field, code, message}`. The cost is filled even when there are errors so the window can keep showing a price while the person fixes the request. ProviderCalls (one per job) are built only when there are no errors; `PlanResult.calls` is kept apart from `PlanResult.public` so the HTTP route never returns bodies. A ProviderCall is a plain dict: `provider, model, route, body, media, outputs, expectedSec, label, kind, count`. The `media` map has body paths such as `image_urls[0]` or `world_prompt.image_prompt` as keys and library media ids as values; the same ids appear in the body as `{"$media": id}` objects for the provider client to swap for uploaded urls or content references.

### app/planner/routes.py · choose
- refers-to: app/planner/routes.py :: choose, explain, capacity
- kind: rationale
- logged: v0.2.0 · 2026-11-01

First pass: the first route whose `when` all hold and whose media map can carry every input that is present, within that route's capacity (a single field holds one file, a list field holds as many as the input's `max`, `fields` holds as many as it lists). Second pass, lenient strategies only: the first route whose `when` holds and has at least one positive condition, dropping inputs it cannot carry with a warning. `false` conditions always forbid. In `strict` the second pass does not run and `explain` produces the error naming the input and the reason (for example a mask given to a model with no mask route). A catch-all route (`when: {}`) is only reachable in the first pass, which is the intended way for text-only routes to be the last resort.

### app/planner/options.py · upgrade, downgrade, strict
- refers-to: app/planner/options.py :: nearest, _enum, _number, resolve
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Spec MDL-004 and R-MDL-007/008. Enumerations: a value the model lacks becomes the next higher supported value under `upgrade` (else the highest), the next lower under `downgrade` (else the lowest), and an error in `strict` that lists up to eight accepted values. Ranking: numbers by value, `1K`/`2K` style by thousands, `720p` by the number, quality by the order low, medium, high, xhigh, max. Aspect ratio always snaps to the nearest by log ratio in both lenient strategies. `auto` for aspect or quality means unset and takes the default, never an error. Continuous windows (min, max, step) clamp in both lenient modes, stepping up or down by strategy. A count of zero is refused in every strategy ("Choose at least one result."). Unknown option keys warn (error in strict) unless the value equals the neutral value (false, `auto`, a count of one). Options a route does not use warn, or error in strict, when set to something other than the default.

### app/planner/options.py · split
- refers-to: app/planner/options.py :: split
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A count becomes separate jobs when the model has no batch field (`count.field` null) or the route does not use it; otherwise it is one job asking for N. A seed the person gave is incremented per job so the separate jobs do not return the same result; it wraps at the option's `max` when there is one. The estimate multiplies by the same split, so a count of three on a one-at-a-time model is three requests at the unit price.

### app/planner/body.py · build
- refers-to: app/planner/body.py :: put, build
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Dotted paths build nested objects (`geometry.face_limit`). A route with a nested `body` object places the prompt field, media fields and the route's `fixed` inside it (the World Labs `world_prompt`), while the model's own `fixed` and options stay root-relative. Two inputs mapped to the same list field are concatenated in the order of that route's media map (Tripo multi-view puts the source image first, then the views). `fields` spreads the items of one input over several single-value fields in order. Wire tables map by the value's string form (`true`, `false`, `10`) and may return any JSON type, including arrays; they are deep-copied so one job's body never shares structure with another. `routes[].prompt: false` leaves the prompt out of the body. Seeds follow `split`.

### app/planner/size.py · apply
- refers-to: app/planner/size.py
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The GPT Image models take `image_size` as `{width, height}` or `"auto"` and no resolution tier. The catalogue marks the resolution option `field: null` and carries the size rule in a note. The planner derives the pair from aspect ratio and resolution tier: width and height multiples of 16, longest edge at most 3840, total pixels between 655,360 and 8,294,400, ratio at most 3:1. `auto` aspect sends `"auto"` and ignores the tier with a warning. The schema extensions this needs (`field: null` on `resolution`, the optional `sizeRule` object) are accepted by the catalogue validator; the constants live in `size.py` as defaults.

### app/planner/inputs.py · read
- refers-to: app/planner/inputs.py :: read, check_required, _model_ok
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Media ids are looked up in the library through `services.media.get`. Checks: the id exists, the file kind matches the input (image, video, audio, model), the MIME type is in the input's `types` when it has any, size against `maxMB`, each clip against `maxSec`, the sum against `totalSec`, count against `min` and `max`. Model files are judged by file extension (`.glb`, `.fbx`, `.obj`, `.stl`, ...) because the library stores FBX and some others as `application/octet-stream`, which the catalogue's `application/vnd.autodesk.fbx` would never match. `requiredWithout` implies a minimum of one even when `min` is zero; the pseudo-input `prompt` is satisfied by a non-blank prompt. A failed file is reported by name and does not hide the other problems.

### app/planner/inputs.py · mesh source, stored extension, FBX original
- refers-to: app/planner/inputs.py :: _model_ext, _type_ok, _original, _mesh_source, _row_ok, read
- kind: rationale
- logged: v0.4.0 · 2026-11-01

Supersedes "judged by file extension" in the entry above in one respect: the extension is now the library's stored one (`media.live_row(id)["ext"]`, which comes from sniffing the bytes), and the display name is the fallback only when the stored extension is missing or `bin`. A model renamed in the library, or imported as `rover` with no suffix, therefore keeps its true type. A row passes `types` when its MIME type matches or, for a model, when its extension is in the set the types stand for; a type the planner cannot map to an extension (`MODEL_EXT` has no entry) is not judged by extension at all. `_mesh_source` runs before `_row_ok` for any model-media input whose declared `types` the chosen row fails: it follows `meta.sourceId` (the converted-from pointer that the window's FBX conversion writes when it keeps the original as a hidden item) to a live library model row and, if that original passes, the original replaces the row for the rest of planning, so the upload, the size check and the `media` map all see the FBX. This is how a GLB converted from an FBX counts as an FBX for the part-split model (`hunyuan-3d-3-1-part`, FBX only). A row that already passes is never swapped, a pointer to itself or to a non-model is ignored, and a hidden original is fine (`media.get` returns hidden rows). Nothing in the engine stops the original from being deleted while the converted copy remains; the planner then reports the lost original as below. When there is no usable original the error is the usual type sentence, with " The file it was converted from is no longer in the library." added only when `meta.sourceId` was set. Checked against the provider mock for all four mesh-tools models in `catalogue/data/mesh.json`: `hunyuan-3d-3-1-part` takes an FBX directly, a GLB that has its FBX original (the original is the file sent) and refuses a GLB without one, an image and a splat; `smart-topology` takes GLB and OBJ and refuses FBX; `tripo-segment` and `tripo-remesh` take GLB, FBX, OBJ and STL.

### app/planner/pricing.py · quote
- refers-to: app/planner/pricing.py :: quote, matches, describe, cost
- kind: rationale
- logged: v0.2.0 · 2026-11-01

All arithmetic is `Decimal`; the result is rounded up to the cent (ROUND_CEILING) and `exact` is always false. Rule order: first matching `by` rule sets the unit price, else `usd`; `multiply` keys (`count`, `durationSec`, any numeric option); `megapixel` unit looks the output size up in the table by resolution first, then any other option; `1k-characters` uses the prompt length; `add` rules add per unit or per request; `minimum` raises the amount and the basis says "(minimum charge)". A `when` compares a bool option as true or false, a non-bool option with `true` as "has a non-empty value" (false: none), a list as one of, and `inputs` maps an input name to `true` or `{min: n}` (an empty `when` always matches). A per-second or per-minute unit without `durationSec` in `multiply` quotes one unit and the basis ends "(the length is not known yet)". A model with no price, or one whose price depends on something not set, returns `usd: null` with a plain `basis` rather than a made-up number. `perJob` is the rounded price of one request; `usd` is the rounded total.

### app/planner · handed over and since done
- refers-to: app/main.py, app/services/settings.py, app/services/generation.py, app/catalogue/data
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Items the planner work handed to the orchestrator, all closed in this build: `models.router` and `plan.router` are registered in `app/main.py`; `catalogue.load()` runs in the lifespan and `--selfcheck` reports its counts; the settings service carries the `strategy` key that the plan route reads; a ProviderCall body holds `{"$media": id}` objects and a `media` map of body path to id, which `services/generation.py` replaces with the uploaded url for fal and with the provider's content reference for World Labs (the provider's `submit` wraps it); the two data fixes are in the catalogue files (see the catalogue data entry).

---

## app/providers/base.py {#app-providers-base}

### app/providers/base.py · ProviderError
- refers-to: app/providers/base.py :: ProviderError, Submission, Status, Provider
- kind: explainer
- logged: v0.2.0 · 2026-11-01

The interface is the one in the brief. `ProviderError.message` is always a finished sentence for the user and is built from fixed text plus a short, whitespace-collapsed, control-character-free excerpt of the provider's own words (300 characters at most, any occurrence of the key replaced). `detail` is JSON-safe and small: for a 422 it is `{"items": [{"loc", "type", "msg", "ctx"?, "categories"?}...]}` (the provider's `input` echo, which can hold the user's prompt or a file address, is dropped on purpose), otherwise `{"detail": "...", "type"?, "error_type"?, "request_id"?}`; transport errors carry `{"sent": bool}`. A detail over 8 KiB is dropped, not truncated.

`Provider.key()` reads the key through `asyncio.to_thread(secrets.get)`, because on macOS a keychain read can block on a prompt and must not stall the engine's loop. It is read at the moment of the call and never stored on the object.

---

## app/providers/http.py {#app-providers-http}

### app/providers/http.py · client, send, close
- refers-to: app/providers/http.py :: client, send, close, tls, TIMEOUT
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One `httpx.AsyncClient` per running loop, built on first use. It carries no authorisation of any kind: the key is put on each API request by the provider module, so a request to a file host or a signed upload address cannot carry one by accident. Redirects are never followed by `send` (a 3xx from an API host is an error, not a place to send the key). Proxies come from the environment (`trust_env`), HTTP/2 is not enabled (it would add `h2`, `hpack` and `hyperframe` for no measured gain here). TLS uses the same rule as `ffmpeg_fetch._tls`: the file in `SSL_CERT_FILE` when set (a corporate or sandbox proxy needs this), else certifi, else the system store; verification is always on. The default timeout is connect 10 s, read 60 s, write 60 s, pool 10 s, and every call can pass its own (key checks use 20 s, cancel 10 s). Replies are read as a stream and cut off at 32 MB. The User-Agent is the honest `formcraft/<version>`.

`httpx` and `httpcore` log every request URL at INFO. A signed upload address carries a credential in its query string, so both loggers are set to WARNING at import (the engine's log file receives only `formcraft` and `uvicorn`, but a future root handler must not start writing signed addresses).

### app/providers/http.py · transport, retry_unsent
- refers-to: app/providers/http.py :: transport, retry_unsent; app/providers/base.py :: ProviderError.reached
- kind: rationale
- logged: v0.2.0 · 2026-11-01

fal has no idempotency key on submit and World Labs documents none for generate, so the client has to know whether a failed call could have reached the provider. `transport` maps httpx errors to a category and records the answer in `ProviderError.detail` as `{"sent": false}` (connect refused, DNS or TLS failure, proxy failure, pool timeout: nothing left this machine) or `{"sent": true}` (a read or write timeout, a dropped connection: unknown). `ProviderError.reached()` reads it. `retry_unsent` retries only `network` errors with `sent == false`, three tries in all with 1 s and 2 s pauses; that is the only automatic retry inside a client. Every other retry (5xx, 429, status, result, upload, download) belongs to the runner (generation.py), which already bounds them; stacking a second layer here would multiply the waits.

### app/providers/http.py · under, public_target, download
- refers-to: app/providers/http.py :: under, public_target, download, _stream_to, _write_data_uri
- kind: warning-context
- logged: v0.2.0 · 2026-11-01

`under(url, base)` is the host rule for addresses fal returned: same scheme, host and port as the configured queue base, no credentials in the URL, no fragment, no whitespace or backslash, and the text must start with `base + "/"`. It rejects `queue.fal.run@evil.com`, `queue.fal.run.evil.com`, a different port and `http`. It runs on every use of a stored address, not only at submit, because the addresses live in the job payload and a damaged or edited database must not turn into a request that carries the key.

`download` never sends a key, to any host: output files are public by design (the engine sets no file ACL), so there is nothing to authenticate and a CDN must never see the key. Each hop is checked before it is requested (redirects are followed by hand, at most 5): `https` only, a host name or a public address (literal loopback, private, link-local, reserved and multicast addresses, `localhost` and `.local`, `.internal`, `.lan` names are refused), no credentials in the URL. In dev only (`FORMCRAFT_DEV=1`), the origins of the `FORMCRAFT_*_URL` overrides are also allowed, so a scratch mock can serve its own files over `http`. A host name that resolves to a private address is not caught (it would need a resolve-then-connect step; the engine only saves the bytes into the library and returns nothing to a caller, so the exposure is a blind fetch). `data:` URIs are decoded (fal returns them when `sync_mode` is on; the catalogue turns it off). The body is written in 1 MiB pieces off the loop; the cancel `threading.Event` is checked between chunks and ends the call with `asyncio.CancelledError` (the same thing generation.py does for its own cancel); the partial file is removed on every failure; an empty body or a body shorter than `Content-Length` (when the response is not content-encoded) is an error. Size cap 4 GiB, the library's own limit.

---

## app/providers/fal.py {#app-providers-fal}

### app/providers/fal.py · submit
- refers-to: app/providers/fal.py :: FalProvider.submit, _route, _prune
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`POST <queue>/<route>` with the route verbatim from the catalogue after a strict check (`owner/app[/path...]`, letters, digits, dot, dash, underscore, slashes; no `..`, query, scheme or leading slash), so a catalogue slip cannot send the key anywhere else. Headers: `Authorization: Key <key>`, one `Content-Type: application/json`, `Accept`, `x-app-fal-disable-fallback: true` (a model the user picked is never swapped for an "equivalent" one that prices and looks differently; there is no setting for the opposite yet). `None` values are dropped from the body at every depth (R-FAL-005: optional fields the user did not set are omitted, not sent as null); the JSON is compact, UTF-8, `allow_nan=False`; over 64 MiB it is refused before any call. No webhook (`fal_webhook`) and no `X-Fal-Store-IO: 0`: a desktop app has no public address, and the 1 h / 6 min result window would become the only window.

Success is any 2xx with a `request_id` that is path-safe. The saved handles are `{"endpoint", "status_url", "response_url", "cancel_url"}`. An address fal returned outside the queue host is not trusted: the handle is rebuilt from the documented form `<queue>/<owner>/<app>/requests/<id>[/status|/cancel]` (first two segments of the endpoint only; a longer path returns 405) and a warning is logged without the address. A 2xx that cannot be read (not JSON, no id) is the one answer that leaves the outcome unknown: the error says so and the request is not sent again.

An ambiguous failure (a read timeout or dropped connection after the request left) becomes the sentence "formcraft lost the connection while sending this to fal, so it cannot tell whether fal received it. It was not sent again, to avoid being charged twice. Check your fal dashboard, then try again." with `sent: true`; generation.py shows that text as is. A refused connection is retried three times by `retry_unsent` and then says plainly that fal could not be reached.

The backup host `queue.falrun.com` that fal documents for connection trouble is deliberately not used: R-FAL-006 says the host must be exactly `queue.fal.run`, and the brief says to refuse any other host. If the owner wants the backup, it is one more entry in `queue_base` and in `under`, plus a one-time retry on a refused connection at submit.

### app/providers/fal.py · status, result, cancel
- refers-to: app/providers/fal.py :: FalProvider.status, _completed_badly, _from_status, result, cancel, address
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Status accepts 200 and 202. `IN_QUEUE` gives `queued` with the position (an integer, or a numeric string, or None), `IN_PROGRESS` gives `running`, `COMPLETED` without `error` or `error_type` gives `done`. State may go back from running to queued (fal retries a failed runner up to 10 times); each poll reports what fal says now. Any other status text stays pending (`running`) and is logged once per poll. `progress` is always None: fal's queue reports none, and logs are empty for non-owners.

`COMPLETED` with an error is not enough for a message, because the useful part (content policy, the failing field) only arrives on the result call. So `status` makes that one extra call; 200 there means the request finished anyway (`done`), anything else is classified from the result response and returned as `Status("failed", error=...)`; if that call itself fails, the error is built from the status body (`error_type` mapped: cancelled, startup or request timeout, runner failures, content policy, else the text). The runner does not need to call `result` for a failure.

`result` returns the model's JSON untouched. Its 400 "Request is still in progress" (a race between status and result) is an `unavailable` error with `retry_after` 2 s, which the runner's retry treats as transient, not a failure (R-FAL-008). 404 means the result expired or is another account's. 499 is "cancelled". 504 is `timeout`.

`cancel` is `PUT cancel_url`. 200 (removed from the queue) returns True; 404 (fal no longer has it) returns True; 202 (`CANCELLATION_REQUESTED`: a signal went out and the request can still finish) and 400 (`ALREADY_COMPLETED`) return False, which makes the runner's salvage path keep following the request and save the files if it completes; anything else raises.

Every use of a stored address (`address`) re-checks it with `under`; a stored address that fails the check is an error naming "does not belong to fal" and no request is made. Missing addresses are rebuilt from `handles.endpoint` and the request id; if even that is impossible the error says the request has no saved address (R-FAL-016).

### app/providers/fal.py · fail (error classes)
- refers-to: app/providers/fal.py :: FalProvider.fail, _policy, _invalid, FRIENDLY, AUTH_WORDS, BILLING_WORDS
- kind: rationale
- logged: v0.2.0 · 2026-11-01

HTTP status first, then the body; the body is read defensively because fal says some endpoints still follow older shapes (`detail` string, `detail` list, `error` object, `error` string with `message`, `status` only). Mapping: any `content_policy` type anywhere gives `content_policy` (with the categories named, except `model_moderated`); 401 `auth`; 402 `billing`; 403 `auth` when the type is `rejected_key` or the text says the key is bad, `billing` when the text mentions billing, balance, credit, locked, spending limit, exhausted, payment or quota (R-FAL-013), otherwise `provider` with fal's own words and a hint to check the key's access level and the balance; 404 `not_found` (on submit it names the model, elsewhere it says results are only kept for a limited time); 400 `invalid_input` (or billing or auth by the same word lists); 413 `invalid_input`; 422 `invalid_input` with a friendly sentence for the documented types that carry limits (image too small or large, durations, formats, file download failure) and the field and fal's message otherwise; 429 `rate_limited` with `Retry-After`; 499 `provider`; 504 `timeout`; other 5xx `unavailable` (the runner may re-send a submit after these, fal does not bill them); other 3xx or 4xx `provider`. The user-facing text for `auth` and `billing` is the brief's text (generation.py replaces it with the same words).

fal's exact 403 wording for an exhausted balance is not published (R1 open question 1), so the word list is a guess made from the documented causes and has not met a real response. The 403 hint covers the cases the list misses.

### app/providers/fal.py · upload
- refers-to: app/providers/fal.py :: FalProvider.upload, _file_name
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Two calls, as R1 section 5.1: `POST <rest>/storage/upload/initiate?storage_type=fal-cdn-v3` with `{"file_name", "content_type"}` and `X-Fal-Object-Lifecycle-Preference: {"expiration_duration_seconds": 86400}` (a reference photo should not stay on a public address forever; fal's two docs disagree on the header name, a missing expiry is harmless), then `PUT upload_url` with the raw bytes, the file's type and an explicit `Content-Length` (so the body is not chunked), no `Authorization` (the address is presigned). The body streams from disk in 1 MiB reads. Any 2xx is success. The signed address passes `public_target` before it is used. The result is `file_url`, which is what a model input takes. The file name is sanitised (no path, no odd characters, an extension from the type when missing); the name and the content never go in a log line. Files over 90 MB are refused up front (R1: the multipart protocol is not documented, so single PUT only). No ACL is set on uploads. Retries belong to the runner (4 tries).

### app/providers/fal.py · check_key
- refers-to: app/providers/fal.py :: FalProvider.check_key
- kind: explainer
- logged: v0.2.0 · 2026-11-01

`GET <api>/models/pricing?endpoint_id=fal-ai/flux/dev` with the key: free, needs any valid key. 200 is "accepted" (and the message reminds the user that a key made without the API access level can still be refused when a run starts, which this call cannot see); 401 is "did not accept the key"; 429, 5xx and network errors come back as their own plain message with `ok: false`.

---

## app/providers/worldlabs.py {#app-providers-worldlabs}

### app/providers/worldlabs.py · upload
- refers-to: app/providers/worldlabs.py :: WorldLabsProvider.upload, ASSET_PREFIX
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`POST /marble/v1/media-assets:prepare_upload` with `file_name` (at most 64 characters, extension included), `kind` and `extension`, then the byte upload to the signed address with the method it names (only PUT is accepted), every `required_headers` entry it returned (names and values sanitised; `Authorization`, `WLT-Api-Key`, `Host`, `Content-Length`, cookies and the like are never taken from the server), `Content-Type` when not supplied, and an explicit `Content-Length`. No key goes to the signed address. Only PNG, JPEG and WebP images (20 MB) and MP4, MOV and WebM video (100 MB) are sent, checked before any call. The media asset id is read from `media_asset.media_asset_id`, falling back to `id` (R2 doc conflict). The string `upload` returns, and generation.py caches per media id, is `worldlabs://media-asset/<id>`: the brief says upload returns "a URL the provider can fetch" and the planner puts that string where the media goes, so the handle has to be a string. `submit` turns it into `{"source": "media_asset", "media_asset_id": id}`; an `https://` string becomes `{"source": "uri", "uri": ...}`; a dict that already has a `source` passes through. The handle expires only if World Labs expires the asset (not stated anywhere); generation.py's 12 h cache is shorter than any plausible lifetime.

### app/providers/worldlabs.py · payload and submit
- refers-to: app/providers/worldlabs.py :: WorldLabsProvider.payload, submit, ROUTE, _multi, _reference
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Only `marble/v1/worlds:generate` is accepted as a route. The body from the planner is `{"model", "seed"?, "world_prompt": {"type", "text_prompt"?, <media field>, ...}}` (R2 section 9 placement). The adapter: refuses a missing model or prompt type and an empty text prompt on a text world; converts `image_prompt`, `video_prompt` and each entry of `multi_image_prompt` into content references (a list entry becomes `{"content": ref}` plus `azimuth` when the planner gave one; with no per-image direction in the catalogue it is simply left out, as R2 open question 2 allows); drops any `permission` key (worlds stay private, the engine never sets it public); sets `display_name` from the prompt when absent, cut to 64; sets `tags` to the planner's (at most 7) plus `formcraft` plus a one-off tag `fc<12 hex>`. The one-off tag is what makes an uncertain start recoverable (below).

If generate answers 400 and the request used a media asset and the text mentions an asset, media, ready or upload, the call waits 3 s and is sent once more (R2: the schema wants the asset READY, the docs show no way to ask). Everything else is classified once: 401 `auth`, 402 `billing`, 400 `content_policy` (word list) or `invalid_input`, 422 `invalid_input` naming the field from `detail[].loc`, 429 `rate_limited` with `Retry-After`, 5xx `unavailable`. World Labs' own gateway answers 401 with `{"message", "request_id"}` rather than `detail`; both are read, and `request_id` is kept in `detail` for support.

### app/providers/worldlabs.py · adopt (an uncertain start)
- refers-to: app/providers/worldlabs.py :: WorldLabsProvider.adopt
- kind: rationale
- logged: v0.2.0 · 2026-11-01

R2 checklist item 7: after a timeout or a 5xx on generate there is no idempotency key, so a blind retry could start and bill a second world. So before raising, `submit` calls `POST /worlds:list` with `tags: [<the one-off tag>]`, `created_after` ten seconds before the start and `page_size` 5. A world found is adopted: the Submission is `request_id = world_id`, `handles = {"world_id", "nonce", "adopted": true}`, and `status` and `result` then follow `GET /worlds/{id}` (done when it has any splat, mesh or panorama address, running before that). The same recovery runs when a 2xx has no readable operation id. If nothing is found the original error is raised (for a 5xx that is `unavailable`, which the runner may retry; for a lost connection it is the "cannot tell whether World Labs received it" message and the runner does not retry). Not exercised against the real service: whether a still-running world shows `assets` as null in the list and in `GET /worlds` is not documented, so an adopted world that never gains assets would be polled until the job's own 60-minute budget ends.

### app/providers/worldlabs.py · starts
- refers-to: app/providers/worldlabs.py :: Starts, starts
- kind: rationale
- logged: v0.2.0 · 2026-11-01

R2: about 3 starts a minute and 60 an hour per account (higher tiers exist on request). The client keeps those numbers itself, in memory, across every job: a start that would exceed a limit waits when the pause is 45 s or less (inside the runner's 90 s submit budget) and otherwise raises `rate_limited` with `retry_after` set to the real wait and a sentence that says how long. The check and the record happen with no `await` between them, so concurrent jobs cannot both take the last slot. An engine restart forgets the window; the server's own 429 then still applies. Slots are spent when a start is attempted, not when it succeeds.

### app/providers/worldlabs.py · status, result, cancel
- refers-to: app/providers/worldlabs.py :: WorldLabsProvider.status, result, cancel, remember, operation_error
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Success is `done: true` with no `error`, failure is `done: true` with `error` (R2: nothing else is trusted; `progress.status` is display text). A poll that is not done is `running`, with `progress` None: World Labs publishes no percentage, only a description string, which the window does not need. `metadata.world_id` is written into `Submission.handles` in place the first time it appears (the runner keeps the same dict in the job payload and saves it with the next `save()`), so a world can still be fetched if the operation record is gone after its one-hour `expires_at` (a 404 on the operation then falls back to `GET /worlds/{id}`). `operation_error` classifies the failure text with the same word lists (content policy, credits) and otherwise says "World Labs could not build this world" plus its message; the numeric `error.code` is kept in `detail`.

`result` returns the World object: the operation's `response` snapshot, unwrapped (`{"world": {...}}` and `id` instead of `world_id` are both accepted, R2 doc conflicts), completed from `GET /worlds/{id}` when the snapshot has no assets. A key `_operation` is added with `operation_id` and the settled `cost` (`total_credits`), because the window is meant to replace the estimate with the real cost; the runner's `extract` reads only the catalogue paths, so the extra key is harmless. A result with no files at all is an error, not an empty success.

World Labs documents no cancel call, so `cancel` returns False without any network call. The runner then keeps following the operation in the background and saves the world if it finishes (the user has already been charged for it), and says so in a warning.

### app/providers/worldlabs.py · base URL override
- refers-to: app/providers/worldlabs.py :: WorldLabsProvider.origin, url
- kind: explainer
- logged: v0.2.0 · 2026-11-01

`FORMCRAFT_WORLDLABS_URL` replaces `https://api.worldlabs.ai` only (scheme, host, port); the `/marble/v1` prefix is always added, and a value that already ends in it is trimmed. For fal, `FORMCRAFT_FAL_QUEUE_URL` replaces `https://queue.fal.run`, `FORMCRAFT_FAL_REST_URL` replaces `https://rest.fal.ai` and `FORMCRAFT_FAL_API_URL` replaces `https://api.fal.ai/v1` (the `/v1` is part of it). All four are honoured only when `FORMCRAFT_DEV=1` and only when they are `http` or `https` URLs with a host, no credentials, no query. In dev the saved-address check accepts the override queue origin instead of the official one.

---

## app/providers/* {#app-providers-notes}

### providers · observed responses
- refers-to: app/providers/fal.py :: FalProvider.fail; app/providers/worldlabs.py :: WorldLabsProvider.fail
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Seen on the real hosts on 2026-11-01, with no key and with a placeholder string (not a real key). Read-only calls, an id that does not exist, nothing generated, no real key anywhere. Through this container's TLS-re-signing proxy, verified against `SSL_CERT_FILE`:
- `api.fal.ai/v1/models/pricing`: no key 401 `{"error":{"type":"authorization_error","message":"API key authentication required"}}`; placeholder key 401 `{"error":{"type":"authorization_error","message":"Invalid API key"}}`.
- `rest.fal.ai/storage/upload/initiate`: no key 401 `{"detail":"Authorization header is required"}`.
- `queue.fal.run/<owner>/<app>/requests/<id>/status`: **no key gives 404 `{"status":"NOT_FOUND"}`, not 401** (an anonymous caller is allowed to ask about public apps and simply has no such request); a placeholder key gives 401 `{"detail":"invalid key credentials"}`. The client always sends a key, so a bad key reads 401 and an unknown or expired request reads 404, as designed. `/requests/<id>` (result) with no key: 404 `{"detail":"Request not found"}`.
- `api.worldlabs.ai/marble/v1/credits`, `/operations/<id>`, `/worlds:generate`: no key 401 `{"message":"No API key found in request","request_id":...}`; placeholder key 401 `{"message":"Unauthorized","request_id":...}` (a Kong gateway, header `www-authenticate: Key`). The body has `message`, not `detail`; the parser reads both.

The client classified every one of these as expected (`auth` for 401, `not_found` for the queue 404), through the public methods with the placeholder in the key store and through `POST /api/keys/<provider>/check` on a running engine.

### providers · todo
- refers-to: app/providers/*
- kind: todo
- logged: v0.2.0 · 2026-11-01

- Nothing here has met a real key: submit, status, result, cancel, upload, generate, operations and downloads were driven only against a scratch mock that speaks R1 and R2 (written by the same agent, so it proves the client follows the contract as read, not that the contract is right). The first real run will show the open questions R1 and R2 list (the 403 wording for no balance, whether the lifecycle header is honoured, `world_id` against `id`, the list-by-tag recovery, the video container set).
- fal multipart upload above 90 MB (protocol not documented); the CDN token fallback for private files (output files are public because the engine sets no ACL); the pricing refresh job and the balance chip (the planner's price tables do not call fal); the status stream (SSE) and `fal_max_queue_length`; the `X-Fal-Request-Start-Timeout` setting.
- World Labs: PLY and HQ mesh export, world delete, depth-to-RGB; azimuth per multi-image (no carrier in the catalogue schema).
- R-FAL-004, R-FAL-010 and R-FAL-011 (webhooks and their authenticity check) are not applicable: a desktop app has no public inbound address and the queue is polled.
- R-CON-025 asks for "a typed error and a login-required event" when credentials are missing. The typed error exists (`ProviderError` `auth`, plus the `provider_not_configured` 409 of `POST /api/generate`); no event is published from here because the brief defines none.
- A host name that resolves to a private address is not refused by `download` (see http.py, under, public_target, download).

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

### app/routers/media.py · PATCH, tags, cover, thumb
- refers-to: app/routers/media.py :: patch_media, put_tags, put_cover, delete_cover, read_thumb, THUMB_CACHE, MediaPatch, TagsBody
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`PATCH /media/{id}` with no fields, or with an explicit null, is 400 so a client bug does not look like success. `PUT /media/{id}/cover` takes JSON `{"mediaId"}` or multipart with one `file`; `DELETE` on the same path clears it. `read_thumb` reads the policy that `media.thumbnail` returns and maps it through `THUMB_CACHE` (see the covers entry under services/media.py).

### app/routers/media.py · role and meta on PATCH, ?role=
- refers-to: app/routers/media.py :: MediaPatch, patch_media, list_media
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`MediaPatch` gains `role: str|None` and `meta: dict|None`. The "no field, or an explicit null, is 400" rule from the entry above still holds for `name`, `favorite`, `hidden` and `meta`; `role` is the one field where an explicit `null` is meaningful (it clears the role), so the check removes `role` from the set it tests for nulls and `model_fields_set` decides whether it was sent at all. A `meta` that is not an object fails Pydantic's `dict` check, which the engine's error handler turns into a 400 `invalid_request`; an object that is too large or not plain JSON is the service's 413 `meta_too_large` or 400 `invalid_meta` (see services/media.py · role and meta). `GET /api/media?role=` filters on one role and answers 400 `invalid_role` for a value outside object, character, creature, set, animation; an empty `role=` means no filter, like the other filters. Verified with curl against a real engine: role set, cleared with null, filtered, invalid role 400, `meta` a list 400, `meta: null` 400, a 70 KB meta 413, a 60 KB meta stored, `{}` replacing the whole object and reading back as `{}`.

### app/routers/system.py · capabilities, videoEncode
- refers-to: app/routers/system.py :: capabilities; app/services/encoders.py :: capability
- kind: explainer
- logged: v0.4.0 · 2026-11-01

`GET /api/capabilities` gains `"videoEncode": {"engine": bool, "encoder": str|null}`. `engine` is true when an ffmpeg with a usable H.264 encoder was found (see encoders.py); `encoder` is that encoder's name (`libopenh264`, `h264_videotoolbox`, `h264_mf`, `h264_nvenc`, `h264_qsv`, `h264_vaapi` or `libx264`) so the window can tell the person what a recording will use. Both are cached per ffmpeg file, so the route does no work after the first answer, and the engine starts that first answer in the background at launch. Nothing else in the response changed.

---

## app/routers/keys.py {#app-routers-keys}

### app/routers/keys.py · check_key
- refers-to: app/routers/keys.py :: check_key
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`POST /api/keys/{provider}/check` answers 200 `{"ok": bool, "message": str}` for every outcome the user can cause (no key saved, rejected key, no balance, offline), and the usual 404 `unknown_provider` for a name the engine does not have. No key saved is `ok: false` and "No fal key is saved yet. Add it in Preferences, Connections." without any network call. The call is bounded at 30 s. It is a read: fal's pricing list, World Labs' credits; neither generates or charges. The World Labs success message includes the credit balance and its dollar value at 1,250 credits to the dollar. A 404 from World Labs' credits is read as "key known, account not set up for the API" (R2).

---

## app/routers/models.py, plan.py {#app-routers-models-plan}

### app/routers/plan.py · plan
- refers-to: app/routers/plan.py :: plan
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The body is taken as a plain dict, so a request with a wrong-typed field becomes an `errors` entry (code `invalid_request`) and not a 422. The strategy is the request's own `strategy`, else the `strategy` setting (services/settings.py), else `upgrade`; an unknown value is reported as `invalid_strategy`. The route reads the setting with `.get`, so it also works against a settings store that lacks the key.

### app/routers/models.py · models
- refers-to: app/routers/models.py :: models
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`?page=` filters to the models offered on one page. An unknown page key is a 400 `unknown_page` (the one case where a 4xx is right: the window has a bug, the person did nothing). A page with no models yet returns an empty list and no default.

---

## app/routers/generate.py {#app-routers-generate}

### app/routers/generate.py · POST /generate
- refers-to: app/routers/generate.py :: generate
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Order: drop empty media values, replay by `clientRequestId`, plan with `body.strategy` or the stored setting, 400 `plan_invalid` when the planner's public result is not ok (the first error's message is the response message, so the window shows the planner's plain sentence), 409 `provider_not_configured` ("Add your {provider} key in Preferences, Connections to use this model.") when `providers.configured(id)` is false, then create the jobs. The replay check comes before planning so a retried POST after a lost response never re-plans against a catalogue that changed. The request model is replaced with the planner's resolved model id before jobs are created: under the `upgrade` and `downgrade` strategies the model that runs can differ from the one asked for, and the Jobs list and the feed must show the one that ran. Response: `{"jobs": [...], "cost": ..., "warnings": [...]}`; the window shows the job in the feed from this response, not from a later poll.

---

## app/routers/folders.py, tags.py, characters.py, prompts.py {#app-routers-library}

### app/routers/folders.py, tags.py, characters.py, prompts.py · routes
- refers-to: app/routers/folders.py :: router; app/routers/tags.py :: router; app/routers/characters.py :: router; app/routers/prompts.py :: router
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Plain `def` handlers except `POST /characters` (see services/characters.py · create and the job), in the same style as `routers/media.py`. Models use `StrictBool` where a boolean is meant so `"yes"` is a 400, not a truthy string. `PATCH /folders/{id}` distinguishes an absent field from an explicit `null` through `model_fields_set`: `parentId: null` lifts the folder to the top level, `coverId: null` clears the cover, `color: null` clears the colour; `name: null` is 400. `GET /characters` answers `{"characters": [...]}` and `Character` carries `jobId` beside the contract fields. Extra routes beyond the contract: `GET /folders/{id}`, `GET /characters/{id}`, `POST /tags/apply`, `PATCH` and `DELETE /tags/{name}`, `DELETE /media/{id}/cover`. Registration is in app/main.py (see its entry).

---

## app/routers/projects.py {#app-routers-projects}

### app/routers/projects.py · routes
- refers-to: app/routers/projects.py :: router
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Plain `def` handlers for the CRUD routes (FastAPI runs them in its thread pool, so a long export does not block the loop); the import route is `async` only to read the body and then calls the service through `run_in_threadpool`, as `/api/media/import` does. `POST /projects/import` takes JSON `{"path"}` or multipart with one `file`; two files are refused with 400 `too_many_files`. `PATCH` uses `model_fields_set` to tell an absent `coverId` from `null` (clear the cover); `opened` accepts only `true`. The export body is optional. Registration is in app/main.py (see its entry).

### app/routers/projects.py · PUT /projects/{id}/cover
- refers-to: app/routers/projects.py :: put_project_cover, COVER_FORM_SLACK; app/services/projects.py :: set_cover_upload, MAX_COVER_BYTES
- kind: rationale
- logged: v0.4.0 · 2026-11-01

Multipart only, one `file` part holding a PNG or WebP of at most 8 MB; the answer is the full `Project` (the same shape as `GET /projects/{id}`). The route is `async` only to read the form and calls the service through `run_in_threadpool`. Order of refusals: unknown project 404 (checked first so a wrong id does not cost an upload), a content type that is not multipart 415 `unsupported_media_type`, a declared Content-Length over 8 MB plus 1 MiB of form framing 413 `file_too_large` (so an obviously oversized body is refused before it is spooled), no `file` part 400 `no_files`, then the service's own checks (magic bytes, PNG or WebP only, pixel cap, decode). A request with no Content-Length reaches the service, whose read stops at 8 MB plus one byte. `form.close()` runs in a `finally` so the spooled upload is removed on every path. Verified: PNG and WebP accepted, JPEG 415, junk bytes 400, 9 MB 413, a 36-megapixel-plus bomb 400, a JSON body 415, unknown project 404, no file field 400.

---

## app/routers/scene.py {#app-routers-scene}

### app/routers/scene.py · encode routes
- refers-to: app/routers/scene.py :: EncodeStart, start_encode, put_frames, finish_encode, cancel_encode
- kind: rationale
- logged: v0.4.0 · 2026-11-01

The scene studio records in the window first (WebCodecs and a muxer); these four routes are the fallback for a webview that cannot encode, so the engine's ffmpeg encodes frames the window renders. Shapes: `POST /api/scene/encode {width, height, fps, frames, name?}` answers `{"id": "enc_..."}`; `PUT /api/scene/encode/{id}/frames` takes a binary body of whole raw RGBA frames and answers `{"received": <cumulative frames>}`; `POST .../finish` answers the `Media` of the imported MP4; `DELETE /api/scene/encode/{id}` answers `{"cancelled": true}`. `EncodeStart` uses `StrictInt`, so the string `"1280"` is a 400 `invalid_request`; the number ranges are checked in the service (see services/encode_sessions.py).

`put_frames` is the one `async` handler because it hands `request.stream()` to the service and never calls `request.body()`, so a 300 MB upload is never held whole: the service takes the body in chunks and writes about 1 MiB at a time to ffmpeg's stdin in a worker thread (engine memory stayed at 69 to 76 MB while 332 MB went through). It reads the `Content-Length` header itself because the service must know the byte count before it pipes anything. A client that drops the connection mid-body raises `ClientDisconnect`; the service has already killed the session by then, and the route answers a bare 499 (nobody is listening) instead of letting Starlette log a traceback. `finish` is `async` with `run_in_threadpool` because it waits for ffmpeg to finish, which can take minutes for a long recording; `start` and `cancel` are plain `def`. `cancel` is idempotent and also answers `{"cancelled": true}` for an id that is already gone, so a window closing a failed recording needs no special case. Every error uses the family JSON shape through `ApiError`.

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

### app/services/settings.py · strategy
- refers-to: app/services/settings.py :: strategy, STRATEGIES, update
- kind: rationale
- logged: v0.2.0 · 2026-11-01

New setting `strategy`: `upgrade` | `downgrade` | `strict`, default `upgrade`. It decides what the planner does when the files given do not fit the model (more references than it takes, a missing required input). Invalid values are a 400 `invalid_setting`. A per request `strategy` in the POST body wins over the stored one for that request only.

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

### app/services/events.py · collection
- refers-to: app/services/events.py :: collection
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`collection(kind, op, item_id)` publishes `{"kind": "folder" | "tag" | "character" | "project", "op": "added" | "changed" | "removed", "id"}` on the SSE event `collection`. Tag events carry the tag name as `id`, because tag ids are never exposed by the API. The bus keeps 256 events per subscriber and drops a slow one, so bulk edits must not send one event per item: see the announce cap under `services/media.py`.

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

Four jobs run at once; the rest wait in `queued` in creation order. Verified: a fifth job stayed queued, and cancelling it left attempts at 0. Superseded in v0.2.0: the single `MAX_CONCURRENT` cap is replaced by per-lane limits, see the lanes entry below.

### app/services/jobs.py · lanes
- refers-to: app/services/jobs.py :: Runner.lane, LANE_LIMITS, QUEUE_SCAN, JobContext.kind, JobManager._start_ready
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Four long generation jobs held all four slots of the one pool, so imports, downloads and waits queued behind work that spends nearly all its time waiting on a provider. Each runner now names a lane: `Runner.lane`, default `local`, and `GenerationRunner.lane = "remote"` (services/generation.py). `LANE_LIMITS = {"local": 4, "remote": 24}` caps each lane on its own, so a local job (import, download, wait) keeps its four slots whatever the remote lane is doing, and up to 24 provider jobs run together. `JobContext.kind` (new, copied from the job row) lets `_start_ready` count the running jobs per lane without a database read. A pass returns at once when every lane is full; otherwise it walks the queued rows in creation order and starts a job only when its own lane has room and skips it otherwise, so a full remote lane never holds back a local job behind it, and the reverse. A lane name that is not in `LANE_LIMITS` counts as `local`. The walk reads at most `QUEUE_SCAN` (200) queued rows per pass, which bounds the work when a big batch is queued; a pass runs whenever a job is created or a job's task ends (`poke`) and at least every 30 s (`IDLE_WAKE_SEC`).

Known edge, from reading the code and not run: when the oldest 200 queued rows all belong to a full lane, a runnable job of the other lane further back is not looked at until one of those 200 starts. With 24 remote slots this needs a very large queued batch.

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

## app/services/generation.py {#app-services-generation}

### app/services/generation.py · Pass.go and the submit phase
- refers-to: app/services/generation.py :: Pass.go, Pass.submit, Pass.record_handles
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The brief says never double submit, and fal has no idempotency key on submit (R1), so a request that may or may not have arrived cannot be resent safely. The job payload therefore moves through `remote.phase`: `submitting` is written (and saved) before the provider call, `submitted` is written together with `requestId` and `handles` the moment the call returns. On a restart `go()` reads the saved state: handles present means resume at polling; `phase == "submitting"` with no handles means the process died inside the call, and the job fails as `interrupted` with a message that says it was not sent again and points at the provider dashboard. A job that never reached `submitting` (died while uploading) is simply uploaded and submitted again, which is safe because nothing was sent. If `remote.outputs` was already recorded the poll is skipped, and each output that already has a `remote.saved[index]` entry is skipped, so a restart in the middle of downloading two images fetches only the missing one.

The submit runs as its own task behind `asyncio.shield`. A cancel or shutdown during the call would otherwise drop the reply and lose the handle of a request that was already accepted (and billed). `interrupted()` waits `SUBMIT_GRACE` (1.5 s) for that task; if it finishes, the handle is recorded and the request is cancelled at the provider; if it does not, a done-callback (`cancel_late`) cancels the request whenever the reply finally arrives. On shutdown (`jobs.manager._stopping`) nothing is cancelled remotely: the row stays `running`, `recover()` resumes it, and the provider keeps working in the meantime.

### app/services/generation.py · retry policy
- refers-to: app/services/generation.py :: _retry, Pass.send, Pass.wait, SUBMIT_TRIES, STATUS_OUTAGE_SEC
- kind: rationale
- logged: v0.2.0 · 2026-11-01

No unbounded retries anywhere. Per call:
- upload: 4 tries, 900 s each, delays 1, 3, 8 s (or the provider's `retry_after`, capped at 60 s), only for `network`, `unavailable`, `rate_limited`, `timeout` and 5xx.
- submit: 4 tries, 90 s each, and only when the provider says the request was not taken: `rate_limited` or a 5xx answer (fal does not bill 5xx). A timeout or a dropped connection is never retried, because the request may have been accepted; it fails with the "cannot tell whether it received it, not sent again" message. This is the one place the retry rule is narrower than the others, on purpose.
- status: a transient failure sleeps on 2, 3, 5, 8, 13, 20, 30 s and polling continues; the job fails with `network` only after at least 3 failures in a row spanning 600 s. The window is time based because a sleeping laptop must not fail a job that is still running at the provider. A non-transient error (auth, billing, `not_found`) fails at once.
- result: 4 tries, 60 s each.
- download: 3 tries, 900 s each, on top of whatever the provider client does.
- cancel at the provider: one try, 2.5 s, because cancelling must feel instant.

Error texts: `auth` and `billing` always use the brief's two canonical sentences with the provider name; any other category uses the provider client's message when it has one, else a plain default per category (`_text`). The provider's raw body never reaches a message here; that is the provider client's job. A download failure is prefixed "{provider} made the file, but formcraft could not download it." so the user does not rerun a paid generation for a transfer problem. `not_found` carries "results are only kept for a short time after they finish" (fal result retention, R1).

### app/services/generation.py · polling cadence
- refers-to: app/services/generation.py :: poll_delay, Pass.wait
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Every 2 s for the first 120 s after submit (image jobs finish in this window and the feed should feel live), then 3, 4.5, 6.75 and 10 s thereafter (cap `SLOW_POLL_SEC`). The backoff counter is reset only by a fresh `Pass`, never by a successful poll, so a long video does not creep back to 2 s. The payload gets `stage` (`uploading`, `queued`, `generating`, `saving`) and `queuePosition` (provider-reported or null), written in one transaction and published as a job event, and only when the value changed. `ctx.progress` is called only when the provider client reports a progress number; there is no timer based or estimated percentage, so a job without one shows the indeterminate state and the planner's `expectedSec` as a hint. When a provider mutates its `handles` during `status()` (World Labs does), `keep()` saves them straight away so a restart resumes with the current ones.

### app/services/generation.py · cancel and salvage
- refers-to: app/services/generation.py :: Pass.interrupted, Pass.salvage, Pass.finish, _why
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The brief wants a job to end `cancelled` only once the provider has confirmed. `jobs.py` cannot do that: `JobManager.cancel` cancels the task, waits 5 s, then force-records `cancelled`. So the runner does the best it can inside that contract. On a user cancel it calls the provider's `cancel` (one try, 2.5 s). When that returns True (fal 200 or 404) it is done. When it returns False (fal 202 means the run is already finishing, fal 400 means already complete, World Labs never confirms) or fails, the job still ends `cancelled` but a detached `Pass` ("salvage") keeps polling in the background, bounded by `SALVAGE_SEC` (600 s image and audio, 1200 s video, 1800 s mesh and splat). If the provider then finishes, the files are downloaded into the library under the original `jobId` and one `warning` event says "{label} finished before {provider} could stop it. Its files were saved to your library." The user paid for those files; dropping them would be worse than a late save. The detached pass does not write results to the cancelled job and does not touch `ctx.record`.

`_why()` tells shutdown, user cancel and timeout apart through `jobs.manager._stopping` and `_cancel_requested`. These are private attributes of another file; a public accessor on the manager would be cleaner. Timeout is treated like a stop without confirmation: the provider request is cancelled once, but no salvage runs.

Suggested change in `jobs.py` (not made): an optional runner hook that can veto a cancel until the provider confirms, which would let the job stay `running` with "cancelling" state instead of lying about `cancelled`.

### app/services/generation.py · upload cache
- refers-to: app/services/generation.py :: cached_url, remember_url, forget_urls; app/core/db.py :: _migration_2
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`upload_cache(provider, media_id, url, created_at)`, primary key on the pair. A library item id is content addressed (first 32 hex of the SHA-256), so the same file is never uploaded twice to one provider. Entries are served for 12 hours, not the 24 hours the fal upload header documents for file URLs: a job queued behind a long wait should never receive a URL that expires before the provider fetches it. Rows older than 24 hours are deleted on every write. A job that fails `invalid_input` forgets the cached URLs of its files, because an expired or rejected URL looks exactly like that. Cache rows are not cleared when a key changes; a fal URL still works for any account that knows it, and for World Labs the cached value is an account scoped asset id, which would fail as `invalid_input` once, be forgotten, and be uploaded again on the retry.

Media ids inside the call body are the placeholder `{"$media": "<id>"}` (planner contract). They are replaced with the provider URL only in the copy that is sent; the stored `remote.call` keeps the placeholders, so no signed URL and no key sits in the job payload.

### app/services/generation.py · incoming folder
- refers-to: app/services/generation.py :: incoming_dir, sweep_incoming, Pass.fetch
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Downloads land in `library/.incoming/<jobid>-<index>.part`, not in a `.tmp` name, because the engine's startup `sweep_partials` removes `.tmp` files from the library and a download that resumes after a restart must not lose a half-written file it would restart anyway. Leftovers older than an hour are removed once per process, lazily on the first generation job (there is no lifespan hook for it; adding one in `main.py` is optional). The `.part` file is always unlinked in a `finally`. Items are ingested with `media.add_generated(path, name, job_id=, prompt=, cancel=)`, so `source = generated`, `jobId` and `prompt` are set by the media service.

A result whose bytes equal an item already in the library resolves to that existing item (the library is content addressed) and keeps its first `jobId`. The job's `results` still list it; the `jobId` filter on `/api/media` does not. Real providers essentially never return identical bytes for two runs, but a repeated seed can.

### app/services/generation.py · naming
- refers-to: app/services/generation.py :: _file_name, _short_prompt, _file_ext
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The library name given to `add_generated` is "{model label} {first 48 characters of the prompt}.{ext}", with path characters, dots and control characters in the prompt replaced by spaces, then cut at a word. The extension comes from the output URL when it is a known media extension, else a per kind default (png, mp4, mp3, glb, spz). The user's naming scheme (`services/naming.py`) is applied later, at save-to-disk time, not here.

### app/services/generation.py · outputs and extra
- refers-to: app/services/generation.py :: extract, Pass.collect
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`outputs.paths` (planner contract) are dotted paths into the result JSON, with `[]` meaning "each item of this list"; a value may be a URL string or an object with `url`. Only `http` and `https` strings count. `outputs.extra` (for example a returned seed or a second file the model sends) is extracted and recorded in `remote.extra` only; nothing from `extra` is downloaded. The result of `status()` is never used as a result: R1 says COMPLETED covers failures too, so a 200 from the result call is required for success, and a failure body there becomes the error. When fal returns `has_nsfw_concepts` with a true value, one warning event says the safety checker replaced an image with a blank one.

### app/services/generation.py · GenerationRunner
- refers-to: app/services/generation.py :: GenerationRunner, register_all
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One runner class registered five times (`gen.image`, `gen.video`, `gen.audio`, `gen.mesh`, `gen.splat`). `lane = "remote"` (see the lanes entry in jobs.py: it keeps long provider jobs from taking the slots that imports and downloads use). `resumable = True` so `recover()` re-runs interrupted jobs; `max_attempts = 1` because retries live inside the calls (above), and a job-level re-run would be a second submit; `auto_download = True` so the user's auto-download setting applies to generated files like any library item. `validate` checks the shape of `remote.call` (provider, route, body, `outputs.paths`) so a bad payload is a 400 at job creation rather than a failed job. Job timeouts: 1800 s image and audio, 3600 s video, mesh and splat. A key is read inside the provider client at call time; this file never touches `secrets.py` and the key appears in no payload, event, message or log line.

### app/services/generation.py · create_jobs and replay
- refers-to: app/services/generation.py :: create_jobs, replay
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One job per `ProviderCall`. The job payload keeps `page`, a copy of the request (without `clientRequestId`), `label`, `expectedSec`, `queuePosition`, `stage` and `remote` (call, `clientRequestId`, `cost`, `warnings`, `index`, `of`). The title is the call's label; `model` is the request's model (the planner's resolved id, see the generate route) and `timeout_sec` depends on the kind. The serialised payload is measured first against `jobs.MAX_PAYLOAD_BYTES` minus 4096, and an oversize request is a 400 `plan_invalid` before any job exists, so a request never ends up half created.

Idempotency: `replay(clientRequestId)` looks for rows created in the last 600 s whose `payload.remote.clientRequestId` equals the id (`json_extract`, narrowed first by the existing `jobs_created` index) and returns the same `{jobs, cost, warnings}` shape. No new table, and it survives a restart because the id is in the job payload. The route handler is `async` with no `await` between the replay check and `create_jobs`, so two identical posts cannot interleave on the event loop.

### app/services/generation.py · verification
- refers-to: app/services/generation.py, app/routers/generate.py
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Checked in the build container (Linux x86_64, Python 3.13, engine on port 8330, scratch data folder, scratch mock queue server on 8331). Driven by a scratch mock of fal's queue, status, result, cancel, upload and CDN routes (shapes from R1), the real fal client and the real planner and catalogue, a scratch launcher that included the router and registered the runners, and a scratch data folder. Passed: create (jobs on the response within one request, stage and queue position moving in the payload, results in the library with `source = generated`, the job id and the prompt); the `source` and `jobId` filters and the 400 for a bad `source`; the same `clientRequestId` returning the same jobs (a batch of 3 and a count 2 run, then the real planner), and again after a SIGKILL and restart with the mock showing one submit; the engine killed with SIGKILL mid-job (the job resumed with one submit at the mock and every result saved); the engine killed inside the submit call (the job failed `interrupted` with the "not sent again" message, one submit at the mock, no resend); cancel while queued, while generating, when the mock answered 202 (job `cancelled`, then the files saved with a warning), and in a cancel/finish race; a submit answered 401, 403 and 503, a content policy failure, invalid input, a result that is gone, a download that always fails and the safety checker warning, each ending with the category and text above; a flaky status route and a dead one (with `STATUS_OUTAGE_SEC` shortened to 20 s by the scratch launcher; the real 600 s window was not waited out); uploads of reference images (one upload per file, a second job reusing the cached URL) and the audio kind; 400 for an empty prompt and for a body without a prompt, 409 with the fal key deleted (these three with the scratch planner). The mock saw `Authorization: Key ...` on API hosts only, and never on a CDN file route. The engine and the mock were stopped after each run.

Not run: any live fal or World Labs call, the World Labs path through the runner (no mock), the mesh and splat kinds (registered only), the video kind through the real catalogue (no video catalogue on disk at the time; video ran through a scratch planner and the mock), poll backoff beyond 120 s (reasoned from `poll_delay`, not waited out), downloading `extra` outputs (not done by design). The lane change in jobs.py came after these runs and was not part of them.

### app/services/generation.py · _upload_name
- refers-to: app/services/generation.py :: _upload_name, upload_all
- kind: rationale
- logged: v0.4.0 · 2026-11-01

A library item's display name can have no extension (an item renamed by hand, or one the window named `rover`), and fal reads the file type from the name it is sent. `upload_all` now sends `_upload_name(row)`: the library name as it is when it already has a suffix or when the stored extension is empty or `bin`, otherwise the name with the stored extension added. A mesh tool that wants an FBX therefore receives `rover.fbx` and not an extensionless file, and a name that already ends in a suffix is never doubled. The upload cache key is the media id, so a file already uploaded under an older name keeps its cached address. Verified against the provider mock: the part-split model with a GLB chosen uploaded its FBX original (stored as `application/octet-stream`) under the `.fbx` name and the URL appeared in `input_file_url`.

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

### app/services/media.py · list_items filters
- refers-to: app/services/media.py :: list_items; app/routers/media.py :: list_media
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`GET /api/media` accepts `source` (`import` or `generated`; anything else is 400 `invalid_source`) and `jobId`. Both are plain `AND` clauses with bound parameters, so existing callers and the existing sort and paging are unchanged. Migration 2 adds the index `media_job` on `media(job_id)` so the per job lookup in the feed is not a table scan.

### app/services/media.py · list_items filters and sorts
- refers-to: app/services/media.py :: list_items, SORTS, IN_CHUNK
- kind: rationale
- logged: v0.3.0 · 2026-11-01

New filters: `folder` (an id, or `none` for items in no folder), `tag` (by name, folded the same way as storage; an unknown tag answers an empty list, an unknown folder id answers 404 `folder_not_found`), `tagged` (true or false, extra to the contract), `favorite`, `hidden`, `sort` (`new`, `old`, `name`, `size`, each with `rowid` as the last key so paging is stable; anything else is 400 `invalid_sort`). Hidden items are excluded by default. `hidden=1` returns only the hidden items, not "everything", so the window can show a Hidden view without a second filter. `q` also matches tag names: matching tag ids are resolved first (capped at `IN_CHUNK`) and the item filter becomes `id IN (select media_id ...)`, which kept a tag search over 10,000 items near 40 ms where a join on the name was clearly slower.

`to_media` gains `favorite`, `hidden`, `coverId`, `folders` and `tags`. `decorate` fills `folders` and `tags` for a page of items with two batched queries in chunks of 500 (SQLite has a variable cap), so a list of 500 costs two extra queries, not 1000.

### app/services/media.py · update, fresh, announce_changed
- refers-to: app/services/media.py :: update, fresh, item, announce_changed, ANNOUNCE_CAP
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`update` writes only the columns that changed, answers `fresh(media_id)` (the decorated item, or 404 `media_not_found` if it vanished between steps) and publishes `library changed` once; a patch that changes nothing publishes nothing. A blank name is 400 `invalid_name`. Hiding or showing an item also changes the visible counts of its folders and tags, so it additionally sends `collection changed` for each of those.

`ANNOUNCE_CAP = 64`: a change touching more than 64 items (a bulk add to a folder, a bulk tag, deleting a folder) sends the `collection` event and no per-item `library` events, because 20,000 events would overflow the 256-slot subscriber queue and drop the window's stream. The window refetches the list on `collection`, which is what it would have to do anyway.

### app/services/media.py · covers
- refers-to: app/services/media.py :: coverable, set_cover, set_cover_upload, COVER_KINDS, MAX_COVER_BYTES
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Only 3D objects and worlds (`model`, `splat`) take a cover, because they are the kinds that have no picture of their own: any other kind answers 400 `cover_not_supported`. The cover is itself a library image. Setting `{"mediaId"}` points at an existing image; uploading a PNG or WebP (20 MB cap, magic bytes checked and the file opened with Pillow before it is accepted; 415 for other types, 413 over the cap, 400 `invalid_cover` for a file that does not decode) ingests it as `"<owner stem> cover.<ext>"` and marks it hidden when it was newly created, so a cover never clutters the grid. A cover that already existed in the library keeps its own flags.

`thumbnail()` renders an owner's `/thumb` from the cover file when there is one, and the cache file `thumbs/{id}_{bucket}.webp` is dropped on set, on clear and when the cover item is deleted. Because the same URL now changes content, the response policy has three levels: immutable for content-addressed thumbs (`FOREVER`), `private, no-cache` for model and splat items (`CHECK`, the browser revalidates by the ETag and gets a 304 when nothing changed), and `max-age=300` for placeholders and failures (`BRIEF`). `routers/media.py` maps them in `THUMB_CACHE`.

### app/services/media.py · delete and detach
- refers-to: app/services/media.py :: delete, detach, _place
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Soft delete keeps the row for the 30-day trash, but the item leaves its folders and tags at once (`detach`): memberships are removed, tags left with no item are deleted, `cover_media_id` is cleared on every owner that used it (and on folders whose cover it was), the dropped thumbnails go, and the folder, tag and `library changed` events are sent. Import of the same bytes later revives the row with `hidden = 0, favorite = 0` and no memberships, so a restored file does not come back hidden or starred from an earlier life.

### app/services/media.py · todo, covers
- refers-to: app/services/media.py :: set_cover_upload
- kind: todo
- logged: v0.3.0 · 2026-11-01

A replaced uploaded cover leaves the old cover as a hidden library image; it is reachable under Hidden and removed by deleting it, but nothing garbage-collects unreferenced hidden covers yet.

### app/services/media.py · role and meta
- refers-to: app/services/media.py :: ROLES, MAX_META_BYTES, UNSET, _meta_of, to_media, clean_role, clean_meta, restore_info, update, list_items
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`Media` gains `role` (`object`, `character`, `creature`, `set`, `animation`, or null) and `meta` (a JSON object, `{}` when unset). The scene studio uses them to file a library item as a kind of thing and to keep what it knows about the file next to it (for example `sourceId`, the link from a converted GLB to its FBX original, which the planner reads). The engine stores whatever object it is given and never looks inside it except for `sourceId` in the planner. `meta` is replaced whole, never merged: a client that wants to change one key reads, edits and sends the object, so two writers cannot half-merge each other's keys silently. The cap is 64 KB of compact UTF-8 JSON (`separators=(",", ":")`, `ensure_ascii=False`), measured after encoding; NaN and Infinity (`allow_nan=False`) and nesting deep enough to raise `RecursionError` are 400 `invalid_meta`, a larger object is 413 `meta_too_large`, a non-object is 400 `invalid_meta`. An empty object is stored as NULL, so a cleared meta and a never-set meta are the same row and both read back as `{}`. `_meta_of` treats a damaged cell as `{}` rather than failing a whole list. `UNSET` is the sentinel that lets `update` tell "role: null" (clear) from "role not sent". `list_items(role=)` is one more bound `AND role = ?`; the partial index `media_role` serves it.

`restore_info(media_id, role, meta)` is the import side. It applies role and meta independently and silently: a role outside the vocabulary or a meta over the cap is dropped while the other half still lands, because the values come from a file someone else wrote and a bad one must not fail the project. It is called only for an item the import created; an item that was already in the library keeps its own role and meta. A re-import of the same bytes after a soft delete takes the revive path, which does not touch role or meta, so a restored file keeps them.

### app/services/media.py · clean_cover
- refers-to: app/services/media.py :: clean_cover, COVER_MAX_PIXELS, COVER_MAX_EDGE
- kind: warning-context
- logged: v0.4.0 · 2026-11-01

Used by the project cover upload (services/projects.py · cover upload). The bytes are read up to the limit plus one (so an oversized file is 413 without being held whole), the signature must be PNG or WebP (415 otherwise), Pillow must open it as that same format, and the header size is checked before any pixel is decoded: more than 36 million pixels is 400 `invalid_cover` (a decompression-bomb guard that is stricter than Pillow's own default). The image is then decoded, turned upright when it carries an EXIF orientation, flattened to RGB or RGBA with `thumbs._flatten`, shrunk so the longest edge is at most 2048 and written out again as an optimised PNG or a lossless WebP. Re-encoding is the point: EXIF, XMP, text chunks and colour profiles are gone, and so is anything appended after the image data, so what reaches the library is a picture and nothing else. Any decode failure is the same 400 `invalid_cover` with a plain sentence. Coupling to keep: `thumbs._flatten` is private to `services/thumbs.py`; if it is renamed this must follow. The older `set_cover_upload` for library items (20 MB, stores the upload as given after a `verify`) is unchanged.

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

### ffmpeg_record.py · release 7.1.5-3, with the Android build
- refers-to: app/services/ffmpeg_record.py :: RELEASE, FILES["aarch64-linux-android"]; THIRD-PARTY-NOTICES.txt (binary: ffmpeg); NOTICE; LICENSES.md sections 6 and 7; setup/build_android step 4
- kind: fix
- logged: v0.14.1 · 2026-12-16

formai-binaries published `ffmpeg-7.1.5-3`: the four desktop builds of 7.1.5-2 byte for byte under new archive names, plus `aarch64-linux-android`. 7.1.5-2 had no Android build, so `setup/build_android` stopped at step 4 in the first formai-build run. `RELEASE` is now 7.1.5-3 and the nine Android files are pinned by hand from the published `ffmpeg-licence.json` (whose hash its `SHA256SUMS` lists); the desktop pins are unchanged, since the files are the same, and the table now equals formDAM's `backend/app/ffmpeg_record.py` line for line. The shared install folder carries the release in its name, so a computer that has `formcut-binaries/ffmpeg-7.1.5-2` downloads once more into `ffmpeg-7.1.5-3`. The notices' ffmpeg section is edited to what `setup/notices.py` writes for it, and `NOTICE` now names the formai-binaries release.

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

### ffmpeg_run.py · video_stream
- refers-to: app/services/ffmpeg_run.py :: video_stream; app/services/encode_sessions.py :: _verify
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`ffprobe -select_streams v:0 -count_packets -show_streams` for one file, returning the first stream's raw dict (`codec_name`, `width`, `height`, `pix_fmt`, `nb_read_packets`, the colour tags) or None when ffprobe is missing, fails or prints something that is not a stream list. `probe` summarises and cannot tell a packet count, so the encode check needs its own call. `-count_packets` reads the packet index only, no decoding, and the same 20 s limit and no-console-window rules as `probe` apply.

### Checked here (container, Linux x86_64, Python 3.13)
- refers-to: app/services/ffmpeg_fetch.py, ffmpeg_run.py, media.py, thumbs.py
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Real download by the engine with `FORMCRAFT_FFMPEG_AUTO=1`, PATH emptied and a scratch `XDG_DATA_HOME`: capabilities went from downloading to `{available: true, version: "7.1.5", source: "shared", downloading: false}` within about two seconds (12.2 MB through this container's proxy); all 12 installed files and both licence documents matched `ffmpeg-licence.json`; the plain `ffmpeg` and `ffprobe` links were made; `ffmpeg -version` reports 7.1.5 with a configure line holding `--disable-gpl --disable-nonfree --enable-libvpx --enable-libopus`, and `ffmpeg -L` prints the LGPL text. A copy of the archive with one byte changed in `libswscale.so.8`, and the good archive with the pin of the last file (`libva.so.2`) changed, were each refused with the file named and left no folder and no scratch folder; the untouched archive installed afterwards, and a second fetch over an existing install changed nothing. Samples made with the downloaded ffmpeg (Opus and Vorbis in Ogg, VP9 and Opus in WebM, an audio-only WebM, MPEG-4 in MP4, a rotated MP4, WAV; the MP3 was made with the system ffmpeg because the LGPL build has no MP3 encoder): after import the MP3, both Oggs and the WebMs had durations (3.239, 2.506, 3.5, 6.008, 4.258), the WebM its 320 by 180, the formerly null items of the response now filled and no key added or removed. Posters: a 10 s clip with a time-dependent red channel gave the 1.0 s frame; a 60 s clip gave the 3.0 s frame (red 10, against 0 at 0 s and 23 at 6 s); a 640 by 360 clip gave 256 by 144; the rotated clip came out portrait (256 by 456); an audio-only WebM and a damaged file gave the placeholder with the 5-minute header, the real posters the year-long one. With no ffmpeg and no variable the engine downloaded nothing and made no folder, capabilities said `none`, all video thumbnails were the placeholder and the same files had null durations. With a 6 s delayed mirror: items imported during the download had nulls and placeholders, capabilities said downloading, then three `changed` library events and real durations and posters followed. A mirror answering 404 after 4 s: downloading true, then false, one `warning` event with the sentence above, the reason in the log, the engine healthy, nothing left in the per-person folder. Other lookups: formcut and formencoder folders found and no download started with auto on; a family release other than the pinned one found; shared before PATH; PATH alone (system ffmpeg 6.1.1) with its ffprobe from another folder; PATH ffmpeg with no ffprobe (probe None, poster fine); a non-running `ffmpeg` skipped. `python formcraft_engine.py --selfcheck` exits 0 with and without ffmpeg. Not run: macOS, Windows (including `lib-*` on PATH), a frozen build.

---

## app/services/encoders.py, encode_sessions.py {#app-services-encode}

### app/services/encoders.py · choosing an H.264 encoder
- refers-to: app/services/encoders.py :: PROFILES, command, bitrate, _listed, _works, _probe, selected, capability, warm
- kind: rationale
- logged: v0.4.0 · 2026-11-01

The order is the brief's: libopenh264, h264_videotoolbox, h264_mf, h264_nvenc, h264_qsv, h264_vaapi, then libx264. An encoder counts only when `ffmpeg -encoders` lists it and a real test encode succeeds (six blank 256 by 144 frames through the same filter chain and options a recording uses, to `-f null -`, 12 s limit): a listed hardware encoder very often cannot start (no GPU, no driver, no render node), so a listing alone would promise what the first recording cannot deliver. A failure falls through to the next name and the reason (last line of stderr) goes to the log. libx264 is GPL code, so it is tried only when the ffmpeg in use is the person's own (`Found.source == "path"`); the family LGPL build (`source == "shared"`) is never used with it even if the file offers it. A wrapper around a system ffmpeg placed in the shared folder was still refused, which is the point: the rule follows where the file was found, not what it claims.

The answer is cached per ffmpeg file `(path, mtime_ns, size)`, so a replaced ffmpeg is probed again and nothing else is. No ffmpeg means nothing is cached (the download may arrive later). `_probing` makes concurrent first callers wait for one probe instead of each running up to seven test encodes; `_guard` protects only the dictionary. `warm()` runs once at engine start in the executor so `GET /api/capabilities` is already answered.

Rate control: hardware and OpenH264 encoders have no constant-quality mode that all share, so they get `-b:v` = width x height x fps x 0.3 bits, clamped between 2 and 60 Mbit/s (1280 by 720 at 30 fps is about 8.3 Mbit/s); libx264 gets `-preset fast -crf 17`. Colour: the RGBA input is converted with `scale=out_color_matrix=bt709:out_range=tv` and the output is tagged bt709 and tv, because swscale's default RGB to YUV matrix is BT.601 and a player that assumes BT.709 would shift every colour; sampled frames came back within about 2 of the source in each channel. VAAPI adds `-vaapi_device /dev/dri/renderD128` and `format=nv12,hwupload`; QSV uses `format=nv12`. Pixel format is yuv420p everywhere else, which every player reads.

Only libx264 was exercised in this container. libopenh264, VideoToolbox, Media Foundation, NVENC, QSV and VAAPI are written to ffmpeg's documented options and were not run. The real LGPL build the engine downloads here (ffmpeg 7.1.5) lists only h264_nvenc, h264_vaapi and h264_v4l2m2m and none of them starts in this container, so `videoEncode` is `{engine: false, encoder: null}` on a stock Linux install and the window's own encoder is the primary path there. Cost to know: the warm-up test-encodes NVENC, QSV and VAAPI on every start when they are listed and the earlier ones are not available, which can wake a hybrid-graphics GPU for a moment; moving `warm()` to first use would avoid that at the price of a slower first capabilities answer.

### app/services/encode_sessions.py · sessions
- refers-to: app/services/encode_sessions.py :: Session, open_session, feed, finish, cancel, shutdown, _verify, _sweep
- kind: rationale
- logged: v0.4.0 · 2026-11-01

A session is one ffmpeg process reading raw RGBA on stdin (`-f rawvideo -pix_fmt rgba -s WxH -r FPS`) and writing `library/.tmp/<uuid>.part` as MP4 with `+faststart` (the moov box is moved to the front when ffmpeg closes the file, so the video plays while it loads). Limits: width and height 64 to 4096 and even (yuv420p stores colour at half size), fps 1 to 120, frames 1 to 18,000 (ten minutes at 30 fps), at most 2 sessions (429 `encode_busy`; one frame at 4096 by 4096 is 64 MiB, so two is also a memory and CPU bound). The name loses control characters, loses a trailing `.mp4` and gets one back, and is cut to 200 characters; blank becomes "Scene video".

Frames: the body must have a `Content-Length` (411 `length_required`; with chunked transfer the engine could not tell a ragged body from a short one before piping), a whole number of frames (400 `ragged_frames`, quoting the bytes of one frame), and fit the declared total (400 `too_many_frames`). These three are decided before a byte is written, so the session survives them. The body is then taken in chunks and written to ffmpeg in about 1 MiB groups from a worker thread, so the event loop stays free and memory stays flat. A body that turns out longer or shorter than its header, or a client that disconnects, ends the session (the bytes already piped cannot be taken back, so the recording is dead: ffmpeg is killed and the part file removed). One request writes at a time (409 `frames_in_progress` for a second PUT or an early finish). `received` counts frames only after a whole request was written.

Finish: every declared frame must be in (409 `encode_incomplete`), stdin is closed, ffmpeg gets up to 300 s, a non-zero exit is 500 `encode_failed` carrying the last stderr lines with the part path replaced. The file is then checked with ffprobe: H.264, the declared size, yuv420p, and a packet count equal to the declared frames. Without ffprobe the check falls back to "not empty". A file that fails is not imported. A good one goes through `media.ingest` as a visible `import` item named `<name>.mp4` and the answer is its `Media`.

Cleanup is one function, `Session.kill()` (kill ffmpeg, wait, close stdin, delete the part file), reached from finish, a failed PUT, cancel, expiry and engine shutdown, so no outcome leaves a process or a partial file. Expiry: a sweeper thread, started with the first session and ended when none are left, drops a session that has had no bytes for 10 minutes; every chunk received touches the clock, so a slow upload is not expired. `FORMCRAFT_ENCODE_IDLE_SEC` (1 or more) shortens it and exists only so the expiry can be exercised without waiting. A cancelled session answers an upload that was in flight with 409 `encode_cancelled`; a session that no longer exists is 404 `encode_not_found` with a sentence naming the three ways it ends. Status codes: 400 `invalid_size`, `invalid_fps`, `invalid_frames`, `ragged_frames`, `too_many_frames`; 404 `encode_not_found`; 409 `no_video_encoder`, `encode_incomplete`, `frames_in_progress`, `encode_cancelled`; 411 `length_required`; 429 `encode_busy`; 500 `encode_failed`.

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

The contract only: `{"usd": null, "exact": false, "basis": "no price table yet"}` for every model. Phase 4 fills price tables from the providers' published pricing and sets `exact` when a table row is exact. Superseded in v0.2.0: the constant above was the whole body of `estimate`; it now delegates to the planner, see the next entry.

### app/services/costs.py, app/routers/costs.py · estimate
- refers-to: app/services/costs.py :: estimate; app/routers/costs.py :: EstimateBody
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The v0.1.0 request shape is unchanged and still works; `media` (input name to file count) and `promptChars` are optional additions so the estimate can pick the same route and the same price rule the plan will. The estimate never errors: an unknown model, a missing price or an unset factor comes back as `usd: null` with the reason in `basis`. It resolves options with the lenient setting only (`upgrade` unless a caller passes `downgrade`), because a price shown while typing should follow what would be sent. The price tables are the `price` blocks of the catalogue entries and the arithmetic is in planner/pricing.py.

---

## app/services/library.py {#app-services-library}

### app/services/library.py · folders
- refers-to: app/services/library.py :: list_folders, create_folder, update_folder, delete_folder, _guard_parent, _present_folders, _folder_name, _folder_color
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Folder names are trimmed, whitespace collapsed, 1 to 120 characters; names are not unique (two "Refs" in different parents is normal). Colour is `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or a lower-case slug up to 24 characters, anything else is 400 `invalid_color`. `_guard_parent` walks up from the proposed parent and refuses a cycle (a folder under itself or under its own descendant) with 400 `folder_cycle`; an unknown parent is 404 `folder_not_found`. Deleting a folder sends its items to no folder (the rows go by cascade, the media stay) and lifts its children to the top level.

`count` and `recent` do not include hidden items: the window shows what is visible in the folder, and the Hidden view is where the rest lives. `recent` is the newest four visible ids by when they were added to that folder. Both come from three batched queries per chunk of folder ids, not one per folder.

### app/services/library.py · SQLite plan: why hidden is subtracted with CROSS JOIN
- refers-to: app/services/library.py :: _present_folders, list_tags
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Counts are total memberships minus the memberships of hidden items. The hidden-item query is written `FROM media m CROSS JOIN media_folders mf ON mf.media_id = m.id WHERE m.hidden = 1`: SQLite never reorders a CROSS JOIN, so it starts from the partial index `media_hidden` (a few rows) and probes the membership primary key for each. The planner's own order, a plain JOIN, and `INDEXED BY` each chose to scan the memberships (up to 3,000 rows per folder) and were slow enough to show in the list timings; with the CROSS JOIN `GET /folders` over 40 folders and `GET /tags` over 80 tags measured 6 to 7 ms on 10,000 items. Do not "tidy" the CROSS JOIN into a JOIN.

### app/services/library.py · change_folder_items
- refers-to: app/services/library.py :: change_folder_items, _live_ids, _ids
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Body `{add, remove, moveFrom}`, each list up to `MAX_IDS = 20000`. Order inside one transaction: `moveFrom` removal, then `remove`, then `add`. An unknown or deleted id in `add` fails the whole call with 404 `media_not_found` before anything is written (all or nothing); ids in `remove` that are not members are ignored. Inserts are `INSERT ... SELECT ... WHERE EXISTS (live media)` with `OR IGNORE`, so an item deleted between the check and the insert is skipped instead of leaving a membership on a trashed row. Adding an item already in the folder keeps its original `added_at`. The call answers the updated `Folder`.

### app/services/library.py · tags
- refers-to: app/services/library.py :: clean_tag, _split_tags, tag_key, set_tags, apply_tags, rename_tag, delete_tag, list_tags, _prune_tags
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A tag is NFC normalised, whitespace collapsed, at most 40 characters; a comma in an entered tag splits it into several. Names match case-blind with `casefold` ("Fox", "fox" and "FOX" are one tag), and the spelling kept is the first one ever created, so a later "fox" on another item shows as "Fox". An item holds at most 50 tags. `set_tags` replaces the set, `apply_tags(ids, add, remove)` edits many items in one transaction (all or nothing on unknown ids) and answers `{"updated": n}`.

`PATCH /tags/{name}` renames; renaming onto an existing tag (any case) merges the two and answers the surviving `{"name", "count"}`; changing only the case of the same tag re-spells it. `DELETE /tags/{name}` removes the tag from every item. A tag left with no item is deleted in the same transaction, so the tag list never holds zero-count rows and a deleted item takes its lonely tags with it. `/tags` counts visible items only, which also means a tag whose items are all hidden is absent from the list until one is shown; this follows the folder counts. Route names use `{name:path}` so a tag containing a slash can still be renamed or deleted.

### app/services/library.py · prompt_history
- refers-to: app/services/library.py :: prompt_history, HISTORY_MAX
- kind: rationale
- logged: v0.3.0 · 2026-11-01

History is read from the `jobs` table, not stored twice. A CTE selects `gen.%` jobs with a valid JSON payload and extracts prompt, page, label, options and media with `json_extract`; a second pass numbers rows `ROW_NUMBER() OVER (PARTITION BY COALESCE(model, ''), prompt ORDER BY created_at DESC, seq DESC)` and keeps number 1, so a prompt re-run on the same model shows once with its newest run, and the same prompt on another model is a separate entry. The key is the trimmed text, case-sensitive: "A fox" and "a fox" are two entries. Blank prompts are skipped. `results` lists the media ids of the job that still exist in the library (deleted ones are filtered out). `q` is a substring match (SQLite `LIKE`, case-blind for ASCII only, `%` and `_` typed by the user are literal) over the prompt, the model id and the label; the filter runs before the per-prompt numbering, so a search for a model id lists the entries whose newest matching run is shown. `page` filters by the generation page, `limit` is 1 to 200 (default 50), newest first. A job whose payload does not parse is ignored rather than failing the list. Prompt history survives clearing finished jobs only while the job rows exist; dismissing a job from the feed keeps the row.

### app/services/library.py · todo
- refers-to: app/services/library.py :: prompt_history, list_tags, list_folders
- kind: todo
- logged: v0.3.0 · 2026-11-01

Open, by design for now: prompt history is case-sensitive on trimmed text and only as old as the job rows, so clearing jobs from the database also clears history. A tag whose items are all hidden is absent from `GET /tags` (counts exclude hidden items), so it cannot be renamed from the tag list until an item is shown. Folder names are not unique.

---

## app/services/characters.py {#app-services-characters}

### app/services/characters.py · create and the job
- refers-to: app/services/characters.py :: create, CharacterRunner, build_avatar, _settled, register_all
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`POST /characters` takes `{name, description?, mediaId}`; the media must be a live image (404 `media_not_found`, 400 `media_not_image`), the name 1 to 80 characters, the description up to 1000. The route creates a `character` job first (local lane, title "Prepare character <name>", timeout 300 s, payload `{characterId}`), then inserts the row with status `processing` and answers it. The route is `async def` on purpose: `jobs.create` pokes the dispatcher from the loop thread, and a sync route would run in the thread pool and interleave with it. The runner is `resumable`, so an engine restart in the middle re-queues the crop; `auto_download = False` because the job produces no library item.

The runner crops in a thread, writes `avatars/<chr_id>.webp` atomically (temporary file then `os.replace`) and sets `status = 'ready'` with a `collection changed` event. When the character is deleted while the job runs, the late write is removed and the job ends quietly. On failure or a user cancel the character is marked `failed`; on engine shutdown it is left `processing` so the resumed job finishes it. `_settled` repairs one case the runner cannot: a `processing` row whose job is missing or already failed, cancelled or timed out (for example after the jobs table was cleared) is flipped to `failed` the next time it is read, instead of showing a spinner for ever.

Characters keep working after the source image is deleted from the library: the record and the avatar stay. A rebuild of a missing avatar file would then fail, and `avatar` answers a placeholder in that case. Names are not unique.

### app/services/characters.py · crop_avatar
- refers-to: app/services/characters.py :: crop_avatar, _flat, HEAD_BIAS, AVATAR_SIZE
- kind: rationale
- logged: v0.3.0 · 2026-11-01

512 by 512 WebP, quality 85, Pillow only. The brief says "face-centred or centre crop"; a face detector would add a model or a native dependency that has to be licence-cleared, so there is none. The crop is a centre crop of the largest square, and for a portrait image (taller than wide) the square starts `HEAD_BIAS = 0.2` of the spare height from the top instead of the middle, which keeps heads in frame for typical portraits. EXIF rotation is applied first, JPEGs are decoded at reduced size with `draft`, transparency is kept, 16-bit greys are scaled down. If a real detector is wanted later, `crop_avatar` is the one function to change.

`GET /characters/{id}/avatar` serves the file with the immutable policy when ready, rebuilds it on demand if the file is missing, and otherwise answers a 256 px placeholder with `no-cache` so the window picks the real avatar up when it lands.

### app/services/characters.py · todo
- refers-to: app/services/characters.py :: crop_avatar, create, _settled
- kind: todo
- logged: v0.3.0 · 2026-11-01

Open: no face detection ("face-centred" is the portrait head bias above); a detector needs a licence-cleared model or native library and is a dependency decision for the owner. Characters survive deleting their source image (record and avatar kept) and there is no "source missing" status. Character names are not unique. Windows and macOS were not run: `os.replace` over a file the window still holds open (the avatar rewrite) and Pillow's WebP build are written for them but unverified there.

---

## app/services/projects.py {#app-services-projects}

### app/services/projects.py · store
- refers-to: app/services/projects.py :: create, replace, update, remove, list_projects, get, _query
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The document is stored as compact JSON text in `projects.doc` and parsed on read; `encode_doc` is the only way in, so a stored document is always a JSON object under 32 MB with no NaN or Infinity (`allow_nan=False`, which also keeps the file readable by any JSON parser). `POST` sets `opened_at` to the creation time so a new project sorts first. `PUT` replaces name and document of the same row and bumps `updated_at` only; `PATCH` bumps `updated_at` for a name or cover change and `opened_at` only for `opened: true`, so an autosave never reorders the Recent list and the list order is "last opened, then last updated". The list query selects no `doc` column (documents can be large) and left-joins `media` so `coverId` is `null` when the cover item was deleted instead of pointing the window at a 404 thumbnail. A `coverId` that is not a live library item is refused with 400 `media_not_found`. Every change publishes `collection` (kind `project`, op `added`, `changed` or `removed`) through `events.collection`. Deleting a project never touches media, the exported file on disk, or `file_path` targets.

### app/services/projects.py · FORMAT, manifest, layout
- refers-to: app/services/projects.py :: export, _write_archive, _index_entry, MEMBER_PATTERN
- kind: explainer
- logged: v0.3.0 · 2026-11-01

A `.fcrft` is a zip: `manifest.json`, `project.json`, then `media/<mediaId>.<ext>` for every `{"$media": id}` object found anywhere in the document (breadth-first walk, no recursion, so a deep document cannot overflow the stack), plus the cover item when it is not already referenced. Media is stored (already compressed formats), the two JSON files are deflated. `<ext>` is the library row's `ext` and doubles as the detection hint on import (obj, stl, splat, ksplat and spz are told apart by extension). Two additive manifest keys beyond the brief's list: `coverId` (the cover, when it was exported) and `media` (`[{id, name, source, prompt?}]`). They exist so an import into a library that no longer has the item restores the original name, the Generated or Uploads filter and the prompt instead of a file called after its hash; a reader that ignores them loses nothing else. A library item that is referenced but missing from the library or from disk is left out, reported in the reply (`missing: [ids]`) and as a `warning` event; the export still succeeds, because a storyboard that points at a deleted picture should remain exportable.

### app/services/projects.py · export targets
- refers-to: app/services/projects.py :: _export_target, _publish_unique, _publish_exact
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`path: null` writes to the download folder (`media.resolve_dir(None)`, created when missing) as `<project name>.fcrft`, then `name (1).fcrft` and so on up to 9999; the name is cut to 100 characters, made safe for Windows (reserved characters become `_`, reserved device names get a trailing `_`, no leading or trailing dots or spaces). An explicit `path` must be absolute, gets `.fcrft` appended when it does not end with it, passes the library's save-location guards (`media._exact_target`, `media._guard_exact`: no unsafe extensions, parent exists and is writable, not inside the engine's own data folder except `downloads`), and is refused with 409 `file_exists` when the name is taken; `overwrite: true` (an additive body field, the same as media download) is for a native save dialog that already asked the person. The archive is always built as `.<uuid>.part` in the destination folder and published with a hard link (complete or absent, never half a file; never replaces) or, where hard links are not available, by reserving the name with `O_CREAT | O_EXCL` and then `os.replace`. Overwrite uses `os.replace`. The partial file is removed in every outcome. After a successful export `file_path` is set to the written path and a `changed` event is sent. Coupling to keep: `media._exact_target` and `media._guard_exact` are private helpers of `services/media.py`; if they are renamed, `_export_target` must follow.

### app/services/projects.py · import hardening
- refers-to: app/services/projects.py :: import_stream, _peek_directory, _entries, _check_entry, _members, _json_member, _check_manifest, _bring_in
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Nothing from the archive is ever extracted by name. The manifest and document are read into memory under a cap; each media member is streamed into `media.ingest` (content hash, kind detection, thumbnails, the 4 GB per-file cap enforced while reading), so a hostile entry name never reaches the file system. Even so every entry is checked first and the whole file is refused, before anything is added to the library, for: an empty or control-character name (judged on `ZipInfo.orig_filename`, because `filename` is cut at the first NUL), an absolute path (leading `/` or `\`, a drive letter, a UNC prefix), a `.` or `..` segment after turning backslashes into slashes, a symlink, FIFO, device or socket mode in the Unix attribute bits, the encryption flag, a compression method other than stored or deflate (so bzip2 and lzma bombs are out), a duplicate name, and any name outside the closed layout (`manifest.json`, `project.json`, `media/`, `media/<32 hex>.<1 to 8 of a-z0-9>`). Limits: 5,002 entries; central directory 4 MB and entry count read from the end-of-central-directory record before `zipfile` builds a `ZipInfo` per entry (a forged directory cannot cost gigabytes of memory); manifest 8 MB; document 32 MB; 4 GB per media member (declared); 16 GB declared in total; a member over 16 MB whose declared size is more than 1,000 times its compressed size (a deflate bomb; zeros deflate to about 1,030 to 1). `zipfile` never returns more bytes than the declared size and checks CRC at the end of each member, so a header that lies low ends in 400 `project_file_damaged`. The manifest must say `format: "fcrft"` and an integer `version`; a newer version answers 400 `project_version_newer`, a kind this build has no studio for answers 400 `unsupported_project_kind`. The document must be a JSON object parsed from UTF-8 with NaN and Infinity refused; nesting deep enough to raise `RecursionError` is a clean 400. Messages name the offending entry (control characters shown as `?`, cut at 60 characters). Error codes: `unsafe_project_file`, `invalid_project_file`, `not_a_project_file`, `project_version_newer`, `unsupported_project_kind`, `project_too_large` (413), `project_file_damaged`.

### app/services/projects.py · import semantics
- refers-to: app/services/projects.py :: _import_archive, _ref_nodes, _stamp
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Import always creates a new project (a new `prj_` id), never updates one: the manifest carries no project id, and replacing an existing row on a matching path would silently drop edits made in the engine since the file was written. `file_path` is the opened path (null for an upload); `created_at` and `updated_at` come from the manifest when they parse as engine timestamps, `opened_at` is now so the project lists first. Media: only items the document (or the manifest cover) references are brought in, so extra members in a file cost nothing; an item that is already live in the library with its file on disk is not read at all; anything else goes through `media.ingest`, which keeps the content-derived id (so ids survive export and import byte for byte), undeletes a soft-deleted row (`_place`) or re-adds a purged one. If a member's content does not hash to the id in its name, the real id is used and every `$media` reference in the document is rewritten to it. A reference whose item is neither in the file nor in the library is kept as written and counted in one `warning` event (the studios already show a placeholder for a missing asset). An import that fails part way leaves the items already ingested in the library (they are content-addressed and harmless) but no project row. Members are not ingested before the structure, manifest and document have all passed.

### app/services/projects.py · todo
- refers-to: app/services/projects.py :: KINDS, _import_archive, import_stream, export
- kind: todo
- logged: v0.3.0 · 2026-11-01

Open: the 4 GB per-member check on the declared size is only reachable through a zip64 header (exercised with a synthetic archive); `media.ingest` enforces the same cap while streaming. A real export of more than 4 GB of media was not run (the container has little free disk); the zip64 reader path was exercised with a synthetic archive and the writer relies on `zipfile`'s automatic zip64 for members over 2 GB. Windows and macOS were not run: the hard-link publish and its `O_EXCL` fallback, reserved-name handling and `os.replace` over an open handle are written for them but unverified there. There is no upper limit on the multipart upload size beyond the 16 GB total the reader accepts; Starlette spools it to disk. Kinds other than `storyboard` and `scene` are refused on create and import (`scene` joined in v0.4.0); Canvas, Board and Edit add their names to `KINDS` with their studios. Importing the same `.fcrft` twice makes two projects (a reuse-by-`file_path` rule would be a decision for this service; the window does not guess which copy is newer).

### app/services/projects.py · the scene kind and its size limit
- refers-to: app/services/projects.py :: KINDS, LATER_KINDS, MAX_DOC_BYTES, check_kind, encode_doc, _ref_nodes, foreign_ref
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`KINDS = ("storyboard", "scene")`; `canvas`, `board` and `edit` stay in `LATER_KINDS`. Create, list (`?kind=scene`), get, replace, patch, export and import now accept `scene` through the same code as `storyboard`: nothing in the service looks at a kind except `check_kind` and the import manifest check. The size limit is the existing one, `MAX_DOC_BYTES` = 32 MB of compact JSON for the stored document, for both the HTTP routes and the `project.json` member of a file. A test scene of 2,000 objects measured about 477 KB, so the cap leaves room for about 70 times that; 2,000 is a design size, not an engine limit, and the engine counts bytes, not objects. A scene nests its library references in `objects[].asset` and `timeline.strips[].source`. Nothing special was needed: `_ref_nodes` and `foreign_ref` are generic breadth-first walks over every dict and list, so any `{"$media": id}` object at any depth is packed on export, checked for being a plain 32-character id on every write, and rewritten if a member's content hashes to a different id on import. Checked on a scratch engine with a scene whose references sat in both places: export packed an image (from an object), a GLB and a PLY (from an object and from a strip), the file imported into an empty data folder with a byte-identical document, the same ids and hash-equal files; the `canvas` kind is still 400 `invalid_kind` on create and "cannot open yet" on import.

### app/services/projects.py · cover upload and orphan covers
- refers-to: app/services/projects.py :: get_summary, set_cover_upload, update, remove, MAX_COVER_BYTES; app/services/media.py :: _drop_orphan_cover
- kind: rationale
- logged: v0.4.0 · 2026-11-01

`set_cover_upload(project_id, stream)` runs the bytes through `media.clean_cover` (8 MB cap here, PNG or WebP, decoded and re-encoded; see that entry), ingests the result as a hidden library image named `<project stem> cover.<ext>`, points `cover_media_id` at it, bumps `updated_at`, sends `collection project changed` and answers the full `Project`. Identical bytes re-uploaded land on the same content-addressed item, so the cover is unchanged and nothing is duplicated. A cover that is replaced, a project that is deleted, and a PATCH that sets `coverId` to something else all hand the previous cover to `media._drop_orphan_cover`, the helper from the v0.3.0 release fixes: it soft-deletes the old cover only when it is hidden and no library item, folder or project still uses it, so a visible picture chosen as a cover is never removed and a hidden cover shared by two projects survives until both are gone. That closes the "nothing garbage-collects hidden covers" todo for projects. `get_summary` is `get` without the document, which the cover route uses to check the project exists before it reads an 8 MB upload. Checked: PNG, WebP, the same bytes twice, a replacement (exactly one hidden cover left), 3000 px shrunk to 2048 with metadata gone, JPEG 415, junk 400, 9 MB 413, a pixel bomb 400, PATCH to a visible cover dropping the hidden one, project delete dropping it, a shared cover kept; the event stream showed `project added`, `changed`, `changed`, `removed`.

### app/services/projects.py · manifest hidden, role and meta
- refers-to: app/services/projects.py :: _index_entry, _index, _bring_in, MANIFEST_META_BUDGET; app/services/media.py :: restore_info
- kind: rationale
- logged: v0.4.0 · 2026-11-01

Three optional keys join each `media` entry of the manifest: `hidden: true`, `role` and `meta` (the item's object). They are additive and the format version stays 1: a v0.3.0 reader ignores keys it does not know, and a file from v0.3.0 simply has none. They exist so a cover (hidden) and the library facts a scene needs travel with the file: the cover stays out of the grid after an import instead of appearing as a stray picture, and a model keeps its role and `sourceId` metadata. Export writes `meta` only while the running total stays under `MANIFEST_META_BUDGET` (4 MB of the 8 MB manifest the reader accepts); an item past the budget keeps its other keys and loses only its meta, which is better than a manifest the reader would refuse. Import validates every value as hostile: `hidden` must be the boolean `true`, `role` must be in the vocabulary, `meta` must be an object, and `restore_info` re-checks role and meta and drops what fails, so a forged manifest cannot set an out-of-vocabulary role, a huge meta or hide a visible item (`media.ingest` never hides an item that was already visible). Role and meta are applied only when the import created the item. Checked by exporting a scene with a hidden cover and a model carrying role and meta, importing into an empty data folder (cover hidden, role and meta restored) and by hand-edited manifests (hostile role, meta and hidden ignored, no failure). The one difference seen in a round trip was already there: `_member_name` appends the stored extension to a renamed item's name.

### app/services/projects.py · todo, files a document does not name
- refers-to: app/services/projects.py :: export, _import_archive
- kind: todo
- logged: v0.4.0 · 2026-11-01

Export packs the files a document names with `$media`, plus the cover. A converted GLB's `meta.sourceId` points at a hidden FBX original that no document names, so an exported scene carries the GLB and its meta but not the FBX, and after an import into another library the planner's FBX-original lookup finds nothing and says so (see the planner entry). Packing the item a `sourceId` names, and bringing it in hidden on import, is a small addition to `export` and `_import_archive` that this build left out because the brief did not ask for it; the orchestrator should decide whether the FBX-only mesh tool needs it to survive a share.

---

## v0.2.0 verification fixes {#v020-fixes}

### app/services/generation.py · Pass.submit, Pass.send
- refers-to: app/services/generation.py :: Pass.submit, Pass.send (stage "sending", sendAttempt, sendAttempts)
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The end-to-end verifier scripted four 500 answers at submit and saw "Waiting in queue" for twelve seconds, which claimed fal had accepted the request. The job now says stage `sending` with `sendAttempt` 1 before the first POST and the next attempt number before each retry (`sendAttempts` is SUBMIT_TRIES), and only switches to `queued` (clearing both counters) once the provider returns handles. The window reads them to say "Sending to fal, attempt 2 of 4".

### app/services/generation.py · Pass.fetch duplicate notice
- refers-to: app/services/generation.py :: Pass.fetch (media.add_generated created flag)
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The library stores content once (media ids are content hashes), so a provider result byte-identical to an earlier file resolves to the earlier item and keeps its first job. The job still succeeds with that id, but no new card appears in the feed. The engine now raises a warning event saying the file is already in the library and is shown under the earlier run. A second reference per job (so the run can show its own card) is a library change for Phase 7.

### app/services/generation.py · Pass.collect outputs.pick
- refers-to: app/services/generation.py :: Pass.collect (outputs.get("pick") == "first"); catalogue data mesh.json hunyuan-3d-3-1-rapid
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Some providers name one result under several fields (Hunyuan 3D 3.1 Rapid: `model_urls.glb`, `model_glb`, `model_obj`), so extracting every path could save a GLB and an OBJ for one mesh. A model's `outputs.pick: "first"` keeps only the first file found in path order. The same catalogue fix marked nine image-to-3D routes `prompt: false` because their schemas have no prompt field.

---

## F2 v0.3.0 fixes {#f2-v030-fixes}

### app/catalogue/validate.py, vocab.py, data/image.json, data/utility.json · inputs.mask.edit
- refers-to: app/catalogue/validate.py :: _inputs; app/catalogue/vocab.py :: MASK_EDITS; app/catalogue/data/image.json :: gpt-image-2-5-flare, gpt-image-2-5-sunburst, gpt-image-2, gpt-image-1-5, ideogram-4-5; app/catalogue/data/utility.json :: flux-pro-erase, finegrain-eraser, ideogram-object-removal
- kind: rationale
- logged: v0.3.0 · 2026-11-01

D2-07: the window chose the mask colour with a regular expression over the model's free-text `note`, so rewording a note could flip a mask silently. The catalogue now says it as data: `inputs.mask.edit` is `white` when the painted area is white in the mask file and is what the model replaces, `black` when the model treats black as the edit area. `validate._inputs` refuses any other value, and the key on any input but `mask`, with a problem (the entry is skipped like any other problem), and records a note for a `mask` input that has no `edit`. `GET /api/models` already deep-copies `inputs` whole (`WINDOW_KEYS`), so the key reaches the window as `inputs.mask.edit` with no change in `catalogue/__init__.py`; the planner never reads it. The schema amendment is in the sidecar `CAT_00_SCHEMA.md`.

Values come from each endpoint's own field text, fetched unauthenticated from `https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=<endpoint>` on 2026-11-01 (they match the copies saved under `build/v020/raw/`), plus the llms.txt of the Ideogram 4.5 edit model:

| Model | Endpoint and field | Provider text (short) | edit |
| --- | --- | --- | --- |
| gpt-image-2 | openai/gpt-image-2/edit, mask_url | white marks regions to edit, black marks regions to keep | white |
| gpt-image-2-5-flare | openai/gpt-image-2.5/flare/edit, mask_url | same text | white |
| gpt-image-2-5-sunburst | openai/gpt-image-2.5/sunburst/edit, mask_url | same text | white |
| ideogram-4-5 | ideogram/v4.5/edit, mask_url | black edits, white preserves (llms.txt says the same) | black |
| flux-pro-erase | fal-ai/flux-pro/v1/erase, mask_url | white (255) marks pixels to erase | white |
| finegrain-eraser | fal-ai/finegrain-eraser/mask, mask_url | white (255) indicates areas to erase | white |
| ideogram-object-removal | fal-ai/ideogram/object-removal, mask_url | white pixels are removed, black preserved | white |
| gpt-image-1-5 | fal-ai/gpt-image-1.5/edit, mask_image_url | "indicates what part of the image to edit", no colour | not set |

`gpt-image-1-5` is left without the key on purpose. Neither the OpenAPI text nor llms.txt says which colour marks the edit area (OpenAI's own API uses transparency, not black or white), and the catalogue rule is that a value that cannot be confirmed is left out. Its note used to say "The mask is white where the edit happens", which nothing in the provider material backs; that sentence is replaced by a statement that the page does not say. The loader records the missing key as a note (`report()['notes']`). Only the three utility models are offered on the `remove-region` page; the five image-page models take a mask only where the Create Image page offers one. Catalogue count after the change: 112 models, 0 rejected.

### app/services/media.py, app/routers/media.py · hidden import
- refers-to: app/services/media.py :: _place, ingest, import_path, import_upload, set_cover_upload; app/routers/media.py :: import_media, _import_paths, _import_uploads
- kind: rationale
- logged: v0.3.0 · 2026-11-01

D2-08: the mask for Remove a region was imported visibly and flagged hidden afterwards, so an open library grid could show it for a moment. `POST /api/media/import` now takes `hidden`: the query `?hidden=1` (any request type, used with multipart) or a JSON body field `hidden` (boolean next to `paths`; anything but a boolean is 400 `invalid_request`). The flag reaches `media.ingest`, `import_path`, `import_upload` and `_place` as the keyword `hidden` (default false, so the import job kind and project import are unchanged). A new item is inserted with `hidden = 1` in the same INSERT and no `library` event is sent for it, so no grid ever hears of it; the reply item says `hidden: true`. A soft-deleted item imported hidden is restored hidden, also without an event (a visible restore still sets `hidden = 0` and sends `added`, as before). An item that is already live is returned untouched whatever the flag says, so a hidden import never hides an item the person can see (checked for multipart and for paths: reply `hidden: false`, a later read `hidden: false`, no event). Hidden items are listed only by `GET /api/media?hidden=1`.

`set_cover_upload` had the same flash (cover imported visibly, then flagged, with an extra `changed` event for the cover item); it now ingests with `hidden=True`, so a cover is born hidden and that event is gone. Behaviour for a cover whose bytes equal an item that is already live is unchanged (the existing item is used as is).

Open: a visible import of a picture that already exists hidden returns the hidden item and leaves it hidden (the rule above, applied the other way). Saving a frame visibly after the same frame was imported hidden ("Turn into video") would therefore show nothing in the grid. Un-hiding on an explicit import would belong in `import_path` and `import_upload` only, because project import and generation also go through `ingest`; it was not asked for and is not changed here.

### app/services/characters.py, app/services/media.py, app/routers/characters.py · the character's image survives its source (private copy)
- refers-to: app/services/characters.py :: create, delete, image_id, full_image; app/services/media.py :: copy_hidden, discard; app/routers/characters.py :: read_image
- kind: rationale
- logged: v0.3.0 · 2026-11-01

D2-04: a character stored the picked picture's media id and nothing else, so deleting that picture (and, after 30 days, the purge) left a character whose full image could not load. Chosen: copy at creation, not a purge guard plus a route that serves soft-deleted files. Reason: every user of `Character.imageId` goes through live library rows. The planner reads a mention's reference with `media.get`, the upload step with `media.live_row`, and `/media/{id}/file`, `/thumb` and the lightbox do the same. A purge guard would have kept the full image viewable, but an `@name` mention would still have failed with "no longer in the library" once the source was deleted, and the planner is not this side. A private copy keeps all of those working with no window change and leaves delete, trash and purge rules for every other item alone.

`characters.create` calls `media.copy_hidden(source, image_id(character_id))` before the job and the row. The copy is a new library row: id `sha256("character-image:" + character id)[:32]` (32 hex characters like every id, and recognisable as `image_id(character.id)`), the source's name, kind, mime, size, dimensions and extension, `source = 'import'`, no job, no prompt, `hidden = 1`, and no `library` event. The file is a hard link to the source's file where the file system allows it (library files are never rewritten in place, so a link is as good as a copy and costs nothing on the event loop, where the route runs on purpose, see the create entry above), else a chunked copy through a temporary file. `Character.imageId` is the copy's id; the avatar is cropped from the copy. Deleting the source (the soft delete, or the purge, which removes only the source's own name for the file) does not touch the copy. If the job or the insert fails after the copy, the copy is discarded.

`characters.delete` calls `media.discard` (thumbnails, the file, then the row; a file that cannot be removed leaves a soft-deleted row for the purge) only when `image_media_id == image_id(character.id)`, so a character made by an earlier build that points at a shared library item never deletes that item. Two characters made from one picture get two copies.

New route `GET /api/characters/{id}/image`: the full image, `Content-Type` from the row, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, immutable cache (the file never changes). 404 `character_not_found`, or 404 `file_missing` when the file is gone. It reads the media row without the `deleted_at` filter, so a character from an earlier build whose source is only soft-deleted still gets its image; once such a source is purged nothing is left to serve. There is no migration for those characters: v0.3.0 is unreleased and they keep the old behaviour.

Effects to know: the copy shows in `GET /api/media?hidden=1` (no window view asks for hidden items); `imageId` is no longer the id of the picture the person picked, so a window check that compares a reference-deck image id with `imageId` (`ui/create/page.ts` characterPlan, `taken.has(c.imageId)`) no longer sees them as the same picture and the same picture can be sent twice, once from the deck and once from the mention. This supersedes the sentence in the create entry above that a rebuild of a missing avatar fails after the source is deleted, and the "survive deleting their source image" line in the characters todo: they now survive in full for characters made from this build on.

### app/services/mediatypes.py · sog
- refers-to: app/services/mediatypes.py :: MIMES, detect
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`.sog` (the bundled Spatially Ordered Gaussians archive: a ZIP holding `meta.json` and WebP images) is detected by the ZIP signature plus the extension, the same way `.usdz` and `.spz` are: kind `splat`, ext `sog`, MIME `application/octet-stream` (no registered type exists). A file named `.sog` that is not a ZIP stays `other`. The archive is not opened, so a ZIP that is not a SOG imports as a splat and fails later in the viewer. The unbundled form (a `meta.json` beside WebP files) is a folder, not one file, so it cannot be imported as media.

### Checked here (container, Linux x86_64, Python 3.13, scratch engine on port 8552)
- refers-to: the four entries above
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`--selfcheck`: catalogue 112 models, 0 rejected; `GET /api/models` showed `inputs.mask.edit` on seven models and none on gpt-image-1-5; the validator refused a grey value and the key on `sourceImage`, and noted the missing key. Hidden import: a multipart file with `?hidden=1` came back `hidden: true`, was absent from the default list, present in `?hidden=1`, and an event stream captured during the run carried no `added` event for it; a hidden import of a picture that was already visible (multipart and paths) left it visible with no event; a paths import with `hidden: "yes"` answered 400; a soft-deleted picture imported hidden came back hidden with no event. Character: created from a PNG, `ready` after the job, `imageId` differs from the source, `GET /characters/{id}/image` returned the source's bytes; the source was deleted, its `deleted_at` moved 40 days back in the scratch database and the engine restarted so the startup purge ran: the source row and file were gone, the copy row and file stayed, the full image, the avatar and `/media/{imageId}/file` still answered 200; deleting the character removed the copy. SOG: a ZIP named `.sog` imported as `splat` (stored as `.sog`), a text file with the same name as `other`. Not run: Windows and macOS (hard link fallback to a copy, `os.replace` over open handles), the window.

---

## F4 v0.3.0 fixes {#f4-v030-fixes}

### app/services/projects.py · importing the same file again (D-11)
- refers-to: app/services/projects.py :: _import_archive, _free_title, MAX_SUFFIX
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Importing a `.fcrft` whose name is already a project used to add a second project with the same name. The new project now takes the first free name of the form `<name> (2)`, `(3)` and so on: names are compared case-insensitively against every project, a trailing ` (n)` on the incoming name is dropped before counting (so a file called `Chase scene (2)` becomes `Chase scene (3)`, not `Chase scene (2) (2)`), the stem is cut so the whole name stays within `MAX_NAME`, and the search stops at 9999 (then the plain name is used, as before). The reply is the project as before plus `copyOf`: the name the file asked for when the stored name differs, else `null`. The window reads it (`ui/projects/open-project.ts`) and toasts that the file was added as a copy.

Not covered: two imports of one name running at the same moment can both pick the same free name, because the name search and the insert are not one transaction. The engine takes one import at a time from the window; a second client doing it in parallel is not guarded.

### app/services/projects.py · what an import error may echo (D-13)
- refers-to: app/services/projects.py :: _check_manifest, LATER_KINDS, _shown
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

The open-project error used to put the manifest's `kind` text into the message, so a file could print any string of its choosing (a path such as `../../etc`) in a dialog that looks like formcraft's own wording. Now only a known name is ever spoken: `storyboard` opens (and from v0.4.0 `scene` does too, so it is no longer in the list that follows); `canvas`, `board` and `edit` (the kinds later builds will read) say "This is a Canvas project, which this version of formcraft cannot open yet."; anything else says "This file holds an unknown project kind, which this version of formcraft cannot open." and a `kind` that is not text at all stays "its manifest has no project kind". Entry and member names that do appear in a message (they come from the zip directory, so they are also file text) go through `_shown`: control characters become `?`, a double quote inside becomes a single quote, the name is wrapped in double quotes and cut to 60 characters with `...`. Error clauses that follow "because" or ":" start in lower case.

### app/services/projects.py · documents refer to files by id only (D-15)
- refers-to: app/services/projects.py :: foreign_ref, encode_doc, _import_archive, create, replace
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

A document is a JSON tree and every `{"$media": value}` object in it is a reference to a library file that the window turns into `/api/media/<value>/file`. `_ref_nodes` already skipped references that were not 32 lowercase hexadecimal characters, so a file holding `{"$media": "../../../etc/passwd"}` imported with 200 and the document unchanged, and the window then built a request from that text. `foreign_ref(doc)` now walks the tree (breadth first, no recursion, like `_ref_nodes`) and is true for any `$media` that is not such an id (a path, a number, a list, an empty string). `encode_doc` refuses it with 400 `invalid_document` ("A project document can refer to library files only by their ids."), which covers `POST /api/projects` and `PUT /api/projects/{id}`; import checks right after reading `project.json` and answers 400 `invalid_project_file` ("the project document refers to a library file by something that is not a file id") before any media is brought in, and then encodes with `checked=True` so the walk is not repeated. It rejects instead of removing the reference: removing would hand back a project that silently lost a clip, and nothing formcraft writes ever holds such a value. The window side (a model that accepts any string as an id) is F3's.

### app/services/library.py · prompt history key
- refers-to: app/services/library.py :: prompt_history
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Kept after the orchestrator withdrew the verifier's item (the change was already in): rows now collapse when the model, the prompt trimmed of spaces, tabs and line ends, and the options (key order ignored, values compared as JSON) are the same, and stay apart when any option value differs. The most recent run represents the group, as before; `total` counts groups. The router did not change.

### Checked here (container, Linux x86_64, Python 3.13, scratch engine on port 8554)
- refers-to: the entries above
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Import of `Chase scene.fcrft` (the project already existed) three times in a row answered 200 with names `Chase scene (2)`, `(3)` and `(4)` and `copyOf: "Chase scene"` each time. `doc_ref_traversal.fcrft` (the verifier's file) answered 400 `invalid_project_file` with the wording above and added no project; `unknown_kind.fcrft` answered 400 with the unknown-kind sentence and no raw text. `PUT /api/projects/{id}` with `{"$media": "../../../etc/passwd"}` and with `{"$media": 5}` inside a list answered 400 `invalid_document`; `POST /api/projects` with `{"$media": "../etc"}` the same; a 32-hex id was accepted (200). Prompt history: identical prompt, model and options collapsed to one row, a changed option value kept two. Not run: a second client importing in parallel.

---

## Release fixes v0.3.0 {#release-v030}

### app/services/media.py · delete, _drop_orphan_cover
- refers-to: app/services/media.py :: delete, _drop_orphan_cover
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The regression run (D4-01) found that deleting a 3D object or world left its generated cover as a live hidden item in the Hidden view. Delete now reads the item's cover first and, when that cover is hidden and no live media, folder or project still uses it as a cover, soft-deletes it too (no library event, because a hidden item never showed). A visible picture chosen as a cover is never touched. Checked on a scratch engine: a GLB with an uploaded cover, then delete: the hidden list went from the cover to empty.

---

## S5 v0.4.0 engine checks {#s5-v040}

### Checked here (container, Linux x86_64, Python 3.13, scratch engines on 8545, provider mock on 8575 to 8579)
- refers-to: the v0.4.0 entries above
- kind: explainer
- logged: v0.4.0 · 2026-11-01

`python formcraft_engine.py --selfcheck` exits 0 with `routes` 45, `catalogue` 112 models and 0 rejected, and `video_encode` `{engine: true, encoder: "libx264"}` (this box has a system ffmpeg 6.1.1 on PATH with libx264). `app/core/config.py` still says `VERSION = "0.3.0"`: the version sites are the orchestrator's.

Media: PATCH role (set, null clears, invalid 400), `?role=` filter, meta (list 400, null 400, 70 KB 413, 60 KB stored, `{}` replaces the whole object). Migration 4: a schema-3 database with rows was opened by the engine, a backup was written, old rows read `role: null`, `meta: {}`.

Scene projects: create, list `?kind=scene`, get, replace and patch with a 2,000-object document (about 477 KB); `canvas` 400; a foreign `$media` 400. Export packed the three referenced files nested in `objects[].asset` and `timeline.strips[].source`. Import into an empty data folder through the JSON path and through multipart: identical document and ids, hash-equal files, hidden cover, role and meta restored, a second import named "(2)" with `copyOf`. Hostile `.fcrft` files were refused (`../`, absolute and drive paths, symlink, unexpected member, duplicate name, newer version, unknown kind, `canvas`, bad `$media` in an object and in a strip, a document that is not an object, no manifest, NaN, a 33 MB document 413, a zip bomb member 413, not a zip); hostile role, meta and hidden in a manifest were ignored.

Cover: PNG and WebP accepted, the same bytes twice, replacement (the old hidden cover gone, one left), 3000 px reduced to 2048 with metadata gone, JPEG 415, junk 400, over 8 MB 413, pixel bomb 400, non-multipart 415, unknown project 404, no file field 400, PATCH to a visible cover drops the hidden one, delete drops it, a cover shared by two projects survives until both are gone; the event stream showed `collection project added, changed, changed, removed`.

Encode, libx264 path: 1280 by 720, 30 fps, 90 frames in nine PUTs of ten; finish answered `Media` (video, "Hill scene take 1.mp4", import, visible, 1280 by 720, 3.0 s). ffprobe: h264 High, yuv420p, 30/1, 90 frames, bt709 tags, box order ftyp, moov, free, mdat. Colours within about 2 of the source. Engine RSS 69 to 76 MB after 332 MB went through. Refused: odd width, fps 0, frames 0, a string width, 8000 px (400); a ragged body (400, nothing piped), chunked (411), empty body (400), a 91st frame (400), an early finish (409). Cancel left no part file and no ffmpeg; cancel twice answered the same; a third session 429; a client disconnect killed the session; `kill -9` of ffmpeg gave 500 `encode_failed`; idle expiry with `FORMCRAFT_ENCODE_IDLE_SEC=3` (a session still receiving frames stayed alive); cancel during an upload gave that request 409 `encode_cancelled`; a second concurrent PUT 409 `frames_in_progress`; SIGTERM of the engine killed ffmpeg and left no part files. Encoder rule: the real family LGPL ffmpeg 7.1.5 (downloaded with `FORMCRAFT_FFMPEG_AUTO=1` and a scratch `XDG_DATA_HOME`) offers only h264_nvenc, h264_vaapi and h264_v4l2m2m, none of which starts here, so `videoEncode` was `{engine: false, encoder: null}` and `POST /scene/encode` was 409 `no_video_encoder`; a shared-folder wrapper around the system ffmpeg was refused too; with no ffmpeg at all the 409 said formcraft has no ffmpeg yet.

Mesh inputs (provider mock): all four `mesh.json` models plan. `hunyuan-3d-3-1-part` (FBX only): an FBX direct, a hidden FBX, a GLB with its FBX original (the original is substituted), a GLB without one (a clear message with the converted-from note), an image or a splat (a kind message). `smart-topology` takes GLB and refuses FBX. `tripo-segment` and `tripo-remesh` take GLB, FBX and the others. Generated through the mock: every job succeeded, the mock reported no violations, and for the part-split model with a GLB chosen the uploaded file was the FBX original and its URL was in `input_file_url`.

Not run: libopenh264, VideoToolbox, Media Foundation, NVENC, QSV and VAAPI encoding; macOS and Windows; a frozen build; a live fal call. Gaps worth knowing: fal's upload limit is 90 MB while the catalogue's `maxMB` for the mesh tools is 100, 150 or 200 (documented earlier, unchanged); `smart-topology` needs the window to set its `inputFileType` to `obj` for OBJ files; an FBX original referenced only through `meta.sourceId` is not packed into a `.fcrft` (see the projects todo).

---

## F5 v0.4.0 fixes {#f5-v040}

Agent F5 (fix pass of the second v0.4.0 verification, D1). Engine side: D-02 and D-03. Every change to an existing file is a single-region hand Edit. No new file. Proved on a scratch engine on port 8661 with the fal mock on 8662 to 8666 (scratch data folders, a dummy key), with the window driven by Playwright Chromium.

### app/services/mediatypes.py · _ascii_fbx, detect
- refers-to: app/services/mediatypes.py :: _ascii_fbx, detect
- kind: rationale
- logged: v0.4.0 · 2026-11-01

D-02: the FBX original was stored with kind `other`, so every 3D check refused it (`media_kind`: "must be a 3D model; 'hero.fbx' is another kind of file") and the planner, which only follows `meta.sourceId` to an item of kind `model`, then said the original "is no longer in the library". Cause: `detect` knew only the binary header (`Kaydara FBX Binary`). The test file `hero.fbx` is an ASCII FBX (first line `; FBX 7.5.0 project file`, written by Assimp), and ASCII FBX is a normal export option in Blender, Maya and 3ds Max; such a file fell through to the extension fallback, which gives `other` and the stored extension `bin`. `_ascii_fbx` accepts a head (after an optional byte order mark and blank space) that starts with `; FBX ` and says `project file` in its first 64 bytes, or any comment-led head that holds a `\nFBXHeaderExtension:` line in its first 8 KB and is printable text. A file named `.fbx` with some other content is still `other`. The mime stays `application/octet-stream` (the extension table is unchanged) and the stored `ext` is `fbx`, which is what the planner's `_model_ext` reads. Checked: `hero.fbx` and `moves.fbx` import as `model`, a text file named `fake.fbx` imports as `other`.

### app/services/media.py · reclassify_models
- refers-to: app/services/media.py :: reclassify_models; app/main.py :: lifespan
- kind: rationale
- logged: v0.4.0 · 2026-11-01

Items imported before the fix are stored as `other` with `ext = 'fbx'`. This is a correction on start, not a schema migration: a migration would bump the schema (a backup copy, and an older formcraft would refuse the database with `SchemaTooNew`), and the data it fixes is a single flag. `reclassify_models` runs once per start in the executor next to `sweep_partials` (one line in `main.py`): it reads the 500 newest live rows of kind `other` with ext `fbx`, re-runs `detect` on the first 64 KB of each stored file, and for those that now read as a model sets `kind = 'model'` and publishes a `changed` event. The stored file keeps its `.bin` path (the path is not used to serve or to classify). A row whose file is missing or whose content is still not FBX is left alone. Checked on a data folder that held the old `other` item: after a restart the same id reads `model` and the plan from it succeeds, and the same plan from the GLB succeeds.

### app/planner/inputs.py, app/services/media.py · _original, linked_original
- refers-to: app/planner/inputs.py :: _original; app/services/media.py :: linked_original
- kind: rationale
- logged: v0.4.0 · 2026-11-01

D-02, second half: choosing the GLB for the FBX-only part-split model. `_mesh_source` already swaps a GLB for its original when the GLB's type is not taken by the model; the swap failed only because the original was not a `model`. With the classification fixed it works from `meta.sourceId` alone. `_original` now also looks the other way: a live 3D item whose `meta.glbId` is the chosen GLB's id (`linked_original`, one query on `json_extract(meta, '$.glbId')`, newest first, never the item itself, any SQLite error answers none). The window writes the link in two separate requests, `sourceId` on the GLB and `glbId` on the hidden FBX, and two of its paths (`mesh-tools.fromFbx`, the scene drop in `ui/scene/presets/drop.ts`) go on to the second request even when the first failed; a later PATCH of the GLB's `meta` also replaces the whole object. Either leaves only the `glbId` side, and the tool is no longer stranded by it. A GLB with no original in either direction still gets the clear message, and a deleted original still reads "no longer in the library". Proved through the mock: `hunyuan-3d-3-1-part` planned and run from the GLB (the upload was `hero.fbx`, the request `fal-ai/hunyuan-3d/v3.1/part` with `input_file_url`, no schema violation, job succeeded), from the FBX directly (same request), from a GLB whose own `sourceId` was removed (reverse link), and `hunyuan-3d-3-1-smart-topology` from the same GLB (takes the GLB itself) and refused for the FBX.

### app/services/media.py · _place, _reveal
- refers-to: app/services/media.py :: _place, _reveal
- kind: rationale
- logged: v0.4.0 · 2026-11-01

D-03: a visible import whose bytes equal a hidden item returned the hidden item (ids are the content hash), so the Capture in the Scene studio said "Saved to the library" for a file that never showed (the Generate box had saved the same camera frame hidden a moment before). `_place` now unhides it: a live existing row that is hidden, imported with `hidden` false, goes through `_reveal`, which sets `hidden = 0`, takes the new name (a hidden item's name was never shown, so the name the person gave wins), sets `created_at` to now (it arrives at the top of the date order like any new file), publishes `library added` (the window lists a new visible item on `added`, a `changed` event for an item it does not hold is not enough) and the folder and tag collection `changed` events that `update(hidden=...)` already sends, and answers the item with `created` false (nothing was copied; role and meta are kept). A hidden import never hides a visible item. Checked what relied on hidden items: a project cover (the cover endpoint re-encodes, so the check imported the stored cover bytes visibly): the item became visible, the project still points at it, and replacing the cover afterwards left it in the library (`_drop_orphan_cover` removes hidden covers only, so a cover the person imported is never removed under them); the Generate working frame: nothing deletes it, the job holds only the uploaded URL; the FBX original: the planner follows the link whether or not it is hidden, and the library then shows the FBX next to its GLB, which is what importing the same FBX visibly asks for; `.fcrft` import skips rows that are already live before it ingests, so it never reaches this path; a generated file that equals a hidden item now shows (the "already in your library" warning still holds). End to end in the window: Generate then Capture of the same view, the second `POST /api/media/import` answered the same id with `hidden: false`, the review said saved, the library list gained the file.

### Checked here (container, Linux x86_64, Python 3.13)
- refers-to: the entries above
- kind: explainer
- logged: v0.4.0 · 2026-11-01

`python formcraft_engine.py --selfcheck` exits 0 (45 routes, 112 models, 0 rejected); `python -m compileall app` clean. Not run: a binary FBX from a real exporter (none in the container; the binary branch of `detect` is unchanged), a real fal call, macOS and Windows.

---

## E1 v0.5.0 engine {#e1-v050}

### app/services/projects.py · canvas and board kinds
- refers-to: app/services/projects.py :: KINDS, LATER_KINDS
- kind: rationale
- logged: v0.5.0 · 2026-11-01

`KINDS` is now `("storyboard", "scene", "canvas", "board")` and `LATER_KINDS` keeps only `edit`. Nothing else changed: the service looks at a kind only in `check_kind` and the import manifest check, and `_ref_nodes` and `foreign_ref` already walk every dict and list, so `{"$media": id}` objects at any depth of a `CanvasDoc` or `BoardDoc` are checked on write, packed on export and rewritten on import. The 32 MB document cap stays. Checked on a scratch engine (port 8741, `FORMCRAFT_DEV=1`): create, list `?kind=`, get, replace, patch cover, export (PNG, PNG and MP4 packed from nested references) and import into an empty data folder (documents equal as JSON, media present and hash-equal, cover restored); `edit` is 400 `invalid_kind` on create and "cannot open yet" on import, an unknown kind the generic sentence, a foreign `$media` 400, a non-object document 400.

### app/services/maskvideo.py · render
- refers-to: app/services/maskvideo.py :: render, _prepare, _fps, _count, _rate_text; app/routers/media.py :: mask_video, MaskVideoBody
- kind: rationale
- logged: v0.5.0 · 2026-11-01

`POST /api/media/mask-video {videoId, maskId, invert}` answers the `Media` of a hidden MP4 named "<video stem> mask.mp4" (source `generated`). Size comes from the library video (rotation-aware `ffmpeg_run.probe`), frame rate from the first stream's `avg_frame_rate` (else `r_frame_rate`, capped at 120, written as an exact fraction such as 24000/1001), frame count from the packet count (else duration times rate). The mask is flattened over black (so a transparent PNG with opaque white strokes reads white where painted), turned to grey, resized bilinear to the video size, inverted when `invert` is true, then held with `-loop 1` for exactly that many frames. White therefore means "edit" when `invert` is false and the caller asks for black by sending true. Codec is `mpeg4` (MPEG-4 Part 2, `-q:v 2`, yuv420p, faststart), which the family LGPL ffmpeg carries when it has no H.264 encoder; the service never tries H.264. After encoding it reads the file back and refuses (500 `mask_video_failed`, nothing added) when size or frame count differ from the source. Two renders at a time (semaphore); timeout is 60 s or one second per 10 frames. Limits: 8192 px an edge and 36000 frames (413 `video_too_large`). Errors: 400 `invalid_request` (types), 404 `video_not_found` and `mask_not_found`, 400 `not_a_video` and `not_an_image`, 400 `invalid_mask`, 400 `video_unreadable`, 409 `no_ffmpeg`. Identical inputs give identical bytes and so the same library item. Checked: 3 s 1280x720 30 fps and 3 s 720x1280 30 fps clips gave mpeg4, same size, 30/1, 90 packets, 3.0 s, and a frame showed the white ellipse (edit) and, for the inverted transparent mask, black over the painted box and white elsewhere; a 642x362 24000/1001 clip kept size, rate and 48 frames; a truncated file was 400; with no ffmpeg on PATH the route was 409. Not run: a build without the `mpeg4` encoder (none exists in the standard LGPL set), a clip over 15 minutes.

### app/services/maskvideo.py · frame
- refers-to: app/services/maskvideo.py :: frame; app/services/ffmpeg_run.py :: frame_at; app/routers/media.py :: read_frame, FRAME_CACHE
- kind: rationale
- logged: v0.5.0 · 2026-11-01

`GET /api/media/{id}/frame?t=` answers a PNG at the video's own width (up to 8192). `t` is clamped to 0 and to one and a half frame periods before the end, because an input seek past the last frame yields no frame. `ffmpeg_run.frame` falls back to time zero on failure, which would silently show the wrong picture, so a separate `frame_at` has no such fallback; the service retries a little earlier (0.1, 0.3, 1.0 s) before giving 500 `frame_failed`. Not a video 400 `not_a_video`, unknown id 404, `t` that is not a finite number 400, no ffmpeg 409. Cache-Control is `private, max-age=120`: the file is content-addressed, but the brief asked for brief caching and a frame is cheap to re-make. Checked at 0, 1.5, 99 and -5 seconds on a 3 s clip (all 200, 1280x720, the last two distinct from the first).

### formcraft_engine.py · route count
- refers-to: formcraft_engine.py :: --selfcheck routes
- kind: explainer
- logged: v0.5.0 · 2026-11-01

`routes` counts OpenAPI paths and is computed, so no code changed: the two new paths (`/api/media/mask-video`, `/api/media/{media_id}/frame`) take a healthy build from 45 to 47. Run: `--selfcheck` printed 47 routes, app ok.

---

## V1 v0.5.0 catalogue: video background change and video region removal models {#v1-v050}

Eight entries added to `app/catalogue/data/video.json`; the engine loads 120 models with 0 rejected. Sources were fal's own model search, each endpoint's OpenAPI schema and its `llms.txt` price text, read 2026-11-01. The full findings, limits and the models found and not added are in the build record `V1_MODELS.md` (sidecar, not in this tree).

### app/catalogue/vocab.py · INPUTS.maskVideo, PAGES background-change
- refers-to: app/catalogue/vocab.py :: PAGES, INPUTS; app/catalogue/validate.py :: _inputs; app/planner/inputs.py :: _row_ok
- kind: rationale
- logged: v0.5.0 · 2026-11-01

The `mask` input is image-only, so the planner rejected a mask video rendered by the engine (`POST /api/media/mask-video`). A separate generic input `maskVideo` (media kind video) keeps both kinds typed, and its polarity lives at `inputs.maskVideo.edit`, validated like `inputs.mask.edit`. The page key `background-change` is new; `remove-region` now holds image models (`sourceImage` and `mask`) and video models (`sourceVideo` and `maskVideo`), told apart by `acceptsInput`.

### app/catalogue/data/video.json · background-change models
- refers-to: app/catalogue/data/video.json :: pixverse-swap, wan-2-7-edit-video, happy-horse-video-edit, kling-4-0-edit-video, kling-o3-edit-pro, kling-o3-edit-standard; defaults["background-change"]
- kind: rationale
- logged: v0.5.0 · 2026-11-01

The default is `pixverse-swap` (route fixed to `mode: "background"`, one source video, exactly one reference image, no prompt field). The other five take a required prompt and zero or more reference images; Kling uses fal's `@Video1` and `@Image1` tokens. No model has a duration option and the output follows the source length, so a per-second price quotes one second (`exact` false, the basis says so) and the window scales it by the clip length; Kling 4.0 is billed on input plus output, so twice. Clip limits are in `maxSec` (Wan 2.7 10, Happy Horse 15, Kling O3 15, Kling 4.0 30); minimum lengths and pixel limits that the catalogue cannot enforce are in each entry's note.

### app/catalogue/data/video.json · bria-video-eraser, ltx-2-3-inpaint
- refers-to: app/catalogue/data/video.json :: bria-video-eraser, ltx-2-3-inpaint
- kind: rationale
- logged: v0.5.0 · 2026-11-01

Bria has two routes: with `maskVideo` (`bria/video/erase/mask`) and prompt only (`bria/video/erase/prompt`), clip at most 5 s, 0.14 per second. fal gives no mask colour for it, so `edit` is left out and the validator notes it; the example mask file in fal's schema suggests white is the erased area, which is an observation and is not stored in the catalogue. LTX 2.3 inpaint states white as regenerated, so `edit: "white"`; its output length is `frameCount / frameRate`, so the window must send both; fal does not say how megapixels are counted, so no estimate is shown. Unverified: whether fal accepts the engine's MPEG-4 Part 2 MP4 for a mask video.

### app/catalogue/data/video.json · models found and not added
- refers-to: app/catalogue/data/video.json
- kind: alternative
- logged: v0.5.0 · 2026-11-01

Left out on purpose: video inpainting endpoints whose page names no maker or states no mask polarity (VOID, Wan VACE), the Bria keypoint route (needs point prompts), 4K and older Kling tiers (one line to add later), and edit endpoints that take text only or replace a person rather than the background. Each reason is in `V1_MODELS.md`.

### Plan check against the provider mock
- refers-to: app/planner :: plan; the provider mock in the scratchpad
- kind: explainer
- logged: v0.5.0 · 2026-11-01

All nine planned requests (six background, two Bria routes, one LTX) were posted to a copy of the mock and validated against the fal OpenAPI input schema: status IN_QUEUE, no errors, no unknown fields, no nulls. Bria with neither mask nor prompt and Kling 4.0 with no prompt are refused by the planner.

### app/catalogue/data/video.json, app/catalogue/validate.py · lengthTiers, minSec, minSidePx (F2 v0.5.0)
- refers-to: frontend/src/ui/tools/background-change/prompt-box.ts `scaleCost`, `tooSmall`
- kind: decision
- logged: v0.5.0 · 2026-11-02

The planner quotes per-second prices for one second, ceiled to the cent, which the page cannot scale without error, and per-video prices that depend on clip length had no data at all. `price.lengthTiers: [{overSec, factor}]` is the machine-readable form (PixVerse Swap `[{5, 2}]`, Kling 4.0 `[{0, 2}]`; sources are the entries' existing fal price pages). `inputs.sourceVideo.minSec` and `minSidePx` carry the minimums that were only in notes (Wan 2 s; Happy Horse 3 s and 320 px; Kling 4.0 3 s and 700 px; Kling O3 3 s and 720 px). The planner ignores all three; the page reads them. `validate.py` checks the shapes. Bria Video Eraser `maxSec` is 4.9 (fal: "less than 5 s"). Engine selfcheck: 120 models, 0 rejected.

---

## W1 v0.6.0 engine: world assets, world completion, starter pack {#w1-v060}

### app/services/worlds.py, generation.py · a finished world keeps every asset
- refers-to: app/services/worlds.py :: describe, keep, seal; app/services/generation.py :: Pass.collect, Pass.keep_world
- kind: rationale
- logged: v0.6.0 · 2026-11-02

R-AM1-05. Until 0.5.0 the runner saved only `assets.splats.spz_urls.full_res`; the catalogue's `extra` URLs (500k, 100k, collider, panorama) were read into the job payload and then dropped. Now `collect` stores `describe(raw)` in `remote.world` at the first collect (world id, `metric_scale_factor`, `ground_plane_offset`, caption, the URL of each part, the real credits of the operation) so a resumed job needs no second result call. After the visible item is saved, `keep_world` downloads every other part as a hidden library item (`media.add_generated(..., hidden=True)`, through `provider.download`, so the same public-address, redirect and no-key rules apply), then `seal` writes `meta.world = { worldId, scale, groundOffset, caption, collider, pano, splats: { full, 500k, 100k } }` on the visible item. `splats` includes the visible item's own size. The thumbnail is stored as a hidden image and made the world's cover (the library card shows it). Each hidden part carries `meta = { worldOf: <visible id>, worldPart: "500k"|"100k"|"collider"|"pano"|"thumb" }`.

Null-safe: `scale` and `groundOffset` are `null` when the provider sends none (worlds before late 2025) or sends a non-finite or non-positive scale; the window treats null as 1 and 0. A missing part is `null` (collider, pano) or absent (a size). The window must read `meta.world` defensively and must merge, not replace, `meta` when it PATCHes (the PATCH replaces the whole object).

A part that cannot be downloaded never fails the job: the world was paid for and the visible item is saved. The job still succeeds; one warning event says how many parts are missing and why, and that Complete fetches them. Progress of this stage is not reported by bytes (the parts are 3 to 50 MB).

If `full_res` is missing but `500k` or `100k` exists, `WorldLabsProvider.result` copies the best available size into `full_res` (and sets `_primaryFrom`) so the catalogue path finds a file; `describe` then does not list a `full` size and `meta.world.splats` names the real size under its real key.

### app/services/media.py · hidden parts follow their world
- refers-to: app/services/media.py :: add_generated, delete, _drop_world_parts
- kind: rationale
- logged: v0.6.0 · 2026-11-02

`add_generated` gained `hidden`. Deleting a world moves every hidden item whose `meta.worldOf` is that world to the trash too (same 30 day purge). Without this the hidden parts (tens of MB each) would sit in the library forever, because nothing else points at them. Only hidden items are touched, so a visible item the user imported themselves is never removed.

### app/services/worlds.py · POST /api/media/{id}/world/complete
- refers-to: app/services/worlds.py :: start_complete, CompleteRunner, parts_of; app/routers/media.py :: complete_world; app/providers/worldlabs.py :: fetch_world
- kind: rationale
- logged: v0.6.0 · 2026-11-02

The brief says the route "returns the updated Media" and also asks for a real job. Both are kept: the response is the library item (with `meta`) plus `jobId`. `jobId` is `null` and no job runs when `meta.world` already holds a world id, scale, ground offset, caption, collider, panorama and all three sizes; otherwise a `world.complete` job (remote lane, resumable, no auto-download) is created, or the running one for that item is returned. The window follows the job and re-reads the item (a `library changed` event is published when `meta` is written).

The world id comes from `meta.world.worldId`, else from the body `{ "worldId" }`, else from the job that made the item (`remote.handles.world_id`, which `remember` has written since 0.2.0), so worlds made by 0.5.0 are completed without any link. The job calls `GET /marble/v1/worlds/{id}` with the user's key (`fetch_world`, bare or `{world}`-wrapped, `world_id` or `id`), builds the part list, and downloads only what the library lacks. What it already has is found from `meta.world` and from the hidden items' `worldOf` (so a PATCH that wiped `meta` costs no download: the test restored the full `meta.world` with zero new files). Existing non-null values are never overwritten; only gaps are filled. The visible item is assumed to be the full-resolution splat when no size is recorded (the engine has only ever saved `full_res` as the visible item), which avoids downloading it again just to compare hashes.

Errors, as the user reads them: no key is a 409 `provider_not_configured` from the route ("Add your World Labs key ..."), or an `auth` job error if the key is removed while it runs; 404 from World Labs is `not_found` "has no world with that id on this account ... deleted, or made with a different key"; a world with no file addresses is `not_found` "still lists this world but no longer offers its files ... the world already in your library is unchanged"; every missing part failing (expired addresses) fails the job with the first reason; some failing succeeds with a warning; 400 `world_unknown` when no world id can be found; 400 `not_a_world` for a non-splat item; 400 `invalid_world_id`.

### app/services/pack.py · starter pack
- refers-to: app/services/pack.py; app/routers/pack.py; app/pack/manifest.json
- kind: rationale
- logged: v0.6.0 · 2026-11-02

R-AM1-12. The routes follow `W6_PACK_CONTRACT.md` (the consumer wrote it): `GET /api/pack` returns `{ name, version, state: missing|partial|installed, bytes, installedBytes, installing, job, items[] }`, each item the manifest fields (without `files`, urls or hashes) plus `installed`, `bytes` and per-file `files: [{ path, state, bytes, total, error }]`; `ok`, `error` and `problems` report a manifest that cannot be read or entries that were rejected. File states: `installed`, `unverified` (on disk but the engine cannot vouch for it), `partial` (a `.part` file), `failed` (last install error, with code and message), `missing`. `POST /api/pack/install` returns `{ job, jobId, existing }`, body optionally `{ ids: [item ids] }`; a running install is joined, not duplicated; free disk space is checked first (409 `disk_full`). `DELETE /api/pack` removes the installed files (409 while installing). `GET /api/pack/file/{path}` serves an installed file by its manifest path, or an item id's main file; it sends `Cache-Control: public, max-age=31536000, immutable` and an `ETag` of the SHA-256 as the contract says. The immutable header means the window should add `?v=<version>` to these URLs so a new pack version never reads a stale cache entry. The job kind is `pack-install`.

The manifest (`app/pack/manifest.json`, schema 1) is W6's item format. It is validated on every read: item id, `kind` (character, set, sky), `licence` (CC0-1.0 or CC-BY-4.0 only; anything else rejects the item, so a non-commercial asset cannot be listed by mistake), safe relative paths (no `..`, no backslash, no leading slash, no `.part`), 64-hex SHA-256, byte size up to 2 GB, and a download address on `raw.githubusercontent.com` or `github.com/.../releases/download/` over https with no credentials or odd port. Redirects (release downloads go to `*.githubusercontent.com`) are followed by hand up to 5 hops and each hop must be https on `github.com` or `*.githubusercontent.com` and a public address. A rejected item is left out and named in `problems`; the rest stay usable. Two items may share a file only with identical path, hash and size (it is downloaded once). The data is shipped as a file, not Python, so `setup/freeze_backend` and its .bat need `--add-data backend/app/pack;app/pack` like the catalogue folder (not done here: `setup/` is not this side).

Install is a resumable remote-lane job (`pack-install`, 6 hour budget). Files go to `<data>/pack/v-<version>/<manifest path>.part` first. A partial file is continued with `Range: bytes=N-` (`Accept-Encoding: identity` so lengths are honest); the answer must be 206 with a matching `Content-Range` and total, otherwise the file restarts from zero (200, or 416, or a wrong range). A cut connection is retried up to four times with 1, 3, 8 s waits, each time resuming from what reached the disk. The whole `.part` is hashed with SHA-256 after the last byte (not trusted incrementally), and size and hash must both match the manifest; a mismatch deletes the file, records `bad_hash` for it, and never installs it. A file declared larger or smaller than the manifest says is refused (`bad_size`). Nothing is trusted afterwards either: a record in `.state.json` (hash, size, mtime) vouches for an installed file; if the file's size or mtime changed the file is `unverified`, and serving it, or the next install, re-hashes it and deletes it if it differs. A failed file does not stop the others: verified files stay, the job ends `failed` with `pack_failed`, the count and the first reason, and the next install repeats only what is missing. Progress is `bytesDone / bytesTotal` of the files being installed (already installed bytes count as done; a thrown-away file is taken back out), and the job payload carries `pack = { bytesDone, bytesTotal, file, fileIndex, fileCount, stage: downloading|verifying|done }`, updated at most every 0.4 s. A new version installs into its own folder; older `v-*` folders are removed after a fully successful install. Job cancel keeps the `.part` for the next try; an engine restart requeues the job and it resumes (tested: killed at 4.0 MB of 12 MB, resumed with `Range: bytes=4390912-`).

`FORMCRAFT_PACK_MANIFEST` (only with `FORMCRAFT_DEV=1`) points at a different manifest and then allows `http://` addresses on the origins that manifest lists, for the scratch download server in tests. With the variable unset or `FORMCRAFT_DEV` off, the bundled list and the GitHub rule apply.

The shipped list is empty (`items: []`): the sources agent's list had not landed when this was written. With it empty, `GET /api/pack` answers `state: missing` and `POST /api/pack/install` answers 409 `pack_empty`. Superseded the same turn: the list landed from A1 (13 items, see the A1 v0.6.0 section), so these two answers now apply only to an empty or unreadable manifest.

### Checks run (engine on 8762, mock on 8962 to 8966, download server on 8972; scratch copies, nothing of it in the repo)
- refers-to: the scratch mock `W1/mock.py` (World Labs generate, operations, worlds, assets), `W1/packsrv.py`
- kind: explainer
- logged: v0.6.0 · 2026-11-02

World job: a full world (500k, 100k, collider GLB, panorama PNG, thumbnail, scale 2.5, ground offset -0.4, caption) kept 1 visible and 5 hidden items with the exact `meta.world`; a legacy world (full_res only, no semantics) kept null-safe `meta`; a world with no `full_res` made the 500k its visible item. Complete: filled the legacy world after the mock was upgraded (7 new parts, cover set), did nothing when the provider had nothing new, restored a wiped `meta` with no download, reported no key, removed world, gone world, expired parts (one part: success plus warning; all parts: failure), unknown id, non-world. Delete cascade removed all hidden parts. Pack, with a good file (6 MB), a connection cut twice (8 MB, resumed twice by Range), a bad-hash file (thrown away), a missing file (404), a redirect, a shared file, an NC licence and a `../` path (both rejected at load), a tampered installed file (removed on read), a lost state record (re-hashed and kept), cancel then resume (Range), engine kill then resume. No request in the mock log carried a key to an asset host. `--selfcheck`: routes 47 to 51, runners gain `world.complete` and `pack-install`.

---

## A1 v0.6.0 catalogue: rigging and character models, starter pack sources {#a1-v060}

Agent A1 (research). Two entries added to `app/catalogue/data/mesh.json`; `--selfcheck` reports `catalogue: {models: 122, rejected: 0}`. Sources were fal's model search, each endpoint's OpenAPI schema and `llms.txt`, and Meshy's API pages, read 2026-11-02; the findings and links are in `A1_SOURCES.md` in the planning sidecar. Starter pack sources are recorded in `app/pack/manifest.json` (W1's section above) and in LICENSES.md section 16.

### app/catalogue/data/mesh.json · meshy-rigging, meshy-7-1-character
- refers-to: app/catalogue/data/mesh.json :: meshy-rigging, meshy-7-1-character; app/catalogue/vocab.py :: PAGES, defaults
- kind: rationale
- logged: v0.6.0 · 2026-11-02

Meshy is the only family on fal that rigs a humanoid. `meshy-rigging` (page `rig`, input `sourceMesh`, GLB only) routes to `fal-ai/meshy/rigging`; `meshy-7-1-character` (page `character`) routes to the Meshy 7.1 multi-image, image or text endpoint by which inputs are given, with `enable_rigging: true` fixed. Rigging works only on textured meshes (Meshy: "not suitable" for untextured), so the character entry always textures. `pose_mode` defaults to `a-pose` because Meshy's own help says bones misplace when the model is far from a T or A pose. The rigged GLB keeps its embedded textures; `texture_image_url` is never sent because it drops the PBR maps. Defaults: `rig = meshy-rigging`, `character = meshy-7-1-character`.

Not offered: `fal-ai/meshy/rigging/multi-animation` (several clips per call) because the option schema cannot carry a list; no other 3D endpoint on fal has a rig, skeleton or animation field (model-search sweeps, schema scans). Meshy's input limits (GLB, 380,000 triangles, character facing +Z, humanoid) are not enforced by the catalogue; a refusal comes back as a job error and W5 falls back to its own skeleton fit.

### app/catalogue/data/mesh.json · bone names are unverified
- refers-to: app/catalogue/data/mesh.json :: meshy-rigging outputs.paths; frontend ui/scene/make/names.ts
- kind: warning-context
- logged: v0.6.0 · 2026-11-02

Neither fal nor Meshy's API pages publish the bone names of the rigged GLB; the only statement found is the web app's export option ("Skeleton template, such as Mixamo, which is the default"). No rigged file was seen: the mock returns a plain triangle GLB and a live call needs the user's key. The window must read node names at runtime and map them; the first live run should log the names.

### Checks run
- refers-to: the scratch mock `A1/mock.py` (engine on 8761)
- kind: explainer
- logged: v0.6.0 · 2026-11-02

Five requests planned and accepted against the saved OpenAPI input schemas with 0 violations and all jobs `succeeded`: rigging default; rigging with height 1.8 and motion 36 (estimate $0.32); character from text; character from one image with T-pose and PBR; character from an image plus one view. Validator: 0 problems; the only notes are the missing min and max on the height number and on seed (fal gives only "greater than 0").

### Starter pack sources (research record)
- refers-to: app/pack/manifest.json; LICENSES.md section 16
- kind: rationale
- logged: v0.6.0 · 2026-11-02

No CC0 or CC BY 4.0 source reachable from the sandbox has photoreal rigged humans with a pinned file and a licence in the repository, so the pack is stylised: KayKit Adventurers (Kay Lousberg, CC0, one shared rig `kaykit-medium`) for characters and Poly Haven HDRIs for skies. Rejected: Quaternius Universal Base Characters (CC0, but its download sits behind itch.io and Patreon with no pinnable address), Quaternius RPG Characters (FBX in a zip, white without textures), the byzmod3d character pack (nested zips), Khronos sample assets (per-model licences), Poly Haven models (no humans, several textures each), three-vrm samples (licence unclear), Mixamo (not redistributable).

Held back from the shipped manifest: five assembled sets (kitchen, apartment, street, moonbase, tavern) built offline from KayKit kit pieces, because their release files at `nodemode-dev/formcraft` tag `starter-pack-1` do not exist yet; the 100Avatars VRM characters (Polygonal Mind, CC0, host `arweave.net`) and seven 2K sky originals (`dl.polyhaven.org`), because the engine allows only GitHub hosts. The assembly recipes (`pack-layouts.json`) and the held-back entries live in the sidecar, not in this tree.

The strict rule asks for the licence text in the source repository. Only Venice Sunset meets it (the three.js README at `examples/textures/hdr-native/README.md` states "CC0 / Poly Haven"); the other seven skies rest on Poly Haven's own site-wide statement, checked per asset id against the Poly Haven API. That reading is recorded as a decision in LICENSES.md section 16.

---

## F2 v0.6.0 fixes: output fallbacks, cancelled runs are never stored, bundled pack sets {#f2-v060fix}

Agent F2, from D1's verification (D-02, D-05, D-08). Window side in `frontend/HASHOUT_LOG.md` (section F2 v0.6.0 fixes). The anchor is `f2-v060fix` because `f2-v030-fixes` and the v0.5.0 forms exist.

### app/services/generation.py · Pass.collect, catalogue `outputs.fallback`
- refers-to: app/services/generation.py :: Pass.collect; app/catalogue/validate.py :: _outputs; app/catalogue/data/mesh.json (meshy-7-1-character); CAT_00_SCHEMA.md (outputs)
- kind: fix
- logged: v0.6.0 · 2026-11-01

D-02: when none of `outputs.paths` is in the result the job used to fail with "sent back no file" and drop everything else the provider returned, including a paid textured model. Now `outputs.fallback` (a new optional catalogue key, a list of paths that must also be listed in `extra`, checked by the validator) names the outputs that stand in for the main one; for a model that declares `extra` but no `fallback`, every extra file found is kept instead. The job records `remote.fellBack = true` and still fails with the old message when neither exists. `meshy-7-1-character` lists `model_glb.url` as its fallback (its rigged file is the main output, the unrigged textured mesh the stand-in). Run against the mock with the rigged output removed: the job succeeded, the textured model is in the library and the window fitted a skeleton on it.

### app/services/generation.py · Pass.interrupted (salvage removed)
- refers-to: app/services/generation.py :: Pass.interrupted, Pass.collect
- kind: removed-code
- logged: v0.6.0 · 2026-11-01

D-08: when a user cancel could not stop the provider (World Labs has no cancel call), `salvage` started a detached copy of the pass that polled to the end and saved the result "to your library", so a cancelled world appeared 12 s after the cancel. Removed with its `finish` method. A cancel now ends the run; the engine only warns that the provider may still finish and bill, and that formcraft will not save the result. `collect` also refuses to start another download once the cancel flag is set. Run against the mock: cancel 3 s into a world job, 60 s later 0 splats in the library, no further polling of the operation, job `cancelled`. The `SALVAGE_SEC` table and the `detached` flag stay unused for now (harmless; delete with the next generation.py pass).

### app/services/pack.py · bundled files
- refers-to: app/services/pack.py :: _bad_file, _bundled_ok, final_path, status, start_install, InstallRunner; app/pack/manifest.json; app/pack/sets/*.glb; setup/pack_manifest.py :: check_file
- kind: rationale
- logged: v0.6.0 · 2026-11-01

D-05: the five CC0 sets (6.2 MB, assembled from KayKit pieces, recipes in the sidecar) ship in the repository as `app/pack/sets/*.glb` and are manifest items whose file entry carries `"bundled": true` instead of a url. They are available at once, with no Install: the engine hashes the file (size, mtime and sha256, cached in memory per mtime) and reports it installed; `serve` streams it from the app folder with the same headers and ETag. A bundled file is never deleted on a mismatch (it is part of the app; the item just shows as not installed). Pack level `state`, `bytes`, `installedBytes` and the install job count only downloadable files, so a pack with only the sets still reads `missing` and Install still means the 13 downloads; asking to install only bundled ids answers 409 `pack_bundled`. The items carry `bundled: true` in `GET /api/pack`. `app/pack` already rides in the engine freeze (`--add-data backend/app/pack:app/pack` in `setup/freeze_backend`), so the sets and manifest ship in the frozen engine. `ITEM_KEYS` gained `hideNodes`, which the manifest had always carried but the engine dropped (the window's weapon hiding for the pack characters read an empty list). `setup/pack_manifest.py` checks a bundled entry against the file in `app/pack` instead of downloading; `totalBytes` is now the whole 36,724,763. Verified on a scratch engine: sets listed installed, `GET /api/pack/file/set-kitchen` 200 with the glb type, the five thumbnails and a placed Moon base in the window.

## F6 v0.6.0 fixes {#f6-v060}

### app/services/projects.py · plain_refs, _links_of, _relink, export, _import_archive, _bring_in
refers-to: D4-01
kind: fix
logged: v0.6.0 · 2026-11-02
Export only packed `$media` nodes, so reference pictures named by plain id (`data.referenceImageId`, `data.referenceId` on objects, the top-level `shots` list, and the `referenceImageId`/`referenceId`/`sourceId` keys in a packed item's library meta) stayed behind. Export now packs them too (missing ones are skipped silently). Import brings the items in first and restores their meta afterwards (`_bring_in(..., later)`), rewriting those links and the plain ids in the document through the same remap used for `$media`. Library ids are content derived, so the remap is usually the identity; it matters when a same-content item already has another id.

## B3 v0.7.0 engine: editor export, probe, sounds {#b3-v070}

Map rows: `routers/edit.py` (/api/edit capability and encode sessions; GET /api/media/{id}/probe; /api/sounds list, file, import), `services/edit_encode.py` (editor export sessions), `services/sounds.py` (original synthesised sound set); `encoders.py` gains VP9, AAC and Opus test encodes and `edit_formats()`, `capability()` gains `formats`; `ffmpeg_run.py` `summarise` gains fps, hasAudio, rotation; `projects.py` kind edit; `main.py` edit router and `edit_encode.shutdown`.

### app/services/projects.py · kind edit
- refers-to: app/services/projects.py :: KINDS, _read_manifest (LATER_KINDS removed)
- kind: removed-code
- logged: v0.7.0 · 2026-11-02

`edit` joined `KINDS`; `LATER_KINDS` and its branch in the .fcrft manifest check were removed. The projects.kind column is plain TEXT, so no migration. The `$media` walk is generic over any dict, so an edit document packs and remaps its media like the other kinds (checked by exporting an edit project with one `$media` node and importing it again).

### app/services/ffmpeg_run.py · summarise
- refers-to: app/services/ffmpeg_run.py :: _rate, _clockwise, summarise
- kind: rationale
- logged: v0.7.0 · 2026-11-02

New keys `fps` ({num, den} reduced by gcd from avg_frame_rate, else r_frame_rate; null when unknown or above 1000), `hasAudio` and `rotation` (degrees clockwise to display upright: the display-matrix value is counterclockwise, so it is negated; the legacy `rotate` tag is already clockwise). `width` and `height` stay the display size. For image items the probe route nulls fps and durationSec.

### app/services/encoders.py · edit formats
- refers-to: app/services/encoders.py :: VP9_CODEC, AUDIO_CODECS, _vp9_works, _audio_works, _measure, edit_formats, capability, warm
- kind: rationale
- logged: v0.7.0 · 2026-11-02

mp4 is the H.264 profile `selected()` already chose plus `aac`; webm is `libvpx-vp9` plus `libopus`. A codec counts only when `ffmpeg -encoders` lists it and a real quarter-second test encode succeeds. Cached per ffmpeg file `(path, mtime_ns, size)`; `warm()` fills it at start. A format is `available` when its video encoder works; `audio` is null when only the audio encoder fails, with a reason that says to export without audio. There is no silent codec change: mp4 never falls back to Opus on the engine path. On the build sandbox (system ffmpeg 6.1.1 on PATH) both formats pass with libx264; the family LGPL build never has libx264, so mp4 there depends on a hardware or platform H.264 wrapper passing its test encode.

### app/services/edit_encode.py · sessions
- refers-to: app/services/edit_encode.py :: Session, open_session, feed, feed_audio, finish, cancel, shutdown, max_frames
- kind: rationale
- logged: v0.7.0 · 2026-11-02

Video goes to ffmpeg's stdin as it arrives (same Content-Length and whole-frame rules as the scene sessions, 1 MiB flushes) and is written video-only. Audio is spooled to a raw PCM temp file (repeated PUTs append; f32le or s16le stereo 44.1 kHz; one format per session; a failed request is truncated back). At finish a second ffmpeg run copies the video and encodes the audio (`aac` or `libopus`, bitrate by quality) with `-af apad -t <frames x den / num>` so audio matches the video length exactly. The result is read back with ffprobe: codec, size, packet count equal to the declared frames, an audio stream when declared.

Limits: even edges 16 to 4096; fps num/den at most 120; frames at most min(108000, 256 GiB / frame bytes) (about 30,900 at 1080p, 7,700 at 4K); audio at most video length plus 5 s; two sessions (429 `encode_busy`) in a pool separate from scene recording. Idle expiry reuses `encode_sessions.idle_seconds()`; a finishing session never expires. Temp files and both processes die in `Session.kill()` from finish, a failed PUT, cancel, expiry and shutdown. Quality: libx264 crf 28/23/18/14; hardware H.264 at 0.08/0.16/0.30/0.50 bits per pixel, 0.5 to 60 Mbit/s; VP9 `-b:v 0 -crf` 42/35/30/24 with `-deadline good -cpu-used 5 -row-mt 1`; Opus resampled to 48 kHz.

### app/services/sounds.py · original sound set
- refers-to: app/services/sounds.py :: SOUNDS, Noise, file_for, search, import_sound
- kind: rationale
- logged: v0.7.0 · 2026-11-02

24 sounds in Hits, Whooshes, Risers, Clicks, Tones and Ambience (4 each), 1 to 8 s, 44.1 kHz 16-bit mono WAV, synthesised from sine and noise with a built-in xorshift generator seeded from the sound id, so output is deterministic. Nothing is third-party, so no licence entry. The catalogue is static code; each file renders on first request to `<data>/sounds/v1/<id>.wav` (atomic, all 24 in about 4 s) and is reused; a wrong-size file renders again; bumping `VERSION` renders a new set. Import goes through media.ingest, so the id is content-derived and stable.

### app/routers/edit.py · routes
- refers-to: app/routers/edit.py
- kind: rationale
- logged: v0.7.0 · 2026-11-02

Frames and audio PUTs are async and hand `request.stream()` to the service, like scene.py; ClientDisconnect answers a bare 499. `finish` runs in the thread pool. The probe route answers 404 `media_not_found`, 400 `not_probeable`, 409 `probe_unavailable`, 422 `probe_failed`.

## F2 v0.7.0 fixes {#f2-v070}

### D1-11 · edit export sessions die within a minute of the last chunk, and a POST cancel alias
- refers-to: app/services/edit_encode.py :: IDLE_SECONDS, SWEEP_SECONDS, _sweep, GONE; app/routers/edit.py :: cancel_edit_encode
- kind: fix
- logged: v0.7.0 · 2026-11-02

Edit sessions no longer share the ten minute idle limit of scene recording: the sweep uses `min(60, encode_sessions.idle_seconds())` (the environment override can only shorten it) every 5 s, so an abandoned session and its ffmpeg die 60 to 65 s after the last chunk; every PUT touches the session, so a live export is unaffected. `POST /api/edit/encode/{id}/cancel` joins the DELETE route because `sendBeacon` and keepalive posts cannot send DELETE; both call the same idempotent cancel. Measured: an idle session was present at 50 s and answered 404 at 70 s; the beacon route answered 200 and the session's ffmpeg exited.

## v0.8.0 engine MCP {#engine-mcp-v080}

Map rows: `app/services/mcp_protocol.py` (new: dual-era JSON-RPC, errors, results, dispatch); `app/services/mcp_tools.py` (new: 44 engine-direct tools, validator, resources, prompts); `app/services/agents.py` (new: token, policies, approvals, bridge queue, catalogue store, activity); `app/routers/mcp.py`, `app/routers/agents.py` (new); `app/main.py` (routers, `agents.ensure_token()` in the lifespan); `app/services/settings.py` (`agentsAllowed`, `agents_allowed()`); `app/core/runtime.py` (`PORT_NAME`, `announce_port`, `listening_port`; `release` and `claim` handle `engine.port`); `formcraft_engine.py` (`run_mcp`, the `announce_port` call); `setup/mcp_stdio.py`, `setup/mcp`, `setup/mcp.bat` (new); `app/services/projects.py` (export writes a preview, P1).

### app/services/mcp_protocol.py · eras
- refers-to: app/services/mcp_protocol.py :: handle, _call, discover_result, initialize_result
- kind: rationale
- logged: v0.8.0 · 2026-11-02

The protocol is hand-written (sidecar DEV_PLAN_release decision D3): the SDK would add about 28 packages, a second HTTP client and `cryptography` to the frozen engine. Transport is stateless HTTP, so the era is decided per message: `initialize` is the handshake era (no `resultType` in replies); a request whose `params._meta` carries `io.modelcontextprotocol/protocolVersion` `2026-07-28` is the stateless era (results gain `resultType: "complete"`, lists gain `ttlMs` 5000 and `cacheScope` private, discover is public for an hour). An unknown version answers -32022 with `data.supported` and `requested`; a stateless request without `clientCapabilities` answers -32602; a request with no `_meta` after `initialize` is served in the handshake shape. `ping` answers `{}` in both eras (the stateless revision dropped it; answering costs nothing). No batches. Errors: -32700, -32600, -32601, -32602 (bad params, unknown tool or resource), -32603, -32001 (resources/read with agents off). Tool failures are `isError` results with text `code: message` and `structuredContent {error: {code, message}}`. The module top level is stdlib only so the launcher can import the discover and initialize results and the tool definitions without FastAPI.

### app/services/mcp_tools.py · tools
- refers-to: app/services/mcp_tools.py :: tool, TOOLS, validate, precheck, run, is_risky, approval_cost
- kind: rationale
- logged: v0.8.0 · 2026-11-02

Every frozen engine-direct name is registered once with `title`, `description`, `inputSchema` (`additionalProperties: false`) and the four hints. Handlers call the services in process. Arguments go through a small hand validator; a failure is an `invalid_arguments` result. `generate`: `precheck` plans, refuses `plan_invalid`, then `cost_not_accepted` unless `acceptCostUsd` is at or above the estimate (an unpriced model needs only a number), then `provider_not_configured`; only then does the owner see an approval, so a refusal never costs a click; a `clientRequestId` replay skips the check. `job_wait` polls every 0.5 s, emits progress on change, returns `{done, timedOut, job}` (a timeout is not an error) and ends early on cancel or Stop. `library_frame` returns a PNG block, long edge at most 1024 and under 700 KB. `library_import`, `library_save_copy` and `projects_import` honour `--root` and `--read-root` (header `X-Formcraft-Roots`): reads confined to the union when given; writes to `--root`, else the download folder. Risky (ask in the window): `generate`, `library_delete`, `projects_delete`, `library_import`, `starter_pack_install`, overwriting `projects_export` and `library_save_copy`, and a `command_run` of a command marked risky. Keys, settings, encode sessions, covers and the agent routes have no tool; the catalogue refuses window tools named like them or like an engine tool.

### app/services/agents.py · consent and bridge
- refers-to: app/services/agents.py :: ensure_token, check_bearer, Bridge, Catalogue, policy_for, put_state
- kind: rationale
- logged: v0.8.0 · 2026-11-02

Token: `<data>/agent.token`, 32 random bytes urlsafe, written to a hidden 0600 temp file and replaced atomically, created at engine start, rotated by `POST /api/agents/token/rotate`, compared in constant time; it is never returned over HTTP. Master switch `agentsAllowed` in settings, default false: every `tools/call` answers `agents_off` (pointing at Preferences, Agents) while discovery and listing still answer. Policies and remembered approvals in `settings/agents.json`; a client with no policy is `allow` (the master switch is the consent; only risky calls ask), `ask` asks for every non-read-only call, `deny` refuses all; the default is an owner decision recorded in BUILD_NOTES. Client name: stateless `_meta` clientInfo, else the launcher's `X-Formcraft-Client`, else `unknown`. Approvals go to the window, wait 120 s, and answer `approval_denied`, `approval_timeout` or, with no window, `window_required` (nothing risky runs unattended). Bridge: the window long-polls (at most 30 s, 204 on timeout) and counts as connected while a poll is open or for 40 s after; a bridged call fails `window_required` when the window goes, `window_timeout` after 90 s (`edit_export` 900 s, `scene_capture` 180 s). Stop fails every pending call with `stopped`, denies pending approvals and ends a running `job_wait`. The catalogue keeps valid window entries and queues `notifications/tools/list_changed` to open `GET /mcp` streams. Activity: a 200-entry ring, newest first, served as `{calls, max}`.

### app/routers/mcp.py · transport
- refers-to: app/routers/mcp.py :: post_mcp, get_mcp
- kind: rationale
- logged: v0.8.0 · 2026-11-02

`POST /mcp` (no `/api` prefix) needs the bearer (401 with `WWW-Authenticate`); LocalGuard applies first. A notification answers 202. In-flight requests are keyed by (`X-Formcraft-Session`, id) for `notifications/cancelled`. A client that accepts `text/event-stream` and sends a `progressToken` on a tool call gets an SSE stream (progress, then the result); otherwise plain JSON. `GET /mcp` streams list_changed with a 15 s heartbeat.

### engine.port and the mcp mode
- refers-to: app/core/runtime.py :: announce_port, release, claim; formcraft_engine.py :: run_mcp, main
- kind: rationale
- logged: v0.8.0 · 2026-11-02

uvicorn binds after the lifespan starts, so a daemon thread waits for `server.started`, reads the bound socket and writes `engine.port` as `{"port", "pid"}` (hidden temp then replace); `release` removes it with the lock, `claim` removes a stale one. The shell and the launcher find the engine through it. `formcraft_engine.py mcp [args]` loads `mcp_stdio.py` by path from `resource_dir()`, `resource_dir()/setup` or `../setup` and runs its `main(argv)`, so a frozen engine needs the launcher bundled (see the root log, freeze_backend).

### setup/mcp_stdio.py · launcher
- refers-to: setup/mcp_stdio.py :: main, acquire, handle_line, forward, start_headless
- kind: rationale
- logged: v0.8.0 · 2026-11-02

Stdlib only. stdout is rebound to stderr at start and the real stdout buffer is written only by `emit` (one ASCII JSON line plus flush, under a lock), so nothing else can reach the protocol stream. Each stdin line runs on its own thread (a long `job_wait` never blocks `ping`). Discovery on a background thread: `FORMCRAFT_MCP_URL` (token from `FORMCRAFT_MCP_TOKEN` or the data folder); else `engine.port` with a live pid and a healthy `/api/health`; else, without `--attach`, a headless engine (`--port 0`, `FORMCRAFT_PARENT_PID`, stdout to null) read back from `engine.port`. `server/discover`, `initialize`, `ping` and, until the engine is up, `tools/list` answer locally in about 0.1 s. Other calls wait up to 100 s and are posted with the bearer, client name, a session id and the roots; a 401 re-reads the token once. No proxies. At EOF it waits up to 3 s for answers in flight, then stops an engine it started (terminate, 6 s, kill); SIGINT, SIGTERM and SIGBREAK do the same; a killed launcher's engine ends through the parent watch. `--where` prints one JSON line.

### app/services/projects.py · export writes a preview (D6)
- refers-to: app/services/projects.py :: PREVIEW_*, _preview_bytes, _write_preview, export
- kind: rationale
- logged: v0.8.0 · 2026-11-02

After a successful export, `<file>.preview.webp` is written beside the `.fcrft` for FormPortal's Files page (F20 4.7), from the project's cover (an image, or a video through its poster), EXIF orientation applied, alpha kept: 1024 px longest side at WebP quality 80, shrunk by 0.8 while over 256 KiB, down to 32 px, after which none is written. Atomic through a hidden `.part`. No cover means no preview and a stale one is removed. Any failure logs a warning and the export still succeeds. It is not written on a plain save: projects live in the engine database and a `.fcrft` exists only after Export (save-to-folder with file versions is a carry-over). Measured: an 1800 by 1200 noise cover gave 202,146 bytes at 819 by 546; no cover gave none; no `.part` left.

### Open points
- refers-to: app/services/agents.py; setup/mcp.bat
- kind: todo
- logged: v0.8.0 · 2026-11-02

The default policy `allow` awaits the owner. The `.bat` launcher needs a check with a repository path containing spaces. Nothing was run on macOS or Windows. Measured on Linux: 84 of 84 protocol and tool checks through the launcher on an attached scratch engine, and 22 of 22 headless checks.

### D1 v0.8.0 fixes · bridge, approvals, launcher, freeze
- refers-to: app/routers/agents.py :: bridge_next, bridge_bye; app/services/agents.py :: Bridge.next_item, requeue, bye, connected, approval_key, _withdraw, ask; app/routers/mcp.py :: post_mcp watch; app/services/mcp_tools.py :: precheck; setup/mcp_stdio.py :: EARLY_HOLD, announce_ready; formcraft_engine.py :: run_mcp; setup/freeze_backend, freeze_backend.bat :: mcp_smoke
- kind: fix
- logged: v0.8.0 · 2026-11-02

From VERIFY_v0.8.0_E2E.md. A closed page's long poll could take a queued call: the poll now checks `request.is_disconnected` and requeues an item it cannot deliver; `POST /api/agents/bridge/bye` (the window's pagehide beacon) closes the window's grace at 2 s, so calls answer `window_required` within about 2 s. Remembered approvals are keyed by `approval_key` (tool plus command id for `command_run`, plus path for path-dependent tools), so one remembered command no longer covers the others. A plain `POST /mcp` watches for the caller disconnecting and sets the cancel event; an approval whose caller cancels or goes is withdrawn and queued to the window as `{kind: 'withdraw', id}`. `precheck` runs the root checks for import, save-copy and project export and import before any approval. The launcher holds an early `tools/list` up to `EARLY_HOLD` (1.5 s) for the attach and, for a handshake client that got the static list, sends `notifications/tools/list_changed` once the engine is ready. The freeze adds `setup/mcp_stdio.py` as data at the bundle root (a hidden import is not a file `run_mcp` can find), `run_mcp` also imports the module when frozen, and the freeze scripts end with an mcp ping smoke. Two fixers started this work and were cut off by a container restart; the orchestrator finished the launcher constants. Measured: outside-root import refused in 0.05 s with nothing queued; a call after a dropped poll delivered; `window_required` 2.06 s after bye; list_changed sent; a real Linux freeze whose smoke passed, and whose `mcp` mode started a headless engine, answered `tools/call`, exited 0 and left no process. Noise, not faults: the smoke's instant EOF lets the parent exit while the child engine is still unpacking (a PyInstaller traceback on stderr), and stopping the engine prints a graceful-shutdown timeout for the open `GET /mcp` stream.

## 2026-11-25 · the engine's test suite {#tests-v083}

- refers-to: pytest.ini (new); requirements-test.txt (new); tests/conftest.py (new) :: data_dir, window_headers, client, anon_client, foreign_client; tests/test_harness.py (new); ../setup/test, ../setup/test.bat (new); ../formcraft, ../formcraft.bat :: test; ../.github/workflows/ci.yml :: tests; ../docs/TESTING.md (new)
- kind: feature
- logged: v0.8.3 · 2026-11-25

- **Asked for by the owner.** Tests now exist and are run by `./formcraft test` (`engine` for pytest alone). CI runs them in the `tests` job, beside `check`.
- **Runner.** pytest 9.2.0 with httpx 0.28.1 for Starlette's test client, in `requirements-test.txt` on top of `requirements.txt`, never frozen into the app. The pins follow the family's other apps except `certifi`, which stays at the `requirements.txt` pin (2026.10.23) so the two files never conflict. `pytest.ini` puts `backend` on the path, turns the cache provider off (no `.pytest_cache` in the tree) and ignores deprecation noise, including Starlette's notice about httpx in its test client.
- **Isolation.** `conftest.py` sets, before any `app` import: `FORMCRAFT_DATA_DIR` to a session temp folder, `FORMCRAFT_DIST` to a missing folder (so `main.py` mounts no built window), `FORMCRAFT_FFMPEG_AUTO=0`, `XDG_DATA_HOME` to a temp folder (no family ffmpeg is found or fetched), `PYTHON_KEYRING_BACKEND=keyring.backends.null.Keyring` (so `secrets._store` returns None and keys use the data folder's `settings/keys.json`, never the system keychain), and clears `FORMCRAFT_DEV`, `FORMCRAFT_PORT`, `FORMCRAFT_PACK_MANIFEST`, `FORMCRAFT_FFMPEG_RELEASE`, `FORMCRAFT_PARENT_PID`, `FORMCRAFT_WATCH_PARENT`, `FORMCRAFT_LOG_LEVEL`, `FORMCRAFT_LOG_BYTES` and `FORMCRAFT_ENCODE_IDLE_SEC`. `data_dir` then gives each test its own `FORMCRAFT_DATA_DIR`.
- **The guards.** `LocalGuard` admits a loopback peer, a loopback `Host`, and an `Origin` that is absent, in `config.window_origins()` or the engine's own; routes that call `window_key.require` also want `x-formcraft-window-key`. Starlette's test client reports its peer as `testclient`, which is not an address, so the guard refuses it; every client passes `client=("127.0.0.1", 50000)` and the base URL `http://127.0.0.1:<BACKEND_PORT>`. `window_headers` is the window's `Origin` (`config.window_origins()[0]`) and `{window_key.HEADER: window_key.KEY}`. `anon_client` sends neither, so it is refused with 403 `window_key_required` where the key is required and admitted elsewhere, as a local program is. `foreign_client` sends `Origin: https://foreign.example` and is refused with 403 `forbidden_origin` on every route, as a page from another site is. A peer off this computer is shown in `test_harness.py` with its own client.
- **Lifespan.** The clients do not start the lifespan; `with client:` runs it (layout, engine lock, log, agent token, database, job manager) inside the test's data folder. `test_harness.py` covers health, the ticket route with and without the key, both guard refusals, the isolated data folder in capabilities, and a full start. `window_key.KEY` and its claim state are process globals: a test that claims the key leaves it claimed for later tests.

## 2026-11-25 · the dock port: terminal routes and the window key {#dock-v083}

- refers-to: app/routers/terminal.py :: claim_window_key, window_ticket, _agents_on, agent_status, claude_open, agent_open, restart_terminal, attach; app/core/window_key.py :: HEADER, claim, require, ticket, spend; app/services/terminal.py; app/services/claude_code.py :: TabBearer; app/services/agent_programs.py; app/main.py :: lifespan, terminal router, TabBearer; requirements.txt, requirements_macos.txt :: websockets, ptyprocess, pywinpty; ../setup/freeze_backend, ../setup/freeze_backend.bat :: --collect-all winpty; tests/cb03 (new)
- kind: feature, fix
- logged: v0.8.3 · 2026-11-25

- **Routes.** The family dock (contract 2.2.1) talks to `/api/terminal` (list, open a shell, resize, restart, close), `/api/agent/status`, `/api/agent/claude/open`, `/api/agent/{kind}/open` and the stream `WS /api/terminal/{id}/stream`. `GET /api/terminal` also answers `pty` (whether a pseudo-terminal can start here) and `dock` (the contract version). No pseudo-terminal answers 501 `no_pty`; a program that is not installed answers 409 `not_installed`, which the dock shows with its install line.
- **Window key.** Every terminal and agent route calls `window_key.require`: the request must carry `x-formcraft-window-key` with the engine's per-run key, compared in constant time, or it is refused with 403 `window_key_required`. The key is handed out once, by `POST /api/window/key`, to the first page that asks (the engine-served window, the Vite page through its proxy, or the desktop shell's window, which is the engine-served page); a second claim answers 409 `window_key_claimed` and never the key. The local guard still runs first, so a page from another site cannot claim it. The stream cannot carry a header, so the window first asks `POST /api/window/ticket` (key required) for a one-use ticket that lives 30 s and opens the socket with `?ticket=`; a missing, spent, made-up or stale ticket closes it with 4403 before it is accepted, and an unknown terminal with 4404.
- **Fault fixed: the window sent no key.** The adapter as first ported called these routes without the key and opened the stream without a ticket, so every dock call was refused with 403. The window now loads the key at start the way formdeck's does (see the frontend log, `#dock-v083`). `tests/cb03/test_routers_terminal_window_key.py` builds requests exactly as the adapter does, from the engine's own origin and from the Vite origin, and shows them accepted, and the same requests without the key, with a wrong key, or with no or a spent ticket refused.
- **Agents switch.** Opening or restarting an agent tab (`/api/agent/claude/open`, `/api/agent/{kind}/open`, and restart of a terminal whose kind is not `shell`) now also needs the engine setting `agentsAllowed`, the same switch that gates the MCP tools; while it is off they answer 403 `agents_off` with a sentence that names Preferences, Agents. A plain shell is not an agent and is not gated. `GET /api/agent/status` adds `agentsAllowed`, so the dock can say so before anything is clicked. The setting is read on every request, so turning it on in Preferences takes effect at once. An unknown program is still 404 before the switch is read. `tests/cb03/test_routers_terminal_agents_gate.py` covers it.
- **Requirements.** websockets 17.4 (BSD-3-Clause; uvicorn's WebSocket protocol for the stream), ptyprocess 0.7.0 (ISC; macOS and Linux) and pywinpty 3.0.5 (MIT; Windows). They are recorded in `LICENSES.md`, section 2, and in `NOTICE`; `tests/cb03/test_repo_licence_records.py` holds every pin to a row with its version.
- **Freeze.** On Windows the engine freeze adds `--collect-all winpty`, so the native extension and its DLLs travel inside the frozen engine.

## 2026-11-28 · v0.9.2 agent approvals, window tools and the launcher {#agents-v092}

- **Bounded approvals (`services/agents.py`).** A remembered generate is stored as `generate<=COST` in the existing `remembered` list. A bare `generate` entry is never honoured or written again, so approvals remembered before 0.9.2 ask once more. A generate with no estimate cannot be remembered.
- **Default policy.** `DEFAULT_POLICY` is `ask`. Stored per-client policies are untouched.
- **Window tool names.** `agents.WINDOW_TOOL_NAMES` is the engine's own list of the 30 window tools, used to answer `window_required` with no window. The other sources are the frontend `tools-*.ts` files and the generated `agents/manifest.json`, which the frozen engine does not bundle. Open: `setup/agents.py --check` does not yet compare this list with the manifest's `window_tools`.
- **Launcher (`setup/mcp_stdio.py`).** "Not installed" is detected when the engine exits during start and the launcher had fallen back to the system Python, which means there is no backend venv; a frozen build is excluded. The tool error is returned for `tools/call` only; other methods keep the JSON-RPC error.
- **`.mcp.json`.** `${CLAUDE_PROJECT_DIR:-.}/formcraft` for Claude Code. Codex has no variable expansion, so `setup/agents.py` pins its entry to `./formcraft`.
- **Licence files.** Only the AppImage carries WebKitGTK, GTK and libsoup. LGPL 2.1 section 6 asks the distributor for the source or a written offer, so pointing at upstream and Ubuntu's source package is a stopgap. Shipping the text needs a file in the tree and an entry in `bundle.resources` or `bundle.linux.appimage.files`; a full written offer also needs the library versions recorded at build time.
- Removed code: none.

## 2026-11-28 · v0.9.3 the key file, the Python lookup and the LGPL text {#keys-v093}

- **Key file (`services/secrets.py`).** The file is opened owner-only (600, folder 700) at creation. Before, each write made a temporary file with default permissions and narrowed it afterwards. The reported store is the one the last save used and is remembered per process, so a restart works it out again. On Windows POSIX modes mean nothing; the profile folder's own permissions are the only guard, and the engine says so. Closed in v0.9.4: `core/durable.py` opens private files and their `.bak` copies with `os.open(..., 0o600)` through one helper, the temporary file with `O_EXCL` and the `.bak` with `O_TRUNC` then `fchmod` where the platform has it, so neither a normal write nor a restore leaves a moment of wider permissions. An older, looser `.bak` is narrowed on the next write. Files that are not private are unchanged.
- **Python lookup (`setup/lib.sh`, `setup/find_python.bat`).** Exactly 3.12 wins over a newer Python on PATH so an engine built from source matches what CI tests. The fallback line goes to stderr so `mcp` stdout stays clean. `fc_python` still echoes one command, so its callers are unchanged.
- **LGPL text.** `licenses/LGPL-2.1.txt` is a byte copy of the system's `/usr/share/common-licenses/LGPL-2.1` and ships through `bundle.resources`. formcompiler's `tauri_config.py` does not touch that key. No written offer and no recorded library versions.
- **Tool list check (`setup/agents.py`).** `WINDOW_TOOL_NAMES` is read from `services/agents.py` with `ast`, as `mcp_tools.py` already was, so the engine is never imported.
- **CI.** The `install` job runs `./formcraft install` and the self-check. `install-desktop`, the freeze and the desktop build still run in no job.
- Removed code: none.

## 2026-11-28 · agent controls, approvals, the Windows prompt and dev origins {#agents-hardening}

- refers-to: app/routers/agents.py :: WINDOW; app/routers/settings.py :: write_settings; app/services/mcp_tools.py :: folders_delete, tags_delete, characters_delete, projects_update; app/services/claude_code.py :: located, checked_script, through_interpreter, interpreter_safe, direct, launch_words, interpreter_argv, run, tab_argv, open_tab; app/services/command_script.py :: safe, resolve; app/services/agent_programs.py :: open_tab, claude_signed_in; app/services/agents.py :: NEVER_REMEMBERED, rememberable, approval_key, remember, remembered, Bridge.ask; frontend src/automation/approvals.ts; app/core/config.py :: window_origins; app/core/local_guard.py :: LocalGuard.allowed; app/main.py; tests/cb01/test_core_local_guard.py, tests/cb02/test_services_mcp_tools_approval.py, tests/cb03/test_routers_agents_window_key.py, tests/cb03/test_services_claude_code_prompt.py, tests/cb03/test_services_command_script.py, tests/cb02/test_services_agents_replace_doc.py
- **Window key on agent routes.** Every `/api/agents/*` route except `POST /api/agents/bridge/bye` now depends on `window_key.require`, and so does `PUT /api/settings` (it carries `agentsAllowed`). These are the window's controls: the bridge queue, results, approvals, policies, the token, activity and stop. The window's patched `fetch` adds the key to every `/api/` call, so it is unaffected. `bye` stays open because the window sends it with `sendBeacon`, which cannot set a header; it only shortens the connected grace period. `GET /api/settings` stays open.
- **Approvals for changes that cannot be undone.** `folders_delete`, `tags_delete` and `characters_delete` are `risky=True`, and `projects_update` is risky when `doc` is given (the document is replaced and no earlier version is kept). They ask whatever the client policy, like `projects_delete` and `library_delete`. Renames and cover changes still follow the policy. `agents.approval_key` keys a `projects_update` with `doc` as `projects_update:doc` and every other `projects_update` as `projects_update`, so a remembered rename or cover change never covers a document replacement. `projects_update:doc` is in `agents.NEVER_REMEMBERED` with the bare `generate`: `remember` never stores it, `remembered` never honours a stored copy, and the approval item carries `rememberable: false` so the window hides the remember box.
- **Command scripts on Windows.** `claude_code.launch_words` is the one place a Windows `.cmd` or `.bat` start is decided, used by `interpreter_argv` (the Claude Code tab and the other agent tabs), `claude_code.run` (the sign-in check) and `checked_script` (the `--version` check `located` uses for a script instead of `agent_lookup.check`, which would start it through cmd.exe). First `command_script.resolve` reads an npm-style shim (at most 64 KiB): the last line holding `%*`, its last quoted word that starts with `%dp0%` or `%~dp0` and is not `node.exe`, with no other `%` left. The target must be an existing file inside the shim's folder (its parent for a `.bin` folder). A `.js`, `.cjs` or `.mjs` target runs as `[node.exe, script, ...]`, with `node.exe` from the shim's folder or else the child PATH; an `.exe` target runs as itself. Then no cmd.exe is involved, the words are an argv list and the prompt goes on the command line again. When the shim does not resolve, cmd.exe is still used and every word, the program path included, must be text with none of `& | < > ^ ( ) ! % "` and no control character (`\x00` to `\x1f`, `\x7f`), with or without spaces: the `/c` line is read by cmd.exe and again by the shim's `%*`, so quoting protects nothing. Otherwise a `LookupError` with `command_script.REFUSED` (the router's 409 path), which says to pass long text through standard input or a file; the checks report broken or unknown without running anything. The earlier exception for `(` and `)` inside a quoted word is gone. Open: the shim formats are checked against hand-written samples in `tests/cb03/test_services_command_script.py`, not yet on a Windows machine.
- **Windows prompt.** A Claude Code found as a `.cmd` or `.bat` starts as `cmd.exe /c ...`, and cmd.exe reads its command line itself: inner quotes, `& | < > ^` and `%VAR%` are not protected by the MSVC quoting pywinpty applies. `tab_argv` leaves the prompt off that command line (only while the shim does not resolve, see above) and `open_tab` types it into the new tab with a carriage return, as it already did for a running tab. `.exe` and macOS and Linux are unchanged. The check lives in `claude_code.py`, because `agent_lookup.py` is the family's shared finder, held to a recorded hash by `setup/agents.py`.
- **Dev origins.** `config.window_origins()` lists `localhost` and `127.0.0.1` on 5290 and 5291 only when `FORMCRAFT_DEV=1`; otherwise only `tauri://localhost` and `http://tauri.localhost` (the engine's own origin is always admitted by the guard). `LocalGuard` takes the list or a function returning it and evaluates it per request; `main.py` passes the function. Tests that model the Vite page set `FORMCRAFT_DEV=1`.
- **Open.** Client names are still what the client reports (`clientInfo.name` or `X-Formcraft-Client`) and every client shares one bearer token, so remembered approvals and policies are per name, not per credential. New names get `ask`. Binding them to a client would need a token per client.
- Removed code: none.

## 2026-11-29 · v0.10.0 the usability round {#usable-v0100}

- **Binaries (`services/binaries.py`).** One resolver for ffmpeg and ffprobe that follows the formai-binaries record; `ffmpeg_fetch.locate()`, `encoders.selected()` and `encode_sessions.py` go through it. The old formcut-binaries address stays as the fallback, and the shared install folder keeps its name. Adapted from formcut `backend/app/tools.py` and `ffmpeg_fetch.py` and formencoder `backend/app/ffmpeg_fetch.py` (Apache-2.0).
- **Render (`services/render.py`, `routers/render.py`).** Image sequences and joined clips to MP4 or WebM as a cancellable job with progress read from ffmpeg and a hard time limit. The Scene recorder still uses `encode_sessions.py`; up to six sessions so a recording with depth and mask fits.
- **FormEncoder (`services/formencoder.py`).** Detection and the hand-off call follow formencoder `core/discovery.py` and `engine/family.py`. Tested against a stand-in server only.
- **Approvals (`services/agents.py`).** A remembered Allow was stored under the tool plus the exact command id, so each new command asked again. Grants are per risk class now; waiting requests of the same class clear when one is allowed. Project grants are stored with the project id in `agents.json`, not inside the `.fcrft`. A client set to "allow" before 0.10.0 is asked before generating.
- **Projects.** An export with no path went to `media.resolve_dir(None)`, the Downloads folder. It now goes beside the saved file or into the app's projects folder. Uploading a cover no longer bumps `updated_at`, and the engine accepts its own saved path on a second save.
- **Keys (`services/secrets.py`).** Keys in the fallback file move into the keyring at start-up. Keys are still read from the keyring at start-up; formvis avoids that read with a last-four index, which is open here.
- **Starter and demos (`services/starter.py`, `services/demos.py`).** Read-only catalogues over `assets/starter` and `assets/demos`, found from source and from the packaged app (Tauri resources `starter/` and `demos/`). The packaged lookup is written but no desktop build was run.
- **Names (`services/naming.py`).** A second copy gets `_1`, `_2`, not `(1)`; names that look executable are refused.
- Removed code: none.

## 2026-11-29 · v0.11.0 keys, library ids and the starter rules {#parity-v0110}

- **Key index (`services/secrets.py`).** `settings/key-index.json` holds provider names and last four characters, never a key. Status and the key list read it; the keyring is read only for a run or a test. A key saved before 0.11 with no index entry is found by one ask per session at the run gate. Adapted from formvis `backend/app/services/secrets.py` (Apache-2.0).
- **Library ids (`services/media.py`).** Ids are content hashes, so identical recordings and generated results merged. Those ids are now salted with the job or recording session id; a retry of the same job still lands on one item, and plain imports still dedupe.
- **Agent grants.** A project grant stores the id and looks the name up when listed.
- **Starter (`services/starter.py`).** `licence_evidence` may be a string or a list; licences accepted are CC0-1.0 and the public-domain labels; packs carry `material` and `map`, `rigged` and `animations`, `source_page`.
- **Starter sourcing rule.** Files come from the publisher's own website, two licence statements read there, and never from a site or path whose robots.txt closes it to AI agents (OpenGameArt, Free Nature Stock, itch.io download links). The older scene pack in `app/pack` (KayKit pieces from GitHub, 0.6.0) is not covered by this round and is left as it was.
- Removed code: none.

## 2026-11-29 · main 0.11.0 merged into the agents hardening branch {#agents-hardening-merge}

- refers-to: app/routers/agents.py :: WINDOW, bridge_next; app/services/agents.py :: approval_key, remember, remembered, _keepable, Bridge.ask; app/services/mcp_tools.py :: projects_update; frontend src/automation/approvals.ts; frontend src/io/api-agents.ts :: BridgeApproval; tests/cb02/test_services_agents_replace_doc.py
- **Router.** `GET /api/agents/bridge/next` keeps the window key from this branch and takes main's `project` query, which calls `agents.set_window_project`. The `Decision` body keeps main's `scope` and `project`.
- **Approval keys.** Main's risk classes replace this branch's `projects_update:doc` key. A `projects_update` with `doc` is risky through `mcp_tools` (`risky=lambda a: "doc" in a`, from this branch), so `approval_key` gives it `risk:projects_update:`; `_keepable` is false for it, so `remember` never stores it, `remembered` never honours a stored copy, and no session, project or allow grant covers it. A rename or cover change stays a normal key. The approval item says so as main's `keepable: false`, which the window already reads to hide the remember box; the PR's `rememberable` field is gone from the engine, `approvals.ts` and `BridgeApproval`.
- **Test.** The two assertions in `test_services_agents_replace_doc.py` that read the approval item now read `keepable`; nothing else in it changed.
- Removed code: `REPLACE_DOC_KEY = "projects_update:doc"`, `NEVER_REMEMBERED = ("generate", REPLACE_DOC_KEY)`, `def rememberable(key: str) -> bool: return key not in NEVER_REMEMBERED`, in `approval_key` the lines `if tool == "command_run": return f"{tool}:{args.get('id')}"`, `if tool == "projects_update": return REPLACE_DOC_KEY if "doc" in args else tool` and `if callable(mcp_tools.TOOLS.get(tool, {}).get("risky")): return f"{tool}:{args.get('path') or args.get('dir') or ''}"`, and the item field `"rememberable": rememberable(key)`; in `approvals.ts`, `const offered = item.rememberable !== false && (priced || item.tool !== 'generate');`; in `api-agents.ts`, `rememberable?: boolean;`.

## 2026-11-29 · the shared finder 1.1.0, one Windows starter {#lookup-110}

- refers-to: app/services/agent_lookup.py (1.1.0, copied byte for byte from FormVis `main`); app/services/claude_code.py :: located, through_interpreter, interpreter_argv, run, tab_argv, open_tab; app/routers/terminal.py :: claude_open, agent_open; setup/agents.py :: LOOKUP_HASHES; tests/cb03/test_services_agent_lookup_windows.py, test_services_claude_code_shims.py, test_services_claude_code_prompt.py, test_routers_terminal_agents_gate.py
- **One starter.** `agent_lookup.start_argv` 1.1.0 does what `command_script.py` and `claude_code.launch_words` did here, for every Form app: an npm, pnpm or bun `.cmd` shim (any letter case, trailing dots or spaces, a `::$DATA` name) is followed to its node or bun script or its `.exe` and started with an argv list; any other `.cmd` or `.bat` goes through `cmd.exe /c` only when no word, the program path included, holds `& | < > ^ ( ) ! % "` or a control character, and a program path with a space neither holds `@` nor is followed by a word with a space or an empty word. A refusal is `agent_lookup.CommandLineRefused`, an `OSError`. SHA-256 `313fcd40541199c920314516026a0b225aeb4915e9a5dc26bf51d1ba05f1da8e`, recorded in `LOOKUP_HASHES`.
- **What stays formcraft's own.** `through_interpreter(path, platform, env)` says whether a start would still reach cmd.exe (a Windows batch file whose shim is not followed); `tab_argv` leaves the prompt off that command line and `open_tab` types it into the new tab, as before. `located` is `agent_lookup.find` then `agent_lookup.check`, which reports a refused start as broken with the refusal's text and runs nothing. `claude_code.run` and `interpreter_argv` call the shared `run` and `start_argv` directly.
- **Router.** `POST /api/agent/claude/open` and `POST /api/agent/{kind}/open` answer a refusal with 409 `command_refused` and its message, before the 500 `terminal_failed` path that other `OSError`s take.
- **Changed outcome.** A Claude Code `.cmd` that is not a followable shim, installed under a folder with a space (`C:\Program Files\...`), is now refused, because the tab's own words (the system note) hold spaces and cmd /c would drop the program path's quotes. A followed shim and an `.exe` are unaffected.
- Removed code: `app/services/command_script.py` (`NEVER`, `REFUSED`, `SUFFIXES`, `SCRIPTS`, `HERE`, `QUOTED`, `MAX_BYTES`, `safe`, `_text`, `_target`, `_inside`, `_node`, `resolve`); in `claude_code.py` `checked_script`, `interpreter_safe`, `direct`, `launch_words`, the `command_script` import and `import subprocess`; `tests/cb03/test_services_command_script.py`.

## 2026-11-29 · the third-party notices file {#notices-v0110}

- refers-to: setup/notices.py (new) :: pins, requirement_roots, python_closure, python_sections, runtime_section, bootloader_section, npm_production, npm_sections, crate_sections, ffmpeg_section, render, parse, generate, check; setup/notices_crates.py (new) :: locked_crates, cargo_metadata, describe; app/core/config.py :: notices_path; app/routers/system.py :: notices; setup/freeze_backend, freeze_backend.bat; .github/workflows/ci.yml tests job; tests/cb03/test_repo_third_party_notices.py
- **What it is.** `THIRD-PARTY-NOTICES.txt` at the repository root holds the full licence files of what ships; `LICENSES.md` stays the human list. The two scripts follow FormDAM's `setup/notices.py` and `notices_crates.py`.
- **Sources.** Python runtime: the interpreter's `LICENSE.txt`. PyInstaller bootloader: the licence files of the `pyinstaller` distribution at the pin in `requirements_desktop.txt` (only the bootloader ships; its exception is in that text). Python packages: the names in `requirements.txt` and `requirements_macos.txt` whose markers hold for macOS, Linux or Windows at Python 3.12 (so `importlib-metadata` and `zipp`, which are for 3.11, are not roots), and everything they require, each with every licence, copying, notice or authors file of its installed distribution. npm: the packages `frontend/package-lock.json` does not mark dev, with the licence files from `node_modules`. Rust: every crate `src-tauri/Cargo.lock` reaches from `formcraft`, with licence, repository and licence files from `cargo metadata --locked` or, when cargo cannot answer, the crate's `Cargo.toml` in the registry; `CARGO_HOME` may list several homes separated by the path separator. A crate that publishes no licence file is listed with its SPDX licence and repository and a note. ffmpeg: a reference to the formai-binaries release in `ffmpeg_record.RELEASE`, whose own notices and LGPL text travel with it.
- **Writing it.** A package not installed where the file is written keeps its section from the previous file and is named on stderr, so writing it on macOS does not drop the Linux or Windows packages. Bodies are stored with one trailing newline, so a section read back from the file is the same text as a fresh one and the shared-text numbering does not move: written from scratch with every package present, or again with only the macOS ones, the file is byte-identical (checked). The first file was written with the Windows and Linux wheels' metadata on `PYTHONPATH` (pip `--target`, `--platform`, `--no-deps`, outside the tree) and `http-range` 0.1.6 taken from crates.io (checksum equal to `Cargo.lock`), because the local registry did not hold it.
- **Checking it.** `python setup/notices.py --check` (CI, `tests` job, after the engine tests) fails when a pin differs from its section, an installed shipped package has none, the npm or crate list differs from the lock files either way, the ffmpeg release differs, the runtime or bootloader section is missing or at another pin, or a crate or npm section was written without its texts because its source was not on the machine (a run with the wrong `CARGO_HOME` would otherwise pass with names only). It needs no cargo and no network.
- **Shipping it.** Both freeze scripts add it to the engine root; `config.notices_path()` reads it from `sys._MEIPASS` when frozen and from the repository otherwise. `GET /api/notices` returns it as `text/plain` with `no-store`, 404 `no_notices` when a build lacks it, 500 past 16 MiB. Tauri installs it under `licenses/` (see the src-tauri log).
- Removed code: none.

## 2026-12-11 · v0.13.0 the shared finder 1.2.0 {#lookup-120}

- refers-to: app/services/agent_lookup.py (1.2.0, the family file byte for byte); setup/agents.py :: LOOKUP_HASHES; tests/cb03/test_services_agent_lookup_windows.py
- **What is new in it.** Grok (`grok`, folders `~/.grok/bin`, on Windows `%USERPROFILE%\.grok\bin` and `%LOCALAPPDATA%\Programs\grok`, x.ai's install lines), Cursor's Windows install line, `install_argv(kind)` (PowerShell on Windows, the login shell elsewhere) and `short_name`, which `start_argv` uses for every spaced word that names a file when the program path and another word both hold a space, before it refuses. SHA-256 `83cce4f6826747d70ade7f0340e69602187ca27b8e386e0f913ac06b5bfd911b`, recorded in `LOOKUP_HASHES` beside 1.0.0 to 1.1.0.
- **Tests.** The copy test names 1.2.0. The cb03 finder and Claude Code tests pass with the sprint's stand-in for Windows short names as well as without it: every spaced program path they refuse does not exist, so its short name is the path itself on Windows too, and no case changed.
- Removed code: none.

## 2026-12-11 · v0.13.0 Grok, the fifth agent program {#grok-v0130}

- refers-to: app/services/agent_programs.py :: PROGRAMS, OWN_FOLDER, _mcp_file, write_tab_entry, remove_tab_entry, open_tab; app/services/claude_code.py :: OVERRIDES; setup/agents.py :: DOCK, USAGE, install; frontend src/dock-adapter.ts, src/ui/prefs-agents.ts, src/ui/home.ts
- **Engine.** `PROGRAMS["grok"]` (title Grok, xAI's install line from the finder), `FORMCRAFT_GROK_BIN` in `OVERRIDES`; `GET /api/agent/status` reports it and `POST /api/agent/grok/open` opens it through the same route as Codex, Cursor and Antigravity.
- **Its MCP entry.** Grok Build reads project `.mcp.json` files in Claude Code's format, so a Grok tab runs in `<data>/agent-tabs/grok/`, as Antigravity's runs in its own folder, with `formcraft_tab` written into that folder's `.mcp.json` as `{"type": "http", "url": <engine>/mcp, "headers": {"x-formcraft-tab": <tab token>}}` at mode 0600, other entries kept, and taken out when the tab closes if the token is still its own. `OWN_FOLDER` names the kinds that get a folder of their own; `_mcp_file`, `write_tab_entry` and `remove_tab_entry` take the kind, Antigravity by default (its entry keeps `serverUrl`).
- **setup/agents.py.** `./formcraft agents install` already writes the project `.mcp.json` Grok reads, so it gained no file, only the five names in its usage and its closing lines.
- Removed code: none.

## 2026-12-11 · v0.13.0 Claude Code on Windows when cmd.exe would refuse its words {#windows-launch-v0130}

- refers-to: app/services/claude_code.py :: EXTRA, BESIDE, PASTE, revoke, _private_file, note_file, spaced, beside, windows_words, type_when_ready, sweep, tab_argv, launch, open_tab; tests/cb03/test_services_claude_code_prompt.py
- **Why.** A Claude Code tab's words are the MCP settings file, the allowed tools, the system note and maybe a first prompt. Through cmd.exe (a `.cmd` or `.bat` that is not a followable npm, pnpm or bun shim) the finder refuses a spaced program path followed by another spaced word, and every word holding a character cmd.exe reads itself; until now the tab answered 409 `command_refused` and nothing else was tried.
- **The route, as formpdf's.** `launch` tries the plain words first (the finder already gives spaced paths by their short names where Windows keeps them). On Windows, after a refusal: the note goes in a private file (`agent-tokens/note-<hex>.txt`, 0600) passed with `--append-system-prompt-file`; the program, the MCP settings file (already a 0600 file) and the note file take their short names; when the settings or note path still has a space they are copied into `.formcraft-tab/` in the tab's folder and passed relatively. When those words still cannot pass with the prompt, the tab starts without it.
- **The first prompt.** A prompt that cannot go on the command line (through cmd.exe, or refused) is typed into the tab by `type_when_ready`: once the tab's output has been still for 1.5 s (45 s at most) it is written as one bracketed paste and Enter, so a multi-line prompt is one message. Before, it was written at once, before Claude Code was reading.
- **Cleaning up.** Every extra file is kept under the tab's token in `EXTRA` and removed with the token (and `.formcraft-tab/` when it is empty); `sweep` removes stale note files with stale settings files at start.
- **Other programs.** Codex, Cursor, Antigravity and Grok start with the program path alone (their MCP entries are files in the tab's folder), so the finder's own rules are all they need.
- **Test.** The typed-prompt test now checks that the prompt is handed to `type_when_ready` rather than written at once.
- Removed code: in `open_tab`, `session = terminal.open_session(str(workdir()), cols, rows, title, tab_argv(found.path, mcp_file, prompt or None, resume, env=env), env, "claude")` and `if prompt and through_interpreter(found.path, env=env): terminal.write(session.id, prompt + "\r")`; in `revoke`, `if path is not None: try: path.unlink() except OSError: pass`.

## 2026-12-11 · v0.13.0 the shell tab on Windows {#windows-shell-v0130}

- refers-to: app/services/terminal.py :: windows_shell, login_shell, _spawn
- **Why.** The shell tab on Windows started `COMSPEC` as it stood, or `cmd.exe` when it was unset, so a quoted value (`"C:\Windows\system32\cmd.exe"`) or one naming a missing file failed to start.
- **Now.** `windows_shell()` gives the person's shell as a list of words: `COMSPEC` with surrounding quotes taken off when it names a file, else Windows PowerShell under `SystemRoot` with `-NoLogo`, else the system's `cmd.exe`. pywinpty quotes the program path itself, however many spaces it has, and the tab's folder, spaced or not, is its own `cwd` argument; the app adds no words for cmd.exe to read.
- Removed code: `login_shell`'s Windows branch `return [os.environ.get("COMSPEC", "cmd.exe")]`.

## 2026-12-11 · v0.13.0 Install buttons {#install-v0130}

- refers-to: app/routers/terminal.py :: InstallBody, agents_install; app/services/agent_programs.py :: TITLES, reset, _forget_when_done, install_tab; app/services/terminal.py :: show
- **Route.** `POST /api/agents/install {kind, cols, rows}` (window key, like every dock route) opens a shell tab titled "Install <Program>" in the home folder running `agent_lookup.install_argv(kind)`: the maker's own install line through PowerShell on Windows and the login shell elsewhere. `terminal.show` puts `$ <line>` at the top of the tab first, so the person sees what runs. A running install tab of the same program is reused. A kind outside the five is 404 `no_such_agent`; a kind with no line for this system is 404 `no_install_command`; no pseudo-terminal is 501 `no_pty`.
- **Not gated on agents.** Installing a program is the person's own action from the dock, like opening a shell, so it does not need Preferences, Agents switched on.
- **After it.** A thread waits for the tab to end, then `reset()` makes the finder and both status caches look again, so the dock's next `agentStatus()` sees the new program.
- Removed code: none.

## 2026-12-11 · v0.13.0 new development ports {#ports-v0130}

- refers-to: app/core/config.py :: FRONTEND_PORT, BACKEND_PORT; frontend vite.config.ts; src-tauri/src/engine.rs :: DEV_PORT; setup/lib.sh, boot_all, boot_all.bat, boot_backend.bat, agents.py; formcraft, formcraft.bat; tests/cb01/test_core_local_guard.py; CLAUDE.md, AGENTS.md, CONTRIBUTING.md, README.md, the wiki and the harness skill
- **Why.** FormCraft's development ports were FormCAD's too, so the two could not run at the same time from source. The Form family gives every app ports of its own; FormCraft moves: the window 5290 to 5400, the preview 5291 to 5401 (`FRONTEND_PORT + 1`), the engine 8290 to 8400. CORS and the window-origin guard follow `FRONTEND_PORT`, so they moved with it.
- **What does not change.** The desktop app's engine still picks a free port (port 0) and writes `engine.port`, which the MCP launcher reads first, and the shipped `.mcp.json`, `.codex/config.toml` and `.cursor/mcp.json` start `./formcraft mcp` over stdio with no port in them, so no saved agent setting holds the old port and nothing needs installing again.
- Removed code: `FRONTEND_PORT = 5290`, `BACKEND_PORT = 8290`, and 5290, 5291 and 8290 everywhere else they were written.

## 2026-12-11 · v0.13.0 a prompt for a running Claude Code tab is one message {#paste-v0130}

- refers-to: app/services/claude_code.py :: open_tab
- A prompt sent from the dock's ask line while a Claude Code tab was already running was written as typed text and Enter, so each line break in it sent a message of its own. It is now written as one bracketed paste and Enter, as a first prompt typed into a new tab is.
- Removed code: `terminal.write(running.id, prompt + "\r")`.

## 2026-12-15 · v0.14.0 Android, providers, the dock's new programs and FormPortal's folder {#suite-v0140}

- refers-to: app/services/formportal_paths.py; app/services/formencoder.py :: installed
- **C1.** `portal_root`, `apps_folder`, `install_path` and `program` read FormPortal's root, `preferences.json` (`app_folders[product]`, then `apps_folder`, then `<root>/apps`) and `installed.json` the way FormPortal does. FormEncoder is looked for there before the fixed places.
- refers-to: app/services/secrets.py :: _aead, _file_all, _file_save, use_sealing_key, peek
- **Keys never only in memory, sealed without a keychain.** The fallback file is `settings/keys.sealed`: the tag `fck1`, a 12-byte nonce, then AES-GCM of the JSON with the tag as associated data. The 32-byte key is `keys.key` (0600) in the user config place of the system (`key_dir()`: `~/.config/formcraft`, `~/Library/Preferences/ai.nodemode.formcraft`, `%LOCALAPPDATA%\formcraft-keys`, or `FORMCRAFT_SEAL_DIR`), never beside the ciphertext, or given by the Android shell, which keeps it wrapped by an Android Keystore key and fails the start when it cannot unwrap it. `cryptography` is required on every system; there is no plain fallback. A plain `keys.json` is sealed and removed the first time it is read. A sealed file that has lost its key, is malformed or does not decrypt raises `keys_unreadable` and nothing is written, so no stored key is lost. The secrets tests read through `_file_all()` now.
- refers-to: app/services/providers.py; app/routers/providers.py; app/services/settings.py :: SECTIONS, section, set_section
- **C2.** The family's provider shape under `providers` and `assistant` in `settings.json`; `settings.update` keeps the sections, and `settings.get()` still answers only its six keys. OpenCode is the inference address; a stored `/zen/v1` is kept as the person set it. `wire()` picks responses, messages or chat completions per model. The Assistant loop: `/api/assistant/ask` sends the window's commands as one `run_command` tool, the window runs each call and answers through `/api/assistant/answer`; at most 12 steps, 8 conversations, 30 minutes idle. `/api/providers/ollama` answers the Android dock's Ollama tab.
- refers-to: app/services/agent_programs.py :: PROGRAMS, ollama_address, ollama_model, opencode_file, open_ollama; app/services/claude_code.py :: OVERRIDES
- **C3.** OpenCode and Ollama are registered with the shared finder at import, so `agent_lookup.py` keeps its hash; Grok's title is Grok Build. OpenCode reads its MCP server from the private file named by `OPENCODE_CONFIG` (removed with the tab's token). Ollama tabs carry no token: they run a model, they do not call formcraft.
- refers-to: app/routers/settings.py :: read_window, write_window
- **C4.** `window.desktopTitleBar` is kept for the shell, which reads it when it builds the window.
- refers-to: formcraft_android.py; app/core/config.py :: is_android, notices_path; app/services/terminal.py :: available, unavailable; app/services/ffmpeg_fetch.py :: on_android, host_triple, _names, auto_enabled; app/services/binaries.py :: fetch
- **Android.** The engine runs in a thread inside the app with h11 and wsproto. Terminal tabs are off there. FFmpeg is `libffmpeg.so` in the native library folder, never downloaded. `FORMCRAFT_NOTICES` points at the APK's notices.

## 2026-12-21 · v0.16.0 the character engine and the character packs {#bodies-v0160}

- refers-to: native/crates/fcb-core, native/crates/fcb-py; native/form3d.json; setup/form3d.py; setup/engine_build, engine_build.bat
- **A Python module, not a second process.** `fcb_engine` (PyO3, abi3 from Python 3.11, the engine's own floor) sits in the engine that already runs, as FormSculpt's and FormFabric's modules do. Nothing in it blocks that: no GPU, no thread pool that fights the server, and each call releases the interpreter lock. A second Tauri sidecar would have needed its own start, port, signature and shutdown for no gain.
- `native/form3d.json` is the record that formai-binaries publishes, copied unchanged. `setup/form3d.py` fetches the pack (or takes `FORM3D_ARCHIVE`), checks the SHA-256, refuses any entry that is not a plain file or folder inside the one top folder, and unpacks to `vendor/`, which git ignores.
- `profile.release` keeps unwinding: with `panic = "abort"` a panic in a crate would end the whole engine, and PyO3 turns an unwound one into a Python error.
- `Spec` refuses unknown fields, so a newer caller can never have a setting silently dropped. Sliders arrive in shown units and are clamped by form3d's own table; its age slider starts at 18 and form3d refuses a table that starts lower.
- `options.correctives` is always sent, and always false: MHR's pose correctives stay off unless a person turns them on, and form3d 0.15.0 has them on by default.
- The bake writes `form3d_export::game`: the game skeleton's names on both bodies, four influences chosen by form3d over sample poses, face shapes as morph targets. The same names on every base are what lets a pose or a clip survive a change of base. About 0.1 to 0.2 seconds a body here.
- refers-to: app/services/body_packs.py; app/bodypacks/*.json; app/routers/bodies.py
- **Packs.** One record per pack, never a list from the network. The download is the starter pack's (`pack.download_file`: resumable, pinned hosts, size and SHA-256), then the tar is unpacked beside its final place and renamed in one step, with `.pack-sha256` as the stamp that makes it count as installed. `FORM3D_PACKS` names a folder with local copies, which are checked the same way. The job's payload key is `packId` because `Meter` writes its progress under `pack`.
- The records are not under `app/data`: `freeze_backend` maps that folder to another place in the frozen engine.
- refers-to: app/services/bodies.py :: status, bake, sweep, reason
- **A body is a hidden library item.** The scene keeps `asset: { $media }` like any model, so projects, `.fcrft` files, Android and undo need nothing new. `meta.bake` is a hash of the module's version, the pack and the cleaned settings, so the same body is made once. `sweep` runs at start only, when no undo history exists, and removes bodies older than a day that no project and no autosave names.
- `reason()` is the one sentence every surface shows when the module is absent or the system is Android.
- refers-to: setup/freeze_backend, freeze_backend.bat, install_all, install_all.bat; setup/notices.py :: shipped_crates, form3d_section; setup/versions.py :: workspace_version
- `install` treats the character engine as optional and says what is missing; `freeze` does not, so a release can never lose the feature unnoticed (`FORMCRAFT_NO_CHARACTERS=1` says it on purpose). The notices cover both lock files and print form3d's own LICENSE, NOTICE and third-party notices. `native/Cargo.toml` is a version site.

## 2026-12-22 · v0.17.0 garments {#garments-v0170}

- refers-to: native/crates/fcb-core/src/garment.rs :: Garment, follow, cull_under; bake.rs :: bake, fit
- **A garment is cloth plus the body it was draped on.** `.fcg` holds the points, normals, texture coordinates and triangles with the base and sliders of that body, so the same body can be made again whenever the garment has to move to another one. Skin weights are not stored: form3d's `transfer_garment` gives them on every bake, in the bind pose.
- `follow` binds each point to the nearest place of the old body with form3d's `frg_attach` and places it on the new one. Both bodies must have the same triangles, so a garment belongs to one base. The nearest search runs over 12 cm slabs of the body instead of all of it; a dress takes about a second.
- `close_seams` pulls panel edges closer than 8 mm together: FormFabric keeps sewn panels as separate pieces with a few millimetres between them, which shows as holes at the armholes.
- `cull_under` leaves out triangles of an inner layer that lie under an outer one, except two rings inside its edge. It works for skin under cloth and for cloth under cloth. Cloth and skin have different weights, so without it skin comes through in strong poses.
- `worn_on` refuses a garment that is more than 12 cm from the body on the median point: a wrong unit or another body.
- refers-to: native/crates/fcb-core/src/shorts.rs
- The shorts are cut from the skin between two heights measured from the body's own joints and lifted 1.5 mm, with the skin's weights. They need no fitting, so a character is never without something to wear, whatever its shape.
- refers-to: app/services/form_link.py; app/services/garments.py :: start, _drape
- **FormFabric does the clothing.** formcraft sends the bare body and tool calls to FormFabric's MCP on 127.0.0.1 with that app's own agent key, as FormCharacter does, and uses only FormFabric's `Agent/FormCraft` folder, which is emptied afterwards. FormFabric's window asks the person; formcraft shows its refusals unchanged. `sample_load` gets `force` only because the project it replaces is the empty one made two calls earlier; `history_list` is read first, and a project with work in it is replaced only after the person says so in formcraft as well.
- Starter garments: FormFabric's samples settled for 6 simulated seconds at 14 mm on each base's default body. A garment without a fit for the character's base is left off, not refused, so a change of base always works.

## 2026-12-22 · v0.18.0 motions, skin and FormShot {#motions-v0180}

- refers-to: native/crates/fcb-core/src/motion.rs :: motions, motion; app/services/bodies.py :: motions, motion, _made
- **A motion is a file made for one body.** The clip is retargeted by form3d onto the shaped body's own skeleton, sampled at 30 frames a second and written with the game skeleton's joint names and no geometry, so the window plays it through the clip path it already has. Same settings, same file: `_made` holds the hash lookup that bodies and motions share, and `sweep` clears both.
- A motion id is the clip's path in the pack's index. The engine looks it up in the index and reads only what the index names, so an id can never reach another file.
- The two idles come from form3d's procedural idle and need no pack.
- Names are the source's, with the performer's letter taken off (it is a field of its own) and underscores and leading zeros removed.
- refers-to: native/crates/fcb-core/src/look.rs
- **Skin is a pigment, not a colour.** Six sliders set form3d's `Pigment` and regional modifiers; every vertex is evaluated and written as a vertex colour. The brightest value per channel goes into the material's base colour and the vertices hold the share of it, so the part's swatch in the window shows a skin colour and a tint from Parts replaces it instead of multiplying a second time.
- Our ranges: melanin 0.01 to 0.45 on a square curve, so equal steps look equal; epidermis 60 micrometres and oxygenation 0.88, which keep light skin from turning grey. Face centres come from form3d's landmarks, elbows, knees and knuckles from the joints.
- refers-to: app/services/shot_link.py; app/routers/scene.py :: send_formshot
- **FormShot's live link.** `link.hello`, `link.sync` and `link.camera` go through FormShot's MCP tool `formshot_run` with that app's own agent key, so its approval, undo and address rules hold. `txn` is the clock in milliseconds. `material_policy` is `client`: a colour changed in formcraft arrives, one changed in FormShot is kept.
- FormShot's subsurface walk needs a closed mesh. Ours is open under the clothes and rendered with speckles, so the window sends the Skin type with weight 0 and the subsurface colour set.

## 2026-12-22 · v0.19.0 bases, packs, poses and garments {#characters-v0190}

- refers-to: app/services/bodies.py; app/services/body_packs.py; app/services/garments.py; app/routers/bodies.py; app/routers/settings.py :: write_characters
- **One table of bases.** `BASES` says per base which pack it needs, whether it has sliders, which heads and whether it has face shapes, and which hair is its own, so the window and the tools never test for a base by name. `needs` is the first pack that is missing.
- `hair.style` `default` means the hair of the base. A character saved before hair existed has no hair at all in its record and gets that, so nobody turns bald when an old scene is reshaped.
- The hair pack is started together with a body pack, because a made person without hair is not something we show. Both are still downloaded only after a press on Install.
- `outfit` is worked out per base from the garments that fit it. A garment is listed for a base only after it has passed there.
- `app/garments/passed.json` is the list of starter garments: one row for a garment on a base, with what the engine's own check found and, under `gate`, the row FormFabric delivered it with. A file without a row that reads 0 crossings is not offered, nor a row without its file. `setup/garments.py FOLDER` takes a delivered folder in: it fits each garment that passed there with this engine, writes the ones that pass here too, and leaves the rest out by name. MHR and MakeHuman are one base with sliders, so the first body delivered for them is the one that is taken. FormFabric delivers everything in one blue, and a top and shorts of one colour look like one piece, so a row also has a `color` (linear RGB). A row says whether the garment is a `top`, a `bottom` or `full`. A new person wears the first pair of its base under `pairs`, or else a full garment. A pair is written there by hand after a check of the two together, and goes when one of them is delivered again. A new kind of garment needs a name in that script and nothing else.
- The starter garments of 0.17.0 and 0.18.0 were never tried in poses and are gone. FormFabric's finished ones take their place, base by base, once they pass here as well. A saved character that still names one keeps working: starter ids that are not there any more are skipped, other unknown ids are still an error.
- `fit` returns what the check found. A garment the skin comes through is refused with the pose that showed it, for the person's own patterns as well as for the samples.
- **MHR pose correctives** are a setting that only the window can write (`PUT /settings/characters`, window key). There is no agent tool for it, and `body_status` only reports it. They are used for one library pose at a time.
- Ellie is copied from her pack unchanged. She takes no made garments.

## 2026-12-21 · v0.20.0 one MCP command, the Windows start and the one-folder engine {#family-pass-v0200}

- **The pipe from the window (2026-12-21).** `own_stdin()`, called by `prepare()`, moves stdin to a private descriptor and gives 0 the null device before anything loads. On Windows the C runtime locks descriptor 0 while a read waits; NumPy's OpenBLAS (its Fortran runtime looks at stdin as it loads), or a program that inherits the pipe, then waits for ever. This, not WMI, is what stopped FormWav 2.48.5: no report has shown the WMI hang described below, so that part is a precaution. GFORTRAN_STDIN_UNIT=-1 is set with `os.putenv`, so programs given a copy of `os.environ` do not get it. Checked on Linux with a shim that adds Windows' lock; not run on Windows.
- **Windows start.** `engine_start.py` is the family's file, the same in every Form app. `prepare()` is the first call in `main()` and turns off the WMI question Python 3.12's `platform` module asks with no time limit; where WMI never answers, the engine hung (`ffmpeg_fetch.host_triple` asks `platform.machine()`) and the window never opened (FormWav 2.48.5). `watch_start` logs the main thread's place when the start passes 30 seconds; it begins after the data folder is claimed and the log file is open.
- **`run mcp`.** `prepare()` turns `run mcp`, `mcp` and `--mcp` into the `mcp` this entry reads and answers `--check` itself, so `setup/mcp_stdio.py` is unchanged. From a checkout `setup/mcp` still starts `mcp_stdio.py` directly, because that runs with no venv and says the engine is not installed; only `--check` goes through the engine.
- **`mcp.launch`** in `agents/manifest.json` is written by `setup/agents.py` from the Tauri sidecar's name and the entry file, and CI runs `agents sync --check`.
- **One folder on Windows.** `setup/freeze_backend.bat` builds `formcraft-engine.exe` with the folder `formcraft-engine-files` beside it. A one-file engine unpacks itself into `%TEMP%` at every start, and an antivirus can hold it past the window's limit. The program stays the Tauri sidecar; `src-tauri/tauri.windows.conf.json` adds the folder as a resource, which Windows installs beside it. `setup/mcpb.py` packs the folder too, and the dev boot makes an empty stand-in for it. The bash script's Windows branch still makes one file; the release build uses the `.bat`. Read, not run: there is no Windows here.

## 2026-12-21 · v0.20.0 the dock tour's flag {#dock-tour-v0200}
- refers-to: app/routers/settings.py :: read_dock, write_dock; app/services/settings.py :: SECTIONS
- **Dock section.** `GET` and `PUT /settings/dock` hold `tourSeen` in a section of its own in `settings.json`, like `window`. It is not one of `KEYS`, so `/settings` answers as before. Writing needs the window key.

## 2026-12-25 · v0.21.0 Android: the start, kept settings, the Outbox and the live link {#android-v0210}
- refers-to: app/core/runtime.py :: claim; formcraft_android.py :: start, _noting, _reason (issue 25)
- **The lock.** `identity` and `_is_engine` knew only `sys.platform` "linux", and on Android it is "android". The token was empty, and `os.kill` on another app's process answers permission denied, which counts as alive, so any process with the old number passed for FormCraft. Android ends apps without a goodbye, so a lock is nearly always left. Only one process can own the app's private folder there, so a lock from another process is always taken over. Every other system keeps the check.
- **The reason.** uvicorn says only 3 when the lifespan fails. `_noting` wraps the app and keeps the exception. `start` hands out the held address only while the engine is alive, and an engine that passes 90 seconds is told to stop, so a second try cannot run beside it.
- refers-to: app/core/runtime.py :: free_port, steady_port; app/services/window_store.py; app/routers/window_store.py; formcraft_android.py :: window_script
- **Kept settings.** localStorage belongs to an address, and each start had a new port. The last port is used again when it is free (`window-port.txt`; `engine.port` is deleted at each claim and could not serve). When it is taken, the kept copy (`window-store.json`, 0600, 8 MB at most) is put back by a script before the page loads. Names that look like a secret and values that hold the window key, the agent token or a terminal token are left out on writing and on reading.
- The route takes a plain dict: half an emoji in one entry made pydantic refuse the whole save. IndexedDB is not in the copy; only pack thumbnails live there and they are made again.
- refers-to: app/services/outbox.py; app/routers/android.py; app/services/media.py; app/services/builtin_runners.py
- **The Outbox.** One fresh subfolder per save, so two files of one name never meet. Names are cut at 180 bytes, not characters, because Android's limit is in bytes. It is swept at each start, not after a time, because a person may leave the sheet open for hours. `Download` may write there; the other private folders stay refused.
- Automatic saving of finished results does nothing on Android: it made second copies in a folder nobody can open.
- refers-to: app/services/events.py :: pong; app/routers/events.py
- **The heartbeat is an event.** It was a comment, which EventSource never shows to the page. `POST /events/ping` answers over the named stream, so an answer proves that very stream is alive. It has no window key because it changes nothing; LocalGuard still covers it.
- **Open.** `scene_export`, `projects_export` and `library_save_copy` still write into the app's private folder on Android, where another app cannot read the file. Checked with the Android packages on Linux, not on a device.

## 2026-12-25 · v0.21.1 paid runs: one start, one price, one place that may start them {#paid-runs-v0211}

- refers-to: app/routers/generate.py; app/routers/jobs.py; app/routers/keys.py; app/core/window_key.py
- **Window key.** `POST /generate`, `POST /jobs`, `POST /jobs/{id}/resume` and `PUT` and `DELETE /keys/{provider}` depend on `window_key.require`, like the settings routes. The MCP tool `generate` calls the Python function, so it does not pass the dependency; it has its own approval. `POST /keys/{provider}/check` and `POST /media/{id}/world/complete` stay as they were: neither starts a paid run nor changes a key.
- refers-to: app/services/jobs.py :: resume, RESUMABLE; app/services/generation.py :: Pass.wait
- **Resume.** A failed or timed out `gen.*` job goes back to `queued` only when `payload.remote` holds both `requestId` and `handles`, the two things `Pass.submission` needs. With either missing, `Pass.go` would send, and bill, a new request. `remote.refused` is set when the provider itself reports the run as failed, so nothing is offered that cannot work. The update names the source states, so two presses give one resume and one 409.
- refers-to: app/providers/worldlabs.py :: submit, ADOPT_AGAIN_SEC
- **World Labs and 5xx.** `generation._unsent` reads a 5xx as "not taken", which fal documents and World Labs does not. After a 5xx the start is looked for twice by its tag and then reported as `network`, which is never sent again.
- refers-to: app/planner/pricing.py :: quote; app/planner/inputs.py :: source_seconds, billed_input_seconds; app/catalogue/validate.py
- **Lengths in the price.** Two rules, both in the data. A price per second without `durationSec` in `multiply` is billed by the source clip: its length and the `lengthTiers` factor are multiplied in. `inputSeconds: {input, minTimes}` is for models that also bill the reference videos: their seconds are added to the output, at least `minTimes` times the output (Kling 4.0 bills at least twice). When a length is unknown the answer carries `openEnded`, and `approval_cost` answers None for it, so an agent is always asked.
- `POST /costs/estimate` has counts and no files, so for these models it says that the length is not known.
- **Rates.** `checked` is the day a price page was read. Seedance 2.0 with reference videos is 0.614 of the plain rate, 2.0 Mini, 2.0 Fast and 2.5 are about 0.6; the reduced rows are derived from that where fal prints no figure per second.
- refers-to: app/planner/options.py :: _enum; app/catalogue/__init__.py :: _window_model
- **`retired`.** Meshy 7.1 and 6 take only the standard mesh type. The three values left `values` and are named in `retired`, so a stored request that asks for one is refused by name. Snapping it to `standard`, as other values are snapped, would start a paid run of something else. An option with one value left is not sent to the window.
- Four models were removed whole: GPT Image 1.5, Hunyuan 3D 3.1 Part, Hunyuan 3D 3.1 Smart Topology and TripoSplat. fal answers "not found" for their endpoints.

## 2026-12-25 · v0.21.1 files, projects, keys and agents {#reliability-v0211}

- refers-to: app/routers/media.py :: _import_all, import_media
- **`created`.** `POST /media/import` names the items that were not in the library before. The id of an import is the hash of its bytes, so importing a file that is already there answers the older item. A caller that imports only to save to disk may delete what is in `created` and nothing else. An item taken back from the trash counts as created, and deleting it puts it where it was.
- refers-to: app/services/projects.py :: using, _plain_slots; app/services/media.py :: purge_trash
- **Files in use.** `using` reads each project once and compares the quoted ids in it with the ids asked for. A search per id took 21 seconds for 500 files in 40 projects. The trash keeps a file on disk while a saved project names it.
- `_plain_slots` also walks `results[].media` of a canvas, so export packs those pictures and import renames their ids through the same slots. The format did not change.
- refers-to: app/services/projects.py :: autosave_hold, HELD_PATTERN
- **Recovery copies.** There is one live file per kind. `POST /autosave/hold`, called once when the window starts and before it watches anything, renames a copy left by the last run to `scene-held-1.json` and so on. Only Restore or Discard deletes a held one.
- refers-to: app/services/secrets.py :: _lookup
- **The file wins.** The sealed file holds a key only when the system store never took it or refused a newer one, because every successful write clears it. So a key in the file is the newest and is used, and it is offered to the store once per start.
- refers-to: app/services/agents.py :: Bridge.bye, Bridge.next_item
- **Unanswered requests.** `bye` puts requests back into the queue that were shown and not answered. A poll that began before the goodbye does not take them, or the closing window would swallow them again. The window ignores an id it already shows.
- refers-to: app/services/media.py :: _name_context
- **`{seed}`.** Read from `request.options.seed` plus `remote.index`, because the planner sends seed plus place for a run of several requests.

## 2026-12-28 · v0.22.0 Patina, a separate program for materials {#patina-v0220}
- refers-to: app/services/form_patina.py :: install, render, preview, build_shape, told, RUNNER, OWNER, cancel; app/services/form_patina_routes.py :: make_router, _long, _gone
- **Family files.** The same bytes in FormSurface, FormSculpt, FormShot and formcraft. Patina needs its own Python 3.13 with numpy, scipy and wgpu, about 330 MB, so it is fetched when the person asks and never bundled. Only pinned files are taken: uv by SHA-256, Patina's source at commit 57d4a62 by a digest over the files kept, the packages by the hashes in Patina's `uv.lock`. The last step draws a 64 pixel probe, so an install that cannot draw says so then. One copy for the family lives in the cache folder, the person's recipes apart from it.
- **macOS.** Patina says it does not support macOS, because it asks wgpu for Vulkan only. The runner asks for Metal there. That has not been run on a Mac.
- **Left out.** The Blender worker (GPL-3.0-or-later) and the game-engine `.asset` files are never written. `scan(...)` in a recipe is refused, since it reads scanned surfaces from any folder, and only Patina's own four shapes can be built, since a shape file is a Python program.
- **Nobody waiting.** The child holds the reading end of a pipe and ends with the engine, `_spawn` looks once a second whether the interpreter is closing, and the route stops it when the window goes away. `request.is_disconnected()` never says yes behind an `@app.middleware("http")`, so `_gone` waits on `receive()`.
- refers-to: app/services/patina.py :: add_material, add_shape; app/routers/patina.py; app/services/mcp_tools.py :: patina_info, patina_preview, patina_add, patina_shape
- **Library items.** A material is one colour picture whose `meta.credit.maps` holds the ids of the others, the same shape a starter material has, so the scene, the materials list and `materialMediaId` take it as they are. A metalness map that is black throughout is left out: the slider at 0 says the same. Library imports are by content, so adding the same material twice gives the same items.
- The window's own routes need no window key except install and remove, as the starter pack's do. Install is not offered to agents. The four tools are engine-direct: 56 with them, 116 in all.
- Run on Linux with a software Vulkan driver: the install from nothing, a material on a box, a shape in the scene, the four tools with the owner's yes, the engine killed while drawing. Not run: Windows, macOS, a graphics card, the frozen engine.

## 2026-12-29 · v0.23.0 FormMaterials, 991 presets and the person's own {#formmaterials-v0230}
- refers-to: app/services/form_patina.py :: _ours, told, save_recipe, rename_recipe, share_recipe, take_recipe, preview; app/services/form_presets/index.json; app/services/patina.py :: _credit; app/services/mcp_tools.py :: formmaterials_info, formmaterials_preview, formmaterials_add, formmaterials_shape; ../setup/freeze_backend; ../setup/freeze_backend.bat
- **The name.** The owner's name for it is FormMaterials, so every text, message, menu and tool says that. The program that draws is still Patina by Kim2091 under Apache-2.0, and its licence asks that the credit stays: one line at the bottom of the window, the download page, NOTICE, LICENSES.md and the first lines of a preset made from one of its own (`_credited`). File names, routes, recipe ids (`patina/...`) and the `FORM_PATINA_*` variables keep the old word, because libraries already hold the ids. The agent tools changed name before any release carried them.
- **Presets.** `form_presets/` holds 991 recipes written for the Form apps, none a copy of Patina's 22; with those the window lists 1,013. A 448 px picture of each comes along (11.7 MB in all), because drawing a thousand on the person's computer would take most of an hour. `told("recipes")` answers ids by shelf above 60 and full lines only for words given in `name`: a thousand lines would fill an agent's context.
- **The person's own.** A shared preset is one JSON file (`.formpreset`); `take_recipe` also reads the plain text of a recipe, checks both like any text and gives a taken name a number. `preview` now writes the picture of a saved preset when the drawing was in the cache too.
- Every preset drawn at 512 px, exported and its join compared with the inside of the tile, and every slider drawn at both ends, on a software Vulkan driver: no failures, no seams. Not run: Windows, macOS, a graphics card, the frozen engine.

## 2026-12-29 · v0.24.0 3,000 presets {#formmaterials-v0240}
- refers-to: app/services/form_presets/index.json; app/services/form_patina.py :: _ours, told, INFO_TEXT; app/services/mcp_tools.py :: formmaterials_info
- **No two the same drawing.** 1,987 more presets, so the window lists 3,000 with Patina's 22. A colour is one slider away, so a recolour does not count as a preset: each was compared with all the others by the shape in its picture, at any shift, and by its look. 256 of the first 991 were another one in a different colour or nearly so; each has a build of its own and keeps its id. What the comparison still names are 16 pairs of different things with the same simple ground, such as bamboo poles and striped cotton.
- **One file for the list.** `index.json` holds shelf, id and line of every preset; `_ours` read 3,000 recipe files each time the window opened to get the same lines. `told("recipes")` answers full lines up to 60 found, ids up to 400, and the shelves with their numbers above that. Every picture is 400 px wide at quality 32, which looked the same as 50 side by side; presets and pictures are 28.4 MB in all.
- Every new and rebuilt preset drawn at 512 px, exported and its join compared with the inside of the tile, and every slider drawn at both ends, on a software Vulkan driver. The join test names 25 where a joint of the pattern lies on the tile's edge; those were looked at and have no seam. The slider ends were drawn without error but mostly not looked at. Not run: Windows, macOS, a graphics card, the frozen engine.
