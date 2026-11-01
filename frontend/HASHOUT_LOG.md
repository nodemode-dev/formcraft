# HASHOUT_LOG · frontend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the frontend side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, anchored by file and symbol. Read the map and the table of contents first.

Current build version: v0.1.0
Last updated: 2026-11-01 · frontend foundation (Phase 2 shell modules, tokens, io layer, studios registry)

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
│   └── splash.html            the shell side's splash (not part of this log)
└── src/
    ├── main.ts                language first, then startApp
    ├── app.ts                 SHELL template, studio and tool registration, minimal commands, hooks, mounts, startApp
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
    │   └── controls.ts        labelled rows: slider, select, check, toggle, color, number, text, password
    └── styles/
        ├── tokens.css         every colour, space, radius, shadow, size and z-index token
        ├── fonts.css          Inter 400, 500, 600 and JetBrains Mono 400, 700 from fontsource
        ├── shell.css          app grid, title bar, tabs row, studio switcher, stage, hosts, status, buttons
        ├── dialogs.css        scrim, dialog, fields, inputs, slider, check, toggle, swatches, toasts
        ├── scrollbars.css     no scrollbars drawn anywhere
        └── light-mode.css     shadow, border and scrim overrides under body.theme-light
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
- [ui/*](#ui)
- [styles/*](#styles)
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
| `--z-modal` | 1000 | dialogs and their scrim | `.cv-scrim` |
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

### src/styles/ · wave-2 stylesheets
- refers-to: index.html :: stylesheet links; src/styles/*
- kind: rationale
- logged: v0.1.0 · 2026-11-01

A wave-2 module that needs CSS adds `src/styles/<name>.css` and imports it from its own TS file (`import '../styles/<name>.css'`). In the production build Vite extracts it into the one linked stylesheet; in dev it is injected while `#app` is still hidden, so neither path flashes. Do not edit the link list in `index.html`. Use tokens only: colours, spacing, radii, shadows and every z-index from `tokens.css`; add a token there if one is missing.

### src/app.ts · onFilesDropped (emit only)
- refers-to: src/app.ts :: wireDrop, onFilesDropped
- kind: rationale
- logged: v0.1.0 · 2026-11-01

The shell shows the drop overlay and emits the files; it does not call `importMediaFiles`. Whether a drop imports, and into which studio or project, belongs to the Library and studio owners, and an auto-import here would double up with theirs. The orchestrator wires `onFilesDropped(files => importMediaFiles(files))` (or a smarter router) when the Library lands.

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

Window event `nm:ui-settings-changed` (CustomEvent) fires after a theme, accent or intensity change; `onThemeChange` wraps it. Every storage read and write sits in try/catch and the app renders with storage blocked.

---

## package.json, tsconfig.json {#package}

### package.json · dependencies, scripts
- refers-to: package.json
- kind: rationale
- logged: v0.1.0 · 2026-11-01

Exact pins, no ranges. Runtime: `@fontsource/inter` 5.3.0, `@fontsource/jetbrains-mono` 5.3.0, `@tauri-apps/api` 2.11.1. Dev: `typescript` 7.0.2, `vite` 8.3.5. `engines.node` is `>=20.19` (Vite 8's floor). `build` runs `tsc --noEmit && vite build` so a type error fails the build. `@tauri-apps/cli` is deliberately absent: the Tauri CLI belongs to the root and shell side. `npm audit` reported 0 findings on 2026-11-01.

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

Order matters: apply the theme (again, idempotent), register the studios, build the shell once with `mountOnce`, collect the mounts, register commands and let the shortcut registry adopt them, wire the studio change handler, restore the saved studio, wire brand, switcher, language and keyboard, wire the drop overlay, connect the event stream and start the jobs store, then wait for fonts (capped at 2.5 s) and `revealApp()`. A second call returns at once.

Measured in the production build at 1440 by 900: first paint with the dark background at 82 to 150 ms across runs (dev server and production build), reveal at about the first contentful paint, `#app` never visible before `app-ready` in any sampled frame, zero DOM mutations in 1.5 s of idle.

### src/app.ts · wireKeyboard
- refers-to: src/app.ts :: wireKeyboard, isTyping
- kind: rationale
- logged: v0.1.0 · 2026-11-01

One window-level `keydown` dispatcher for the whole app. It skips events already handled (`defaultPrevented`), IME composition, auto-repeat and any open dialog (checked: Mod+3 does nothing while About is open). The surface is the active root studio when that is one of the shortcut surfaces, else `global`. Typing in a text field blocks every binding except the ones declared `allowWhileTyping`. Wave 2 registers its commands with `commands.register` and then calls `shortcuts.adopt(commands.all())`, which is safe to repeat (it skips ids already defined and commands without keys); surface-specific bindings use `shortcuts.define`. Never a second listener.

### src/app.ts · commands
- refers-to: src/app.ts :: registerCommands
- kind: explainer
- logged: v0.1.0 · 2026-11-01

Minimal set: `new`, `open`, `quit`, `home`, `settings`, `about`, `theme-toggle`, `studio-<id>`, `page-<id>`, `tool-<id>`, `library`. `about` is a real dialog (version from `package.json`, licence line). `quit` calls the hook, else closes the Tauri window, else toasts that quit works in the desktop app. Command ids are the stable names menus, Home tiles and shortcuts refer to.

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

Every setter reads the current value and writes only on change, so a repeat call mutates nothing (idle shell: zero mutations in 1.5 s). `setValue` skips the focused element so typing is never overwritten. `setHtml(node, html, key)` rewrites only when its key changes. `patchList` reconciles a keyed list by `dataset.key`, reusing nodes and moving instead of rebuilding. `pendingClass` adds its class only after a 300 ms delay and keeps it at least 250 ms, so quick operations never flicker a pending state.

`revealApp()` waits two animation frames, adds `app-ready` to `<body>`, and inside Tauri waits one more frame and calls `invoke('app_ready')` (dynamic import, so the web build never needs it). The web path is verified; the Tauri `app_ready` call is untested here (no window was opened).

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

## Verification record {#verification}

2026-11-01, Linux, Node 22.23.4, in `frontend/`:

- `npm install`: succeeded; `npm audit`: 0 vulnerabilities.
- `npm run typecheck`: clean. `npm run build`: succeeded, `dist/` holds `index.html`, `assets/` (1.4 MB with fonts), `favicon.svg` and the shell side's `splash.html`.
- Browser checks (Playwright, Chromium), production build under `vite preview` and dev server, against a stub engine: 67 of 67 passed. They covered: no console errors or warnings, page errors, failed requests or HTTP errors after a 4.5 s settle; html and body dark at first paint (also with CSS and JS delayed 700 ms, and light for a saved light theme); `#app` never visible before `app-ready`; fonts loaded; no page scroll; zero idle mutations; studio switching by click and by Mod+digit with host identity kept and no childList mutations; persistence across reload; toasts keyed; warning toast from a server event through the proxy; dialog focus, layer and Escape; theme toggle persisted; 720 px layout.
- Same page against the real engine (throwaway instance, scratch data folder): 12 of 12 passed (API parse, ApiError, job run, cancel, kill and restart with reconnect and consistent store, multipart import, thumbnail, file, delete, library events).
- Screenshots: `/home/claude/work/build/shots/b3_shell.png` (required), plus `b3_toast.png`, `b3_about.png`, `b3_light.png`, `b3_narrow.png`.
- The browser scripts live in the session scratch folder, not in the repo, because the owner has paused tests until the app is stable; they are a one-off verification, not a suite.

---

## Open items {#open}

- Not built here, by design: title-bar tools and menus, document tabs content, status bar and Jobs list, Home, Preferences and the cheatsheet, studio and tool content. Their mounts and hooks exist.
- `onFilesDropped` only emits; the orchestrator wires the import.
- The Tauri-only paths (`app_ready`, `quit` through the window API, the overlay title bar class) were not exercised: no desktop window was opened this turn.
- Not checked under the family throttle (4x CPU, slow network).
- Accent text contrast on light themes (see themes.ts entry) and the font size trim (see fonts.css entry) wait on the owner.
