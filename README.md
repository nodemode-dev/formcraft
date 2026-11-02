<p align="center">
  <img src="assets/formcraft_icon.png" alt="formcraft logo" width="160" />
</p>

<h1 align="center">formcraft</h1>

<p align="center"><b>The generation studio of the form family: AI images, video, audio, 3D & worlds, staged in canvases & scenes, cut on a timeline.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v0.8.1-f97316" alt="version v0.8.1" />
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 20.19+" />
  <img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-555555" alt="license Apache-2.0" />
</p>

## What it is

formcraft is a desktop studio for macOS, Linux & Windows, built in the image of its siblings formvis (image) & formcut (video). Generate images, video, music, sound, 3D meshes & explorable worlds from prompts & references; block out shots in a 3D scene w/ posable characters, props & framed cameras; paint & mask in a layered 2D canvas; collect references on a moodboard; cut the results in a built-in multi-track video editor. Everything lives in a local library on your own machine & generation runs on your own provider keys: no account, no credits. Projects save as `.fcrft` files that carry their media; formcompiler builds the releases & FormPortal installs them & connects formcraft to coding agents.

**Stack:** vanilla TypeScript + Vite + Three.js · Python + FastAPI · Tauri 2 · **Scale:** v0.8.1, phases 1 to 24 of 24 (a parity ledger of 957 studied features, each built, covered, dropped w/ a reason or deferred for the owner; 122 checked models; 74 MCP tools)

## Highlights

- **Create images, video & audio** 32 image, 35 video & 12 music, sound & voice models on fal, picked from one list w/ the options each model really has, references from your library, & a dollar estimate before every run
- **3D objects & worlds** image or text to 3D objects & explorable worlds, shown in built-in model & Gaussian splat viewers w/ covers in the feed & library
- **A 3D scene studio for real shots** stand inside a World Labs world at true scale or a set, place rigged characters & props (generated from a prompt or picture right in the scene, or from the CC0 starter pack), pose & frame them, then describe the shot in the prompt bar & turn the camera's frame into a photoreal still, & a still into a clip
- **An original starter kit** 89 characters, creatures, objects, sets, skies, motions & poses, all made in code, nothing borrowed
- **A 2D canvas** paint, erase, shapes, pictures & 3D models in layers, an inpainting mask, & Generate that sends the mask or the whole composition to the right kind of model
- **Moodboards** boards of pictures, videos, notes, colours & links in a fast grid w/ sections, ratings, tags & a palette, plus a free canvas w/ groups, snapping & layout tools
- **The Edit studio** a multi-track video editor: overlay, main & audio tracks, trim, split, ripple, 10 px snapping, bookmarks, keyframes w/ a curve editor, nine mask kinds, blur, text, shape stickers, 24 original sounds, backgrounds & guides, export to MP4 or WebM to disk & the library; shots, library & lightbox items arrive w/ Add to edit
- **Agents through MCP** `./formcraft mcp` lets Claude Code, Claude Desktop, Codex & Cursor generate, wait on jobs, search the library, manage projects &, w/ the window open, build edits & stage scenes: 44 engine tools plus 30 studio tools, off until you allow them, risky calls asked in the window & spending only w/ an accepted cost
- **Desktop apps & updates** `./formcraft desktop build` makes the app for this computer; formcompiler builds the dmg, NSIS, AppImage & deb, & Preferences, Updates installs signed updates once the owner's key is set
- **Video background change & video region removal** swap a clip's background from a reference picture, or paint out a region on a frame & let the model clean the whole clip
- **Mesh tools & FBX** split, segment, clean & remesh 3D models; FBX files turn into GLB on upload & keep their rigs & clips
- **Tools** Angles w/ an orbit sphere, Remove background, Remove a region w/ mask painting, a Frame extractor, & Storyboard w/ shots, a timeline, playback & sketching
- **A real library** folders, tags, favourites, characters, prompt history & drag & drop over a grid that stays smooth at ten thousand items
- **Projects** `.fcrft` files that carry their media w/ them, opened from Home, the File menu or your file manager
- **A checked model catalogue** 122 models as data, each field, limit & price read from the provider's own schema & price page
- **Your keys, your machine** generation runs on fal & the World Labs API w/ keys kept in the system password store; the library, jobs & settings stay on this computer
- **A real job queue** every job has a state, real progress when the provider reports it, cancel, a timeout & recovery after a restart, all visible in the status bar's Jobs list
- **One library** imports & results are stored by content, w/ thumbnails, video posters & durations, & saved copies that never overwrite a file
- **Family shell** the form family's splash, title bar, menus (native on macOS), Home screen, Preferences & themes, w/ no white frame at start-up
- **Every shortcut rebindable** one registry for the whole app, two presets, conflict handling & a hold-to-show cheatsheet
- **ffmpeg shared w/ the family** an ffmpeg any form app already installed is reused; otherwise the LGPL build is downloaded once & checked file by file

## Quick Start

### Requirements

git, Node 20.19+ or 22.12+, Python 3.11+. Desktop builds also need Rust (`https://rustup.rs`) & on Linux WebKitGTK 4.1 (`libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf libssl-dev build-essential pkg-config`). `./formcraft_oc_install --check` checks them.

### macOS & Linux

```shell
chmod +x formcraft_oc_install formcraft
./formcraft_oc_install
./formcraft boot
```

Desktop app:

```shell
./formcraft install-desktop
./formcraft boot --desktop
./formcraft desktop build
```

Agents (MCP), from a client such as Claude Code:

