# HASHOUT_LOG · frontend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the frontend side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, anchored by file and symbol. Read the map and the table of contents first.

Current build version: v0.1.0
Last updated: 2026-11-01 · E2 gap closing (job toasts, downloads with Ask where to save, Home file selection and delete, studio restore prefs, About dialog, cheatsheet hold time and pin), on top of wave 2 (title bar and menus, status bar and Jobs list, Home and importer, Preferences and panels, shortcuts panel, cheatsheet, alert sounds) and the orchestrator's integration edits in app.ts, ui/dom.ts, ui/menus.ts and styles/home.css

---

## Org-navi-map

```
frontend/
├── HASHOUT_LOG.md             this log: map, TOC, contracts, rationale per file
├── package.json               formcraft-frontend 0.1.0, exact pins, scripts dev, build, preview, typecheck
├── package-lock.json          npm lockfile (npm audit: 0 findings)
├── tsconfig.json              strict, ES2022, bundler resolution, include src only
├── vite.config.ts             port 5290 dev and 5291 preview, host false, /api proxy to the engine
├── index.html                 critical inline style, theme-boot script, font preloads, #app, #overlay-root, #toast-root
├── public/
│   ├── favicon.svg            standalone formcraft mark (the app icon is the shell side's)
│   ├── splash.html            the shell side's splash (not part of this log)
│   └── sounds/
│       ├── job-queued.wav     0.16 s alert, synthesised, 14156 bytes
│       ├── job-succeeded.wav  0.46 s alert, synthesised, 40616 bytes
│       ├── job-failed.wav     0.52 s alert, synthesised, 45908 bytes
│       └── export-finished.wav  0.56 s alert, synthesised, 49436 bytes (no emitter until the editor exports)
└── src/
    ├── main.ts                language first, then startApp
    ├── app.ts                 SHELL template, studio and tool registration, minimal commands, hooks, mounts, wave-2 mounts, unbound shortcut entries, open-paths listener, startApp
    ├── version.ts             VERSION from package.json, APP_NAME
    ├── engine/
    │   ├── emitter.ts         typed Emitter, one failing listener never stops the rest
    │   ├── commands.ts        command registry: label, keys, enabled, checked, run
    │   ├── shortcuts.ts       one rebindable registry: physical keys, presets, overrides, conflicts, resolve
    │   ├── studios.ts         studios, create pages, tools, library: registry and active state
    │   └── jobs.ts            job store fed by the event stream, resynced on every reconnect
    ├── io/
    │   ├── api.ts             typed fetch client for every engine route, ApiError, URL builders
    │   └── events.ts          one EventSource with manual reconnect and a connection state machine
    ├── ui/
    │   ├── dom.ts             build-once and patch-in-place helpers, revealApp
    │   ├── icons.ts           inline currentColor SVG icons on a 24 grid, stroke 1.6
    │   ├── themes.ts          28 theme profiles, accent, intensity, persistence
    │   ├── i18n.ts            t(), tables, loaders, relabel, language persistence
    │   ├── toasts.ts          keyed toasts into #toast-root
    │   ├── dialogs.ts         Dialog class, confirmAction, promptName
    │   ├── controls.ts        labelled rows: slider, select, check, toggle, color, number, text, password
    │   ├── titlebar.ts        mountTitleBar(m): the one entry point for the title bar, menus, tools, caption buttons and tabs
    │   ├── menu.ts            MenuDef, MenuItem, PopupMenu, MenuBar (keyboard, Alt mnemonics off macOS), resolveItems
    │   ├── menus.ts           buildMenus(native), Edit commands, Menus in Window command, registerMissing
    │   ├── native-menu.ts     macOS app menu through @tauri-apps/api/menu, accelerator(), text_edit bridge, wantsNativeMenus
    │   ├── caption-buttons.ts Windows and Linux caption buttons, drag and double press, Custom Title Bar and window commands
    │   ├── titlebar-tools.ts  theme toggle, command search popover, settings gear, Search Commands command
    │   ├── doc-tabs.ts        document tabs row model (one "Untitled project" tab), doc title, window title
    │   ├── status.ts          mountStatusBar(m): status slots, Working latch, progress rule, engine and GPU slots, Jobs button, jobs-toggle command
    │   ├── jobs-list.ts       JobsList popover (patchList rows, Cancel, Dismiss, Dismiss finished), tally() shared with the status bar
    │   ├── home.ts            mountHome(m): Home screen (Start, Recent, Library, Outputs), show, hide, sync, homeAutoShow
    │   ├── home-files.ts      library feed from /api/media plus events, HomeFiles grid and list, lazy thumbnails, selection (Mod or Shift click) with Save selected and Delete selected, Preview dialog with Delete
    │   ├── job-toasts.ts      wireJobToasts: one keyed toast per job per transition (queued, succeeded, failed or timed out) and the creation-failure toast
    │   ├── save-media.ts      saveMedia(ids): the one save path (engine folder, save dialog, browser download, batch), exampleName for the preview line
    │   ├── delete-media.ts    confirmAndDelete(ids): confirm, delete in chunks, toast, returns the ids that went
    │   ├── about.ts           showAbout: About dialog with six reserved rows (engine address and versions, system, data and download folders)
    │   ├── importer.ts        importMediaFiles(files), onMediaImported, pickAndImport, registerImportCommand, command import
    │   ├── prefs.ts           validated prefs store, onPrefs, home auto-show key, applyUiPrefs, startPrefs, inDesktop and invokeHost
    │   ├── prefs-dialog.ts    mountPreferences: the 13-section dialog, rail with fold button, wire and port, scroll spy, Reset All Preferences
    │   ├── keybinds-panel.ts  KeybindsPanel: actions by surface, search, record, add, remove, reset one, section and all, preset select
    │   ├── keyview.ts         key cap markup, surface titles, live action list, the recording hold shared by panel and cheatsheet
    │   ├── cheatsheet.ts      mountCheatsheet: hold Mod alone for the hold time (3 s, 1 to 5 s in Keyboard), overlay of the active surface's shortcuts by command group, Keep open pin
    │   ├── sounds.ts          sounds, SOUND_EVENTS, wireSounds: Web Audio playback, settings, job transitions
    │   └── panels/
    │       ├── connections.ts    ConnectionsPanel: fal and World Labs key rows on /api/keys, ComfyUI address row
    │       └── library-files.ts  LibraryFilesPanel: download folder, naming scheme, auto-download, engine data folder
    └── styles/
        ├── tokens.css         every colour, space, radius, shadow, size and z-index token
        ├── fonts.css          Inter 400, 500, 600 and JetBrains Mono 400, 700 from fontsource
        ├── shell.css          app grid, title bar, tabs row, studio switcher, stage, hosts, status, buttons
        ├── dialogs.css        scrim, dialog, fields, inputs, slider, check, toggle, swatches, toasts
        ├── scrollbars.css     no scrollbars drawn anywhere
        ├── light-mode.css     shadow, border and scrim overrides under body.theme-light
        ├── menu.css           menubar buttons, popup menu, rows, check, keys, separators
        ├── titlebar.css       title tools, search popover, caption buttons, document tab
        ├── status.css         status slot widths, progress bar (determinate and indeterminate), Jobs button badge, Jobs popover
        ├── about.css          About dialog grid: six fixed rows, two-line clamp for folders
        ├── home.css           .cv-home*, .cv-hf*, .cv-key (family), .fc-home-* and .fc-pv-* (formcraft); Home stops above the status bar; file selection cluster and badge
        ├── prefs.css          Preferences frame, rail, wire, port, section cards, rows, key rows, sound rows
        └── keybinds.css       key caps, rebinding panel, cheatsheet overlay
```

---

## Table of contents

