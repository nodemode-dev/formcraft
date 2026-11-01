# Changelog

Versions follow `v*.*.*` with dots. Dates are UTC.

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
