<p align="center">
  <img src="assets/app-icon/formcraft-256.png" width="128" height="128" alt="FormCraft icon: a violet crystal landscape inside a camera viewfinder frame">
</p>

<h1 align="center">FormCraft</h1>

<p align="center">
  <b>The generation studio from the FormAI family of apps. AI images, video, audio, 3D and worlds,</b><br>
  staged in canvases and scenes and cut on a timeline; agents drive it over MCP.<br>
  Runs locally, no account, on your own provider keys. Free and open-source under Apache-2.0.
</p>

<p align="center">
  <img alt="version v0.24.1" src="https://img.shields.io/badge/version-v0.24.1-eef0f4?style=flat-square">
  <img alt="TypeScript, Vite and Three.js" src="https://img.shields.io/badge/TypeScript%20%C2%B7%20Vite%20%C2%B7%20Three.js-3178c6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Python and FastAPI" src="https://img.shields.io/badge/Python%20%C2%B7%20FastAPI-3776ab?style=flat-square">
  <img alt="macOS, Windows and Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-native-2f7bf5?style=flat-square">
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-3a3a3a?style=flat-square">
  <img alt="Status: Live - v0.24.1" src="https://img.shields.io/badge/status-Live%20--%20v0.24.1-2ea043?style=flat-square">
</p>

<p align="center">
  <a href="https://formai.tools/"><b>formai.tools</b></a> ·
  <a href="#run-it-from-source">Run it from source</a>
</p>

<br>

<p align="center">
  <img src="docs/images/formcraft-hero.webp" alt="The FormCraft Scene studio with a marble bust on a plinth, a treasure chest, an armchair, a rubber duck and a lantern in front of a sunset photo, with the outliner on the left and the prompt bar below" width="100%">
  <br>
  <sub>The Scene studio: CC0 models staged in front of a photo backdrop, framed by a camera, ready for the prompt bar. This picture was taken before 0.10, which docks the outliner and inspector as resizable columns.</sub>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#everything-in-the-box">In the box</a> ·
  <a href="#built-for-agents">Agents</a> ·
  <a href="#under-the-hood">Under the hood</a> ·
  <a href="#download">Download</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#run-it-from-source">Run from source</a>
</p>

<br>

<table>
  <tr>
    <td width="25%" valign="top"><h3>Every medium</h3>Generate images, video, music, sound, 3D meshes and explorable worlds from one prompt bar, with the options each model really has.</td>
    <td width="25%" valign="top"><h3>Stage the shot</h3>Block out a 3D scene with props and cameras, dress it in any of the 3,000 material presets of FormMaterials (brick, wood, cloth, metal and more, or one you made yourself; its drawing program is downloaded on request), then turn the camera's frame into a still and a still into a clip.</td>
    <td width="25%" valign="top"><h3>Your keys</h3>Generation runs on your own provider keys, kept in the system password store. No account, no credits.</td>
    <td width="25%" valign="top"><h3>Agent-ready</h3>The same engine from the window and from an MCP server with 56 engine tools always available and 60 more when the window is open, for Claude Code, Codex, Cursor, Antigravity and Grok.</td>
  </tr>
</table>

<br>

