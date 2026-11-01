# Changelog

Versions follow `v*.*.*` with dots. Dates are UTC.

## 0.3.0 · 2026-11-01

### Added

- The Library studio: folders (nested, coloured, starred, with covers), tags, favourites, hidden items, renaming, search and sort, a grid that stays smooth at ten thousand items, marquee and keyboard selection, a context menu, bulk actions and drag and drop onto folders; runs with several results show as one group.
- Characters: save a person or a look from an image and mention it with @ on the Image and Video pages; its image is sent as a reference.
- Prompt history on the create pages, and the prompt of each generation in the Jobs list.
- 3D object and World pages on Create, with a model viewer (GLB, glTF) and a Gaussian splat viewer (SPZ, PLY, SPLAT, KSPLAT, SOG) in the lightbox, and covers for 3D items in the feed and the library.
- Tools: Angles with an orbit sphere, Remove background, Remove a region with mask painting, a Frame extractor, and Storyboard (shots, a timeline, playback, keyboard transport and a sketch tool).
- Projects as `.fcrft` files that carry their media: New Project, Open Project (a native dialog in the desktop app), files opened from the system or dropped on the window, and recent projects on Home.
- Lightbox tags and favourites, and hand-offs from the lightbox to Remove background, 3D object and World.

### Not yet

- Removing a region from a video needs a mask video, which arrives with the video tools (Phase 15). FBX preview and conversion arrive in Phase 12; Open in Scene with the Scene studio.
- No run against the real fal or World Labs services was possible from the build environment.

## 0.2.0 · 2026-11-01

### Added

- Create works: Image, Video and Audio pages with a prompt box, a model picker, the options each model offers, references from your files or the library, and a feed where runs appear at once, show their stage and land as results.
- fal and World Labs connections through their official APIs and your own keys, with a Test button in Preferences, Connections.
- A model catalogue of 112 models (image, video, music, sound, voice, 3D object, world, camera angles, background and region removal, upscaling), each checked against the provider's own schema and price page.
- Dollar estimates before every run, labelled as estimates, with a details view and an optional check before runs of $1.00 or more.
- Generation jobs that keep going across an engine restart without being sent twice, can be cancelled, retry what is safe to retry, and explain failures in plain words (key, balance, input, content policy, service down).
- The lightbox (zoom, pan, video, waveform audio, the prompt and options used), the library picker and browser, the upload dialog, Recreate and Make video.
- Preferences: Enter to generate, images per run, confirm before costly runs, how to handle options a model does not offer, and the model list layout.

### Changed

- Generation jobs run in their own lane, so long video runs never hold up imports and downloads.

### Not yet

- 3D object and World pages, the tools, the library manager and the other studios arrive in later phases.
- No run against the real fal or World Labs service was possible from the build environment; request shapes were checked against their published schemas and a mock.

## 0.1.0 · 2026-11-01

### Added

- The app is formcraft (renamed from the planning name), at nodemode-dev/formcraft, with `.fcrft` project files.
- The desktop shell: a rounded splash card that shows at once, a main window that appears whole with no white frame, the macOS overlay title bar with centred traffic lights, single instance, `.fcrft` files handed to the window, links to fal, World Labs and GitHub opened in the browser, and a folder picker.
- The local engine: jobs with real states, progress, cancel, timeouts and restart recovery; a live event stream; a content-addressed library with thumbnails, video posters, durations and safe downloads; provider keys in the system password store; settings; and the cost-estimate contract (prices arrive with the providers).
- ffmpeg the family way: an ffmpeg any family app already installed is reused; otherwise the LGPL build is downloaded on first run and checked file by file.
- The window: the title bar with menus (native on macOS), caption buttons on Windows and Linux, command search, the document tab, the studio switcher, the status bar with the Jobs list as the generation queue, Home with studio and tool tiles and the library views, file drop and Import..., and Preferences with thirteen sections including fal and World Labs keys.
- One rebindable shortcut registry with an editor, two presets, conflict handling and a hold-to-show cheatsheet; four original alert sounds, off by default.
- Install, boot, engine, frontend, freeze, desktop build, selfcheck and version commands for macOS, Linux and Windows.
- `LICENSES.md` lists every dependency and asset by side; NOTICE summarises what travels with the app.

### Not yet

- The studios and tools are placeholders until their phases (providers and the prompt box next).
- Run on Linux only so far: macOS and Windows builds are written and type-checked but have not been run on those systems.

## 0.0.1 · 2026-11-01

- The repository exists: Apache-2.0 licence with "Copyright 2026 NodeAgentc, Inc." at the top, NOTICE, agent and clean-room rules, commit attribution turned off, and a planning-stage README.
- No application code yet: the behaviour specification and dev plan ship in the planning sidecar and wait for the owner's approval.