```shell
claude mcp add --transport stdio formcraft -- ./formcraft mcp
```

### Windows

```shell
formcraft_oc_install.bat
formcraft.bat boot
```

### Ports

| Service | URL | Notes |
| --- | --- | --- |
| Window (dev) | http://localhost:5290 | Vite, `server.host` false, proxies `/api` to the engine |
| Window (preview) | http://localhost:5291 | `vite preview` |
| Engine (dev) | http://127.0.0.1:8290 | FastAPI, loopback only; the desktop app picks a free port |

## Configuration

| Variable | Purpose |
| --- | --- |
| `FORMCRAFT_DATA_DIR` | where the library, jobs, settings & logs live (default: the platform's app data folder) |
| `FORMCRAFT_PORT` | engine port (`0` picks a free one) |
| `FORMCRAFT_DEV` | `1` runs the engine in dev mode on 8290 w/ the dev window allowed |
| `FORMCRAFT_FFMPEG_AUTO` | `1` lets a dev engine download ffmpeg; frozen builds download by default |
| `FORMCRAFT_MCP_URL` | `formcraft mcp` only: attach to the engine at this URL instead of finding or starting one |
| `FORMCRAFT_MCP_TOKEN` | `formcraft mcp` only: the agent token to use w/ `FORMCRAFT_MCP_URL` (default: the token file in the data folder) |

Set them in the shell. No `.env` is read or committed. Provider keys are entered in Preferences, Connections, & kept by the engine in the system password store, never in a file in this repo.

## Architecture

```
formcraft/
├── frontend/              the window (vanilla TS + Vite + Three.js)
│   ├── src/engine/        DOM-free engines: commands & shortcuts, the scene, canvas, board & edit stores, the edit renderer & audio mix
│   ├── src/ui/            the family shell, Create pages, Library, tools, & the Canvas, Scene, Board & Edit studios
│   ├── src/automation/    the agents bridge & the 30 studio tools it runs in the window
│   ├── src/io/            the engine client
│   └── src/styles/        tokens & stylesheets (tokens only, z-index from the scale)
├── backend/               the engine (FastAPI): providers (fal, World Labs), the model catalogue & planner, jobs, library, projects, export sessions, sounds, the MCP server
├── src-tauri/             the desktop shell (Tauri 2): splash, engine start or attach, OS integration, the mcp hand-off, updates
├── setup/                 install, boot, freeze, desktop, release-notes, MCP bundle & stdio launcher scripts behind ./formcraft
├── .claude/skills/        formcraft-harness (changing this repo) & formcraft-driving (using the app through MCP)
├── .docs/wiki/            the GitHub wiki pages; .docs/BRANCHING.md the branch model
├── .github/workflows/     CI: typecheck, build, engine selfcheck, version agreement, skills check (no tests)
└── assets/                repo-level art: the icon master that src-tauri/icons is generated from
```

## Agents (MCP)

`./formcraft mcp` attaches to the running app's engine, or starts a headless one & stops it when the client leaves. Agents are off by default: turn them on in Preferences, Agents, where you also rotate the token, set allow, ask or deny per client & see the last 200 calls. Studio tools need the window open; w/o it they answer `window_required` within a few seconds. Setup for each client & the full tool list are in the [wiki](https://github.com/nodemode-dev/formcraft/wiki/Agents-and-MCP). Not yet tried w/ a real client on any OS, nor w/ Claude Desktop & an `.mcpb` bundle.

## Providers & export

Generation runs on fal & the World Labs API w/ your own keys; every request was checked against the providers' published schemas & a mock of their APIs, but no run against the real services has been made from this build environment. Which Edit export format works depends on the encoders on your machine; the export panel says what is missing & why. Recording on Linux needs a webview or system ffmpeg w/ an H.264 encoder; the bundled LGPL ffmpeg has none.

## Development

Branches: `main` plus `compile_v<version>` release branches, see `.docs/BRANCHING.md`. Docs live in `.docs/wiki/`; project skills in `.claude/skills/`. Changes follow the family's rules: single-region hand edits, zero DOM flash, tokens only, no emoji, no tests until the owner calls the app stable, decisions & removed code in `frontend/HASHOUT_LOG.md`, `backend/HASHOUT_LOG.md` & `src-tauri/HASHOUT_LOG.md`. Commits are Conventional Commits as `nodemode-ai <mackin@nodemode.ai>` w/o attribution trailers.

## Status

All 24 phases of the plan have landed; parity w/ the studied app is measured by a ledger audit of 957 rows & waits on the owner's sign-off of 25 of them. Phases 1 to 9 brought the scripts, the engine, the family shell, the providers & a 122-model catalogue, the Create pages, the library, projects & the tools. Phases 10 to 15 added the Scene studio w/ its original starter kit, the Canvas, the Board & video background change. Phases 16 to 18 reworked the Scene studio around real shots (worlds at true scale, generate into the scene, the prompt bar w/ Animate, the CC0 starter pack). Phases 19 to 21 added the Edit studio, its timeline & its effects & panels. Phases 22 to 24 opened formcraft to agents through MCP, added CI, release files, the in-app updater & a new icon, & audited the ledger. The Linux build is checked here; the macOS & Windows builds are configured but untested. v1.0.0 is cut when the owner pushes the first compile branch w/ the signing & updater keys.

## Contributors

| Name | Role |
| --- | --- |
| nodemode-ai | owner |

## Licensing

Apache-2.0, Copyright 2026 NodeAgentc, Inc., see `LICENSE` & `NOTICE`.