## Features

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/formcraft-timeline.webp" alt="The Edit studio with the library on the left, a Venice sunset clip in the preview, transform controls on the right and four tracks of clips, titles and music on the timeline" width="100%"><br><sub>The Edit studio: four clips, titles, a music bed and drums on one timeline.</sub>
      <h3>Cut on a timeline</h3>A multi-track editor with trim, split, ripple, snapping, in and out points, loop, fades, cross dissolves, keyframes and masks, with lock, solo, mute and hide on every track and a half or quarter quality preview for long cuts. Export to MP4 or WebM to disk and the library, or send the file to FormEncoder.</td>
    <td width="50%" valign="top"><img src="docs/images/formcraft-canvas.webp" alt="The Canvas studio with three photos, a white brush stroke, an orange circle and a blue triangle layered on a dark canvas, with a prompt box below" width="100%"><br><sub>The Canvas studio: photos, shapes and a brush stroke in layers.</sub>
      <h3>Paint and compose</h3>Layer pictures, shapes, text and 3D models in a Layers panel with opacity and blend modes, select with a rectangle or a lasso, crop or extend the page, paint a mask, then choose how to generate: change the whole image, only the masked area, or extend it. Review each result before you keep it. Export the canvas as a picture.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/formcraft-board.webp" alt="A moodboard grid with five colour swatches, a note and a City section of photos, with tag filters above" width="100%"><br><sub>A board in grid view with palette, note and sections.</sub>
      <h3>Collect references</h3>Boards of pictures, clips, notes, colours and links, with sections, ratings, tags, a palette and undo. Make a prompt from a board.</td>
    <td width="50%" valign="top"><img src="docs/images/formcraft-references.webp" alt="A free board canvas with eight photos laid out in rows and a text label reading Warm light" width="100%"><br><sub>The same kind of board on a free canvas.</sub>
      <h3>Lay it out freely</h3>Switch a board to a free canvas with groups, snapping, align and distribute, and arrows that follow their items, present it full screen, or export it as a picture.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><h3>Stage in 3D</h3>The Scene studio has a docked layout: an outliner on the left, an inspector on the right, and a timeline below, all resizable, with Reset layout in the file menu. Move around with the usual 3D editor controls: orbit, pan, zoom, fly, snap to front, side and top views, switch to orthographic, and show the scene as wireframe or bounding boxes, or one object at a time. Select several objects and move or edit them together, copy and paste any object, and frame the shot in camera view with safe-area guides. Give shapes and models materials with texture maps, and light the scene with a saved environment image. Make adult characters from Blender Studio's realistic and stylized bodies, or from adjustable bodies with 30 sliders for height, age, build and proportions (optional downloads, on a computer, not on Android), with hair, brows and lashes drawn as strands, eyes, a mouth and a library of 37 poses. Bring in Ellie from Sprite Fright. Dress them in garments that stay outside the body as it moves, or have FormFabric draft and drape a garment on exactly that body. Choose their skin, put any of 471 library motions on them, export them as a GLB with skeleton, clothes and motion, or send the scene to FormShot for a photoreal render. Characters from FormCharacter, FormSculpt and other tools come in with their skin, eyes, teeth and hair as separate parts, their face shapes and their own animations; pose them, put motions on them and attach props to any bone. Record renders the timeline to MP4, with optional depth and mask videos.</td>
    <td width="50%" valign="top"><h3>Start from something</h3>Open one of 6 demo projects without a key. Browse the starter library: 653 CC0 and public domain items in 17 packs, 27 of them 3D models and 86 materials, plus HDRI skies, pictures, clips, sounds and music, free for any use, each taken from its publisher's own website. Drag them from the floating Library window onto any studio. Each studio has a short tour, and the Jobs button in the title bar shows what is running. Save a project to a <code>.fcrft</code> file with Save, Save As or Save a Copy; unsaved scenes and canvases are kept and offered back after a crash.</td>
  </tr>
</table>

## Everything in the box

<table>
  <tr>
    <td width="33%" valign="top"><h4>118 catalogued models</h4>31 image · 43 video · 12 audio · 15 mesh · 4 world · 13 utility · each field, limit and price read from the provider</td>
    <td width="33%" valign="top"><h4>Studios and tools</h4>Create · Canvas · Scene · Board · Edit · Angles · Remove background · Remove region · Frame extractor · Background change · Storyboard · Mesh tools</td>
    <td width="33%" valign="top"><h4>Formats</h4>Opens: PNG · JPEG · WEBP · GIF · MP4 · MOV · WEBM · MP3 · WAV · GLB · glTF · FBX · OBJ · STL · SPLAT · Native: <code>.fcrft</code>. GLB, glTF, FBX, OBJ and STL open and can be placed; OBJ and STL are converted to GLB in the window and show in neutral grey, because the library keeps no material file beside them. USDZ and DAE are stored in the library but cannot be previewed or placed yet. Exports: MP4 · WebM · PNG · <code>.fcrft</code> · GLB for characters and rigged models; no GIF or image sequence export yet.</td>
  </tr>
</table>

## Built for agents

`./formcraft mcp` always serves 56 engine tools (generate, wait on jobs, search the library, manage projects, make materials with FormMaterials) and adds 60 studio tools while the window is open, 116 in all. An agent can build a scene, make, shape, dress, place, pose, animate and export characters, set keyframes, record, save and export it, and send it to FormShot without a selection or an open panel.

```sh
./formcraft mcp --where                                   # print the data folder and engine it would use
claude mcp add --transport stdio formcraft -- "$PWD/formcraft" mcp   # register with Claude Code, from the repository folder
./formcraft run mcp      # MCP server on stdio for Claude Code, Codex, Cursor, Antigravity, OpenCode and Grok Build
./formcraft run mcp --check   # its name, version and number of tools
./formcraft agents install   # writes .mcp.json (Claude Code and Grok Build), .codex/config.toml, .cursor/mcp.json, opencode.json and Antigravity's ~/.gemini/config/mcp_config.json, installs the skills
```