- [Layer table (z-index)](#layers)
- [Wave-2 contract: hooks, mounts, CSS](#contract)
- [Studios, pages and the switcher](#studios)
- [Storage keys and window events](#storage)
- [package.json, tsconfig.json](#package)
- [vite.config.ts](#vite)
- [index.html](#index)
- [src/main.ts, src/app.ts](#app)
- [engine/*](#engine)
- [io/*](#io)
- [ui/* foundation: dom, icons, themes, i18n, toasts, dialogs, controls](#ui)
  - [ui/titlebar.ts](#titlebar)
  - [ui/menu.ts](#menu)
  - [ui/menus.ts](#menus)
  - [ui/native-menu.ts](#native)
  - [ui/caption-buttons.ts](#caption)
  - [ui/titlebar-tools.ts](#tools)
  - [ui/doc-tabs.ts](#tabs)
  - [ui/status.ts](#status)
  - [ui/jobs-list.ts](#jobs-list)
  - [ui/home.ts](#home)
  - [ui/home-files.ts](#home-files)
  - [ui/importer.ts](#importer)
  - [ui/prefs.ts](#prefs)
  - [ui/prefs-dialog.ts](#prefs-dialog)
  - [ui/panels/connections.ts](#connections)
  - [ui/panels/library-files.ts](#library-files)
  - [ui/keybinds-panel.ts](#keybinds)
  - [ui/keyview.ts](#keyview)
  - [ui/cheatsheet.ts](#cheatsheet)
  - [ui/sounds.ts, public/sounds/*.wav](#sounds)
- [Gap closing (E2): job toasts, downloads, file selection, studio restore, About, cheatsheet](#e2)
- [Window fixes (F1): arrivals, keyboard filter, Jobs popover, dialog scrim](#f1)
- [styles/* foundation: tokens, fonts, shell, dialogs, scrollbars, light-mode](#styles)
- [styles/* wave 2: menu, titlebar, status, home, prefs, keybinds](#styles-wave2)
- [Verification record](#verification)
- [Open items](#open)

---

## Layer table (z-index) {#layers}

### src/styles/tokens.css · --z-*
- refers-to: src/styles/tokens.css :: :root z-index tokens
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The family scale, copied so every app stacks the same way. No raw numeric `z-index` exists anywhere in `src` (checked by grep on 2026-11-01). A component takes the lowest layer that does its job and never invents a number.

| Token | Value | Role | Used today by |
| --- | --- | --- | --- |
| `--z-base` | 0 | normal flow | none |
| `--z-raised` | 8 | in-panel raised parts, drop overlay, toggle hit area | `.cv-drop`, `.cv-toggle input` |
| `--z-selected` | 9 | selected item above its raised siblings | none |
| `--z-rail` | 10 | side rails and docks | none |
| `--z-chrome` | 100 | title bar, tabs row, status bar when they must sit above the stage | none |
| `--z-menu` | 200 | menus, popovers, `#overlay-root` | `#overlay-root` |
| `--z-temp` | 500 | temporary floating panels | none |
| `--z-companion` | 800 | floating companions | none |
| `--z-taskbar` | 900 | contextual task bar | none |
| `--z-modal` | 1000 | dialogs and their scrim (plus `--cv-dlg-layer`, 1 for the first open dialog, 2 for one opened over it) | `.cv-scrim` |
| `--z-settings` | 1500 | Preferences above ordinary dialogs | none |
| `--z-context` | 2000 | context menus above modals | none |
| `--z-toast` | 3000 | toasts, `#toast-root` | `#toast-root` |
| `--z-portal` | 4000 | portalled pickers above toasts | none |
| `--z-home` | 10000 | Home screen | none |
| `--z-home-modal` | 10010 | dialogs opened from Home | none |
| `--z-home-preview` | 10100 | Home previews | none |
| `--z-overlay` | 50000 | full-window overlays | none |
| `--z-overlay-modal` | 60000 | dialogs above full-window overlays | none |
| `--z-debug` | 100000 | debug overlays | none |

Measured on 2026-11-01: the overlay and toast roots at 200 and 3000 in the production build, the dialog scrim at 1000 on the dev server.

---

## Wave-2 contract: hooks, mounts, CSS {#contract}

### src/app.ts · hooks, mounts, onFilesDropped
- refers-to: src/app.ts :: hooks, mounts(), onFilesDropped
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Wave-2 components never edit `app.ts`; the orchestrator integrates them there. What `app.ts` hands over:

- `hooks` is a plain object read at run time, so it may be filled before or after `startApp()`. Slots: `newProject`, `openProject`, `openPreferences(section?)`, `showHome`, `quit`. A command whose hook is unset shows the toast "{name} arrives in a later phase." instead of failing.
- `mounts()` is valid once `startApp()` has built the shell (it throws before). Fields: `root`, `titlebar`, `menubar`, `docTitle`, `titleTools` (empty, for the title-bar tools), `brand` (the Home button, already wired to the `home` command), `tabs` (empty, document tabs), `studioSwitcher` (filled by the shell), `stage`, `home` (empty, `display: contents`, for the Home screen), `status` (empty footer, for the status bar and Jobs list), `drop`, and the maps `hosts` (root studio id), `pages` (create page id) and `slots` (placeholder per studio id).
- A studio or tool replaces its `.fc-placeholder` once, at mount: `mounts().slots.get('image')?.replaceWith(root)`. It never rebuilds the host and never removes it; the shell only toggles `hidden`.
- Preferences is a hook, not a mount: it is a dialog, so it opens through `hooks.openPreferences` and the `settings` command (Mod+Comma).
- `onFilesDropped(fn)` receives the `File[]` of a window-level file drop. It only emits (see the entry below).
- Other title-bar classes the CSS already understands but the shell does not set: `has-native-menus` and `has-caption-buttons` on `<html>`, to be set by the title-bar component. Only `has-overlay-titlebar` is set at boot (by the inline script, Tauri on macOS).
- Status after wave 2: `startApp()` mounts the title bar (sets `has-native-menus` and `has-caption-buttons` when they apply), the status bar, Home, Preferences, the cheatsheet and the sounds itself, and fills `hooks.showHome` and `hooks.openPreferences`. `newProject`, `openProject` and `quit` stay unset until projects exist. See the `startApp` entry in the app section.

### src/styles/ · wave-2 stylesheets
- refers-to: index.html :: stylesheet links; src/styles/*
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A wave-2 module that needs CSS adds `src/styles/<name>.css` and imports it from its own TS file (`import '../styles/<name>.css'`). In the production build Vite extracts it into the one linked stylesheet; in dev it is injected while `#app` is still hidden, so neither path flashes. Do not edit the link list in `index.html`. Use tokens only: colours, spacing, radii, shadows and every z-index from `tokens.css`; add a token there if one is missing.

### src/app.ts · onFilesDropped (emit only)
- refers-to: src/app.ts :: wireDrop, onFilesDropped
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The shell shows the drop overlay and emits the files; it does not call `importMediaFiles`. Whether a drop imports, and into which studio or project, belongs to the Library and studio owners, and an auto-import here would double up with theirs. The orchestrator wires `onFilesDropped(files => importMediaFiles(files))` (or a smarter router) when the Library lands. Wired in wave 2: `startApp` calls `onFilesDropped((files) => void importMediaFiles(files))` with `importMediaFiles` from `ui/importer.ts`; a smarter router is still open.

---

## Studios, pages and the switcher {#studios}

### src/engine/studios.ts · Studio, studios
- refers-to: src/engine/studios.ts :: studios; src/app.ts :: STUDIO_LIST, switcherHtml, syncHosts
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Ids and order follow the build brief. Roots: `create`, `canvas`, `scene`, `board`, `edit` (kind `studio`), six tools `angles`, `remove-background`, `remove-region`, `frame-extractor`, `background-change`, `storyboard` (kind `tool`), and `library` (kind `library`). Inside Create the pages are `image`, `video`, `audio`, `object`, `world` (each has `parent: 'create'`).

- 12 hosts exist in the shell (5 studios, 6 tools, library); a root with pages holds one `.fc-page` per page. Everything is built once and toggled with the `hidden` attribute. Measured: identity of a host element is unchanged after switching, and a switch produces attribute mutations only (7), no childList mutations.
- `activate(id)` on a root with pages resolves to the page last used there, else the first. `active` is the leaf id, `activeRoot` its root; the shell shows the host of `activeRoot` and the page equal to `active`.
- The switcher shows the kind `studio` roots only. Tools and the library are reached from menus and Home tiles (wave 2) and by command.
- Shortcuts: Mod+1 to Mod+5 for the five studios in switcher order, Mod+6 for the Library. The last studio and each parent's page persist under `formcraft.studio`.
- The switcher was an empty mount in the first cut; it was filled in the same turn because without it the shell could not be driven by pointer. It is one delegated click handler plus a patch (`is-active`, `aria-current`) inside `syncHosts`. Labels collapse below 900 px.

---

## Storage keys and window events {#storage}

### src/ui, src/engine, src/app.ts · persisted state
- refers-to: themes.ts, i18n.ts, shortcuts.ts, dialogs.ts, app.ts
- kind: explainer
- logged: v0.1.0 · 2026-11-01

| Key | Owner | Holds |
| --- | --- | --- |
| `nodemode_ui_settings` | themes.ts | `{theme, accentColor, intensity, appearance}`; read by the boot script in `index.html` before first paint |
| `formcraft.language` | i18n.ts | language code |
| `formcraft.shortcuts` | shortcuts.ts | preset and per-action overrides only (defaults are never stored, so default changes reach every user) |
| `formcraft.studio` | app.ts | active leaf id and the remembered page per parent |
| `formcraft.dialogSpots` | dialogs.ts | dragged positions of dialogs by title |
| `formcraft.prefs` | prefs.ts | the validated preferences blob (each field validated on its own on read) |
| `formcraft.prefsRailCollapsed` | prefs-dialog.ts | `1` when the Preferences rail is folded; the only fold state kept across reloads |
| `formcraft.home.autoShow` | home.ts, prefs.ts | `0` or `1`; Home is shown at launch unless the value is exactly `0` (two readers on purpose, see the prefs.ts entry) |
| `formcraft.home.files` | home-files.ts | sort (newest, name, size or kind) and view (grid or list), shared by the Recent, Library and Outputs pages |
| `formcraft.sounds` | sounds.ts | enabled (off by default), volume (0.7), per-event switches; validated on read |
| `formcraft.customTitleBar` | caption-buttons.ts | `1` or `0`; Windows and Linux desktop only, off by default |
| `formcraft.menusInWindow` | native-menu.ts | `1` keeps the menus in the window on macOS desktop; read at start |

Window event `nm:ui-settings-changed` (CustomEvent) fires after a theme, accent or intensity change; `onThemeChange` wraps it. Every storage read and write sits in try/catch and the app renders with storage blocked.

---

## package.json, tsconfig.json {#package}

### package.json · dependencies, scripts
- refers-to: package.json
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Exact pins, no ranges. Runtime: `@fontsource/inter` 5.3.0, `@fontsource/jetbrains-mono` 5.3.0, `@tauri-apps/api` 2.12.4. Dev: `@tauri-apps/cli` 2.12.4, `typescript` 7.0.2, `vite` 8.3.5. `engines.node` is `>=20.19` (Vite 8's floor). `build` runs `tsc --noEmit && vite build` so a type error fails the build. `npm audit` reported 0 findings on 2026-11-01 and again after the Tauri change below.

Tauri change (F2, fixes verifier defect D-01): `tauri build` refuses a shell whose `tauri` crate and `@tauri-apps/api` differ in version ("Found version mismatched Tauri packages"). The crate is pinned `=2.12.5` in `src-tauri/Cargo.toml`, so the npm side moved from 2.11.1 to 2.12.4, the newest 2.x on npm (there is no 2.12.5 package; the check compares major and minor, and 2.12.4 against 2.12.5 passed in the real build). `@tauri-apps/cli` 2.12.4 is now listed here as an exact devDependency (it was absent before, and `install-desktop` added 2.11.4 on its own, which left the CLI, the crate and the API on three different versions). With the CLI listed, `./formcraft install` restores it with the rest and `install-desktop` only reports it; the fallback pin in `setup/lib.sh` and `setup/install_desktop.bat` (used only when this file does not list the CLI) is 2.12.4 too, so the repo and the script agree. Both packages are `Apache-2.0 OR MIT`, read from the registry and from the installed `package.json`; the lock file carries the CLI's eleven per-platform binary packages (same licence, same version) so Mac, Windows and Linux installs resolve from the lock. Rule for later bumps: change the crate pin, `@tauri-apps/api`, `@tauri-apps/cli` and `FORMCRAFT_TAURI_CLI_VERSION` together. No call site changed: `tsc --noEmit && vite build` passed on the new package inside the real `desktop build`, and the built window carries the lazy chunks `core`, `window`, `menu` and `event` plus a shared `dpi` chunk.

### tsconfig.json · include
- refers-to: tsconfig.json :: include, types
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`include` is `src` only, so `vite.config.ts` is not type-checked by `npm run typecheck`. `resolveJsonModule` is on because `version.ts` reads the version from `package.json`, which keeps one version site in the frontend. `types: ["vite/client"]` supplies the CSS and asset module types.

---

## vite.config.ts {#vite}

### vite.config.ts · server, preview
- refers-to: vite.config.ts :: server, preview
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`host: false` and an explicit `strictPort` on both servers: dev 5290, preview 5291. `/api` is proxied to `127.0.0.1:8290`, the engine's dev port, and that includes the SSE stream. `FORMCRAFT_BACKEND_PORT` overrides the target for a second engine; verification used it to point at a throwaway engine on 8291.

### vite.config.ts · proxy configure
- refers-to: vite.config.ts :: proxy['/api'].configure
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Found by killing the engine under a browser held on an event stream: connected straight to the engine, `EventSource` fires `error` at once; through Vite's dev or preview proxy it stayed at `readyState 1` forever, so the app never saw the outage and never resynced. The proxy kept the browser-facing response open after the upstream response aborted. The `configure` hook now destroys the browser response when the upstream response closes without completing. After the change both proxies deliver `error`, the app's reconnect runs, and the jobs store resyncs. Production is unaffected: the app loads from the engine's own origin, with no proxy in between. No removed code.

### vite.config.ts · build
- refers-to: vite.config.ts :: build
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`outDir: dist` (the Tauri `frontendDist` and the engine's static window read it), sourcemaps on, target `es2022`. `chunkSizeWarningLimit` is raised to 1200 kB for the Three.js and editor chunks that wave 2 will add. The `@tauri-apps/api` `core` and `window` modules come out as small lazy chunks because the shell imports them dynamically.

---

## index.html {#index}

### index.html · inline style and theme-boot script
- refers-to: index.html :: style, script (PROFILES, LIGHT, NAMES)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Zero-flash law, in order: the inline style paints `html, body` with `var(--bg-primary, #0a0a0a)` and hides `#app` until `body.app-ready`; the boot script then reads `nodemode_ui_settings` and sets the theme variables and `html` background before any stylesheet arrives; the stylesheets follow; `revealApp()` adds `app-ready` after fonts and two frames.

`PROFILES` in the script must equal `THEMES` in `ui/themes.ts`. A read-only script compared both on 2026-11-01: 28 ids, ten variables each plus the optional node background, and the nine light flags, all equal. Change one, change the other, rerun the comparison. The profile arrays are positional (index order is `NAMES`, index 10 is the node background and falls back to the secondary surface).

Light themes add `theme-light-pending` to `<html>` and `theme-light` to `<body>` as soon as the body exists (a MutationObserver covers the case where the script runs before `<body>`); `light-mode.css` keys off `body.theme-light`. A saved light theme painted a light first frame in the production build.

`has-overlay-titlebar` is added only when `__TAURI_INTERNALS__` exists and the platform is a Mac. Three Inter latin weights are preloaded (400, 500, 600); Vite rewrites the hrefs to the hashed files, and Chromium raised no preload-unused warning after 4.5 s.

### index.html · removed code
- refers-to: index.html :: style
- kind: removed
- logged: v0.1.0 · 2026-11-01

Removed from the inline style, quoted in full: `color-scheme: dark;`. The CSS minifier turned it into `--lightningcss-light` and `--lightningcss-dark` helper variables in the critical path. `tokens.css` still sets `color-scheme` on `:root`, which is the one that matters for native controls, and the `<meta name="color-scheme">` stays.

---

## src/main.ts, src/app.ts {#app}

### src/main.ts · bootstrap
- refers-to: src/main.ts
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`startLanguage().finally(startApp)`: the language table loads before the shell is built, so first paint already carries the right strings and nothing needs relabelling after the reveal. A failing language load still starts the app (English).

### src/app.ts · startApp
- refers-to: src/app.ts :: startApp
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Order matters: apply the theme (again, idempotent), register the studios, build the shell once with `mountOnce`, collect the mounts, register commands and let the shortcut registry adopt them, wire the studio change handler, restore the saved studio, mount the wave-2 components (title bar, status bar, Home, Preferences, cheatsheet, sounds; see the wave-2 mounts entry), define unbound shortcut entries, wire brand, switcher, language and keyboard, wire the drop overlay, connect the event stream and start the jobs store, then wait for fonts (capped at 2.5 s) and for the open-paths listener, and `revealApp()`. A second call returns at once.

Measured in the production build at 1440 by 900: first paint with the dark background at 82 to 150 ms across runs (dev server and production build), reveal at about the first contentful paint, `#app` never visible before `app-ready` in any sampled frame, zero DOM mutations in 1.5 s of idle. These numbers were taken before the wave-2 components existed; the wave-2 verification records carry their own.

### src/app.ts · wireKeyboard
- refers-to: src/app.ts :: wireKeyboard, isTyping
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One window-level `keydown` dispatcher for the whole app. It skips events already handled (`defaultPrevented`), IME composition, auto-repeat and any open dialog (checked: Mod+3 does nothing while About is open). The surface is the active root studio when that is one of the shortcut surfaces, else `global`. Typing in a text field blocks every binding except the ones declared `allowWhileTyping`. Wave 2 registers its commands with `commands.register` and then calls `shortcuts.adopt(commands.all())`, which is safe to repeat (it skips ids already defined and commands without keys); surface-specific bindings use `shortcuts.define`. Never a second listener.

### src/app.ts · commands
- refers-to: src/app.ts :: registerCommands
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Minimal set: `new`, `open`, `quit`, `home`, `settings`, `about`, `theme-toggle`, `shortcuts` (Keyboard Shortcuts..., opens Preferences at the keyboard section, or the "arrives in a later phase" toast while the hook is unset), `studio-<id>`, `page-<id>`, `tool-<id>`, `library`. Wave-2 modules add their own ids when mounted: `import`, `undo`, `redo`, `cut`, `copy`, `paste`, `select-all`, `menus-in-window`, `custom-title-bar`, `window-minimize`, `window-maximize`, `search-commands`, `jobs-toggle`. `about` is a real dialog (version from `package.json`, licence line). `quit` calls the hook, else closes the Tauri window, else toasts that quit works in the desktop app. Command ids are the stable names menus, Home tiles and shortcuts refer to.

### src/app.ts · wave-2 mounts after the saved studio is restored
- refers-to: src/app.ts :: startApp (mountTitleBar, mountStatusBar, mountHome, mountPreferences, mountCheatsheet, wireSounds)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Order inside `startApp`: restore the saved studio first, then `mountTitleBar(m)`, `mountStatusBar(m)`, `mountHome(m)`, `mountPreferences()`, set `hooks.showHome` (to `home.show()`) and `hooks.openPreferences` (to `prefs.show(section)`), `onFilesDropped` into `importMediaFiles`, `mountCheatsheet()`, `wireSounds()`, then the shortcut adoption described below. Reason: Home hides on every `active` event of the studio registry (so a studio shortcut leaves Home), and the start-up activation of the saved studio fires that event. With Home mounted before the restore, the activation hid it at launch even when the "show at launch" preference was on. Mounted after the restore, Home's first state is the one its preference asks for. The title bar and the other components do not depend on the order, but they sit with Home so there is one block of mounts. Each mount runs once and builds its DOM once; none of them touches the shell template.

### src/app.ts · unbound shortcut entries
- refers-to: src/app.ts :: startApp (shortcuts.adopt, shortcuts.define loop)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`shortcuts.adopt(commands.all())` skips commands without keys, so Home, About, Toggle Light and Dark, every page and tool command, Import... and the other keyless commands had no row in the Keyboard panel and could not be bound. After the wave-2 mounts (so their commands exist), `startApp` loops over `commands.all()` and, for each command with no `keys` and no definition yet (`!c.keys?.length && !shortcuts.has(c.id)`), calls `shortcuts.define({ action: c.id, keys: [], group: c.group })`. The rows then show as Unbound and can be given a key. Closes the open item raised by the shortcuts panel. A command registered after `startApp` is not covered: its owner calls `shortcuts.adopt` (with keys) or `shortcuts.define` (without).

### src/app.ts · wireKeyboard, Space and Enter on controls
- refers-to: src/app.ts :: wireKeyboard (early return after the guard line)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The dispatcher returns early for Space, Enter and NumpadEnter (no Ctrl, Meta or Alt held) when the event target is inside `button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]`, so a focused control keeps its own activation. Found by the shortcuts panel check: with a global action bound to Space, pressing Space on a focused studio-switcher button ran the action and `preventDefault` stopped the button from activating. Chords with Ctrl, Meta or Alt (Mod+Enter) still dispatch; Shift does not lift the guard. The list is narrower than the one the panel's author suggested (no `select`, no `[role="checkbox"]`): selects and text fields already count as typing, and a focused checkbox outside a dialog still lets a bound Space dispatch. Not covered, noted in the open items.

### src/app.ts · theme-toggle uses isLightTheme
- refers-to: src/app.ts :: registerCommands (`theme-toggle`)
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

The command now runs `setTheme(isLightTheme(readChoice().theme) ? 'studio' : 'light')`, the same rule as the title-bar sun and moon button. Before, the command tested `choice.theme === 'light'`, so from any other light theme (sand, duck, pro-light, classic and the rest) it selected `light` again and nothing turned dark, while the title-bar button went dark; the View menu item and the button disagreed in those themes. Reported by the title-bar work, fixed by the orchestrator in `app.ts`. The test was a condition, not a block, so there is no code to restore.

### src/app.ts · open-paths listener, openPaths
- refers-to: src/app.ts :: listenOpenPaths, openPaths, startApp (Promise.all before revealApp)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

In the desktop app, `listenOpenPaths` listens (dynamic import of `@tauri-apps/api/event`, so the web build never loads it) for the shell's `open-paths` event, whose payload is the list of `.fcrft` paths the person opened the app with or sent to a running copy. The shell queues such paths until the window reports ready and releases the queue once, from its `app_ready` command; `revealApp()` is what invokes `app_ready`. So the listener must exist before the reveal, or a project opened at launch is lost: `startApp` ends with `Promise.all([fontsReady(), listenOpenPaths()]).then(revealApp)`. A failing import or listen is swallowed and the app still reveals. `openPaths` calls `hooks.openProject()` when it is set (the hook takes no arguments today, so the paths are not passed on) and otherwise shows the keyed info toast "Opening project files arrives with projects in a later phase." The Tauri path is code-complete and was not run against a real shell in the frontend checks.

---

## engine/* {#engine}

### src/engine/emitter.ts · Emitter
- refers-to: src/engine/emitter.ts :: Emitter
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Each listener runs in its own try/catch and a throw is logged, so one broken subscriber cannot stop the others. Listeners are stored as `(...args: unknown[]) => void` and cast at the edges: TypeScript 7 rejects the direct cast between the generic listener types (TS2352), and the first version failed typecheck on it.

### src/engine/commands.ts · commands
- refers-to: src/engine/commands.ts :: commands
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`register` returns an unregister function and throws on a duplicate id. `run(id)` resolves to `false` for an unknown or disabled command, catches a throwing or rejecting `run`, and emits `error` (the shell turns that into an error toast). `refresh()` emits `change` so menus and toolbars re-read `enabled` and `checked`. Labels may be a function so they follow the language.

### src/engine/shortcuts.ts · shortcuts
- refers-to: src/engine/shortcuts.ts :: shortcuts, resolve, assign, conflicts
- kind: explainer
- logged: v0.1.0 · 2026-11-01

- Bindings match `KeyboardEvent.code` (the physical key), so a French or German layout keeps the same positions; `Mod` is Cmd on macOS and Ctrl elsewhere. `KeyLike` is a DOM-free interface so the matcher is usable from anything that has the same fields.
- Resolution order per action: user override, then the active preset (`standard`, or `blender`, which supplies alternative keys through the `blender` field of a definition), then the base keys.
- Two actions conflict when they share a binding and can be live together: same surface, or either one global. `assign(action, binding, steal)` returns the clashing actions and changes nothing unless `steal` is set, in which case the binding is removed from them first.
- Only overrides are persisted (`formcraft.shortcuts`). `format(binding)` prints macOS glyphs in the system order (control, option, shift, command) or `Ctrl+Shift+K` style elsewhere.

### src/engine/studios.ts · studios
- refers-to: src/engine/studios.ts :: studios
- kind: explainer
- logged: v0.1.0 · 2026-11-01

See the studios section above. `register` throws on a duplicate id and on an unknown parent, so parents are registered before their pages. The registry has no DOM knowledge, so menus, Home tiles and the switcher all read it.

### src/engine/jobs.ts · jobs
- refers-to: src/engine/jobs.ts :: jobs, resync
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The store is fed only by the event stream and by the create, cancel and dismiss responses; both paths go through one upsert that ignores an older `updatedAt` than the one held, so a response arriving after its own event cannot move a job backwards. On every transition of the connection to `open` it calls `resync`: the list is read from the engine and any held job the engine no longer lists is marked dismissed, then `sync` is emitted. `list()` returns newest first and hides dismissed jobs unless asked.

Checked against the real engine (throwaway instance, 2026-11-01): a one-second `wait` job went running then succeeded through the store; a running job cancelled; a running job survived a hard kill and restart of the engine as `failed`, and the store held exactly the server's state after reconnecting.

---

## io/* {#io}

### src/io/api.ts · request, ApiError
- refers-to: src/io/api.ts :: request, ApiError
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Every call goes through `request`: JSON bodies, `FormData` passed straight through for imports, `/api` as the base so the same code works behind the dev proxy and on the engine's own origin. A network failure becomes `ApiError(0, 'engine_unreachable', ...)`; a non-2xx response is parsed as `{error: {code, message}}` into `ApiError(status, code, message)`, and anything unparseable falls back to the status text. `mediaFileUrl` and `mediaThumbUrl` only build URLs (for `img` and `video` elements); they never fetch. Types mirror the brief's engine table and were compared with the real engine's responses (health, capabilities, settings, keys, jobs, media, job record fields, error body) on 2026-11-01: all matched.

### src/io/events.ts · connectEvents
- refers-to: src/io/events.ts :: connectEvents, onConnection
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The browser's own `EventSource` retry is not enough: after a non-200 answer (a proxy's 502 during an engine restart) it closes for good with `readyState 2`. So the module owns reconnection: on `error` it closes the source, reports `retrying`, and tries again after 0.5, 1, 2, 4, 8 and then 15 s (the last step repeats), resetting on a successful open. States: `connecting`, `open`, `retrying`, `closed`. `onConnection(fn, immediate = true)` calls `fn` with the current state at once so late subscribers do not miss it. Measured through the dev proxy with the real engine: state left `open` on kill, stayed `retrying` through a 3.5 s outage, returned to `open` about 7 s after the kill (0.5, 1, 2, 4 s steps), and the jobs store resynced.

---

## ui/* {#ui}

### src/ui/dom.ts · patch helpers, revealApp
- refers-to: src/ui/dom.ts :: setText, setClass, setHidden, setAttr, setHtml, patchList, pendingClass, revealApp
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Every setter reads the current value and writes only on change, so a repeat call mutates nothing (idle shell: zero mutations in 1.5 s). `setValue` skips the focused element so typing is never overwritten. `setHtml(node, html, key)` rewrites only when its key changes. `patchList` reconciles a keyed list by `dataset.key`, reusing nodes, removing stale ones first (see the removal-pass entry below) and moving only what is out of place instead of rebuilding. `pendingClass` adds its class only after a 300 ms delay and keeps it at least 250 ms, so quick operations never flicker a pending state.

`revealApp()` waits two animation frames, adds `app-ready` to `<body>`, and inside Tauri waits one more frame and calls `invoke('app_ready')` (dynamic import, so the web build never needs it). The web path is verified; the Tauri `app_ready` call is untested here (no window was opened).

### src/ui/dom.ts · patchList removal pass
- refers-to: src/ui/dom.ts :: patchList (first loop over container.children, then the insert loop with its cursor)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The first loop now removes every child whose `dataset.key` is not wanted (`child.remove()`) while it collects the survivors into `byKey`; children without a key are left alone. The insert loop then starts its cursor at the first remaining child and calls `insertBefore` only when a node is not already at the cursor. Before, stale rows were removed after the insert loop. When the first row of a list went away, every surviving row was `insertBefore`d the stale one, so each survivor was moved (a remove plus an add record) and lost its focus. The Jobs list showed it: 13 and 14 list-root records per run, each a move. The change is the move of the removal ahead of the insert loop; the earlier body is in the wave-1 commit of the frontend, and it is not quoted here because this log was written without version-control access. Callers do not change. `JobsList.sync` still removes rows of vanished jobs before it calls `patchList`; the DOM removal there is now redundant, the `rows` and `pending` map cleanup in the same loop is not, so leave it until that file is next touched.

### src/ui/icons.ts · ICONS
- refers-to: src/ui/icons.ts :: ICONS, icon, hasIcon, iconNames
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Inline SVG strings on a 24 grid, stroke 1.6, round caps and joins, `currentColor`, no external set and no icon library. All 59 names the brief lists are present, plus `chevronUp`, `eye`, `eyeOff`, `refresh`, `copy`, `external`, `more`, `create`, `brand` (68 in all, rendered on a contact sheet and reviewed by eye on 2026-11-01). `icon('loading')` carries the `spin` class. The `settings` gear is computed (eight teeth), not drawn by hand. `brand` is a simple "f in a rounded square" mark, a placeholder until the real app mark is placed by the shell side. No three-star sparkle exists in the set.

TODO (cosmetic): a few computed path numbers keep trailing zeros (for example `4.600`); harmless, tidy when the file is next touched.

### src/ui/themes.ts · THEMES
- refers-to: src/ui/themes.ts :: THEMES, applyTheme, readChoice
- kind: rationale
- logged: v0.1.0 · 2026-11-01

28 profiles (9 light), default `studio`, default accent `#7a64f2`, storage key `nodemode_ui_settings`, appearance generation 3 with generation 2 still read so an older saved choice survives. User skins from the source app are dropped: out of scope for 0.1.0. `applyTheme` sets the variables, the shadow, the accent (dim and hover derived with `color-mix`), the intensity and the `html` background, then toggles `body.theme-light`; it dispatches `nm:ui-settings-changed`. A special case that made one orange family differ from the boot script was removed so the two stay identical.

Accent decision: `#7a64f2` is formcraft's own violet, set apart from its siblings and matching the favicon and brand mark. Contrast, measured: white on the accent 4.26:1, accent on `#111111` 4.44:1, accent on the light `#ecebe6` 3.57:1. All pass 3:1 for large text and UI parts; small text in the accent colour on the light surfaces is under 4.5:1. Dialog primary buttons use the family's white call-to-action tokens, so they are not affected.
TODO (owner): decide whether small accent text on light themes needs a darker derived tone.

### src/ui/i18n.ts · t, relabel
- refers-to: src/ui/i18n.ts :: t, tn, registerTable, registerLoader, relabel, startLanguage
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Structure only; English is the source and the key. `t(en)` returns the table entry or the English text itself; a trailing `...` or `:` is kept off the lookup and put back. Static markup carries the English in `data-en`, `data-en-title`, `data-en-ph` so `relabel(root)` can re-translate a built tree without rebuilding it. Tables and loaders register by language code (`registerTable`, `registerLoader`); `t()` looks in the current table and then the parent's (`pt-BR`, then `pt`). `LANGUAGES` lists English only in 0.1.0. A bug fixed in the first cut: the loader returned early when the parent code had no loader, hiding a loader on the exact code; it now tracks whether any loader was found.

### src/ui/toasts.ts · toast
- refers-to: src/ui/toasts.ts :: toast, clearToasts
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Keyed: a toast with a key already shown is patched in place and its timer re-armed, so repeated events never stack (checked: pressing the same shortcut twice leaves one toast). At most four are visible; the oldest is dismissed with a fade (`is-leaving`). One delegated click handler serves close and action buttons. `toast()` returns its dismiss function.

### src/ui/dialogs.ts · Dialog
- refers-to: src/ui/dialogs.ts :: Dialog, confirmAction, promptName, anyDialogOpen
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Built once per dialog and reused: `open` and `close` toggle `hidden` on the scrim. Escape and a backdrop click close it, Tab is trapped inside, and focus returns to what had it before. The head is draggable and the spot is remembered by title (`formcraft.dialogSpots`). `anyDialogOpen()` is what the keyboard dispatcher consults. Checked in the browser: About opens with focus inside it, the scrim sits at the modal layer, Escape closes it.

### src/ui/controls.ts · rows
- refers-to: src/ui/controls.ts :: sliderRow, selectRow, checkRow, toggleRow, colorRow, numberRow, textRow, passwordRow
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Each factory takes a label and a change callback (`onInput` for the slider) and returns `Row<T>`, which is `{ el, set }`; `numberRow`, `textRow` and `passwordRow` also expose `input`, and the text rows add `setPlaceholder`. `set` writes through the dom helpers, so it never fires the callback and never overwrites a focused field. The slider supports a log scale, scrubbing on its label and double-click to reset. `passwordRow` has a reveal button (eye and eyeOff) for API keys. Text and password rows take `live` (fire while typing) and `maxLength`.

---

## ui/titlebar.ts {#titlebar}

### src/ui/titlebar.ts · mountTitleBar
- refers-to: src/ui/titlebar.ts :: mountTitleBar
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Called once from `startApp()`, after the shell is built, the app's own commands are registered (`about`, `settings`, `theme-toggle`, `studio-*`, `page-*`, `tool-*`, `library`, `new`, `open`, `quit`, `home`) and the saved studio is restored, and before the reveal. A second call returns the first handle. Order inside: register the Edit, Menus in Window, Custom Title Bar and window commands (each only when its id is free, so another module's command of the same id wins and nothing throws), caption buttons on `m.titlebar`, title tools on `m.titleTools`, document tabs on `m.tabs` and `m.docTitle`, the in-window `MenuBar` on `m.menubar`, then the native menu when `wantsNativeMenus()`. Handle `TitleBarHandle`: `refresh()` repaints tool titles, the sun and moon state and the native item states (everything also repaints itself on command, shortcut, language and theme changes), `setDocument(name, modified)` renames the one tab; `name` null or blank means the default "Untitled project".

Wired by the orchestrator: `startApp()` calls `mountTitleBar(m)`, and its `onLanguage` handler runs `relabel(m.root)` (menu buttons, caption titles and the tab carry `data-en`). Still to wire: call `setDocument` when a project opens, renames or changes dirty state.

---

## ui/menu.ts {#menu}

### src/ui/menu.ts · resolveItems, PopupMenu.setItems
- refers-to: src/ui/menu.ts :: resolveItems, PopupMenu.setItems
- kind: rationale
- logged: v0.1.0 · 2026-11-01

An item whose command id is not registered is dropped, an empty submenu goes with it, and separators never lead, trail or double. The rebuild key is the resolved list, not the declared one, so a command registered after mount (a later phase) appears the next time the menu opens, and nothing is rebuilt otherwise. Menus are prebuilt in the constructor while hidden and every state change (label, keys, disabled, checked) is a patch through `setText`, `setDisabled`, `setClass`, `setAttr`. Key labels come from `shortcuts.label(id)`, so a rebinding shows at once. Menus live in `#overlay-root`, so no ancestor can trap them.

### src/ui/menu.ts · PopupMenu constructor, pointerdown
- refers-to: src/ui/menu.ts :: PopupMenu (panel pointerdown handler)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`pointerdown` on the panel and on the menubar buttons calls `preventDefault`, so a press never moves focus. Without it Cut and Paste would find the button focused instead of the text field and the Edit commands could not act. Keyboard opening is different (rows take focus), so `MenuBar` remembers the element that had focus (`returnTo`) and restores it before running the command.

### src/ui/menu.ts · MenuBar.key
- refers-to: src/ui/menu.ts :: MenuBar.key, altUp, open
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Ported from formvis with these changes: tokens and the foundation helpers; the formvis "hidden items" feature (`trimMenu`, `MENU_KEEP`, per-item colours) is dropped because formcraft has no Edit > Menus; `why()` (disabled-reason tooltips) is dropped; `commands` and `shortcuts` are the singletons. Keyboard model: F10 opens the first menu; Alt pressed and released alone focuses the bar; Alt+letter opens the menu with that first letter (File, Edit, View, Studio, Create, Tools, Window, Help are unique); on a focused bar the arrows, Home, End, Enter, Space and a letter move or open; in a menu the arrows, Home, End, type-ahead (700 ms), Enter, Escape (steps out of a submenu, then closes) and Tab work; Right and Left move across the bar when no submenu applies. Mnemonics and Alt are off on macOS. Added here: roving tabindex on the bar (one tab stop), `aria-expanded`, `menuitemcheckbox` for checkable commands, a visibility guard (a bar hidden by `has-native-menus` ignores F10), and focus goes to the panel when every row is disabled (Edit with no text field), so Escape still returns focus to where it was.

---

## ui/menus.ts {#menus}

### src/ui/menus.ts · buildMenus
- refers-to: src/ui/menus.ts :: buildMenus
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`buildMenus(native = false)`: File (New Project, Open Project, Import...; on the in-window bar also Preferences and Quit, left out of the native File menu because the app menu carries them), Edit (Undo, Redo, Cut, Copy, Paste, Select All), View (Toggle Light and Dark, Custom Title Bar, Menus in Window), Studio (the five studios from the registry plus Library), Create (its five pages), Tools (the six tools), Window (Home, Minimize, Maximize, Jobs), Help (Search Commands, Shortcuts, About). Studio, Create and Tools read the studios registry when a menu opens. Every entry is a command id. Jobs is `jobs-toggle`, registered by `ui/status.ts` (`mountStatusBar`); it was not exercised by the title-bar checks. `shortcuts` (Help) is registered by `app.ts` as "Keyboard Shortcuts...", which opens Preferences at the keyboard section; before that file registered it, the item simply did not show, because ids without a command are dropped. To add a menu item later, register the command and add its id here.

### src/ui/menus.ts · File menu, Import...
- refers-to: src/ui/menus.ts :: buildMenus (`file`)
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Orchestrator edit: the File list gained `import` between Open Project and the first separator after it (`new`, `open`, separator, `import`, then on the in-window bar separator, `settings`, separator, `quit`). The command is registered by `ui/importer.ts` when that module is first imported (`app.ts` imports it for `importMediaFiles`) and again, harmlessly, inside `mountHome`; `menus.ts` does not import `importer.ts`, because an id without a command is dropped anyway. Import... has no default key; it shows in the Keyboard panel as Unbound.

### src/ui/menus.ts · registerEditCommands
- refers-to: src/ui/menus.ts :: registerEditCommands, registerMissing
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`undo`, `redo`, `cut`, `copy`, `paste`, `select-all`, group Edit, enabled only while a writable text field or contenteditable has focus, `run` goes to `runTextEdit` (macOS in the desktop app: the shell's `text_edit` command so AppKit does it; everywhere else `execCommand`, with paste read from the clipboard and inserted as text, falling back to `execCommand('paste')`). Keys Mod+Z, Mod+Shift+Z (and Mod+Y), Mod+X, Mod+C, Mod+V, Mod+A are adopted into the shortcut registry as global actions so the menus and the cheatsheet show them; the keyboard dispatcher skips them while typing (they are not `allowWhileTyping`) and when no field has focus (the command is disabled), so the browser keeps Ctrl+C on selected page text. `registerMissing` registers only ids not already taken, so the order of wave-2 mounts cannot throw a duplicate-id error.
TODO (later phases): canvas, scene and board undo need their own command ids, or an override hook here that is consulted before the text field path; today these six ids are text-field only.

### src/ui/menus.ts · registerMenusInWindow
- refers-to: src/ui/menus.ts :: registerMenusInWindow
- kind: explainer
- logged: v0.1.0 · 2026-11-01

View > Menus in Window, enabled only in the desktop app on macOS, checked from `formcraft.menusInWindow`. It takes effect at the next start (toast says so). Not asked for in the assignment; ported from formvis because `wantsNativeMenus()` needs the switch to be reachable, and because it is the only way to see the in-window bar on a Mac.

---

## ui/native-menu.ts {#native}

### src/ui/native-menu.ts · NativeMenus.build
- refers-to: src/ui/native-menu.ts :: NativeMenus.build
- kind: explainer
- logged: v0.1.0 · 2026-11-01

macOS in the desktop app only (`inTauri() && isMac && !menusInWindow()`). Builds through the dynamic `@tauri-apps/api/menu` import (a lazy 8 kB chunk the web build never loads): the app menu "formcraft" (About, separator, Preferences, separator, Hide, Quit), then one submenu per `MenuDef`. About is the app's own `about` command when registered (so it opens the same dialog as everywhere) and the predefined About otherwise. Preferences is the `settings` command (CmdOrCtrl+,). Hide and Quit are predefined. Checkable commands become check items. An accelerator Tauri rejects is dropped and the item rebuilt without it. `has-native-menus` goes on `<html>` only after `setAsAppMenu()` succeeded, so a failed build leaves the in-window bar in place. Overlapping builds fold into one more build. Rebuilds (debounced 300 ms) follow language changes and shortcut changes, so a rebinding reaches the macOS accelerator.

### src/ui/native-menu.ts · accelerator
- refers-to: src/ui/native-menu.ts :: accelerator
- kind: rationale
- logged: v0.1.0 · 2026-11-01

formvis stored key names; formcraft stores physical codes (`Mod+KeyN`, `Mod+Comma`, `Mod+Digit1`). The converter maps a code to what Tauri parses: letters and digits as the single character, punctuation as itself, named keys by name, `Mod` to `CmdOrCtrl`. Anything else (numpad, unknown) returns null and the item is built without a shortcut. NOT verified on a real Mac: this build ran on Linux, and the payloads were checked against a mocked `__TAURI_INTERNALS__` (see the verification record).

### src/ui/native-menu.ts · refresh
- refers-to: src/ui/native-menu.ts :: NativeMenus.refresh
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Enabled and checked states are pushed 150 ms after the last of `pointerup`, `keyup`, `focusin`, `focusout` or a command change, one pass for a burst (checked: six events in 400 ms gave one pass). An Edit item is enabled whenever a text field has focus, so Cmd+V works in a field even though the command registry would also say so; the menu item action simply runs the command, whose `run` is the `text_edit` path.

---

## ui/caption-buttons.ts {#caption}

### src/ui/caption-buttons.ts · CaptionButtons
- refers-to: src/ui/caption-buttons.ts :: CaptionButtons, sync, look
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Windows and Linux in the desktop app, off by default, turned on by View > Custom Title Bar (stored as `formcraft.customTitleBar`, `1` or `0`). Built once, hidden until wanted. `sync()` shows the box, sets `has-caption-buttons` on `<html>` (the shell stylesheet then pads the title bar by three button widths) and calls `setDecorations(!want)`. Minimize, Maximize or Restore (both icons built, one hidden), Close (through the window's close request). Also registers `window-minimize` and `window-maximize` (Window menu, enabled in the desktop app on any platform; "Zoom" on macOS).

### src/ui/caption-buttons.ts · header mousedown
- refers-to: src/ui/caption-buttons.ts :: CaptionButtons constructor (mousedown)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Deviation from formvis. formvis started the drag on `pointerdown` with `e.detail === 1` and maximised on `dblclick`. In Chromium (WebView2) `pointerdown.detail` is always 0, so that drag never started. Here: `mousedown` with `detail 1` starts `startDragging()`, `detail 2` toggles maximise, the same split Tauri's own drag-region script uses (a `dblclick` listener would also run after a native drag loop swallowed the second press). A press only counts on the title bar itself or on `.cv-menubar`, `.cv-title-tools`, `.cv-tb-doc`, `.cv-tb-app`, never on a button.

### src/ui/caption-buttons.ts · drag-region attributes
- refers-to: src/ui/caption-buttons.ts :: constructor (removeAttribute)
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The shell template puts `data-tauri-drag-region` on the header and three children for the macOS overlay title bar. On Windows and Linux in the desktop app the attributes are removed at mount: left in place, Tauri's script and the handler above would both maximise on a double press (net: nothing). macOS keeps them.

---

## ui/titlebar-tools.ts {#tools}

### src/ui/titlebar-tools.ts · TitleTools
- refers-to: src/ui/titlebar-tools.ts :: TitleTools
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Three buttons in `m.titleTools`, in order: theme toggle (sun shown in a dark theme, moon in a light one, as formvis), command search, settings gear (runs `settings`, disabled when that command is absent). Titles and aria-labels carry the shortcut from the registry ("Preferences (Ctrl+,)") and repaint on language, shortcut, command and theme changes (one rAF, patched only when different). The workspace, dock, Claude Code and Lock tools of formvis are not ported.

### src/ui/titlebar-tools.ts · search popover
- refers-to: src/ui/titlebar-tools.ts :: open, fill, key
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Lives in `#overlay-root`, positioned `fixed` from the search button's rectangle when it opens (right edge aligned, clamped to the window, width 340 px or the window minus 16). Eight result rows and one empty-state row are built once; each keystroke patches label, keys and `hidden` (zero element churn, checked). Matches: enabled commands whose label contains the text, ranked prefix, then word start, then anywhere, then registry order; the six Edit ids and the search command itself are excluded (they would look enabled only because the search field has focus). Keyboard: ArrowDown and ArrowUp wrap, Enter runs, Escape and Tab close, focus returns to what had it before (the search button for a mouse open); ARIA combobox on the input, listbox rows, `aria-activedescendant`. Opens by the button and by the `search-commands` command (Mod+K, Help menu). Closes on an outside press, window blur and resize.

### src/ui/titlebar-tools.ts · theme toggle logic
- refers-to: src/ui/titlebar-tools.ts :: theme click handler; src/app.ts :: registerCommands (`theme-toggle`)
- kind: warning-context
- logged: v0.1.0 · 2026-11-01

The button switches `isLightTheme(choice.theme) ? 'studio' : 'light'`. The app's `theme-toggle` command used to test `choice.theme === 'light'` and so never went dark from the other light themes; the orchestrator changed it to the same `isLightTheme` rule (see the `theme-toggle` entry in the app section), and the button and the View menu item now agree in every theme.

---

## ui/doc-tabs.ts {#tabs}

### src/ui/doc-tabs.ts · DocTabs
- refers-to: src/ui/doc-tabs.ts :: DocTabs.setDocument, render
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Model: `tabs: DocTab[]` (`id`, `name | null`, `modified`), one entry today (`main`), rendered with `patchList` keyed by id, so later tabs add and remove nodes without rebuilding the strip. `setDocument(name, modified)` edits the active tab and re-renders only on a change. Shown text is `"<dot> <name>"` with a bullet while modified; the same text goes to `m.docTitle` (visible at the left under native menus) and to `document.title` plus `set_window_title` as `"<shown> - formcraft"`, both only when the composed text differs from the last one (checked: repeat and blank calls made no second invoke). The tab reserves its 6 px dot slot, so the dirty mark never moves the name. The tab has no close button until there is more than one tab to close.

---

## ui/status.ts {#status}

### src/ui/status.ts · mountStatusBar, Latch
- refers-to: src/ui/status.ts :: Latch, paintJobs; src/ui/dom.ts :: pendingClass, delayedIndicator
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Ported and adapted from formvis `ui/status.ts`; nothing of formvis' zoom, document readouts, memory, proof or tool-hint code was carried over. The Working indicator uses formvis' numbers (300 ms before it shows, 250 ms minimum once shown) but not `pendingClass` itself. `pendingClass` hides on a timer started when the job ends; when a second job starts inside that 250 ms hold, the old hide timer still fires and the indicator blinks off for the remainder of the new job's 300 ms delay. A generation queue chains jobs, so this is the common case, not an edge. `Latch` is the same contract with one state machine: a pending show is cancelled if the work ends first (a 200 ms job never shows anything, measured: zero class changes), and a pending hide is cancelled if work returns. The job summary text follows the latch, not the job store, so a quick job does not flash text either. `mountStatusBar(m)` returns `{ setHint(text), toggleJobs() }` and registers the `jobs-toggle` command (Window > Jobs).

### src/ui/status.ts · progress rule
- refers-to: src/ui/status.ts :: paintBusy; src/ui/jobs-list.ts :: tally
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Progress is only ever a value the engine sent. The bar is determinate when at least one job is running and every running job reports a number (the bar then shows the mean of the running jobs, and with one job it is exactly that job's value). Any running job with `progress: null` makes the bar indeterminate (a sliding marker), and a queue with nothing running shows an empty, still track with no percent. No timer interpolates, no minimum fill, no eased guess. The only smoothing is a 0.35 s linear CSS transition on the bar's transform between two real values. The bar fill is `transform: scaleX(var(--p))`, so a progress tick changes no layout. Indeterminate carries no `aria-valuenow`; with reduced motion or `animations-disabled` the marker rests in the middle of the track instead of sliding.

### src/ui/status.ts · engine slot and offline state
- refers-to: src/ui/status.ts :: onState, paintEngine; src/io/events.ts :: onConnection, onHello
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The slot reads the event stream, not a health poll, so there is no polling at all: `open` shows "Engine {version}" (version from `/api/health` fetched on every transition to open, with the `hello` event as the first source and as the fallback), `retrying` and `closed` show "Engine offline", the very first `connecting` shows "Engine connecting". Any non-open state is only painted after 800 ms, so a proxy hiccup that reconnects in under a second never flashes red; the open state paints at once. Measured: offline shows 0.9 to 1.0 s after the engine process is killed (EventSource error detection plus the 800 ms), recovery shows the version 3 to 4 s after the engine starts (engine start plus one reconnect backoff step). While offline the Working indicator is withdrawn and the summary says "Waiting for the engine", because stale "running" counts and a frozen percent would claim work that is not happening; rows stay listed, Cancel and Dismiss go `aria-disabled`, and a note in the popover foot says the list refreshes on return. `jobs.ts` already resyncs on reconnect, so interrupted jobs appear as failed ("The engine stopped while this job was running.") without any code here.

### src/ui/status.ts · detectGpu
- refers-to: src/ui/status.ts :: hasWebGpu, hasWebGl2, afterReveal
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Detection runs once, after `body.app-ready` (observed with a one-shot MutationObserver) and then in an idle callback, so it never competes with first paint. WebGPU is probed by `requestAdapter()` only (a 3 s race guards a hung driver) and the adapter is dropped; no device is requested. WebGL2 is probed on a detached canvas whose context is lost through `WEBGL_lose_context` and shrunk to 0 by 0, so nothing stays alive for the 3D stage's own renderer. Chromium logs "No available adapters." to the console when `requestAdapter()` returns null (headless and some Linux drivers); that is the browser's message, not an error of ours. The slot is empty until detection finishes; its width is reserved, so the text arriving moves nothing.

### src/ui/status.ts · slots and reserved widths
- refers-to: src/styles/status.css :: .cv-st-*
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Left to right: `.cv-st-where` 148 px (studio, or "Create · Image" for a page), `.cv-st-hint` (the one flexible slot, ellipsis, full text in the tooltip), `.cv-st-engine` 124 px, `.cv-st-gpu` 92 px, `.cv-st-sum` 132 px, `.cv-st-busy` 176 px (hidden with `visibility`, never `display`, so its width is always held), the Jobs button 56 px with a badge that is `visibility: hidden` at zero. The empty slots carry `min-height: 1.35em` so their own rectangles are stable too. Measured at 4x CPU throttle over a 15 s run that created, cancelled, timed out and dismissed jobs: every slot rectangle sampled 127 times had exactly one distinct value. Below 1100 px the where, summary and Working slots narrow, below 900 px the GPU slot goes, below 720 px the name goes. The job summary shows "N running · N queued" while the indicator is shown, "N failed" in the danger colour when nothing is active, and nothing otherwise. The badge counts undismissed jobs, accent while any are active, danger while any failed or timed out: a failure stays visible in the status bar until it is dismissed.

---

## ui/jobs-list.ts {#jobs-list}

### src/ui/jobs-list.ts · patchList and the removal pass
- refers-to: src/ui/jobs-list.ts :: JobsList.sync; src/ui/dom.ts :: patchList
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Ported and adapted from formvis `ui/jobs-list.ts`. At the time of writing `patchList` removed stale nodes only after its loop. When the first row of a list was removed, every surviving row was `insertBefore`d the stale one, so each survivor was moved (remove plus add records) and lost focus. `JobsList.sync` therefore removes rows whose job is gone first and then calls `patchList`, after which every survivor already sits at the cursor and nothing moves. Measured at 4x throttle across two runs (13 and 14 list-root records): each was one row added or removed, none a move; the finished row that settled early received 0 mutations while its neighbours kept updating; the popover and `#overlay-root` received 0 child changes after opening. The gap named for the foundation is closed: `patchList` now removes first (see the removal-pass entry in the dom.ts section), so the DOM removal in `sync` is redundant; the `rows` and `pending` cleanup beside it is not.

### src/ui/jobs-list.ts · rows, focus and keyboard
- refers-to: src/ui/jobs-list.ts :: JobsList.paint, refocus, onTab, onEscape, onOutside
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A row is built once (all nodes, detached) and then painted with compare-before-write helpers; the status icon is swapped through `setHtml` keyed by status so it changes only when the status does. The elapsed time is the only text that moves without an event: a 1 s ticker runs only while the popover is open and writes only for queued and running rows. Failed and timed-out rows show the engine's message in a three-line-clamped line (hidden until needed); a queued job with an error is a scheduled retry and says so. Row buttons use `aria-disabled` while a request is in flight (or the engine is offline), never `disabled`, so a focused button keeps focus; a failed request raises a toast and leaves the row as it was. When the focused row is removed (Dismiss by keyboard), focus moves to the next row's button, else the previous, else Dismiss finished, else Close. Opening focuses the popover (role dialog, not modal); Tab wraps inside it; Escape closes and returns focus to the Jobs button when focus was inside, and is ignored when a dialog or another control owns focus; an outside pointerdown closes without moving focus; the Jobs button and the Working indicator toggle it and count as inside. It positions itself above the Jobs button by `right` and `bottom` and repositions on resize.

### src/ui/jobs-list.ts · stacking
- refers-to: src/styles/status.css :: .cv-jobs
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The popover is a child of `#overlay-root` (itself at `--z-menu`) and takes `--z-menu` inside it, so dialogs (`--z-modal`) open above it and toasts (`--z-toast`) above those. The Home screen therefore has to sit below `--z-menu` (formvis used `calc(var(--z-menu) - 1)`); at `--z-home` (10000) it would cover this popover and every menu because they live in `#overlay-root`. Home does sit at `calc(var(--z-menu) - 1)` (see the home.ts section).

---

## ui/home.ts {#home}

### src/ui/home.ts · wiring, mountHome
- refers-to: src/ui/home.ts :: mountHome, homeAutoShow, setHomeAutoShow; src/app.ts :: startApp
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Ported and adapted from the owner's formvis `HomeScreen`; the page content, the tile grids and the data source are formcraft's own. Wired in `startApp`: `const home = mountHome(m)`, `hooks.showHome = () => home.show()`, `onFilesDropped` into `importMediaFiles` (imported from `ui/importer`, not from `io/api`; the two share a name). `importer.ts` registers the command `import` (label "Import...", group File, no default key) when first imported and again, harmlessly, inside `mountHome`. Preferences "Show Home screen at launch" reads and writes `homeAutoShow()` and `setHomeAutoShow(on)` (key `formcraft.home.autoShow`; `"0"` means off, anything else or missing means on); the setting applies at the next launch and `sync()` never re-shows Home. Still to wire: after a project is opened into an existing tab (no new tab appears), call `home.hide()`; a new `[role="tab"]` under the tabs mount hides Home by itself.

### src/ui/home.ts · mountHome (visibility model)
- refers-to: src/ui/home.ts :: mountHome, show, hide, sync, apply, activate
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Home is one section built once under `mounts().home` with `mountOnce`; showing and hiding toggle `hidden`. It is open at launch unless the preference says no, and the section is already in the markup when the shell reveals, so there is no empty frame. `sync()` is not the launch rule as in formvis: formcraft has no "no document open" state (studios work without a project), so launch is decided once and `sync()` only reacts to documents (a new `[role="tab"]` under the tabs mount while Home is open hides it) and refreshes the Back button.

Hide triggers: Escape, a studio or tool tile (hide first, then run the command, because activating the studio that is already active emits no event), the `active` event of the studio registry (a shortcut such as Mod+3 while Home is open), a new tab, the Back button. Escape does nothing while a dialog is open, while a family popup (`.cv-menu`, `.cv-dd-pop`, `.cv-flyout`, `.cv-search-pop` inside `#overlay-root`) is open, or when another handler already took it (`defaultPrevented`); inside the filter field with text it clears the filter first and a second press hides Home.

Back button: formvis shows it when a document is open. Here a first tab always exists (the untitled project), so a document count cannot drive it. Back is shown once Home has been left at least once (or when Home did not show at launch): it returns to wherever the person was. The same item sits in the narrow row for windows under 900 px, where the left nav is hidden.

While open, the tabs-row container and the status footer get `inert`, so Tab never reaches controls hidden under Home; the title bar stays live (menus). Measured: of 40 Tab presses, 39 stayed inside Home; the other landed outside it while a toast was on screen (probably the toast's close button; not checked). Since the orchestrator stopped Home above the status bar, the status footer is visible but still inert here; see the next entry.

### src/ui/home.ts · covered area and the drop hint
- refers-to: src/styles/home.css :: .cv-home, .fc-home-drop; src/ui/home.ts :: drop observer, covered
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`.cv-home` is `position: fixed` from the bottom of the title bar to the window edges at `calc(var(--z-menu) - 1)`, as in formvis, so it covers the tabs row (menus and dialogs stay above it; measured z 199, the dialog scrim at 1000 draws over it). As first built it also covered the status bar, which made the Jobs list unreachable while Home was open; the orchestrator moved its bottom edge up to the status bar (see the home.css entry in the wave-2 styles section), so the engine slot, the job summary and the badge stay on screen. Open point: `mountHome` still lists `m.status` among the nodes it marks `inert` while Home is open, so the status bar is visible but its Jobs button cannot be clicked or focused under Home; Window > Jobs in the title-bar menu (which stays live) opens the list. Dropping `m.status` from the `covered` array in `home.ts` makes the button usable.

The shell's drop overlay (`.cv-drop`) lives inside the stage, under Home, so a file drag over Home showed nothing. Home mirrors the overlay's `hidden` attribute with a MutationObserver into its own `.fc-home-drop` (same words as the shell's overlay). The shell's wiring is untouched.

### src/ui/home.ts · page content
- refers-to: src/ui/home.ts :: homeHtml, BLURB, tile
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Start: greeting heading (empty in the markup, written by `paint()` before Home is first shown; `min-height` and `line-height` are `--ctl`, measured 32 px at first reveal), one line of text, the hero card, "Studios" (Create, Canvas, Scene, Board, Edit, from the studio registry), "Tools" (the six tools, from the registry), and the Recent strip with "See all". Tiles are buttons with `data-cmd` set to `studio-<id>` or `tool-<id>`, so they run the same commands as the menus and the shortcuts; a click is one delegated handler on the section. Studio tiles are a vertical card (five in a row at 1440 px), tool tiles horizontal (three by two). Descriptions are written fresh, one per id, in `BLURB`. The nav "Create" group holds New project (`new`), Open project... (`open`) and Import... (`import`); the foot holds Preferences (`settings`) and About (`about`). The key hint on the hero buttons is read from `shortcuts.label(command)` and repainted on `shortcuts` change, so a rebinding shows; Import... has no default key and shows none.

---

## ui/home-files.ts {#home-files}

### src/ui/home-files.ts · Feed
- refers-to: src/ui/home-files.ts :: Feed, feed
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One module-level feed serves the four file views (Start strip, Recent, Library, Outputs), so the library is listed once, not four times. `GET /api/media` is read in pages of 500 (the engine's `MAX_LIST`) up to 2000 items; the Library count is the engine's `total`, the Recent and Outputs counts are counted from what is loaded. Newest first by `createdAt`.

Updates: a library event `removed` drops the entry at once (and a tombstone keeps a slow page response from re-adding it); `added` and `changed` are collected for 120 ms and then fetched one by one with `GET /api/media/{id}` (more than 40 ids falls back to a full reload). Files that went through `importMediaFiles` are pushed in directly through `onMediaImported`, so they appear even if the event stream is down. When the connection state returns to `open` after `retrying`, the feed reloads in full and, if the reload finished and nothing was removed meanwhile, drops entries the engine no longer lists. Changes reach the views through one microtask-coalesced `change`.

### src/ui/home-files.ts · HomeFiles
- refers-to: src/ui/home-files.ts :: HomeFiles, revive, render, loadThumb
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Only the page being shown renders (`setActive`), so a library event patches one list, not four; counts are written for every page regardless. Rows are keyed by media id with `patchList`; created rows are also kept in a cache and re-attached by `create` when a filter is cleared, so a filter, a sort or a page switch never throws away a loaded thumbnail (checked: node identity survives filter on and off, sorting and a language switch; `rmItems` stayed 0). Rendering is capped at 120 rows with a "Show more" button, which keeps a 2000-item library cheap; the Start strip is capped at 8.

Thumbnails: only image and video kinds request `/api/media/{id}/thumb` (other kinds keep the kind glyph and make no request); an IntersectionObserver with a 240 px margin starts each load when its row nears the viewport, and `swapMedia` (probe, decode, then set `src`) swaps it in over the glyph. One retry after 3 s on failure. The Start strip is a one-row horizontal strip with fixed-width cards, so its height does not depend on the window width; `--cv-hf-strip-h: 216px` is reserved and measured equal to the filled strip (cards measured 197 px plus the 16 px top padding).

Empty and error text is hidden while the first read is in flight (no "empty" flash); a read failure shows the engine's own message.

### src/ui/home-files.ts · Preview
- refers-to: src/ui/home-files.ts :: Preview, openPreview
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The brief did not say what a click on a library item does, and a tile that does nothing is a dead end while the Library studio is a placeholder. A click opens one reusable `Dialog` titled "Preview" (constant, because `Dialog` remembers its dragged spot by title): image, video (controls) or audio (controls) or the kind glyph, name, kind, size, dimensions or length, added time, the prompt when there is one, and "Save a copy" (`POST /api/media/{id}/download`, success toast with the path). Closing stops playback and clears the sources. Remove it, or move it to the Library studio, if the owner prefers.

---

## ui/importer.ts {#importer}

### src/ui/importer.ts · importMediaFiles, command
- refers-to: src/ui/importer.ts :: importMediaFiles, pickAndImport, registerImportCommand, onMediaImported
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One multipart request through `io/api`'s function of the same name (imported with an alias). The busy indicator is a keyed info toast shown by `delayedIndicator` after 300 ms and kept at least 250 ms, with a counter so overlapping imports share one toast; a fast import never shows it (checked: a 100 ms request showed nothing, a 900 ms request showed it from about 350 ms and removed it right after). Results: success toast with the count (singular and plural through `tn`), a warning when fewer items came back than files sent, an error toast with the engine's message on failure (checked: empty file gives "That file is empty.", a dropped connection gives "The engine did not answer."). The picker is one hidden `<input type="file" multiple>` appended to `body` on first use and cleared after each pick so the same file can be chosen again; it has no `accept` filter because the library takes every kind. The command `import` is listed in the File menu and the Home nav.

---

## ui/prefs.ts {#prefs}

### src/ui/prefs.ts · uiScale is a CSS zoom on the root, plus --cv-zoom
- refers-to: src/ui/prefs.ts :: applyUiPrefs, UI_SCALES; src/styles/prefs.css :: .cv-dialog.cv-prefs-dlg
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Interface scale is stored as a factor (0.8 to 2, default 1) and applied as `document.documentElement.style.zoom`, then a synthetic `resize` event so canvases and the dialog's own wire re-measure. An out-of-range or odd value is clamped and snapped to the nearest listed scale on load (passing 125 as a percent gave 200, the cap: the unit is a factor).

Chrome's zoom does not rescale viewport units: `86vh` inside a zoomed root still means 86 percent of the real window height, then gets multiplied by the zoom, so at 125 percent the Preferences frame was 968 px tall in a 900 px window. `applyUiPrefs` therefore also writes `--cv-zoom` on the root (removed at scale 1) and the dialog divides its viewport-based sizes by it: `height: min(calc(86vh / var(--cv-zoom, 1)), 780px)` and `width: min(840px, calc(100vw / var(--cv-zoom, 1) - 280px))`. Measured at 1.25 and 1.5 in 1440x900 and 1.25 in 1100x700: the frame and the rail stay inside the window. Any other full-viewport dialog or sheet that uses `vh` or `vw` should divide by `--cv-zoom` the same way; the foundation's own dialogs do not yet.

### src/ui/prefs.ts · homeAutoShow is a second reader of the Home key
- refers-to: src/ui/prefs.ts :: HOME_KEY, homeAutoShow, setHomeAutoShow; src/ui/home.ts :: AUTO_KEY
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The Home screen's auto-show switch lives in `formcraft.home.autoShow` ('1' or '0', on unless the value is exactly '0'). The dialog owns the toggle but must not import `home.ts` (that would pull the Home screen into the first paint of the dialog), so `prefs.ts` repeats the key and the `!== '0'` rule. Both reads are in try/catch and default to on. If the Home module renames its key, change `HOME_KEY` here; there is no shared constant on purpose. Checked in the browser: untick writes '0', reload and reopen shows it unticked, tick writes '1'.

### src/ui/prefs.ts · prefs other modules have to honour
- refers-to: src/ui/prefs.ts :: Prefs, loadPrefs, onPrefs
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`prefs.ts` applies three prefs itself (`matchSystem` with the two theme ids through `matchMedia`, `uiScale`, `reduceMotion` as `body.animations-disabled`) and the language and sounds rows write to `setLanguage` and `sounds.set`. The rest are stored and validated but have no reader yet; the module that owns each behaviour has to call `loadPrefs()` (and `onPrefs` if it must react live): `enterToGenerate` (prompt fields), `reopenLastStudio` and `rememberStudio` (the shell's startup and studio switching), `openAsTabs` (document opening), `defaultImageCount` and `confirmCostly` (the generation phase), `preferWebGpu` and `previewQuality` (the 3D viewport and previews), `comfyuiUrl` (the optional local connection). The dialog says so where it matters: the Generation section tells the user models and defaults arrive with the providers phase. `inDesktop()` and `invokeHost(command, args)` are the desktop bridge the two panels use (dynamic import of `@tauri-apps/api/core`).

### src/ui/prefs.ts · storage failure path
- refers-to: src/ui/prefs.ts :: readRaw, savePrefs, memory, clearStoredPreferences
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Every `localStorage` read and write is inside try/catch. When storage throws (private window, blocked site data) `savePrefs` keeps the last value in `memory`, so the dialog and `onPrefs` listeners still work for the session and nothing crashes; `loadPrefs` prefers the stored string and falls back to `memory`, then to defaults. Each field is validated on its own, so one bad field in a stored blob (a string where a number belongs, an unknown preview quality, a ComfyUI address without a scheme) falls back to that field's default and leaves the rest. `savePrefs` writes only when the serialised value differs from what is already stored. `clearStoredPreferences` removes every key that starts with `formcraft.` and `nodemode_ui_settings`, clears `memory`, and leaves keys from anything else untouched (checked: an `unrelated.key` survived Reset All, as did nothing starting with `formcraft.`).

---

## ui/prefs-dialog.ts {#prefs-dialog}

### src/ui/prefs-dialog.ts · build once, patch on show
- refers-to: src/ui/prefs-dialog.ts :: PreferencesDialog.show, syncPrefs, syncTheme, syncSounds, syncGpu, markSection
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Ported and adapted from the owner's formvis Preferences dialog (rail, wire and port, stacked foldable section cards, scroll spy, Done bar), with formcraft's own sections, wording and engine calls. The whole dialog is built in the constructor (7 ms measured) and `mountPreferences` caches the instance, so the first `show` only unhides it. Every `show` after that runs `syncPrefs`, `syncTheme`, `syncSounds`, `syncGpu`, the keybinds panel's `refresh`, then the two panels' async refresh, and writes through the compare-first helpers (`setText`, `setClass`, `setAttr`, rows' own `.set`). The first reopen test found three places that rewrote identical attribute values on every show (`aria-pressed` on each theme swatch, `data-en` on the WebGPU note, `aria-selected` on the rail tabs); all three now go through `setAttr`.

Measured with a MutationObserver on the overlay root and the CPU throttled 4x (CDP `Emulation.setCPUThrottlingRate`): three reopens of the same section gave 12 records, none inside the dialog subtree except the scrim's `hidden` toggles (6); five reopens across Keyboard, Alerts and Sounds, Connections, Library and Files and General gave 60 records, zero childList records inside the dialog, zero same-value attribute writes, zero characterData writes, and the layout-shift observer reported nothing. The only childList records come from the foundation: `Dialog.open` calls `appendChild(this.scrim)` on every open, which moves the already attached scrim to the end of `#overlay-root` (one remove plus one add per open). That is not a rebuild of anything, but it is a write that `dialogs.ts` could skip with `if (scrim.parentNode !== root)`. Not edited.

### src/ui/prefs-dialog.ts · extra rail icons registered from this file
- refers-to: src/ui/prefs-dialog.ts :: ICONS (Object.assign), iconOf
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Three rail icons did not exist in the foundation set: `pfInterface`, `pfPerformance` and `pfFold`. `icons.ts` belongs to the foundation, so the dialog adds them with `Object.assign(ICONS, {...})` when the module loads; they are inline `currentColor` strokes drawn for this dialog. The other ten rail icons reuse existing names (settings, viewGrid, create, plug, folder, scene, video, keyboard, bell, agent, refresh). If the foundation later adds its own versions, delete the `Object.assign` block and point `iconOf` at them.

### src/ui/prefs-dialog.ts · rail prepended to the frame, wire and port appended
- refers-to: src/ui/prefs-dialog.ts :: PreferencesDialog constructor, cv-prefs-rail, cv-prefs-wire, cv-prefs-port
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The rail is a child of the dialog frame (positioned at `right: calc(100% + var(--space-7))`) so it moves with the dialog when the header is dragged and closes with it, yet it sits outside the frame's box. It is prepended, not appended, so the Tab order meets the rail before the content, and the base class's focus trap (which walks `.cv-dialog` focusables) includes it. The wire is one SVG with two paths, a wide shade and the line; the port is a 14 px circle moved with `translateY` only. `drawWire` computes the path string and writes it only when it differs from the last one, and moves the port only when its integer Y changed, so scrolling the content (which drives the scroll spy) rarely writes anything. Active-tab scroll into view inside the rail's own overflow runs before the measurement, so the wire never points at a clipped tab.

### src/ui/prefs-dialog.ts · change() own guard
- refers-to: src/ui/prefs-dialog.ts :: PreferencesDialog.change, own
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A control writes through `updatePrefs`, and `onPrefs` then calls back into the dialog, which would run `syncPrefs` and write the row that was just edited (resetting the caret in a text row, or the slider thumb mid-drag). `change` raises `own` around the `updatePrefs` call, and the listener returns at once while it is up. External changes (another window, Reset All, the Home toggle) still reach `syncPrefs` because they do not pass through `change`. `onPrefs` itself fires only when the stored JSON actually changed, so a patch that clamps to the current value is silent.

### src/ui/prefs-dialog.ts · Reset All Preferences scope
- refers-to: src/ui/prefs-dialog.ts :: resetAll
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Reset goes through `confirmAction(..., 'Reset', true)` (the danger button, with Cancel focused), then `clearStoredPreferences()` and `location.reload()`. The confirm text tells the user what is kept: the library and projects, and the provider keys and download folder, which the engine holds and `localStorage` does not. Checked: Cancel leaves all six test keys in place; confirming leaves only the unrelated key, the page reloads, and `loadPrefs()` returns the defaults.

### src/ui/prefs-dialog.ts · section and name resolution
- refers-to: src/ui/prefs-dialog.ts :: PREF_SECTIONS, resolveSection
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`mountPreferences().show(section?)` accepts a section id (`connections`), its label (`Library and Files`, case and spacing ignored) or an alias (`files`, `downloads`, `keys`, `shortcuts`, `keybinds`, `alerts`, `appearance`, `theme`), so the menu bar, the status bar and Home can open the dialog at the right card without importing the list. An unknown name falls back to the section last shown, or General on the first open. A folded target card is unfolded before the scroll. Fold state is not remembered across reloads on purpose (only the rail's state is, under `formcraft.prefsRailCollapsed`). Wired: `startApp` sets `hooks.openPreferences = (section) => prefs.show(section)`, and the `shortcuts` command opens the `keyboard` section.

---

## ui/panels/connections.ts {#connections}

### src/ui/panels/connections.ts · keys never rest in the page
- refers-to: src/ui/panels/connections.ts :: KeyRow, ConnectionsPanel.refresh, clearInputs
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A key row is a password input (`autocomplete="new-password"`, 512 characters) with Save, Forget and a state line. The only thing the page ever shows or keeps of a stored key is the engine's `{set, last4}`; after a successful Save the input is emptied, and the dialog's `onClose` empties every key input, so a key typed and then abandoned is gone on reopen (checked: input value '' after reopen). Checked after Save: the full key string appears nowhere in the DOM text, attributes, or `localStorage`. Enter in the input saves. The engine's refusal (a value with spaces or line breaks) is shown in the note under the rows in the engine's own words. If `GET /api/keys` fails, both rows say nothing and the note says the key status is unknown, rather than claiming "Not set". A refresh answered after a newer apply is dropped (`seq`).

The note under the rows depends on `store`: `system` says the keys are in the computer's password store, `file` says they are in a file only the user can read; both say the page shows the last four characters only. The text that says where keys are kept is chosen from the engine's answer, never assumed.

### src/ui/panels/connections.ts · Get a key without a desktop shell
- refers-to: src/ui/panels/connections.ts :: KeyRow.open; src/ui/prefs.ts :: inDesktop, invokeHost
- kind: rationale
- logged: v0.1.0 · 2026-11-01

In the desktop app the button calls the shell's `open_url` command (https hosts on its allow-list only) through a dynamic import of `@tauri-apps/api/core`, so the browser build never loads it. In a browser tab, where no shell exists, the same button toggles a line of selectable text with the address (fal's keys page, World Labs' keys page) instead of opening a window the page cannot control. If the desktop command fails the error is shown in the note and the address line is revealed. The desktop path is code-complete but was not exercised in the frontend checks: they ran in a browser.

### src/ui/panels/connections.ts · dev origin guard
- refers-to: src/ui/panels/connections.ts :: KeyRow.run; backend core/local_guard.py
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The engine refuses a mutating request (PUT, POST, DELETE) unless the Origin is one of its dev origins (127.0.0.1 or localhost on 5290 or 5291), a Tauri origin, or equal to the request's Host. A Vite dev server on any other port with a proxy that rewrites Host (`changeOrigin: true`) sends Origin 5304 and Host 8304, and the Save and Forget calls come back 403 `forbidden_origin`, which looks like a bug in the panel. For a test server on another port, proxy `/api` with `changeOrigin: false` and the origin check passes. In the packaged app the page is served by the engine, so Origin equals Host and nothing needs setting.

---

## ui/panels/library-files.ts {#library-files}

### src/ui/panels/library-files.ts · every write goes to the engine, the engine validates
- refers-to: src/ui/panels/library-files.ts :: LibraryFilesPanel.save, commitFolder, commitPattern
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Download folder, auto-download and the naming scheme are three fields of one `PUT /api/settings`; the panel never decides what is valid. The engine checks that the folder is a full path it can create and write, and that a naming pattern uses only known tokens, and answers with a plain sentence which the panel shows under the field as-is. On a refusal the input goes back to the saved value (checked: a relative path gave "The download folder must be a full path." and the field returned to the saved folder) and the saved state is untouched. "Use default" sends an empty folder and the engine answers with its default, which the field then shows. Naming is a select (standard pattern or custom): choosing custom reveals the pattern input pre-filled with `{model}_{date}_{HH}{mm}{SS}` and lists the tokens; a bad token ("Unknown token {bogus}. The tokens are ...") leaves the saved scheme alone, a good pattern saves, and going back to standard sends `default` and hides the input. The notes under the folder and data rows reserve their height so a message arriving after the fetch does not push the rows below (`min-height: calc(2.9em + 2px)` since E2; the original `2.9em` did not count the 2 px top padding, so a two-line note was 2 px taller than the reserve and moved the rows below by 2 px when a one-line message replaced it).

### src/ui/panels/library-files.ts · desktop versus browser, and the data folder
- refers-to: src/ui/panels/library-files.ts :: choose, reveal, refresh; src/ui/prefs.ts :: inDesktop
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Choose... calls the shell's `pick_folder` command in the desktop app; in a browser the button is disabled with a tooltip and the note tells the user to type the path, which is what the verification used. Show next to a folder calls the shell's `reveal_path` command and is disabled with a tooltip in a browser. The engine data folder comes from `GET /api/capabilities` (`dataDir`, and `dataDirSource` of `override` or `default`), is shown in a read-only input, and has no setter: moving the data folder is done by the environment or flag that starts the engine, not from this page. The desktop buttons are code-complete and were not run in the frontend checks.

---

## ui/keybinds-panel.ts {#keybinds}

### src/ui/keybinds-panel.ts · KeybindsPanel (recording state)
- refers-to: src/ui/keybinds-panel.ts :: active, toggleRecord, commit, stopListening, endAll, onKey, onPointer, onAway
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Written fresh from the behaviour specification and the foundation modules (no formvis file was ported). The studied rebinding dialog ended recording on success and on click-away but not on a conflict, which left its global listener suspended until another recording finished or the page reloaded. Here there is one `active` value (`record`, `conflict` or null) and every exit goes through `stopListening` (removes the capture listeners, releases the cheatsheet hold, disconnects the visibility watch) before anything else runs. A conflict calls `endAll` first and only then stores the pending prompt, so a prompt never coexists with a live capture. Exits: a key was captured, plain Escape, window blur, tab hidden, a pointer press anywhere except the active Record or Add button, a second Record on another row (moves the recording), the same button again, the action disappearing from the registry, the panel no longer being on screen (an IntersectionObserver, and a `getClientRects` check at the next key so a hidden panel never swallows a key).

Checked by dispatching a synthetic keydown on `window` and reading `defaultPrevented`: true while recording, false after each exit above (including after a conflict, after Cancel and after closing the dialog mid-recording). A bare modifier never ends or records anything; auto-repeat and IME composition are ignored while recording.

### src/ui/keybinds-panel.ts · conflicts, stale ids
- refers-to: src/ui/keybinds-panel.ts :: clashes, liveActions (keyview.ts), apply
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The studied tables kept keys reserved for action names that no longer existed, with no row to see or free them. The registry already ignores persisted overrides that have no definition (`conflicts` walks definitions only). What it cannot know is that a defined action's command was unregistered. The panel therefore lists, and counts as a conflict, only actions whose command is registered (`liveActions`, `clashes`); the dispatcher agrees, because `app.ts` passes `enabled: command exists and is enabled` to `resolve`. Measured: after `commands.register`'s disposer ran, the row vanished, its default key was free (no prompt) and Ctrl+U ran the live action. A saved override for ids that never existed (`ghost`, `bad` with non-string values) reserved nothing, showed no row, and Reset all removed them from storage.

### src/ui/keybinds-panel.ts · Record replaces, Add appends, writes use set
- refers-to: src/ui/keybinds-panel.ts :: apply
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Record means "this action now has exactly this key" (the same outcome as the registry's `assign`), Add appends a second key, the small x on a key cap removes that one, the arrow resets the action to the preset. All writes go through `shortcuts.set` after stripping the key from the other holders, because `assign` always replaces the whole list and so cannot add a second key. "Assign anyway" re-reads the holders at the moment of the click, not the ones shown when the prompt opened. Removing the last key stores an empty override (unbound), which the registry already treats as a real state. A pending prompt is dropped on any registry change not made by the panel (preset switch, a reset elsewhere).

### src/ui/keybinds-panel.ts · key capture and Space, Enter
- refers-to: src/ui/keybinds-panel.ts :: onKey, onKeyUp, onRootKey
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Capture is a window capture-phase keydown with `stopImmediatePropagation`, so the shell dispatcher never sees the key. The code of the captured key is remembered and its keyup is swallowed too: engines that activate a focused button on Space keyup (WebKit and Gecko, the Tauri targets) would otherwise click Record again. In Chromium the click is already suppressed by the keydown, so the swallow is a no-op there (checked by removing the listener: same result).

The studied dispatcher ran a bound Space or Enter instead of activating a focused button. Inside the panel, `onRootKey` stops Enter and Space from bubbling out of buttons, selects and inputs, so a user who binds Space can still operate the panel by keyboard (Space on a focused Record button starts recording with the bound Space action not firing, checked). The Escape handler only intercepts when it has something to cancel (a pending prompt, or a non-empty search box); otherwise Escape bubbles and the dialog closes. The shell dispatcher has the same guard for the rest of the window (see the `wireKeyboard` Space and Enter entry in the app section).

### src/ui/keybinds-panel.ts · wireKeyboard guard (history)
- refers-to: src/app.ts :: wireKeyboard
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Measured on the panel's try page: with a global action bound to Space, pressing Space on a focused studio-switcher button ran the action and `preventDefault` stopped the button from activating, because `wireKeyboard` had the `e.repeat` guard but no control guard. Suggested then: return early for Space, Enter or NumpadEnter when the target is inside a button, link, summary, select or `[role]` control, keeping modified chords dispatching. Applied by the orchestrator in a narrower form, recorded in the app section.

---

## ui/keyview.ts {#keyview}

### src/ui/keyview.ts · shared key view helpers
- refers-to: src/ui/keyview.ts :: keycapsHtml, capLabels, surfaceTitle, surfaceNote, activeSurface, liveLabel, liveActions, holdSuspend, isHoldSuspended
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Extra file, not in the assignment, shared by the rebinding panel and the cheatsheet: key cap markup (`capLabels`, `keycapsHtml`, glyph caps on macOS), surface titles and notes, `activeSurface()`, the live action list (`liveActions(surface?)`, `liveLabel(action)`: actions whose command is registered, the rule the conflict entry above relies on), and the recording hold (`holdSuspend()` returns a release function, `isHoldSuspended()` is true while any hold is up) that keeps the cheatsheet from arming while a panel is capturing a key. Written fresh.

---

## ui/cheatsheet.ts {#cheatsheet}

### src/ui/cheatsheet.ts · mountCheatsheet
- refers-to: src/ui/cheatsheet.ts :: mountCheatsheet, arm, cancel, show
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The overlay is built once at mount, hidden, into `#overlay-root`. Nothing in the DOM is touched before the timer fires: a keydown of the Mod key alone (Control, or Command on a Mac, with no Shift, Alt or the other modifier) arms a timer of the hold time (`cheatsheetHoldSec`, 3 s by default, 1 to 5 s from the Keyboard section, read afresh at each arm; it was 1 s before E2); the timer only shows the overlay. Cancel (clears the timer and hides) on: any other keydown, the Mod keyup or any keyup with Mod no longer held, window blur, tab hidden, pointer press, wheel, context menu. Auto-repeat of the Mod key is ignored, so the hold is measured from the first press. While a panel is recording, `isHoldSuspended()` stops it arming.

Content: the active surface's actions, then global ones, grouped by command group, only actions that have a key and a registered command (disabled ones dimmed); patched in place with `patchList` on each show, so a second show changes only the root attribute. Header shows the surface and the preset. It is a peek unless pinned (see the E2 entry): the root has `pointer-events: none` and `aria-hidden`, the card takes pointer events so the pin can be pressed, opacity transition of 120 ms started one frame after unhiding, no leave animation. `z-overlay` places it above dialogs (it shows over an open dialog). Home sits at `calc(var(--z-menu) - 1)`, below `#overlay-root`, so the overlay and the dialogs opened from Home draw above Home.

Measured: shown at 1002 ms after the first Control keydown (1012 ms at 4x CPU); presses of 60, 150, 300 and 600 ms produced zero mutations under `#overlay-root`; Ctrl+C, Shift held first, Shift or K during the hold, blur before or after, a pointer press all stop it; mac mode shows on Meta only and renders glyph caps. The pinned "keep open" mode and its button, first left out, were added by E2. Wired: `startApp` calls `mountCheatsheet()` once. The 1 s figures above are the wave-2 measurement; the E2 measurement of the 3 s default is in the verification record.

---

## ui/sounds.ts {#sounds}

### src/ui/sounds.ts · playback
- refers-to: src/ui/sounds.ts :: Sounds, context, buffer, start
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Web Audio only (`AudioBufferSourceNode` into a `GainNode` into the destination). The `AudioContext` is created lazily, never at import, and only once `navigator.userActivation.hasBeenActive` is true (when the API is missing it tries anyway), so no autoplay warning is logged and a disabled app never builds a context (checked: a whole job lifecycle with sounds off created none). Buffers are fetched from `/sounds/<id>.wav` once, decoded once and kept; a failed load retries after 5 s. Turning sounds on (a Preferences click, so a gesture) warms the context and all four buffers; when sounds were already on at start, the first pointer or key press does it. Gain per play is volume squared, a perceptual curve that keeps the low end of a 0 to 1 slider usable; volume 0 is silent. `play` is gated by the master switch and the per-event switch and collapses repeats of one event inside 150 ms; `preview` ignores both switches (the Preferences row must be audible while the master is off) but still honours the volume. Defaults: disabled, volume 0.7, every event on. Storage key `formcraft.sounds`, values validated on read, every access in try/catch. The Preferences Alerts section uses `sounds.settings`, `sounds.set`, `sounds.on`, `sounds.preview` and `SOUND_EVENTS`.

Fetch plus `decodeAudioData` keeps the CSP as is (`connect-src` self); a media element would have needed `media-src`.

### src/ui/sounds.ts · wireSounds
- refers-to: src/ui/sounds.ts :: wireSounds, eventFor
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One listener on `jobs.on('change')` and a map of the last status seen per job. Sound only when the status differs from the last one seen, so progress updates, dismissals and the repeated events a reconnect resync replays are silent. queued plays `job-queued`; succeeded plays `job-succeeded`; failed and timed_out play `job-failed`; running and cancelled are silent. A job first seen with no previous status is a baseline (no sound) unless its creation time is no more than 3 s before wiring or later: that keeps the startup resync of old finished jobs quiet while a job created by another client after start still sounds. Queued is delayed 140 ms and dropped if the same job reaches a terminal state first, so a job that finishes instantly makes one sound (the success), not two on top of each other; a job that is still running keeps its queued sound.

Checked against the real engine: wait job (queued, success), wait job with a 1 s timeout (queued, failed), cancelled job (queued only), import of a missing path (failed once), import of a real file (success only), reload with old finished jobs and sounds on (nothing at start, context created only after the first click). The 140 ms rule dropped the queued sound for a job cancelled within 140 ms of queueing, which is intended. Wired: `startApp` calls `wireSounds()` once. `export-finished` has no emitter until the editor exports.

### public/sounds/*.wav · how they were made
- refers-to: public/sounds/job-queued.wav, job-succeeded.wav, job-failed.wav, export-finished.wav
- kind: explainer
- logged: v0.1.0 · 2026-11-01

All four are synthesised from arithmetic, with Python's `wave` module and `math.sin`: no sample, loop, preset or recording from anywhere. The generator lives in the build scratchpad (`make_sounds.py`), not in the repo; the recipe is below so they can be remade. 44100 Hz, mono, 16-bit PCM. Every note is a few sine partials (each with a second copy detuned by 0.21 percent and half the level, for a soft chorus) times a 6 ms linear attack and an exponential decay of time constant tau; notes are summed, the last 30 ms fades to zero, and the whole file is scaled to a peak of 0.55 of full scale (soft, and no clipping). Checked: first and last sample 0, mean 0.0000, largest sample-to-sample step 0.11 or less (no clicks), spectral peaks at the intended notes.

| File | Notes (Hz, start s, tau s) | Partials (ratio: level) | Length |
| --- | --- | --- | --- |
| job-queued | 520 rising 38 percent over 18 ms (glide), 0, 0.034 | 1: 1.0, 2: 0.10 | 0.16 s |
| job-succeeded | 659.26, 0, 0.105; 987.77, 0.105, 0.115 (level 0.9) | 1: 1.0, 2: 0.22, 3: 0.06 | 0.46 s |
| job-failed | 392.00, 0, 0.12; 293.66, 0.15, 0.13 (level 0.95) | 1: 1.0, 2: 0.34, 3: 0.12 | 0.52 s |
| export-finished | 523.25, 0, 0.10; 659.26, 0.09, 0.10; 783.99, 0.18, 0.10; 1046.5, 0.27, 0.12 (level 0.9) | 1: 1.0, 2: 0.22, 3: 0.06 | 0.56 s |

Sizes 14156, 40616, 45908 and 49436 bytes (limit 60 KB); all under 0.6 s.

---

## Gap closing (E2) {#e2}

Agent E2 closed six Phase 2 and 3 gaps in the window: job toasts, downloads, Home file selection and delete, the dead preferences, the About dialog and the cheatsheet hold time and pin. The engine side (the `askLocation` setting, the `path` and `overwrite` fields of `POST /api/media/{id}/download`, `POST /api/media/download-batch`, the `pick_save_path` command) is E1's and was coded against its contract; the engine used for the checks below had those routes live.

### src/ui/job-toasts.ts · wireJobToasts
- refers-to: src/ui/job-toasts.ts :: wireJobToasts, queued, succeeded, failed; src/engine/jobs.ts :: syncing; src/io/api.ts :: onJobCreateFailed, reportJobCreateFailure
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`wireJobToasts()` listens to the job store's `change` event and raises one toast per job per status transition. Every toast of a job uses the key `job:<id>`, so "Queued: Save 5 files" turns into "Download finished: Save 5 files" in the same node (checked: same element, one toast, the Jobs action gone). A repeat of the same status does nothing, `running` raises nothing (the status bar shows progress), and `cancelled` raises nothing (the user asked for it; sounds are separate and untouched).

Silence at start-up and on reconnect: `engine/jobs.ts` gained a private `reading` flag and a public getter `syncing`, true while `resync()` applies the engine's list. The handler returns early while it is set, so the first snapshot and every snapshot after the event stream returns stay silent, including jobs that finished while the stream was down. A job first met on a live event also needs `createdAt` within 10 s, a guard against a stale entry arriving late. Dismissed jobs never toast.

Texts: "Queued: {title}" with a Jobs action (4 s); "{Work} finished." or "{Work} finished: {title}" when the title does not already start with the work name (the work name comes from the job kind: Import, Wait, Download, Image generation, and so on; an unknown kind is shown capitalised); a failed or timed-out job shows "{Work}: {engine message}" (12 s) using the job's own error message verbatim, and "{Work} failed." or "{Work} timed out." only when the engine gave none.

Creation failure: `createJob` in `io/api.ts` now catches, calls `reportJobCreateFailure(err, job)` and rethrows, so each caller still sees the error. The toast is "Could not queue {title}. {engine reason}" keyed `job-create-failed:<title or kind>`, so a repeat replaces. Only `createJob` (and `jobs.create` on top of it) is covered; `download-batch` reports its own failure in `save-media.ts`.

### src/ui/save-media.ts · saveMedia
- refers-to: src/ui/save-media.ts :: saveMedia, saveOne, saveMany, summarize, exampleName; src/io/api.ts :: downloadMedia, downloadBatch; src/ui/prefs.ts :: inDesktop, invokeHost
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One path for every save (Preview "Save a copy" and Save selected today; the Library and Outputs studios later). `saveMedia(ids)` reads `GET /api/settings` first (if that fails it behaves as if Ask is off) and a module flag ignores a second call while one runs.

One id, Ask off: `POST /api/media/{id}/download` with no path, success toast "Saved to {path}". One id, Ask on, desktop: `getMedia` for the name, then the shell's `pick_save_path({title, defaultName})` with a default name built by `exampleName(namingScheme, ...)` (the engine's naming scheme ported to TypeScript, same tokens and clean-up, so the dialog suggests what the engine would have written); null from the picker means cancel (no request, no toast); a path goes to the engine as `{path, overwrite: true}` because the user has just confirmed the name in the system dialog. One id, Ask on, in a browser: the browser's own download of `/api/media/{id}/file` through a hidden anchor, no engine route, toast "Your browser is downloading the file." The brief named this as the web half of "ask where to save"; the browser decides whether to show a dialog (its own setting), so formcraft cannot promise one and the preview line in Preferences says "your browser asks for a single file".

Several ids: `POST /api/media/download-batch` with `{ids, dir}`. With Ask on in the desktop app `dir` comes from one `pick_folder` (null cancels); otherwise `dir` is null and the engine uses the download folder. More than three ids makes the engine start a `download` job and answer `{jobId}`; the save then shows "Saving N files in the background." with a Jobs action under the job's key, and the job toast takes over, so there is one toast, not two. That toast is written only while the job is still unknown, queued or running: the event stream can deliver the job's end before the HTTP answer, and without that check the stale "in the background" text would overwrite the finished toast (found by the check below). Up to three ids come back inline as `{saved, failed}`; one summary toast under the key `media-save` says "Saved N files to {folder}", or "Saved X of N files." with up to four lines `name: reason` and a count of the rest (warning, or error when nothing was saved, 14 s). A progress toast ("Saving...") is shown only after 300 ms and, once shown, stays at least 250 ms, so a quick save shows none and a slow one does not flicker.

### src/ui/panels/library-files.ts · Ask where to save each file
- refers-to: src/ui/panels/library-files.ts :: ask, previewBox, paintPreview; src/styles/prefs.css :: .fc-save-preview
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A check row bound to `askLocation` (saved with `PUT /api/settings` like the other two download fields), and a preview block under it of two fixed lines: the folder and an example file name. Off: "Folder: {download folder}" and "Example file name: ..."; on in the desktop app: "Folder: you choose each time." and "Suggested file name: ..."; on in a browser: "Folder: your browser asks for a single file. Several files at once go to {folder}." The example uses the saved naming scheme with sample values (`sample` as model and name, `png`). Both lines have a reserved `min-height` (`calc(2.9em + 2px)` and `calc(1.45em + 2px)`, the 2 px being the note padding that a border-box minimum includes), and they are patched with `setText` only, so toggling the switch changes text and nothing else (checked: preview block height and offset identical off and on, zero elements added or removed in the section, zero layout shift). The switch is disabled with the other controls while a settings write is in flight or the settings could not be read.

### src/ui/home-files.ts · selection, Save selected, Delete selected
- refers-to: src/ui/home-files.ts :: HomeFiles.pick, clearSelection, removeSelected, paintSelection, Feed.drop; src/ui/delete-media.ts :: confirmAndDelete; src/styles/home.css :: .cv-hf-sel, .cv-hf-check
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Click with Ctrl (Cmd on a Mac) toggles a row, Shift-click selects the range from the last picked row (in the order shown), and a plain click still opens the Preview. The selection is a `Set` of media ids; rows only gain or lose `is-selected` and a check badge (`.cv-hf-check`, built into every row so nothing is created on select). The cluster `.cv-hf-sel` sits in the bar and stacks two layers in one grid cell: the idle hint ("Ctrl-click or Shift-click to select files") and the active controls (count, Save selected, Delete selected, clear); only visibility switches, so the bar is 41 px idle and selecting. The bar wraps (`flex-wrap`) instead of overflowing in a narrow window. Selecting added and removed no row (MutationObserver: 0 and 0) and caused no layout shift.

Escape: a capture-phase handler on `window` clears the selection first and calls `preventDefault`, which Home's own Escape handler already respects (`defaultPrevented`), so that Escape does not also close Home; it stands aside when a dialog or a menu is open or the filter box has text (Home clears the box first). A second Escape then closes Home. `render()` prunes the selection to the rows still shown (a filter that hides a selected row deselects it) and `setActive(false)` clears it, so switching Home pages never carries a selection.

Delete: `confirmAndDelete(ids)` (new file `ui/delete-media.ts`) asks with `confirmAction` ("Delete 2 files?" or "Delete this file?", danger button), deletes through `DELETE /api/media/{id}` in chunks of six, treats a 404 as already gone, and shows "File deleted." or "2 files deleted."; a partial failure shows the count that went and the first engine reason (warning, 12 s). The ids deleted this way are the only rows `Feed.drop` removes. It returns the ids that went. `Feed.drop(id)` then sends the same `removed` op the library event does, so the rows leave through `patchList` at once even if the event stream is down, and the real event that follows finds nothing to do. Checked: deleting 2 of 9 removed exactly 2 nodes, added none and left the other 7 node identities untouched. The Preview dialog has its own Delete (`cv-btn-apart`, so it sits apart from Save a copy and Close), which confirms, drops the row and closes.

### src/ui/home.ts, src/ui/home-files.ts · POPUPS selector (pre-existing bug, fixed)
- refers-to: src/ui/home.ts :: POPUPS; src/ui/home-files.ts :: POPUPS
- kind: removed-code
- logged: v0.1.0 · 2026-11-01

Home's Escape handler returns early when a menu or popover is open: `document.querySelector(POPUPS)`. The selectors named the menu and popover elements, but those are pre-built hidden in `#overlay-root`, so the query matched nine hidden nodes at all times and Escape never closed Home (nor, after E2, cleared a selection). Each selector now ends in `:not([hidden])`. The only change to `home.ts` is that constant. This is a fix in a file E2 did not own, made because the selection Escape depended on it; it also repairs "Escape closes Home" for everyone.

### src/ui/prefs-dialog.ts, src/app.ts · reopenLastStudio and rememberStudio
- refers-to: src/app.ts :: startApp (saved studio restore); src/ui/prefs-dialog.ts :: reopenRow, rememberRow; src/ui/prefs.ts :: Prefs
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`startApp` reads `loadPrefs()` once before the first `studios.activate`. With `rememberStudio` on, each saved page per parent is re-activated (so each create page keeps its place); with it off the pages start at the first page. The start studio is `create` when `reopenLastStudio` is off (or the saved id is unknown), the saved page when remember is on, and the saved root otherwise. Measured outcomes for a saved state of Audio in Create: on and on gives Audio, reopen on and remember off gives Image (Create's first page), reopen off and remember on gives Create on its remembered page (Audio), both off gives Image; a saved Canvas starts on Canvas only when reopen is on; a saved id that no longer exists falls back to Create. A change applies at the next start, which the note under the switches now says ("for the next time formcraft starts"). Nothing is restored live.

### src/ui/prefs-dialog.ts · controls without a consumer are unmounted
- refers-to: src/ui/prefs-dialog.ts :: enterRow, tabsRow, countRow, costRow, gpuRow, gpuNote, qualityRow; src/ui/prefs.ts :: Prefs
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`enterToGenerate`, `openAsTabs`, `defaultImageCount`, `confirmCostly`, `preferWebGpu` and `previewQuality` have no reader yet, so showing a switch for them promised something that did nothing. The rows are still constructed and still synced from the store (so a later phase mounts one with a single `append`), but they are not appended to a section; each section (Behavior, Documents, Generation, Performance) shows one note saying that it arrives with its studio ("Choosing whether Enter starts a run arrives with the Create studio.", "Choosing whether projects open as tabs arrives with projects.", "Images per run, the check before a costly run, and the models and sizes for each kind of generation arrive with the Create studio.", "WebGPU and preview quality arrive with the Canvas and Scene studios."). The prefs store is untouched: the six fields keep their defaults, validation and storage (checked: values set in storage survive another preference being saved). The unused private fields are deliberate and left for the studios that will mount them; remove them if those studios mount their own rows.

### src/ui/about.ts, src/styles/about.css · showAbout
- refers-to: src/ui/about.ts :: showAbout, build, refresh; src/app.ts :: command about
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The About dialog moved out of `app.ts` into its own file and grew six rows in a definition list: engine address, engine version, window version, operating system, data folder, download folder. The dialog is built once on the first open (the same grid on later opens). The two rows the window knows alone are written at build time: the address is `location.origin` (the page is served by the engine, so in the packaged app this is the engine's address; under the Vite dev server it is the dev server's), the window version is `v` plus `VERSION`. The other four are empty until `GET /api/capabilities` (`version`, `platform`, `dataDir`) and `GET /api/settings` (`downloadDir`) answer, then patched with `setText`; if the engine does not answer a row reads "Not available" in the muted style. The folder rows reserve two lines (`.is-tall`, clamped to two lines with the full value as the tooltip), so a long path never moves the buttons. Checked with both documents held back by the test: row positions, heights and widths identical before and after the values arrive, no element added or removed (4 text and 4 attribute records), no layout shift; also with the engine unreachable.

### src/ui/cheatsheet.ts · hold time and Keep open
- refers-to: src/ui/cheatsheet.ts :: holdMs, setPinned, pin; src/ui/prefs.ts :: HOLD_RANGE, cheatsheetHoldSec; src/ui/prefs-dialog.ts :: holdRow
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Hold time: the pref `cheatsheetHoldSec` (default 3, whole seconds 1 to 5, `HOLD_RANGE` exported from `prefs.ts`) is read at each arm, so a change applies to the next hold with no remount. The slider is in Preferences, Keyboard, under a "Cheatsheet" group.

Keep open: a button in the card head with a pin icon (registered into `ICONS` from this file, like the rail icons) and two stacked labels, "Keep open" and "Esc to close", one visible at a time; they share a grid cell so the button keeps its width (98.75 px both ways, card size unchanged). While the sheet is up the card takes pointer events, so the button is pressable with Ctrl still held. Pinned: timers are cleared, the Mod keyup, other keys, wheel, a press outside and blur no longer hide it, and the root loses its dim background tint (`.is-pinned`). Escape unpins and hides, and swallows that Escape (capture, `preventDefault` and `stopPropagation`), so a Home underneath stays open; the next Escape closes Home. Pressing the button again unpins and hides. Pinning only toggled attributes (no element added or removed, no layout shift).

### toast stack layout shift (known foundation behaviour)
- refers-to: src/ui/toasts.ts; src/styles/dialogs.css :: #toast-root
- kind: explainer
- logged: v0.1.0 · 2026-11-01

The layout-shift observer reports a small shift whose only sources are `#toast-root` and `.cv-toast` when a toast is added: the stack is anchored to the bottom, so older toasts move up as a new one is appended. Nothing outside the stack moves. This is how the foundation toasts work and was not changed; the checks assert that no shift comes from outside the stack. E2 changed one thing in that area: `.cv-toast-text` has `white-space: pre-line` so the multi-line save summary breaks at its newlines.

### src/styles/prefs.css, src/styles/home.css, src/styles/keybinds.css · what changed
- refers-to: src/styles/prefs.css; src/styles/home.css; src/styles/keybinds.css; src/styles/about.css
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Tokens only, no raw `z-index`. `prefs.css`: `.fc-save-preview`, `.fc-sp-folder`, `.fc-sp-name` with reserved heights, and the note reserve fix quoted in the library-files entry. `home.css`: `.cv-hf-bar` wraps with a token gap, the selection cluster and badge, `.is-selected` for grid and list modes. `keybinds.css`: the pin button, the head tools, `pointer-events: auto` on the card, a background-colour transition so the pinned tint change is not a jump. `about.css` is new (grid, rows, clamp, missing style).

---

## Window fixes (F1) {#f1}

Agent F1 closed the window defects D-04 to D-08 from the independent verification (`/home/claude/work/build/D1_VERIFICATION.md`). D-09 (the Mac key glyphs in `engine/shortcuts.ts` and `ui/keyview.ts`) is left as it was, for the owner. No file was added; every change is a single-region hand edit. The numbers below come from one harness (Playwright Chromium 153, viewport 1360 by 860, CDP `Emulation.setCPUThrottlingRate` 4, the engine on 8310 serving the built window, `FORMCRAFT_DEV` unset, scratch data folder, 30 generated PNGs in the library), run first against a build of the source as it stood before the fixes and then against `frontend/dist` after.

### src/ui/home-files.ts · arrivals held, own import inserted at the top (D-04)
- refers-to: src/ui/home-files.ts :: Feed.isOwn, Feed.importing, Feed.upsert, HomeFiles.screen, canInsert, release, measure, glide, visible, render; src/ui/importer.ts :: onImportBusy, importsRunning; src/styles/home.css :: .cv-hf-newbtn, .cv-hf-sel.has-new, .cv-hf.is-compact .cv-hf-bar
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Before: every library change patched the grid at once, so new items took the first cells and the visible ones jumped (3 files imported at the top: layout shift 0.236, the first card moved 638 px in one frame; scrolled 400 px: 0.294; 3 files arriving from an engine job at the top: 0.236).

Now each `HomeFiles` keeps two sets: `known` (ids it may show) and `held` (ids that arrived and wait). Nothing is held during the first load (`settled` turns true after the first `ready` render), and a page that becomes active admits everything, so cold start, reload and page switches behave as before. After that a new id is classified in `screen()`, which runs at the start of every render:

- not part of this page (for example a non-generated file on Outputs): marked known, nothing shown;
- the page shows nothing yet (empty list): admitted, because there is nothing to move;
- came from this window's own import (`Feed.own`, filled by `onMediaImported`) and the view is at its origin (`.cv-home-main` `scrollTop` at most 1, and for the Start strip also `scrollLeft` at most 1), the sort is Newest (the strip always is) and motion is allowed (no `prefers-reduced-motion`, no `animations-disabled`): admitted in one batch;
- anything else (engine arrivals such as job results, library events from elsewhere, a scrolled view, another sort, reduced motion): held. The count is shown in a `cv-hf-newbtn` ("N new items") that lives in the toolbar slot left of the filter, on top of the selection hint and the selection actions in the same grid cell, so it needs no new row; the cell has `min-height: var(--ctl-md)`, so showing or hiding the button moves nothing. A click admits all held ids at once (`release`) and moves focus to the first card if the button had it. On the Start strip the toolbar is shown with only that slot (28 px reserved above the cards, whose own top padding went from 16 px to 0; the strip's `min-height` of `--cv-hf-strip-h` is unchanged, so filled and empty strips are still the same height).

Admitted arrivals are inserted by `patchList` as before; around it `measure()` reads the rects of the existing cards before and `glide()` after. Each card that moved gets a Web Animations transform from the old position to none (220 ms, `--ease-glass` read once from the token), and each new card an opacity animation (180 ms). The first painted frame therefore shows the old positions, and `transform` animations are not layout shift (a standalone test page, run first, showed 0.191 for a plain insert and no entry at all for the same insert with a compensating `transform` or `translate`). Only cards in or near the viewport are animated. Under reduced motion nothing is animated and, by the rule above, own imports are held too.

An import in flight is told apart from engine arrivals by `importsRunning()`: the engine announces the new files on the event stream before the HTTP answer of the upload arrives, so while `importsRunning() > 0` unknown ids stay unclassified (shown nowhere, counted nowhere); when the import ends, `importer.ts` emits `busy` with 0, the feed re-renders, the ids that came back through `onMediaImported` are own and are inserted, the rest are held. Without this the "N new items" button would flash on for every own import.

After: own import at the top, 3 files: 0 layout-shift entries, the 30 visible cards glide 638 px by transform, the button stays hidden; scrolled 400 px: held ("3 new items"), `scrollTop` unchanged, 0 entries, click inserts them with 0 entries; engine job at the top: held, the grid measured 0 (the single 0.0007 entry is the job toast changing width); empty library plus an engine job: items shown, no button; reduced motion: held; Start strip: own import inserted at the front (first names `new_E1.png`, `new_E0.png`), engine arrival held; list view shows the button. Chrome marked the own-import shifts of the first run as input-attributed (the synthetic file chooser `change` event), so the harness reports the unfiltered sum as well; the "before" numbers above are those sums.

Not done: the nav counts (Recent, Library) still follow the feed at once, so they can be ahead of the grid until the button is used.

### src/ui/importer.ts · busy signal
- refers-to: src/ui/importer.ts :: onImportBusy, importsRunning, beginBusy, endBusy
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`beginBusy` and `endBusy` now emit `busy` with the running count; `importsRunning()` and `onImportBusy()` are exported. `imported` is still emitted before `endBusy` runs in the `finally`, which is the order the feed relies on.

### src/ui/keybinds-panel.ts · list height pinned while filtering (D-05)
- refers-to: src/ui/keybinds-panel.ts :: KeybindsPanel (search input handler, `list`); src/styles/keybinds.css :: .fc-kb-list
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The list is a scroll box with `max-height: min(56vh, 520px)`. Filtering shrank its content, so the box shrank and everything below it in the Keyboard section and the sections after it moved (list 482 px to 110 px with "Toggle Light", to 20 px with no match; the next section moved 716 to 345 and 255; layout shift 0.264 for a programmatic fill, 0.396 typed). When the query goes from empty to non-empty the handler writes the list's resolved `height` (`getComputedStyle(...).height`, which is fractional and in the element's own pixels, so interface zoom does not matter) into its inline `min-height`; when the query is cleared the property is removed. Measured the same way after: list 482 px in every state, next section top 716 in every state, shifts 0.035 for the programmatic fill and 0 counted for typing (0.145 flagged as input). What remains is the rows inside the fixed box swapping places as the filter changes, which is the filter itself and not a neighbour moving.

### src/ui/jobs-list.ts, src/styles/status.css · reserved error line, status glyphs built once (D-06, D-07)
- refers-to: src/ui/jobs-list.ts :: ROW, GLYPHS, STATUSES, JobsList.build, paint; src/styles/status.css :: .cv-jobs-err, .cv-jobs-glyph
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The error line was `hidden` until a job had a message and then grew the row (61.2 px to 80.6 px, layout shift 0.019 and 0.008 in the verification run, the same two rows in this harness). It is now always present: `height: calc(var(--fs-11) * 1.4)`, one line, `text-overflow: ellipsis`, empty when there is no error; the full text is in its `title`. Rows are 80.6 px in every state (79.6 px for the last row, which has no bottom border; they were 61.2 px without an error), so the popover shows about five rows before it scrolls instead of seven. Errors longer than one line (about 58 characters at this width) are cut with an ellipsis; the toast of a failed job and the `title` carry the full text. The error clamp that allowed three lines is gone.

The status mark was `setHtml(mark, icon(...), status)`, so each state change removed one `span.icon` and added another (4 element swaps per run in the harness). The row is now built with all six glyphs (`history`, `loading`, `check`, `error`, `stop`, `warning`) inside `.cv-jobs-glyph` spans and `paint` only toggles `hidden` on them with `setHidden`. Element-level childList records on the list in the same 13 s run: 4 row additions and 4 icon swaps before; 4 row additions and 0 swaps after; `#overlay-root` 0 before and after.

Not changed, still shifting: rows added to an open popover (the popover is anchored at the bottom and grows upward, so its header and the rows move: 0.060 for four jobs created at once against about 0.04 before; taller rows make the same event larger), and the toast stack width and removal shifts (0.002 to 0.009 each). Both were named in D-06 and are outside this fix; see Open items.

### src/styles/shell.css, src/styles/tokens.css, src/ui/jobs-list.ts · toasts beside the Jobs popover (D-08)
- refers-to: src/styles/shell.css :: #toast-root, :root.has-jobs-open; src/styles/tokens.css :: --cv-jobs-w; src/styles/status.css :: .cv-jobs; src/ui/jobs-list.ts :: JobsList.show, hide
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A failure toast sat over the bottom row of the open popover (overlap up to 20366 px squared in the harness). `JobsList.show` and `hide` toggle `has-jobs-open` on `<html>` (with `setClass`, compare before write); `#toast-root` then gets `translate: calc(-1 * (var(--cv-jobs-w) + var(--space-2))) 0` with a `translate` transition on `--transition-normal`, which moves the whole stack left of the popover by its own width plus 8 px (a transform, not layout). The popover width is now a token, `--cv-jobs-w: min(468px, calc(100vw - 2 * var(--space-2)))`, used by `.cv-jobs` and by the toast rule. Below 900 px there is no room beside it (toast up to 380 px plus popover 468 px), so the stack is anchored under the title bar instead (`top: calc(var(--cv-titlebar-h) + var(--space-3))`, `bottom: auto`). After: overlap 0 px squared with the same failure and time-out toasts.

### src/ui/dialogs.ts, src/styles/dialogs.css · scrim appended once (D-07)
- refers-to: src/ui/dialogs.ts :: Dialog.open, close, layer; src/styles/dialogs.css :: .cv-scrim
- kind: rationale
- logged: v0.1.0 · 2026-11-01

`open()` appended the scrim to `#overlay-root` on every open. That moved a hidden node (a remove record and an add record: 3, 2 and 2 childList records on the overlay root across three opens of About) but it also did a job: among scrims with the same `z-index` the one appended last is on top, so a dialog opened over another (Delete inside Preview) was on top only because it had been re-appended. `open()` now appends only if the scrim is not connected (the constructor already appends) and writes `--cv-dlg-layer` on the scrim, a counter that starts at 1 for the first open dialog and grows by one for each dialog opened while another is open (reset when the last one closes). `.cv-scrim` uses `z-index: calc(var(--z-modal) + var(--cv-dlg-layer, 0))`, still built from the token. Records on the overlay root across three opens: 1 (the constructor, first open of that dialog), 0, 0. Checked the case that would break without the layer: the Confirm dialog is constructed first (Delete selected, cancelled), the Preview dialog after it (so Preview is later in the DOM), then Delete in Preview opens Confirm over it: z-index 1001 for Preview, 1002 for Confirm, `elementFromPoint` on the Confirm button returns inside Confirm, 0 records on the overlay root while it opened.

---

## styles/* {#styles}

### src/styles/tokens.css · :root
- refers-to: src/styles/tokens.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Surfaces, text, borders, accent (`--accent-color`, wash, line, tint, hover), spacing, radii, font sizes, control heights, semantic fills (danger, call-to-action), glass, shadows and the z-index scale. Layout tokens: `--cv-titlebar-h` 40 px (38 px with an overlay title bar), `--cv-tabs-h` 34 px, `--cv-status-h` 28 px, `--cv-traffic-w` 78 px, `--fc-rail-w` 56 px, `--fc-panel-w` 320 px, `--fc-panel-wide-w` 400 px, `--fc-dock-h` 220 px, `--fc-stage-pad`. Measured heights in the shell: title bar 40, tabs 34, status 28. `body.theme-light` overrides the few tokens that cannot derive from the theme variables.

### src/styles/shell.css · app grid
- refers-to: src/styles/shell.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`.cv-app` is a grid of title bar, main (tabs row over the stage) and status bar, filling the window with no page scroll (checked at 1440 by 900 and 720 by 800). Hosts and pages are absolutely positioned inside `.cv-stage`, and `[hidden]` hides them with `display: none` explicitly because their own `display: flex` would otherwise beat the attribute. `#overlay-root` is `pointer-events: none` so it never blocks the stage; things placed in it opt back in. `#toast-root` sits above the status bar.

### src/styles/fonts.css · fontsource
- refers-to: src/styles/fonts.css; index.html :: font preloads
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Inter 400, 500, 600 and JetBrains Mono 400, 700 through `@fontsource` imports, so the files ship in the app and nothing loads from a font service. The imports bring every subset fontsource ships (Inter: latin, latin-ext, cyrillic, cyrillic-ext, greek, greek-ext, vietnamese; JetBrains Mono: latin, latin-ext, cyrillic, greek, vietnamese) in woff2 and woff, with a few small woff2 files inlined into the stylesheet as data URIs; only subsets a page needs are fetched. The build is 1.4 MB with all of them. TODO: if size matters, import the latin files only until a language that needs the others ships, and drop woff.

### src/styles/scrollbars.css, dialogs.css, light-mode.css
- refers-to: src/styles/scrollbars.css, src/styles/dialogs.css, src/styles/light-mode.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

`scrollbars.css` draws no scrollbars anywhere (content scrolls by wheel, trackpad and keyboard), the family look. `dialogs.css` holds the scrim, dialog, form controls and toast styles together because they share the surface tokens. `light-mode.css` only overrides shadows, borders and the scrim for `body.theme-light`.

---

## styles/* wave 2 {#styles-wave2}

### src/styles/menu.css, src/styles/titlebar.css
- refers-to: src/styles/menu.css, src/styles/titlebar.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Tokens only; no raw colour and no `z-index` anywhere in either file (menus and the popover take their layer from `#overlay-root`, which is `--z-menu`; inside it DOM order stacks a submenu over its parent and a dialog scrim at `--z-modal` over both). `.cv-menu`, `.cv-search-pop` get their glass from `tokens.css` (with `!important`), so these files only add geometry. Each TS file imports the sheet it needs, so a module used alone still has its CSS. `.cv-menu` and `.cv-search-pop` set `user-select: none` because they sit outside `.cv-app`, which is what carries it for the shell. Adapted from the formvis menu, title-bar and tab rules.

### src/styles/status.css · slots and bar
- refers-to: src/styles/status.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Status slot widths, the progress bar (`transform: scaleX(var(--p))`, determinate and indeterminate, resting marker under reduced motion), the Jobs button badge and the Jobs popover. The widths, the progress rule and the stacking are explained in the `status.ts` and `jobs-list.ts` sections; the popover takes `--z-menu` inside `#overlay-root`.

### src/styles/home.css · tokens and local sizes
- refers-to: src/styles/home.css
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Colours, radii, spacing, shadow and the one stacking line come from `tokens.css`; formvis's raw values were mapped to the nearest token (26 px title to `--fs-24`, 38 px buttons to `--ctl-xl`, 14 px and 9 px radii to `--radius-xl` and `--radius-md`, the white glow to a `color-mix` of `--cta-bg`). Layout-only sizes live as custom properties on `.cv-home`: nav width 232 px, content max width 1180 px, tile minimum 300 px, studio tile minimum 190 px, card minimum 168 px, strip height 216 px. The only `z-index` lines are `calc(var(--z-menu) - 1)` and `var(--z-raised)` (the drop hint inside Home). `.cv-key` is a hint chip (minimum 24 px square, grows for "Ctrl+N").

### src/styles/home.css · .cv-home bottom edge
- refers-to: src/styles/home.css :: .cv-home (bottom)
- kind: removed
- logged: v0.1.0 · 2026-11-01

Orchestrator edit. Removed from the `.cv-home` rule, quoted in full:

```css
  bottom: 0;
```

It is now `bottom: var(--cv-status-h);`. With `bottom: 0` the fixed Home covered the status bar, so the Jobs summary, the badge and the Working indicator were out of sight while Home was open, and a queue running behind Home could not be watched. Home now stops above the status bar and the job queue stays visible. Nothing else in the rule changed (top is still `var(--cv-titlebar-h)`, the layer still `calc(var(--z-menu) - 1)`). Note the `inert` open point in the home.ts section: the footer is visible but not interactive while Home is open.

### src/styles/prefs.css · tokens only, shared and own classes
- refers-to: src/styles/prefs.css
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Colours, spacing, radii, shadows and every z-index come from `tokens.css` (`var(--z-raised)`, `var(--z-base)`, `var(--z-selected)`); no hex colour and no raw numeric z-index is in the file. `cv-` classes are the family-shared parts (frame, rail, wire, port, section cards, groups, rows, bar, themes) and `fc-` classes are formcraft-only (`fc-key*`, `fc-sound-*`, `fc-keys-note`, `fc-gpu-note`, `fc-prefs-value`). The sound rows dim their label and toggle when sounds are off but leave Preview usable, because a user turning sounds on is helped by hearing one first. The wire shade uses `var(--bg-scrim)`. The frame divides its viewport-based sizes by `--cv-zoom` (see the prefs.ts entry on the interface scale).

### src/styles/keybinds.css · layers
- refers-to: src/styles/keybinds.css
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Tokens only. Two layers used: `--z-raised` for the sticky section headers inside the panel's own scroll box, `--z-overlay` for the cheatsheet. The panel list height is `var(--fc-kb-list-h, min(56vh, 520px))`: the Preferences dialog can set the variable on a parent. The row grid reserves the binding cell height (`--ctl-md`), so the hint text that replaces the key caps while recording, and the "Unbound" text, never change a row's height; only the conflict prompt adds a line under its own row, on a user click. The recording hint pulses only under `prefers-reduced-motion: no-preference` (the global reduced-motion rule sets durations to 0.01 ms, which would make an infinite animation flicker). `#overlay-root > .fc-sheet` restates `pointer-events: none` because the shell rule `#overlay-root > *` sets auto and outranks a class.

---

## Verification record {#verification}

2026-11-01, Linux, Node 22.23.4, in `frontend/`:

- `npm install`: succeeded; `npm audit`: 0 vulnerabilities.
- `npm run typecheck`: clean. `npm run build`: succeeded, `dist/` holds `index.html`, `assets/` (1.4 MB with fonts), `favicon.svg` and the shell side's `splash.html`.
- Browser checks (Playwright, Chromium), production build under `vite preview` and dev server, against a stub engine: 67 of 67 passed. They covered: no console errors or warnings, page errors, failed requests or HTTP errors after a 4.5 s settle; html and body dark at first paint (also with CSS and JS delayed 700 ms, and light for a saved light theme); `#app` never visible before `app-ready`; fonts loaded; no page scroll; zero idle mutations; studio switching by click and by Mod+digit with host identity kept and no childList mutations; persistence across reload; toasts keyed; warning toast from a server event through the proxy; dialog focus, layer and Escape; theme toggle persisted; 720 px layout.
- Same page against the real engine (throwaway instance, scratch data folder): 12 of 12 passed (API parse, ApiError, job run, cancel, kill and restart with reconnect and consistent store, multipart import, thumbnail, file, delete, library events).
- Screenshots: `/home/claude/work/build/shots/b3_shell.png` (required), plus `b3_toast.png`, `b3_about.png`, `b3_light.png`, `b3_narrow.png`.
- The browser scripts live in the session scratch folder, not in the repo, because the owner has paused tests until the app is stable; they are a one-off verification, not a suite.

Wave 2 (2026-11-01, Linux, Chromium through Playwright):

Each module was exercised through a temporary try page and its own scratch engine on its own ports (title bar 5301 and 8301, status bar 5302 and 8302, Home 5303 and 8303, Preferences 5304 and 8304, shortcuts panel and sounds 5305 and 8305), with at least one pass at 4x CPU throttle (CDP `Emulation.setCPUThrottlingRate`) and a MutationObserver counting childList changes. Pages and processes were removed afterwards. Screenshots are in `/home/claude/work/build/shots/` (`c1_*`, `C3_*` and the others by agent).

- Title bar and menus: five scripts of 15, 56, 57, 6 and 10 checks, all passing; the 56-check script at 1x and at 4x. Cold production build at 4x CPU with a 200 KB/s, 150 ms network: first visible frame at 1429 ms already complete (8 menu buttons, 3 tools, 1 tab, a 40 px title bar, the final `document.title`), zero layout-shift entries, no console output. Every menu opened by pointer and keyboard; Edit commands against a real focused input (Copy only on the macOS `text_edit` path); zero element-level childList mutations in menubar, tools, tabs and overlay root across the run; a menu opens in about 10 ms at 4x; longest frame in a hover storm 54 ms. Desktop paths for Windows, Linux and macOS ran against a mocked `__TAURI_INTERNALS__`. 720 px and 400 px windows: no horizontal overflow. NOT verified: a real Tauri window on any platform, a real macOS menu bar (accelerator strings are standard Tauri names, unconfirmed on a Mac), WebView2 and WebKitGTK `startDragging`, a real predefined About item.
- Status bar and Jobs list: measured at 4x over a 15 s run that created, cancelled, timed out and dismissed jobs; every slot rectangle sampled 127 times had one distinct value; the Jobs list roots took 13 and 14 records over two runs, each one row added or removed, none a move; a 200 ms job showed no Working indicator; offline showed 0.9 to 1.0 s after the engine was killed and the version returned 3 to 4 s after it started. Details in the status.ts and jobs-list.ts entries.
- Home and importer: 50 of 50 checks in the main pass and 10 of 10 in the second (Outputs, previews, Save a copy, language switch keeping all 51 row nodes, engine-down message, light theme, 720 px). At 4x: cold load with 51 items, 8 strip rows added, layout shift 0; Library opened in 77 ms to two frames; importing 12 files added 12 rows, removed 0, kept 39 nodes, swapped in all 12 thumbnails; idle 0 mutations and 0 layout shift in 3 s. A production build of the try page kept every `z-index` a token. Not exercised: the Tauri build (file input and drop in the desktop web view), the Escape rule with a real title-bar menu open, Home with real documents.
- Preferences and panels: reopen tests at 4x (60 records over five reopens, zero childList records inside the dialog, zero same-value attribute writes), interface scale at 1.25 and 1.5 in 1440x900 and 1.25 in 1100x700 (frame and rail stay inside the window), key abandoned and reopened (input empty), full key absent from DOM text, attributes and storage after Save, Reset All and Cancel against six test keys, folder and naming refusals returning to the saved value. The desktop buttons (`open_url`, `pick_folder`, `reveal_path`) were not run.
- Shortcuts panel, cheatsheet and sounds, normal and 4x with the same counts: panel in a dialog 49 of 49, standalone panel 24 of 24, cheatsheet 24 of 24, sounds 26 of 26 (`AudioContext` state read as `running`, each `AudioBufferSourceNode.start` recorded with buffer length and gain). A MutationObserver on the panel root saw 12 childList changes over a full session, all on key-cap lists, the hint, the prompt text, the section counter and the status line; all 18 row nodes kept their identity.
- Harness note: the engine's origin guard (`core/local_guard.py`) admits browser origins `127.0.0.1` and `localhost` on 5290 and 5291 only, so a POST, PUT or DELETE from a Vite server on another port answers 403 `forbidden_origin` (reads pass because they carry no `Origin`). Home verification used a temporary Vite config whose proxy rewrites `Origin`; the Preferences check found that a proxy with `changeOrigin: true` fails the guard and `changeOrigin: false` passes; the sound checks created jobs by Python HTTP straight to the engine. Nothing to fix for the packaged app, where the page is served by the engine.
- Orchestrator integration (app.ts, ui/dom.ts, ui/menus.ts, styles/home.css): recorded here from reading the current files after the merge. No browser or typecheck run is claimed for those edits in this log.

E2 (2026-11-01, Linux, Node 22.23.4, Chromium through Playwright, Python sync API):

- `npm run typecheck`: clean. `npm run build`: succeeded (index JS 191.64 kB, CSS 95.90 kB).
- Setup: a scratch engine from `backend/venv` (`FORMCRAFT_DEV=1`, port 8307, scratch data folder and download folder, E1's routes live), the Vite dev server on 5290 proxying `/api` to it (the origin guard admits 5290), nine to ten generated PNGs imported through `POST /api/media/import`. The built window was also served by the engine on 8307 (smoke test below). The scripts live in the session scratch folder, not in the repo.
- Every script ran at 1x and at 4x CPU throttle (CDP `Emulation.setCPUThrottlingRate`) with a MutationObserver on the area under test and a layout-shift observer that records sources. Counts, both throttles identical: job toasts 16 of 16; Home files 32 of 32; Ask where to save 29 of 29 (web pass and a desktop pass against a mocked `__TAURI_INTERNALS__`); studio restore and hidden preferences 22 of 22; About 16 of 16; cheatsheet 22 of 22; built window from the engine 5 of 5.
- Job toasts: no toast for jobs finished before start-up, after a reload, or for jobs that finished while the event stream was cut with `disconnectEvents()` and then `connectEvents()`; queued to succeeded in the same node; failed (an import of a missing path) and timed out (a 20 s wait with `timeoutSec: 1`) carry the job's own message; a cancel adds no toast; a rejected `createJob` shows the engine's reason and a second one replaces the first.
- Files: Ctrl-click, Shift-click range, count, Escape twice (selection, then Home), Save selected of 2 (one `download-batch` request with 2 ids, summary toast, 2 files named by the scheme) and of 5 (job, toast chain "Saving 5 files in the background." to "Queued" to "Download finished" in one node, 5 files written), Delete selected (confirm title "Delete 2 files?", Cancel keeps all, confirm removes 2 rows in place and adds none, Library count follows), Preview Delete ("File deleted."), Preview Save a copy. Bar height 41 px idle and selecting.
- Ask where to save: preview lines off, on in a browser, on in the desktop mock, with a custom pattern (`{name}_{YYYY}{MM}{DD}_{batch_index}`), after a reload; block height and offset identical off and on; browser one file starts a browser download and makes no engine request; browser several files use the batch route with `dir: null`; desktop one file calls `pick_save_path` once with a title and a default name and sends `{path, overwrite: true}`, cancel sends nothing, a second save over the same path works; desktop several files call `pick_folder` once and send that `dir`; Ask off in the desktop never opens a picker.
- Studio restore: the four combinations, a saved Canvas, a stale saved id, the two switches written to `formcraft.prefs`, and the six hidden controls absent from the rendered rows (28 rows scanned) while their stored values survive another change.
- About: both documents held back by the test, then released: rows keep position and size; engine unreachable: four rows "Not available", still nothing moved. Cheatsheet: default hold 3001.8 ms (1x) from the first Control keydown to the first unhidden frame, 1 s setting 1000.9 ms, 5 s setting 5001.9 ms (not shown at 3.6 s); let go at 1.5 s shows nothing; pin button 98.75 x 24 px before and after pinning; Escape leaves Home open.
- Found and fixed on the way: the `POPUPS` selector bug in `home.ts` and `home-files.ts` (Escape never closed Home), the stale "in the background" toast overwriting a fast job's finished toast (race between the event stream and the HTTP answer), and the 2 px drift in the note reserve of the Library and Files section.
- Engine note: a first engine process started before E1 finished served the page with `style-src` and no `style-src-attr`, so the built window drew 300 px icons (inline `style` attributes blocked); after a restart onto E1's final code (`style-src-attr 'unsafe-inline'`) the built window matched the dev window. Nothing to change on this side.
- Not run: a real Tauri window (the `pick_save_path` and `pick_folder` commands were mocked, so the native dialogs and E1's Rust command were not exercised from here), macOS (Cmd instead of Ctrl for the selection hint and clicks is code-only), Windows, the touch case for selection (there is no long-press path), a multi-language pass of the new strings (English only, every label goes through `t()`).

F1 (2026-11-01, Linux, Node 22.23.4, Chromium 153 through Playwright, 4x CPU throttle, 1360 by 860):

- `npm run typecheck`: clean. `npm run build`: succeeded (index JS 195.09 kB, CSS 96.89 kB), `frontend/dist` rebuilt from the final source.
- Setup: engine from `backend/venv` on 8310 with `FORMCRAFT_DEV` unset, `FORMCRAFT_DIST` pointing at a build of the pre-fix source for the "before" runs and at `frontend/dist` for the "after" runs, scratch data folder, 30 generated PNGs imported through `POST /api/media/import`; the window served by the engine at `http://127.0.0.1:8310/`. A layout-shift `PerformanceObserver` with sources, rAF samplers for card positions and row heights, MutationObservers on the Jobs list and `#overlay-root`. Own imports went through the real "Import..." command and a Playwright file chooser (set 0.9 s after the click, so the shift is not credited to the click), engine arrivals through `POST /api/jobs` with kind `import`. The scripts live in the session scratch folder, not in the repo.
- Before then after: top, 3 own files: 0.236 then 0 (30 cards glide 638 px by transform); scrolled 400 px, 3 own files: 0.294 then 0, held behind "3 new items", inserted by the click with 0; top, 3 files from an engine job: 0.236 then 0 on the grid (held); Keyboard filter "Toggle Light": 0.264 then 0.035 (rows inside the fixed box only), neighbours 0 px moved (next section top 345 then 716, the unfiltered value), typed filter 0.396 then 0.145 flagged as input (inside the box); Jobs with a failing import and a time-out: error row 61.2 px then 80.6 px in two rows, now constant at 80.6 px; toast over popover 20366 px squared then 0; row childList records 4 additions and 4 icon swaps then 4 additions and 0 swaps; overlay root over three About opens 3, 2, 2 then 1, 0, 0. Also checked after the fix: reduced motion holds an own import, Start strip own and engine arrival, empty library plus an engine job, nested Confirm over Preview. Console errors and page errors: none.
- Screenshots in `/home/claude/work/build/shots/`: `f1_jobs_before.png` and `f1_jobs_final.png` (Jobs popover with the failure toast beside it), `f1_strip_before.png` and `f1_strip_after.png` (Start strip), `f1_library_before.png` and `f1_library_after.png`, `f1_start_strip.png`, `f1_start_strip_after.png`, `f1_start_strip_held.png`, `f1_library_list_held.png`.
- Not run: a real Tauri window (macOS, Windows, WebKitGTK and WebView2 were not exercised; `Element.animate` and the individual `translate` property are assumed from their browser support), a real OS file dialog and drag and drop (the file chooser was driven by Playwright), a real GPU.

---

## Open items {#open}

- Not built, by design: studio and tool content (placeholders in their mounts), projects (the `newProject`, `openProject` and `quit` hooks are unset), and document tabs beyond the one "Untitled project" tab. Title bar, menus, status bar, Jobs list, Home, Preferences, shortcuts panel, cheatsheet and alert sounds are built and mounted.
- `onFilesDropped` is wired to `importMediaFiles`; a smarter router (studio-aware) is open.
- The Tauri-only paths were not exercised against a real shell: `app_ready`, `quit` through the window API, the overlay title bar class, the native macOS menu and its accelerators, caption buttons and `startDragging`, `open_url`, `pick_folder`, `reveal_path`, the `open-paths` listener. Check `core:menu:*` permissions too: `core:default` is expected to carry them (the capability file only names `core:default`) and `plugin:menu|*` calls have never run against the real shell.
- Throttle: the foundation was not checked under the family throttle; the wave-2 modules were checked at 4x CPU (the title bar cold start also on a slow network). The orchestrator's integration edits were not re-measured.
- Accent text contrast on light themes (see themes.ts entry) and the font size trim (see fonts.css entry) wait on the owner.
- Home status footer: `mountHome` still marks `m.status` inert while Home is open although Home now stops above the status bar; drop it from `covered` in `home.ts` to make the Jobs button usable under Home (see the home.ts section). Also call `home.hide()` when a project opens into an existing tab.
- Projects phase hooks: File menu wants Save, Save As, Export and Close Project (register the commands, add their ids to `buildMenus`); `setDocument(name, modified)` must be called as the project changes; `openPaths` calls `hooks.openProject()` without the paths it received, so the hook needs a signature that takes them.
- Undo, redo, cut, copy, paste and select-all are text-field only; canvas, scene and board need their own command ids or an override hook in `ui/menus.ts`.
- Native macOS menu has no `setAsWindowMenu` or `setAsHelpMenu` call, so macOS adds no automatic window list or help search field.
- Space and Enter guard in `wireKeyboard` does not cover a focused checkbox or toggle outside a dialog (a bound Space still dispatches there).
- Preferences with no reader yet: `enterToGenerate`, `openAsTabs`, `defaultImageCount`, `confirmCostly`, `preferWebGpu`, `previewQuality`, `comfyuiUrl` (the owning module calls `loadPrefs()`); the first six are hidden from Preferences behind notes until their studio mounts the row (see the E2 entry). `reopenLastStudio` and `rememberStudio` are read by `startApp` since E2. Commands registered after `startApp` without keys need their own `shortcuts.define`.
- E2 leftovers: the desktop paths of `saveMedia` (`pick_save_path`, `pick_folder`) ran only against a mock; selection has no touch gesture; the toast stack shifts older toasts up when one is added (foundation, see the E2 entry); Library and Outputs studios should call `saveMedia` and `confirmAndDelete` rather than their own routes; `download-batch` creation failures are reported by `save-media.ts`, not by the job-create hook.
- F1 leftovers (D-06 in the verification report): rows added to an open Jobs popover still move its header and rows (0.060 for four jobs created at once; a fixed-height popover with transform-animated rows would remove it but changes the look), and the toast stack still shifts when a toast changes width or leaves (0.002 to 0.009 each; it needs transform-positioned toasts). The "N new items" control exists only on the Home file views; the nav counts still follow the feed at once. D-09 (Mac key glyphs) is the owner's call.
- Foundation nits found by wave 2: `Dialog.open` re-appended the scrim on every open (fixed by F1, see the dialog entry); `icons.ts` lacks `pfInterface`, `pfPerformance`, `pfFold` (registered from `prefs-dialog.ts`); the foundation dialogs do not divide `vh` and `vw` sizes by `--cv-zoom`; `JobsList.sync` pre-removes rows that `patchList` now removes itself.
- Owner calls: keep or move the Preview dialog (`home-files.ts`); `export-finished` sound has no emitter until the editor exports. The pinned cheatsheet and its button were built by E2 (the owner can still drop them).
- Cross-side, for the engine log: re-importing a file whose soft-deleted row still exists restores the old row under its old name; an environment override for the allowed dev origins would remove the need to rewrite `Origin` when a test server runs on a port other than 5290 or 5291.
