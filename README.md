<h1 align="center">formcraft</h1>

<p align="center"><b>Generate, stage & cut: AI images, video, audio, 3D & worlds in one form-family studio.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v0.8.0-f97316" alt="version v0.8.0" />
  <img src="https://img.shields.io/badge/status-in%20build-555555" alt="status in build" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-555555" alt="license Apache-2.0" />
</p>

## What it is

formcraft is a desktop studio for AI-assisted scenes. Generate images, video, music, sound, 3D meshes & explorable worlds from prompts & references; block out shots in a 3D scene w/ posable characters, props & framed cameras; paint & mask in a layered 2D canvas; collect references on a moodboard; cut the results in a built-in multi-track video editor. Everything lives in a local library on your own machine, & generation runs on your own provider keys: no account, no credits.

**Stack:** Tauri 2 shell · vanilla TypeScript, Vite & Three.js · Python FastAPI engine · macOS, Windows & Linux

## Highlights

- **Create images, video & audio** 32 image, 35 video & 12 music, sound & voice models on fal, picked from one list w/ the options each model really has, references from your library, & a dollar estimate before every run
- **3D objects & worlds** image or text to 3D objects & explorable worlds, shown in built-in model & Gaussian splat viewers w/ covers in the feed & library
- **A 3D scene studio for real shots** stand inside a World Labs world at true scale or a set, place rigged characters & props (generated from a prompt or picture right in the scene, or from the CC0 starter pack), pose & frame them, then describe the shot in the prompt bar & turn the camera's frame into a photoreal still, & a still into a clip
- **An original starter kit** 89 characters, creatures, objects, sets, skies, motions & poses, all made in code, nothing borrowed
- **A 2D canvas** paint, erase, shapes, pictures & 3D models in layers, an inpainting mask, & Generate that sends the mask or the whole composition to the right kind of model
- **Moodboards** boards of pictures, videos, notes, colours & links in a fast grid w/ sections, ratings, tags & a palette, plus a free canvas w/ groups, snapping & layout tools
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

git, Python 3.11 or newer, Node 20.19 or newer. For the desktop window: Rust stable, & on Linux WebKitGTK 4.1 (`libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf libssl-dev build-essential pkg-config`).

### macOS & Linux

```shell
chmod +x formcraft formcraft_oc_install
./formcraft_oc_install        # checks the requirements, then installs the engine & the window
./formcraft boot              # engine on 8290 & the window on 5290; open http://localhost:5290
./formcraft boot --desktop    # the same, in the desktop window
./formcraft desktop build     # a desktop app for this computer (run ./formcraft install-desktop once first)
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

Provider keys are entered in Preferences, Connections, & kept by the engine in the system password store, never in a file in this repo.

## Architecture

```
formcraft/
├── formcraft, formcraft.bat          the one command: install, boot, engine, frontend, desktop build, version
├── frontend/                         the window: vanilla TypeScript & Vite
│   └── src/  engine/ (DOM-free) · io/ (engine client) · ui/ (shell, create pages, prompt box, feed, lightbox) · styles/ (tokens)
├── backend/                          the local engine: FastAPI, jobs, events, library, keys, settings, ffmpeg
│   └── app/  providers/ (fal, World Labs) · catalogue/ (model data) · planner/ (requests & estimates) · services/ (generation jobs)
├── src-tauri/                        the desktop shell: splash, window, engine start, OS integration
├── setup/                            install, boot, freeze & build helpers behind ./formcraft
└── assets/                           repository art (icon source)
```

## Agents (MCP)

`./formcraft mcp` runs a stdio MCP server so Claude Code, Claude Desktop, Codex & Cursor can generate, search the library, manage projects &, w/ the window open, drive the Scene, Canvas, Board & Edit studios. It attaches to the running app's engine, or starts a headless one & stops it when the client leaves. Agents are off by default: turn them on in Preferences, Agents, where you also rotate the token, set allow, ask or deny per client & see the last 200 calls. Risky actions ask in the window, & `generate` refuses w/o an `acceptCostUsd` at or above the estimate. FormPortal can write the client entries; by hand:

```shell
claude mcp add --transport stdio formcraft -- ./formcraft mcp
```

Setup for each client, the tool list & the consent rules are in the [wiki](https://github.com/nodemode-dev/formcraft/wiki/Agents-and-MCP). Two Claude skills live in `.claude/skills/`.

## Packaging & release

Installers (dmg, NSIS, AppImage, deb) are built & published by formcompiler & installed through FormPortal; this repo supplies `ci.yml` (build & type-check only), `./formcraft desktop build` & `./formcraft version`. A release is a `compile_v<version>` branch whose version files agree; signing keys & the updater key stay w/ the owner. See `.docs/BRANCHING.md` & the [wiki](https://github.com/nodemode-dev/formcraft/wiki/Packaging-and-Release). No release has been built yet on macOS or Windows.

## Docs

The wiki source is `.docs/wiki/`: [Home](https://github.com/nodemode-dev/formcraft/wiki) covers install, the studios, the Edit studio, projects & `.fcrft` files, provider keys, agents, release & troubleshooting.

## Status

In build: v0.8.0 opens formcraft to agents & gets it ready to release. `formcraft mcp` is an MCP server over stdio: 44 engine tools (generate, jobs, library, projects & more) plus 30 studio tools through the open window. Agents are off until you switch them on in Preferences, Agents; risky calls ask first, & generate needs an accepted cost. It ships two Claude skills, CI that builds & type-checks, MCP bundles, an in-app updater (needs the owner's key) & a new icon. v0.7.0 added the Edit studio, a multi-track video editor: overlay, main & audio tracks, trim, split, ripple, snapping, bookmarks, keyframes w/ a graph editor, nine mask kinds, blur, text, stickers, an original sound set, backgrounds & guides, export to MP4 or WebM to disk & the library. Shots, library items & lightbox items go to it w/ Add to edit; a shared media panel now feeds Canvas, Board & Scene too. Which export format works depends on the encoders on your machine; the export panel says what is missing & why. v0.6.0 reworked the Scene studio around making real shots. Add a fal key (& a World Labs key for worlds) in Preferences, Connections. Generation was checked against the providers' published schemas & a mock of their APIs; no run has been made against the real services from this build environment. Recording on Linux needs a webview or system ffmpeg w/ an H.264 encoder; the bundled LGPL ffmpeg has none. Not yet run on a real Mac or Windows PC.

## Family

formcraft is part of the form family: built & released by formcompiler for macOS, Windows & Linux, & installed, updated & connected to coding agents through FormPortal.

## Licensing

Apache License 2.0. Copyright 2026 NodeAgentc, Inc. See [LICENSE](LICENSE) & [NOTICE](NOTICE).