Agents are off until you allow them in Preferences, Agents. A request shows as a card in the window that does not block it. Choose per agent: Ask every time, Ask once per session, Always allow in this project, or Always allow everywhere. Spending can be allowed up to a limit you set, and every grant is listed and can be removed. The Agents button at the top right opens the agent dock, with Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama and a terminal in tabs; a program that is not on the computer gets an Install button that runs its maker's installer in a tab, with the command shown.

**Providers and the Assistant.** Preferences, Providers holds a language model provider: OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama, LM Studio, or your own OpenAI-compatible address, with its model and key (kept in the system password store, or an encrypted file only you can read). Turn on the Assistant there and ask it in words in the dock's Assistant tab: it runs formcraft's own commands, the same ones as the menus, and never starts a paid generation. It is off until you turn it on.

**Menus and titlebar.** On Windows and Linux formcraft draws one titlebar with its menus, the window buttons and resize edges. On Linux, Preferences, Interface, Use the desktop's titlebar (or the same item in the View menu) keeps the desktop's titlebar from the next start, with the menus in a row under it. On macOS the menus are only in the menu bar at the top of the screen. `.mcp.json`, `.codex/config.toml` and `.cursor/mcp.json` are already wired in this repo. See [`AGENTS.md`](AGENTS.md).

## Under the hood

- **Window:** vanilla TypeScript and Vite with Three.js, DOM-free engines under `frontend/src/engine/`.
- **Engine:** Python and FastAPI on loopback only, with a job queue that survives a restart.
- **Providers:** fal and the World Labs API through their official APIs and your own keys. Preferences, Connections says where each key is kept, and a key found in an older private file moves into the system keyring on its own.
- **Library:** imports and results stored by content, with thumbnails, posters and durations, and a bundled CC0 starter library.
- **Projects:** `.fcrft` files that carry their media, saved atomically, with native Save dialogs and an autosave for scenes and canvases.
- **Rendering:** ffmpeg runs as a separate program, found through the Form family's formai-binaries; finished video can be sent to FormEncoder.
- **CI:** typecheck, build, engine selfcheck, version agreement and a skills check.

<!-- formbench:start -->
## FormBench

<p>
  <a href="https://formai.tools/benchmarks/formcraft/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://formai.tools/benchmarks/formcraft/score-dark.svg">
      <img src="https://formai.tools/benchmarks/formcraft/score.svg" alt="FormCraft's current FormBench scores: Parity and Beyond" width="720">
    </picture>
  </a>
</p>

How FormCraft compares with what it replaces and with its open rivals, check by check: [formai.tools/benchmarks/formcraft](https://formai.tools/benchmarks/formcraft/). The picture always shows the newest scores.
<!-- formbench:end -->

## Download

| Platform | Download | Release |
|---|---|---|
| macOS | [Download FormCraft for macOS](https://formai.tools/get/formcraft/macos) | [FormCraft releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formcraft-v&expanded=true) |
| Windows | [Download FormCraft for Windows](https://formai.tools/get/formcraft/windows) | [FormCraft releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formcraft-v&expanded=true) |
| Linux | [Download FormCraft for Linux](https://formai.tools/get/formcraft/linux) | [FormCraft releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formcraft-v&expanded=true) |

All FormCraft builds are compiled and released from [FormCompiler](https://github.com/nodemode-dev/formcompiler); this repo holds the source.

## Android

FormCraft for Android (Android 14 and newer, arm64) is the same window and the same engine: the engine runs inside the app and the window is shown full screen. On a wide window with a mouse it has the desktop layout; on tablets it is touch-sized; on phones it is compact. The full menu row is at the top on every device and scrolls sideways when it does not fit.

- **Projects:** open a `.fcrft` from a file manager or share it to FormCraft.
- **Saving:** every save, export and download opens Android's own save sheet, and several files at once its folder sheet.
- **Agents:** the dock has the Assistant (your provider from Preferences, Providers), Ollama by its address (a server on another computer or in Termux), and Claude Code, Codex, OpenCode and Grok Build when they are installed in Termux. Termux needs two steps once, which the dock shows: allow FormCraft to run commands in Termux, and set `allow-external-apps=true` in `~/.termux/termux.properties`.
- **Not on Android:** terminal tabs, the desktop agent programs, the starter library and the demo projects (to keep the app small), and video export and audio previews that need FFmpeg when the build does not carry it.

Build it with `setup/build_android` (see [`android/README.md`](android/README.md)); releases come from FormCompiler as `formcraft-VERSION-android-arm64.apk`.

## Getting started

- **First run:** a three-step welcome says what formcraft is, offers to add a key or explore without one, and lets you pick a look. Search commands finds it again as Welcome tour.
- **Home:** it asks "What do you want to make?" and lists your recent projects, the demos and every studio and tool. Click the logo at the top left from anywhere to open the menu of all studios and tools.
- **Demos:** six ready-made projects (three Scene, one Canvas, one Board, one Edit) open from Home without a key.
- **Starter library:** Library, Starter (or Help, About, Starter library credits) holds 17 CC0 and public domain packs, 653 items, 118 MB: 27 3D models, 86 materials, 16 HDRI skies, 168 pictures, 8 palettes, 46 clips and 130 sounds and music tracks. Add to library keeps the source and licence with each item.
- **Add a key:** Preferences, Connections. The note under each key says where it is stored.
- **Save:** File, Save, Save As or Save a Copy writes a `.fcrft` file with a native dialog, and the title bar says Saved, Edited or Saving. Files and Output in Preferences sets the output folder and the file name template.
- **Agents:** the Agents button at the top right, or View, Show Agents.

## Run it from source

For anyone who wants the web UI in a browser or wants to contribute.

**Requires:** git, Node 20.19+ or 22.12+, Python 3.11+. The installer uses Python 3.12 when it is present, since that is the tested version. Desktop builds and making characters also need Rust: the installer builds the character engine when Rust is there, and `./formcraft characters` builds it later.

```sh
git clone git@github.com:nodemode-dev/formcraft.git
cd formcraft
./formcraft_oc_install    # backend venv and frontend dependencies
./formcraft boot          # web UI at http://localhost:5400
```

`./formcraft boot --desktop` opens the desktop window instead (run `./formcraft install-desktop` once).

On Windows use `formcraft_oc_install.bat` and `formcraft.bat boot`. The engine listens on `127.0.0.1:8400`, loopback only.

| Variable | Purpose |
|---|---|
| `FORMCRAFT_DATA_DIR` | where the library, jobs, settings and logs live |
| `FORMCRAFT_PORT` | engine port (`0` picks a free one) |
| `FORMCRAFT_MCP_URL` | `formcraft mcp` attaches to the engine at this URL |
| `FORM3D_ARCHIVE` | a local copy of the form3d source pack the character engine builds from |
| `FORM3D_PACKS` | a folder with local copies of the character packs, used instead of the download |

> [!IMPORTANT]
> **Status:** built and released for macOS, Windows and Linux. All 24 planned phases have landed. Generation runs on fal and World Labs through their official APIs and your own keys.

**Contributing:** branch from `main`, keep changes to source here, and leave packaging and releases to FormCompiler. See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), [`.docs/BRANCHING.md`](.docs/BRANCHING.md) and [`AGENTS.md`](AGENTS.md). Report security issues privately as [`SECURITY.md`](SECURITY.md) describes.

## Repository

| Path | What it is |
|---|---|
| `frontend/` | the window: vanilla TypeScript, Vite and Three.js |
| `backend/` | the engine: FastAPI, providers, model catalogue, jobs, library, MCP server |
| `native/` | the character engine: Rust on form3d, a Python module inside the engine |
| `src-tauri/` | the desktop shell: Tauri 2 |
| `setup/` | install, boot, freeze, desktop and MCP scripts behind `./formcraft` |
| `.claude/skills/` | skills for changing this repo and for driving the app over MCP |
| `docs/images/` | README screenshots |
| `assets/` | the icon master that `src-tauri/icons` is generated from |
| `assets/starter/` | the bundled CC0 starter library, with `CREDITS.md` and `README.md` |
| `assets/demos/` | the demo projects (`.fcrft`), their covers and `demos.json` |

Docs: [`.docs/wiki`](.docs/wiki) · Agents: [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md) · Contributing: [`.docs/BRANCHING.md`](.docs/BRANCHING.md)

<br>

---

## Maintainers

| Maintainer | Role |
|---|---|
| [@nodemode-ai](https://github.com/nodemode-ai) | Owner |
| [@gbarnai](https://github.com/gbarnai) | Co-owner |

Code owners are set in [`.github/CODEOWNERS`](.github/CODEOWNERS).

## License

FormCraft is licensed under the Apache License 2.0 ([`LICENSE`](LICENSE), SPDX `Apache-2.0`). Copyright 2026 NodeAgentc, Inc. Third-party notices: [`NOTICE`](NOTICE), [`LICENSES.md`](LICENSES.md) (what each component is and why) and [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) (their full licence texts, also in Help, About formcraft, Third-party notices).

<sub>Screenshot content: CC0 photos and models from Poly Haven, and music made for the Form family.</sub>

FormCraft is still being actively developed and tested.
