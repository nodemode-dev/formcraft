# HASHOUT_LOG · frontend · formcraft

Living log of comment content, explainers, rationale, TODOs and removed code for the frontend side of the repo. Source files stay comment-free per the owner's hashout-log rule; what they would have said lives here, anchored by file and symbol. Read the map and the table of contents first.

Current build version: v0.3.0
Last updated: 2026-11-01 · v0.3.0 F1 fixes (lightbox hand-offs to Remove background, 3D object and World, Open in Scene placeholders, batch groups in the Library studio and the picker, mask polarity from the catalogue, one-step hidden import, character dedupe by content), on top of v0.3.0 Library studio (virtual grid, folders, tags, favourites, hidden items, covers), characters and prompt history, tags and favourite in the lightbox, 3D object and Gaussian splat viewers with covers, the 3D object and World pages, the tool pages (Angles, Remove background, Remove a region, Frame extractor, Storyboard) and projects (New and Open, .fcrft files, Home project lists). Before that (v0.2.0) Create pages: window model store and labels, model picker and options bar, prompt box with the mention editor and the fullscreen editor, reference deck and library modal, generation feed, lightbox, audio player and upload dialog, the Image, Video and Audio pages with the prompt store and handoffs, Behavior and Generation preferences, and gen.* job names in the job toasts. Before that (v0.1.0), E2 gap closing (job toasts, downloads with Ask where to save, Home file selection and delete, studio restore prefs, About dialog, cheatsheet hold time and pin), on top of wave 2 (title bar and menus, status bar and Jobs list, Home and importer, Preferences and panels, shortcuts panel, cheatsheet, alert sounds) and the orchestrator's integration edits in app.ts, ui/dom.ts, ui/menus.ts and styles/home.css

---

## Org-navi-map

```
frontend/
├── HASHOUT_LOG.md             this log: map, TOC, contracts, rationale per file
├── package.json               formcraft-frontend, exact pins (v0.3.0 adds three 0.186.1 and @sparkjsdev/spark 2.3.1, and @types/three 0.186.0 as a dev dependency), scripts dev, build, preview, typecheck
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
    ├── app.ts                 SHELL template, studio and tool registration, minimal commands, hooks, mounts, wave-2 mounts, mountCreatePages, unbound shortcut entries, open-paths listener (imports .fcrft files), mountTool for the five tools and the Library studio, the project hooks, dropped .fcrft files open as projects, startApp
    ├── version.ts             VERSION from package.json, APP_NAME
    ├── engine/
    │   ├── emitter.ts         typed Emitter, one failing listener never stops the rest
    │   ├── commands.ts        command registry: label, keys, enabled, checked, run
    │   ├── shortcuts.ts       one rebindable registry: physical keys, presets, overrides, conflicts, resolve
    │   ├── studios.ts         studios, create pages, tools, library: registry and active state
    │   ├── jobs.ts            job store fed by the event stream, resynced on every reconnect
    │   ├── models.ts          window model store: load, refresh, list, get, selected, select, defaultFor; reconcile, optionDefaults, missing, promptNeed, acceptsInput, inputLimits, inputModes; change and selected events
    │   ├── labels.ts          display text for option keys and values, price text and per-unit price summary (English; the UI passes the result through t())
    │   ├── prompt-store.ts    promptStore: per-page session state (text, model, options, media, input mode), change and replan events, no DOM
    │   ├── handoff.ts         toImage, toVideo, toAudio, recreate, makeVideo, modeOf: write the destination page state, then activate the page
    │   └── characters.ts      CharacterStore: the saved characters, pending polling every 5 s, the 3 minute failure rule, label lookup for mentions
    ├── io/
    │   ├── api.ts             typed fetch client for every engine route, ApiError, URL builders; model, option, price, plan and generate types; listModels, planRequest, generate, checkKey; v0.3.0: Media gains favorite, hidden, coverId, folders, tags and MediaQuery gains folder, tag, favorite, hidden, sort
    │   ├── events.ts          one EventSource with manual reconnect and a connection state machine; v0.3.0: CollectionEvent and onCollection beside onLibrary
    │   ├── api-library.ts     folders (list, create, update, delete, items), tags (list, set, apply, rename, delete), media patch
    │   ├── api-covers.ts      putCoverImage (multipart PNG), putCoverFrom (reuse another item's image) to PUT /media/{id}/cover
    │   ├── api-characters.ts  characters (list, create, update, delete, avatar url) and the prompt history read (/api/prompts), with the tolerant array-or-object parse
    │   └── api-projects.ts    typed client for /api/projects: listProjects, createProject, getProject, saveProject (PUT), patchProject, deleteProject, exportProject, importProjectFile, importProjectPath; ProjectKind, ProjectDoc, MediaRef, ProjectSummary, Project
    ├── ui/
    │   ├── dom.ts             build-once and patch-in-place helpers, revealApp
    │   ├── icons.ts           inline currentColor SVG icons on a 24 grid, stroke 1.6; v0.2.0 adds sliders, frameStart, frameEnd, layers, timer, pbSend, pbFullscreen, deckSwap, libCover, libContain, loop, fit, volumeOff, help (own drawings); v0.3.0 adds star, starFilled, tag, pencil, folderPlus, folderMove, sidebar, palette, user, sort (library), gridFloor, skeleton, flipView (viewers), maskBrush, maskEraser, maskInvert, maskCompare (Remove a region), sbSkipStart, sbSkipEnd, sbStepBack, sbStepForward, sbPencil, sbEraser (Storyboard)
    │   ├── themes.ts          28 theme profiles, accent, intensity, persistence
    │   ├── i18n.ts            t(), tables, loaders, relabel, language persistence
    │   ├── toasts.ts          keyed toasts into #toast-root
    │   ├── dialogs.ts         Dialog class, confirmAction, promptName
    │   ├── controls.ts        labelled rows: slider, select, check, toggle, color, number, text, password
    │   ├── titlebar.ts        mountTitleBar(m): the one entry point for the title bar, menus, tools, caption buttons and tabs
    │   ├── menu.ts            MenuDef, MenuItem, PopupMenu, MenuBar (keyboard, Alt mnemonics off macOS), resolveItems
    │   ├── menus.ts           buildMenus(native), Edit commands, Menus in Window command, registerMissing, registerLibraryCommands (Upload Files and Browse Library), softenLaterTools call (v0.3.0)
    │   ├── native-menu.ts     macOS app menu through @tauri-apps/api/menu, accelerator(), text_edit bridge, wantsNativeMenus
    │   ├── caption-buttons.ts Windows and Linux caption buttons, drag and double press, Custom Title Bar and window commands
    │   ├── titlebar-tools.ts  theme toggle, command search popover, settings gear, Search Commands command
    │   ├── doc-tabs.ts        document tabs row model (one "Untitled project" tab), doc title, window title
    │   ├── status.ts          mountStatusBar(m): status slots, Working latch, progress rule, engine and GPU slots, Jobs button, jobs-toggle command
    │   ├── jobs-list.ts       JobsList popover (patchList rows, Cancel, Dismiss, Dismiss finished), tally() shared with the status bar; v0.3.0: gen.* rows carry the request prompt on a clamped line
    │   ├── home.ts            mountHome(m): Home screen (Start, Recent, Library, Outputs), show, hide, sync, homeAutoShow; v0.3.0: Projects sections (Start strip, Recent grid) and tile badges
    │   ├── home-files.ts      library feed from /api/media plus events, HomeFiles grid and list, lazy thumbnails, selection (Mod or Shift click) with Save selected and Delete selected, Preview dialog with Delete; v0.3.0: whenText exported
    │   ├── job-toasts.ts      wireJobToasts: one keyed toast per job per transition (queued, succeeded, failed or timed out) and the creation-failure toast; work names cover the engine's gen.image, gen.video, gen.audio, gen.mesh and gen.splat kinds
    │   ├── save-media.ts      saveMedia(ids): the one save path (engine folder, save dialog, browser download, batch), exampleName for the preview line
    │   ├── delete-media.ts    confirmAndDelete(ids): confirm, delete in chunks, toast, returns the ids that went
    │   ├── about.ts           showAbout: About dialog with six reserved rows (engine address and versions, system, data and download folders)
    │   ├── importer.ts        importMediaFiles(files), onMediaImported, pickAndImport, registerImportCommand, command import
    │   ├── prefs.ts           validated prefs store, onPrefs, home auto-show key, applyUiPrefs, startPrefs, inDesktop and invokeHost
    │   ├── prefs-dialog.ts    mountPreferences: the 13-section dialog, rail with fold button, wire and port, scroll spy, Reset All Preferences; Behavior group (Enter to generate) and Generation group (images per run, costly check, mismatch strategy, picker layout)
    │   ├── keybinds-panel.ts  KeybindsPanel: actions by surface, search, record, add, remove, reset one, section and all, preset select
    │   ├── keyview.ts         key cap markup, surface titles, live action list, the recording hold shared by panel and cheatsheet
    │   ├── cheatsheet.ts      mountCheatsheet: hold Mod alone for the hold time (3 s, 1 to 5 s in Keyboard), overlay of the active surface's shortcuts by command group, Keep open pin
    │   ├── sounds.ts          sounds, SOUND_EVENTS, wireSounds: Web Audio playback, settings, job transitions
    │   ├── create/
    │   │   ├── index.ts           mountCreatePages(m): builds the five pages once into the shell page slots
    │   │   ├── page.ts            CreatePage: one controller per page wiring ModelPicker, OptionsBar, ReferenceDeck, PromptBox and Feed to models, planRequest and generate
    │   │   ├── defs.ts            per-page title, subtitle, placeholder, job kind and media kind; provider display names; costly threshold and plan delay
    │   │   ├── mode-switch.ts     ModeSwitch: Keyframes or References segmented control for the Video page
    │   │   ├── cost-view.ts       CostView: the estimate popover (total, per job, jobs, basis, model price, plan warnings, one estimate line), one card per anchor, repainted in place
    │   │   ├── help-view.ts       HelpView: the per-page tips popover (four short tips, the Enter tip follows the preference)
    │   │   ├── dock-tools.ts      DockTools: the Library and Help pill beside the page switcher, Library runs the browse-library command
    │   │   ├── scene-note.ts      SceneNote: the disabled "Open in Scene" pill on the 3D object and World pages (title says it arrives with the Scene studio)
    │   │   ├── page-switcher.ts   PageSwitcher: one nav with five buttons (Image, Video, Audio, 3D object, World); the Phase 8 tag and dimming are gone in v0.3.0
    │   │   ├── solids.ts          3D and world page rules: folded image deck for source image plus views, the Auto layout image cap, the mesh-input block, the front-view note
    │   │   └── covers.ts          makes covers for finished mesh and splat results (live when a job ends with the page open, a sweep of recent results on next view)
    │   ├── feed/
    │   │   ├── feed.ts            the generation feed: Feed (slots, masonry, hold and release, glide, paging, poster re-check, actions); v0.3.0: jobs primed before the first compose, late cards placed by time (primeJobs, mergePage, spotFor)
    │   │   ├── card.ts            one persistent card (pending, failed, media in the same node), thumb loading, hover video, audio mini player; v0.3.0: a 3D card shows its cover once one exists and swaps it in place when it arrives
    │   │   ├── model.ts           DOM-free helpers: ratios, slot count, progress rule, failure labels, time text
    │   │   └── prefs.ts           feed view, autoplay and last-viewed prefs (formcraft.feedView, formcraft.feedAutoplay, formcraft.feedViewed)
    │   ├── library/
    │   │   ├── library-modal.ts   openLibraryPicker, openLibraryBrowser: one lazy LibraryModal, tabs, date groups, 100-per-page paging, marquee, delete, live events; v0.3.0: imports from grid-shared, folder and tag filters, 3D covers
    │   │   ├── library-studio.ts  mountLibraryStudio(host): the studio shell, views, search, sort, load and paging, arrivals, live updates
    │   │   ├── virtual-grid.ts    VirtualGrid: date sections, sticky heads, pooled absolutely placed tiles, selection, marquee, keyboard; covers for mounted 3D tiles only
    │   │   ├── library-actions.ts LibraryActions: favourite, hide, rename, tags, download, delete, folder changes with undo, covers, lightbox
    │   │   ├── library-sidebar.ts LibrarySidebar: views, folder tree (create, rename, colour, star, cover, nest by drag, delete), tags, Characters entry
    │   │   ├── library-store.ts   library: shared folders and tags cache, tree helpers, change event
    │   │   ├── context-menu.ts    ContextMenu: zoom aware, keyboard driven menu used by tiles, folders and cards
    │   │   ├── drag.ts            beginDrag: pointer drag with ghost, drop zones, Alt copy, spring open
    │   │   ├── folder-picker.ts   pickFolder: searchable folder tree dialog with New folder
    │   │   ├── tag-editor.ts      editTags (bulk, partial state chips) and showAllTags (word cloud)
    │   │   ├── grid-shared.ts     constants, Pager, readPref and writePref, folderColor, zoomOf shared with the picker modal
    │   │   └── characters.ts      openCharacters(): manage and pick dialog (cards, pending and failed states, create and edit form, confirmed delete)
    │   ├── lightbox/
    │   │   ├── lightbox.ts        the lightbox window: openLightbox, closeLightbox, lightboxOpen; image, video, audio and plain-card views, filmstrip, info panel, move and resize; v0.3.0: model and splat views through ThreeView, tags and favourite
    │   │   └── tags-editor.ts     TagsEditor (chips, suggestions, coalesced saves) and FavouriteToggle for the lightbox side panel
    │   ├── media/
    │   │   └── audio-player.ts    waveform audio player (decode once, cached peaks), trackPlayback (one player plays at a time), clockText
    │   ├── prompt/
    │   │   ├── prompt-box.ts      PromptBox: glass card shell, toolbar and deck slots, Generate, counter, cost slot, hint, Clear all, expand tab, fullscreen, file drop and paste, busy timeout, error boundary; v0.3.0: deckMentions keeps character mentions out of Clear all
    │   │   ├── editor.ts          MentionEditor: contenteditable plain-text editor with non-editable mention chips, @ menu, chip menu, IME safe, plain paste and copy; v0.3.0: character as a fourth mention kind
    │   │   ├── fullscreen.ts      FullscreenEditor: Dialog subclass that hosts the second editor, the moved toolbar and deck, and the bar and foot copies
    │   │   ├── history.ts         PromptHistory: the toolbar History button and its searchable popover of past prompts for the page
    │   │   ├── model-picker.ts    ModelPicker: fixed-width pill and glass listbox popover (grouped by family or flat, search, type-ahead, add-key rows, load and failure states)
    │   │   ├── options-bar.ts     OptionsBar: compact pills per option kind (aspect grid, choice, count stepper, duration slider, toggle, text popovers, Beat, Tuning, Angle groups, More rows), required marks
    │   │   ├── pick-pop.ts        PickPop: the one fixed-position glass popover used by the picker and every options pill (zoom aware, one open at a time, focus trap, Escape)
    │   │   └── reference-deck.ts  ReferenceDeck: images, keyframes, omni and audio reference groups with caps, limits, import, preview, drag reorder; v0.3.0: referenceRoom
    │   ├── upload/
    │   │   └── upload-dialog.ts   openUploadDialog: drop zone, picker, per-file rows with progress, errors, Retry, Remove; v0.3.0: 3D and splat files accepted, cover made from the local file right after import
    │   ├── viewers/
    │   │   ├── kinds.ts           modelFormat, splatFormat, previewable (name and mime rules, no three import)
    │   │   ├── cover.ts           ensureCover, coverKey, onCover: one serial queue, 30 s limit, failure memory, reference-image path
    │   │   ├── lightbox-views.ts  ThreeView: lazy slot the lightbox owns, one live viewer, stop() disposes
    │   │   ├── download.ts        abortable fetch with progress (shared by both cores)
    │   │   ├── viewer-shell.ts    ViewerShell: host, toolbar, loading and error note, themeColors (light, no three import)
    │   │   ├── model-viewer.ts    ModelViewer: GLB and glTF shell (clips, skeleton, grid, fit, capture), loads model-core on demand
    │   │   ├── splat-viewer.ts    SplatViewer: splat shell (flip, grid, fit, capture), loads splat-core on demand
    │   │   ├── stage.ts           Stage: renderer, camera, orbit controls, lights, on-demand frame loop, snapshot, disposal (lazy chunk)
    │   │   ├── model-core.ts      ModelCore: GLTFLoader with Meshopt, normalise and fit, clips, skeleton helper (lazy chunk)
    │   │   └── splat-core.ts      SplatCore: Spark renderer and mesh, percentile fit, flip, settle, drain (lazy chunk)
    │   ├── tools/
    │   │   ├── tool-shell.ts      exports: ToolShell, toolButton, HistoryStrip, RunBar, CostChip, PlanLoop, runHint, runGenerate, trackJob, untrackJob, uuid, fileMatches, types StripItem, RunPaint, ToolShellOptions, Tracker, HintKind, HistoryPlace
    │   │   ├── orbit-sphere.ts    exports: OrbitSphere, snapRotation, snapTilt, wrapRotation, displayRotation, storedRotation, stepRotation, stepTilt, cameraPoint, ROTATIONS, TILTS, DEG_PER_PX
    │   │   ├── angles.ts          mountAngles(host): the Angles page (orbit sphere, three sliders, history on the right)
    │   │   ├── remove-background.ts  mountRemoveBackground(host): the Remove background page (wipe, hold to compare, bottom strip)
    │   │   ├── mask-painter.ts    MaskPainter: image plus mask canvas, brush and eraser, vector undo and redo, clear, invert, overlay, compare image, busy veil, binary mask export at the source size in either polarity
    │   │   ├── remove-region.ts   mountRemoveRegion(host), editColour(model): the Remove a region page (toolbar, model options, Remove, Cancel, history strip, Download)
    │   │   ├── frame-extractor.ts mountFrameExtractor(host), clock, frameTimes: the Frame extractor page (player, start marker, count and spacing, tiles with Save and Turn into video)
    │   │   ├── hidden-import.ts   importBlob(blob, name, {hidden}): imports a generated file as a library item, hiding masks and parked frames
    │   │   └── storyboard/
    │   │       ├── index.ts        mountStoryboard(host); the Storyboard class: wiring, five transport commands, project opener, file and library pickers, delete with Undo, export
    │   │       ├── model.ts        constants (80 px/s, 0.5 s min, 3 s default), Shot, layout, indexAt, previousStart, nextStart, moveItem, clampSec, parseDoc, toDoc, formatClock
    │   │       ├── store.ts        Store: shots, selection, playhead, rAF playback clock, previous/next/start/end, change events
    │   │       ├── session.ts      Session: the open project, lazy create, debounced autosave, cover sync, open/new/rename/export, last-project memory
    │   │       ├── reorder.ts      Reorder: pointer drag reorder shared by the filmstrip and the timeline (caret, edge scroll, Escape cancels)
    │   │       ├── pictures.ts     Pictures: local blob holds for sketched shots and thumbnail URLs
    │   │       ├── filmstrip.ts    Filmstrip: numbered shot thumbnails, add button, drag reorder, Delete and Alt+Arrow
    │   │       ├── timeline.ts     Timeline: 80 px/s ruler, blocks, resize handles, playhead, scrub
    │   │       ├── transport.ts    Transport: start, previous, play, next, end buttons and the clock readout; TRANSPORT_IDS
    │   │       ├── editor.ts       Editor: title, dialogue, action, notes, length, picture buttons
    │   │       ├── sketch.ts       SketchPad: 1280x720 canvas, pencil, eraser, colour, size, undo 20, clear, saved as a library image
    │   │       ├── stage.ts        Stage: 16:9 frame (image, canvas, blank, empty), caption, sketch tool bar, preloading image swap
    │   │       ├── bar.ts          Bar: name (rename), save state, New, Open, Export
    │   │       └── open-dialog.ts  OpenDialog: the storyboard list with cover and time, Open a file, Close
    │   ├── projects/
    │   │   ├── index.ts           re-exports: newProject, openProject, openProjectPaths, openProjectFiles, openDroppedProjects, isProjectFile, showProject, registerProjectOpener, takePendingProject, onProjectShown, RecentProjects, projectStore, KINDS, kindDef, blankDoc, LATER, tileBadge, softenLaterTools
    │   │   ├── kinds.ts           the five project kinds (label, icon, studio, blurb, ready) and the blank document per kind
    │   │   ├── store.ts           projectStore: one list of ProjectSummary for every view, loaded once, reloaded from collection events
    │   │   ├── session.ts         showProject and the opener registry: how an opened project reaches its studio
    │   │   ├── new-project.ts     newProject(): the New project dialog (kind list, name, Create)
    │   │   ├── open-project.ts    openProject() (native dialog or file input), openProjectPaths(paths), openProjectFiles(files), openDroppedProjects(files)
    │   │   ├── recent.ts          RecentProjects: the Home project list (strip on Start, grid on Recent), cover, kind, time, Delete
    │   │   └── tiles.ts           tile badges (New, Soon, Phase 15) and the disabled Background change command
    │   └── panels/
    │       ├── connections.ts    ConnectionsPanel: fal and World Labs key rows on /api/keys with a Test button per key (checkKey), ComfyUI address row
    │       └── library-files.ts  LibraryFilesPanel: download folder, naming scheme, auto-download, engine data folder
    └── styles/
        ├── tokens.css         every colour, space, radius, shadow, size and z-index token; v0.2.0 adds the mention colours --fc-mn-image-1..5, --fc-mn-video-1..3, --fc-mn-audio-1..2; v0.3.0 adds --fc-folder-1..8 (folder colours) and --fc-mn-character-1..3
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
        ├── keybinds.css       key caps, rebinding panel, cheatsheet overlay
        ├── picker.css         pills, stacked-label widths, popovers, picker rows, option controls
        ├── prompt.css         card, expand tab, editor, bar, cost button, counter, hint, drop overlay, fullscreen frame, chips, mention menu, chip menu
        ├── deck.css           reference deck cards, add card, swap button, add menu
        ├── library-modal.css  library modal bar, selection strip, grid, tiles, marquee; v0.3.0: folder and tag filter selects in the picker bar
        ├── feed.css           feed toolbar, masonry columns, list rows, card layers, progress bar, reduced-motion rules
        ├── lightbox.css       lightbox window and the audio player (the player styles live here because the lightbox is its first host)
        ├── upload.css         upload dialog zone, list and rows
        ├── create.css         create shell: centred head that fades, feed layer, bottom fade, floating dock, page switcher, mode switch accent, dock row with the Library and Help pill, cost and help popovers
        ├── library-studio.css the Library studio window: sidebar, toolbar, selection bar, virtual grid, tiles, hover bar, folder cards, menus, drag ghost, colour popover, pickers, tag editor, cloud
        ├── characters.css     character chips and cards, the history popover, the favourite star, the tags editor and its suggestion list, the jobs prompt line
        ├── viewers.css        .fc-vw shell, toolbar, centred note, .fc-lb-three lightbox slot (tokens only, no z-index)
        ├── tools.css          tool page frame (.fc-toolpage, .fc-tool-*), history strip (.fc-ts-*), run bar (.fc-rb-*), orbit widget (.fc-orb-*), Angles (.fc-ang-*), Remove background (.fc-bg-*, .fc-cmp-lab), transparency checker (.fc-checker)
        ├── tools-region.css   Remove a region toolbar, stage, mask overlay, brush ring, busy veil, dock; Frame extractor player, controls, tiles, dock
        ├── storyboard.css     the whole Storyboard tool (.fc-sb*): fixed grid rows, 16:9 frame by container query, transform-positioned filmstrip and timeline
        └── projects.css       project cards, New project dialog kind rows, Home tile badge and dimmed tile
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
- [engine/models.ts, engine/labels.ts (v0.2.0)](#v020-models)
- [engine/prompt-store.ts, engine/handoff.ts (v0.2.0)](#v020-store)
- [ui/create/* (v0.2.0)](#v020-create)
- [ui/feed/* (v0.2.0)](#v020-feed)
- [ui/library/library-modal.ts (v0.2.0)](#v020-library)
- [ui/lightbox/lightbox.ts, ui/media/audio-player.ts (v0.2.0)](#v020-lightbox)
- [ui/prompt/model-picker.ts, options-bar.ts, pick-pop.ts (v0.2.0)](#v020-picker)
- [ui/prompt/prompt-box.ts, editor.ts, fullscreen.ts (v0.2.0)](#v020-prompt)
- [ui/prompt/reference-deck.ts (v0.2.0)](#v020-deck)
- [ui/upload/upload-dialog.ts (v0.2.0)](#v020-upload)
- [F1 v0.2.0 fixes: Upload and Library entries, cost view, help tips, mention preview](#f1-v020)
- [F2 v0.2.0 fixes: feed order, send stage text, Preferences focus, deleted results](#f2-v020)
- [Regression fixes v0.2.0: app shortcuts from the prompt box](#reg-v020)
- [styles/* foundation: tokens, fonts, shell, dialogs, scrollbars, light-mode](#styles)
- [styles/* wave 2: menu, titlebar, status, home, prefs, keybinds](#styles-wave2)
- [styles/* v0.2.0: picker, prompt, deck, library modal, feed, lightbox, upload, create](#styles-v020)
- [Library studio: io/api-library.ts, io/events.ts, ui/library/* (v0.3.0, W1)](#v030-w1)
- [Characters, prompt history, tags and favourite, jobs prompt line, feed reload order (v0.3.0, W2)](#v030-w2)
- [3D and splat viewers, covers: ui/viewers/*, io/api-covers.ts (v0.3.0, W3)](#v030-w3)
- [Create pages: 3D objects and worlds, ui/create/solids.ts, covers.ts (v0.3.0, W4)](#v030-w4)
- [Tool pages: Angles, Remove background and the tool page frame (v0.3.0, W5)](#v030-w5)
- [Tool pages: Remove a region and Frame extractor (v0.3.0, W6)](#v030-w6)
- [Storyboard tool: ui/tools/storyboard/*, io/api-projects.ts (v0.3.0, W7)](#v030-w7)
- [Home and projects: ui/projects/*, Home, menus (v0.3.0, W8)](#v030-w8)
- [src/app.ts (v0.3.0)](#v030-app)
- [F1 v0.3.0 fixes: lightbox hand-offs, batch groups, mask polarity, hidden import, character dedupe](#f1-v030)
- [Verification record](#verification)
- [Open items](#open)
- [Open items v0.3.0](#open-v030)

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
| `--z-raised` | 8 | in-panel raised parts, drop overlay, toggle hit area | `.cv-drop`, `.cv-toggle input`; v0.2.0: `.fc-cr-fade`, `.fc-deck-card.is-dragging`, feed `.fc-actions` and `.fc-check`, `.fc-lib-check`, `.fc-lib-marquee`, lightbox `.fc-lb-nav`, `.fc-lb-zoombar`, `.fc-lb-loop` and the narrow info panel, `.fc-pb-chev`, `.fc-pb-fs`, `.fc-pb-drop`; v0.3.0: library studio `.fc-ls-marquee`, `.fc-ls-check`, `.fc-ls-hover`, `.fc-ls-card::before` (folder colour rule), `.fc-ls-pending`, `.fc-ls-gbadge`; storyboard `.fc-sb-shot.is-dragging` and `.fc-sb-block.is-dragging`; `.fc-rp-del` (the delete button over a project card) |
| `--z-selected` | 9 | selected item above its raised siblings | v0.2.0: `.fc-top` (feed toolbar), `.fc-lib-ghead` (library date headers), `.fc-lb-edge` (lightbox resize edges); v0.3.0: `.fc-ls-secs` (the studio's date sections with their sticky headers), `.fc-sb-caret` (the reorder drop caret) and `.fc-sb-playhead` (storyboard) |
| `--z-rail` | 10 | side rails and docks | v0.2.0: `.fc-cr-box` and `.fc-cr-pages.is-floating` (the create page dock; the floating switcher class was removed in v0.3.0) |
| `--z-chrome` | 100 | title bar, tabs row, status bar when they must sit above the stage | none |
| `--z-menu` | 200 | menus, popovers, `#overlay-root` | `#overlay-root` |
| `--z-temp` | 500 | temporary floating panels | v0.2.0: `.fc-lb` (the lightbox window; not a modal) |
| `--z-companion` | 800 | floating companions | none |
| `--z-taskbar` | 900 | contextual task bar | none |
| `--z-modal` | 1000 | dialogs and their scrim (plus `--cv-dlg-layer`, 1 for the first open dialog, 2 for one opened over it) | `.cv-scrim` |
| `--z-settings` | 1500 | Preferences above ordinary dialogs | none |
| `--z-context` | 2000 | context menus above modals | v0.2.0: `.fc-pop` (PickPop: the model picker and every options pill popover), `.fc-deck-menu` (the deck's Upload and From library menu); F1 v0.2.0 fixes: `.fc-cost-pop` and `.fc-help-pop` (both are `.fc-pop` through PickPop); v0.3.0: `.cv-menu.fc-ls-ctx` (the library studio context menu) and `.fc-tg-sug` (the tag suggestion list in the lightbox, fixed in the overlay root) |
| `--z-toast` | 3000 | toasts, `#toast-root` | `#toast-root`; v0.3.0: `.fc-ls-ghost` (the library studio drag ghost) |
| `--z-portal` | 4000 | portalled pickers above toasts | v0.2.0: `.fc-mnm` and `.fc-cmenu` (the editor's mention menu and chip menu, so they open above the fullscreen editor's dialog) |
| `--z-home` | 10000 | Home screen | none |
| `--z-home-modal` | 10010 | dialogs opened from Home | none |
| `--z-home-preview` | 10100 | Home previews | none |
| `--z-overlay` | 50000 | full-window overlays | none |
| `--z-overlay-modal` | 60000 | dialogs above full-window overlays | none |
| `--z-debug` | 100000 | debug overlays | none |

Measured on 2026-11-01: the overlay and toast roots at 200 and 3000 in the production build, the dialog scrim at 1000 on the dev server.

v0.2.0 added no layer and no z-index token. The prompt area, feed, library modal, lightbox, upload dialog and create pages take their layers from the rows above, and a grep on 2026-11-01 found no raw numeric z-index in `src` (the two `calc()` lines in `dialogs.css` and `home.css` are built from tokens). The feed root is an isolated stacking context so its `--z-raised` card layers cannot leak into the page. The only tokens added to `tokens.css` are the ten mention colours (see the prompt-box section).

v0.3.0 added no layer and no z-index token either. The rows above list the new users (Library studio, tag suggestions, Storyboard, project cards); the viewers (`viewers.css`), the tool pages (`tools.css`, `tools-region.css`), the characters sheet except `.fc-tg-sug`, the projects sheet except `.fc-rp-del` and the Angles and Remove background stages use none, because nothing in them stacks above its parent. The tokens added to `tokens.css` are `--fc-folder-1` to `--fc-folder-8` (folder colours) and `--fc-mn-character-1` to `--fc-mn-character-3` (mention chips for characters). The grep of `src/styles` for the new sheets found no raw numeric z-index.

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
| `formcraft.pickerStyle` | model-picker.ts (read on each open), prefs-dialog.ts (writes) | model list layout of the picker: By family or Flat |
| `formcraft.prompt.expanded` | prompt-box.ts | whether the prompt editor is expanded; read at construction so a reload renders it expanded on the first paint |
| `formcraft.feedView` | ui/feed/prefs.ts | `grid` or `list`; grid unless the value is `list` |
| `formcraft.feedAutoplay` | ui/feed/prefs.ts | `1` or `0`; on unless the value is `0` |
| `formcraft.feedViewed` | ui/feed/prefs.ts | JSON object of page id to the media id last viewed in the lightbox ("Last viewed" marker) |
| `formcraft.lightbox` | lightbox.ts | window size and position; a failed read falls back to 1200 by 760 |
| `formcraft.library.showUploads`, `formcraft.library.columns`, `formcraft.library.fit` | library-modal.ts | show uploads, grid columns (3 to 12), cover or contain |
| `formcraft.library.studio.folders` | library-sidebar.ts | expand state of the folder tree in the Library studio (read and written inside try and catch) |
| `formcraft.library.studio.columns`, `formcraft.library.studio.fit`, `formcraft.library.studio.sort`, `formcraft.library.studio.view`, `formcraft.library.studio.side` | library-studio.ts | grid columns, `cover` or `contain`, sort (`new`, `old`, `name`, `size`), the last view name, and `0` when the sidebar is hidden; all through `readPref` and `writePref` in grid-shared.ts |
| `formcraft.removeRegion.brush` | remove-region.ts | brush size of the mask painter in screen pixels (a number as text) |
| `formcraft.storyboard.last` | storyboard/session.ts | id of the last open storyboard project, reopened when the tool is first shown (a 404 for it quietly starts an empty board) |
| `formcraft.storyboard.sketch` | storyboard/sketch.ts | JSON `{tool, colour, size}` of the sketch pad (pencil or eraser, a `#rrggbb` colour, size 1 to 32), validated on read |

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

### src/app.ts · mountCreatePages
- refers-to: src/app.ts :: startApp (the `./ui/create` import and the `mountCreatePages(m)` call)
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`startApp` calls `mountCreatePages(m)` directly after the line that sets `hooks.openPreferences` and before `onFilesDropped`, the cheatsheet and the sounds. It has to run after the shell is built and before the first paint is revealed, which holds because `revealApp` waits for fonts and the open-paths listener. The three create pages replace the image, video and audio placeholders in their page slots once; the two Phase 8 placeholders (object and world) only gain the page switcher (see the create section). A second call does nothing. The shell's window-level drop overlay and its `onFilesDropped` import are unchanged; while a create page is active the prompt box swallows file drags that are outside its own drop targets, so a drop on a create page goes to the box and not to the library import (see the prompt-box section, drop entry).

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

### src/io/api.ts · model types and calls
- refers-to: src/io/api.ts :: WindowModel, ModelOption, ModelPrice, ModelsResponse, GenerateRequest, Plan, listModels, planRequest, generate, checkKey, MediaQuery, Settings
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Types mirror what the engine serves; the window reads `wire` nowhere and the option `required` flag and per-route `prompt` flag from the catalogue amendment are typed as optional. `MediaQuery` gains `source` and `jobId` and `listMedia` sends them to match the library routes; `Settings` gains `strategy`. `checkKey` is `POST /api/keys/{provider}/check`. `CostEstimate` stays as an alias of `Cost` so older imports keep compiling.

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

### src/ui/icons.ts · sliders, frameStart, frameEnd, layers, timer
- refers-to: src/ui/icons.ts :: sliders, frameStart, frameEnd, layers, timer
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Five own inline currentColor SVGs added on the existing `wrap` helper: sliders (Tuning group), frameStart and frameEnd (picker capability badges), layers (reference media badge) and timer (duration pill). No icon library, no brand mark, no sparkle.

### src/ui/icons.ts · loop, fit, volumeOff
- refers-to: src/ui/icons.ts :: loop, fit, volumeOff
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Three glyphs the lightbox and the audio player need that the icon table did not have, drawn inline with `currentColor` through `wrap`, added in one edit before `refresh`. No icon source was imported.

### src/ui/icons.ts · pbSend, pbFullscreen, deckSwap, libCover, libContain
- refers-to: src/ui/icons.ts :: pbSend, pbFullscreen, deckSwap, libCover, libContain
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Five more own inline currentColor SVGs: pbSend and pbFullscreen for the prompt box (the Generate arrow and the fullscreen button), deckSwap for the keyframe swap button of the reference deck, libCover and libContain for the library modal's cover and contain switch. Drawn by hand into this file; they come from no icon source and no file was copied.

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

### src/ui/prefs-dialog.ts · strategyRow, styleRow
- refers-to: src/ui/prefs-dialog.ts :: PreferencesDialog.strategyRow, loadStrategy, saveStrategy, styleRow
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The strategy select reads and writes `/api/settings` (the engine owns it, the window keeps no copy), is disabled while a save is in flight or when the engine does not answer (with a note saying so), and calls `promptStore.replan()` after a save so open pages ask the planner again. A failed save puts the select back to the last value the engine confirmed and toasts the engine's message. The three choices are worded by what they do to a value the model does not offer (next higher, next lower, stop). The picker layout select writes the same `formcraft.pickerStyle` key the picker reads on open; the key string is repeated here because the picker does not export it. Images per run, the costly check and Enter to generate already existed as fields wired into the preference sync; they are now placed in their groups (a Behavior group for Enter to generate, a Generation group for images per run, the costly check, the mismatch strategy and the picker layout).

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

### src/ui/panels/connections.ts · KeyRow.check
- refers-to: src/ui/panels/connections.ts :: KeyRow.check, KeyRow.submit, KeyRow.remove
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Test calls `POST /api/keys/{provider}/check` through `checkKey` and reports the engine's message in the section note (or a plain fallback when the message is empty). It is enabled only when the key is set and is disabled while any key action is running, like Save and Forget. Save and Forget call `models.refresh()` after the engine confirms, so rows in every open picker move between Add your fal key and a price without a reload. Test does not refresh the catalogue because it changes nothing the catalogue shows.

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

### src/ui/job-toasts.ts · work names for gen.* kinds
- refers-to: src/ui/job-toasts.ts :: WORK, workName
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The engine's generation jobs have the kinds `gen.image`, `gen.video`, `gen.audio`, `gen.mesh` and `gen.splat`, but `WORK` was keyed `image`, `video`, `audio`, `object` and `world`. An unknown kind falls through `workName` to the capitalised fallback, so the toasts read "Gen.image finished" and "Gen.image: fal declined this request" (found while checking the create pages). `WORK` now also names the five engine kinds (Image generation, Video generation, Audio generation, 3D object generation, World generation) and the older plain keys stay. The toast keys, timings and texts are unchanged.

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

## engine/models.ts, engine/labels.ts (v0.2.0) {#v020-models}

### engine/models.ts · ModelStore
- refers-to: engine/models.ts :: ModelStore, models
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One store holds the catalogue the engine serves at `/api/models`; the window never keeps a copy of its own. Ids are matched through `norm` (trim, lower-case, dots and underscores to hyphens) so a saved id from an older build still resolves. `list(page)` is cached per page and sorted by a short popularity list of public family names, then newest release, so the picker order is stable between loads. `apply` compares a JSON signature per selected model before and after a reload and emits `selected` only for a page whose selected model actually changed; a key save that only flips `available` therefore repaints rows but does not make the options bar rebuild or the prompt box reset. A failed first load raises one keyed error toast with Retry and leaves `failed` true so the picker can show its own state; a failed refresh after a good load keeps the old list and only logs. The store imports the toast module (an engine file importing a UI file) because the toast is the only user-visible channel for a load failure and no other module owns the first load; this is the one place the engine layer reaches up and it is read-only (no DOM is touched here).

### engine/models.ts · reconcile
- refers-to: engine/models.ts :: reconcile, settle, fallbackOf, nearest, fitNumber
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Switching model keeps what still makes sense and drops the rest. An enum value the new model does not offer falls back to that model's default; `durationSec` first snaps to the nearest offered value, a tie going to the higher one (10 s on a model with 4, 6, 8 becomes 8, 5 s between 4 and 6 becomes 6). Int and number options clamp to min and max and snap to step. `requires` removes an option whose gate is not met after the first pass. An option with no default is omitted, never invented: unset means Auto, Random or Default to the planner, which then leaves the provider field out. `count` is the one exception and always has a value (its min). A `required` enum with exactly one value and no default selects that value so the user is not asked to choose among one. `setModel` on the options bar never fires `onChange`; the caller reads `values()` after it.

### engine/models.ts · missing
- refers-to: engine/models.ts :: missing
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Catalogue amendment: `required: true` on an option means the request is refused with no value. `missing(model, values)` returns the keys of required options that are live (their `requires` gate is met) and have no value after reconcile; the options bar exposes it as `missing()`, and `reveal()` focuses and opens the first pill marked as needed so Generate can send the user there instead of failing silently. Required options never get an Auto, Random or Default entry in their menu, and their pill reads Choose until set.

### engine/models.ts · promptNeed
- refers-to: engine/models.ts :: promptNeed
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Catalogue amendment: a route may say `prompt: false`. `promptNeed(model, present)` answers `none` when the model takes no prompt field, `optional` when every route that matches the current input counts takes no prompt (or the model prompt is optional), otherwise `required`. The orchestrator asked for the "every matching route" rule rather than "first matching route"; the planner itself takes the first match, so the two differ only when a prompt-less route is followed by a later matching route that does take one, and the window then errs on the side of asking for a prompt. Input counts are passed in by the prompt box (`{ referenceImages: 2 }`); a `when` key that is not an input of the model is ignored.

### engine/labels.ts · valueLabel
- refers-to: engine/labels.ts :: optionLabel, unsetLabel, valueLabel, priceText, priceSummary
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Labels are derived from the option key and the raw value so the catalogue files stay free of display text: resolutions keep their own case (1K, 720p), ratios stay `16:9`, durations read `5 s`, quality words are title-cased, musical keys read `C minor`, mesh and image formats are upper-case, booleans read On and Off. A model may override one value's text through `labels` on the option. `unsetLabel` gives Random for a seed, Auto for aspect, resolution, duration, bpm and key, and Default for everything else; with `required` it gives Choose. `priceSummary` writes the per-unit line shown in picker rows (`from $0.15 per second`): it says `from` when the price varies by option or has a conditional surcharge, and `price not published` when the catalogue holds null. `priceText` is the one-line estimate for a planned request and says `about $0.30`, `free` or `price not published`. All text is English here and the UI passes it through `t()` at the point of use.

---

## engine/prompt-store.ts, engine/handoff.ts (v0.2.0) {#v020-store}

### engine/prompt-store.ts · promptStore
- refers-to: engine/prompt-store.ts :: promptStore, PageState, StateKey
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The state of a create page lives in a DOM-free store so a handoff can write a page that has not been shown yet and so the page controller never has to be reachable from other modules. `get` returns a clone, so no caller can mutate the store by accident. `patch(page, patch, source)` emits the changed keys when the source is `ui` (the page reporting its own edits) and every patched key for any other source: a handoff or a recreate that sets the same text twice must still make the page repaint, while the page echoing its own box back must not loop. State is session only on purpose: prompts are not persisted to disk, so a closed window never leaves a prompt behind and no key or reference id is stored anywhere but memory. `replan` is an event with no payload; the Preferences strategy select calls it so every visible page asks the planner again after the choice that changes its answers.

### engine/handoff.ts · go, recreate, makeVideo
- refers-to: engine/handoff.ts :: toImage, toVideo, toAudio, recreate, makeVideo, modeOf
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A handoff writes the destination state first and activates the page second, so the page already holds the new prompt, references and model when it becomes visible and nothing flashes the old content. `recreate` reads a request as the engine stored it (`payload.request` on the job), cleans the media map to string ids and arrays of string ids only, derives the input mode from the key names (any `reference*` key means reference mode), and returns `modelFound` so the page can say the original model is no longer offered while still restoring prompt, options and references. `makeVideo` keeps the current video model when it takes a start frame, then falls back to the default video model if it is available and takes one, then to the first available model that does; this makes the button work from a fresh session without forcing a model the person did not choose.

---

## ui/create/* (v0.2.0) {#v020-create}

### ui/create/page.ts · CreatePage
- refers-to: ui/create/page.ts :: CreatePage
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Built once per page and patched in place; nothing here rebuilds DOM after construction. The model store is the only owner of which model a page uses: the page selects through `models.select` and reacts to the store events, with an `applying` flag so its own writes do not echo back. If a handoff arrives before the catalogue is loaded the model, options, media and mode keys are parked in `deferred` and applied on the first store event. The root carries `is-settling` (visibility hidden) until the catalogue has loaded or failed, or 1.5 s have passed: without it the deck and option pills appear a frame after the first paint and the box grows upward, which measured 0.04 layout shift; with it the shift is 0. The bottom clearance is measured from the dock (box plus switcher) by a ResizeObserver and written to one custom property, which both the head and the feed read; the feed gets the same value plus a fixed air margin so its last item always clears the box. Planning is debounced 250 ms, every request is aborted when a newer one starts and answers are ignored unless their sequence number is current; the plan is reused by Generate only when its request signature still matches, otherwise Generate plans once more before sending. Fixable problems (`errors`) disable Generate and show the first message in the hint; a missing key, a required option the person has not chosen and a missing provider key do not disable it, because pressing the button then explains the next step (toast with an Open Preferences action, or the options bar reveals the missing choice). Blank text is allowed exactly when `models.promptNeed` is not `required` for the current references, which makes the default video model and Make video work without typing. The costly check opens only when `prefs.confirmCostly` is on and the estimate is $1.00 or more. The request id is reused while the outcome is uncertain (network error or 5xx) so a retry after a lost response replays on the engine instead of creating a second job; it is dropped after any answer that says the request was refused. After a send the page asks `jobs.resync` once after 400 ms when a returned job has not arrived over the event stream, so the card is never later than about a second. On a 409 `provider_not_configured` the page also refreshes the model store so the hint and the picker rows catch up with the engine.

### ui/create/page.ts · onFeedAction, recreate
- refers-to: ui/create/page.ts :: CreatePage.onFeedAction, CreatePage.recreate, CreatePage.open
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Recreate reads the job request (`payload.request`) of the card, or fetches the job when only the media is known, and falls back to the media prompt when no request was stored. Open passes the feed's finished items to the lightbox so arrow keys walk the same list the person is looking at; the lightbox actions map to the same handlers as the card actions. A "reveal in folder" action is not offered: the engine has no reveal route yet.

### ui/create/page-switcher.ts · PageSwitcher
- refers-to: ui/create/page-switcher.ts :: PageSwitcher
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The switcher sits under the box so it keeps one screen position on every page (the box grows upward, the switcher does not move). Phase 8 pages are `aria-disabled`, dimmed and carry a visible tag, and never activate. The same row is added to the two placeholder pages, otherwise a remembered Object or World page (restored from the saved studio state) would strand the person with no way back except the studio switcher.

### ui/create/index.ts · mountCreatePages
- refers-to: ui/create/index.ts :: mountCreatePages
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Runs once from `startApp` (see the app.ts entry): after the shell is built and before the first paint is revealed, which holds because `revealApp` waits for fonts. A second call does nothing. Each page's root replaces the placeholder in its page slot with `replaceChildren`, so there is no frame with both.

### ui/create/mode-switch.ts · ModeSwitch
- refers-to: ui/create/mode-switch.ts :: ModeSwitch
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Offered only when `models.inputModes` reports both a keyframe shape and a reference shape for the model (for example Seedance 2.5, Veo 3.1, Wan 3.0); for a model with one shape the control stays hidden and the mode is forced to that shape. It reuses the `.fc-seg` look from the picker stylesheet and only adds the chosen-state accent in `create.css`.

### ui/create/* · found while checking, not fixed
- refers-to: ui/create/page.ts; ui/feed/card.ts; backend library
- kind: todo
- logged: v0.2.0 · 2026-11-01

- Identical bytes from a provider are stored once by the library, so two runs that return the same file show one card; the scratch mock had to vary its video bytes to show two. Real providers return distinct files.
- The feed card changes a few pixels while a job moves from queued to finished (0.005 layout shift per run, inside `.fc-stage`, `.fc-clock`, `.fc-foot`, the feed's elements).
- A third finding, the job toasts reading "Gen.image finished", is fixed: see the job-toasts entry in the gap closing section.

---

## ui/feed/* (v0.2.0) {#v020-feed}

### ui/feed/feed.ts · Feed (slots)
- refers-to: ui/feed/feed.ts :: Feed, Slot, slotsForJob, slotForMedia, bind, settle, adoptResults; ui/feed/model.ts :: slotCount, sameRun
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The feed owns one `Card` node per slot, never per state. A slot starts as a pending card keyed `j:<jobId>:<i>`; when the media arrives (library event, job results, or a resync) `bind` re-keys the same slot to `m:<mediaId>` and repaints the same node, so a finished result replaces its pending card in place with no node churn and no move. The number of slots for a job is `ceil(options.count / sameRunSiblings)`, where siblings are jobs of one kind, model and subscriber, with the same prompt, created within 3 s of each other (the engine may send one job per image or one job for a batch; both give the right number of cards). If a job returns fewer results than slots the spare slots are removed; if it returns more, the extras are inserted after the last slot of that job. Only the first slot of a job shows prompt, model and Cancel; the others show the chip "2 / 4".

### ui/feed/feed.ts · placeColumn, relayout
- refers-to: ui/feed/feed.ts :: placeColumn, placeTopGroup, relayout, measure, MIN_COL_W; styles/feed.css :: .fc-grid, .fc-col
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Masonry is real column elements (six pooled `.fc-col`, `--fc-cols` says how many are shown), not CSS columns, because CSS columns reflow every card when anything is added. A card is placed once: at the bottom in the shortest column (virtual height `1/ratio + gap`), and a top arrival goes to the column whose top card is oldest (ties: the shorter column), below the leading run of the same job. A card changes column only when the column count changes or the view switches. `MIN_COL_W` is 280 px: at 210 the 1360 px window showed six columns and the 16:9 pending cards were too short to hold state text, prompt and Cancel; at 280 it shows four.

### ui/feed/feed.ts · canAdmit, arrive, hold, release, park, unpark
- refers-to: ui/feed/feed.ts :: canAdmit, arrive, hold, release, park, unpark, busy, visibleHeld, scrollToTop, paintNew
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Arrivals at the top (new jobs, new generated media) are admitted only when the view is at its origin (`scrollTop <= 1`); otherwise they wait in `held` behind the "N new items" button, as the library does, and scrolling back to the origin releases them on its own (not under reduced motion, where only a click or `scrollToTop()` releases). Under reduced motion even at the origin only active jobs are admitted. Arrivals are never applied while a glide is running: they are parked (held, not counted by the button) and admitted together in one glide after the running one ends plus 80 ms (`GLIDE_SLACK_MS`). Reason, measured: Chrome counts a layout move of a node that already carries a running transform animation, even when a new inverse transform hides it. A page with six boxes, the first insert animated and a second insert 150 ms later gave layout shift 0.0643 with either cancel-and-replace or an additive animation, and 0.0000 when the second insert waited for the first to finish. With three jobs sent 120 ms apart at 4x CPU throttle the feed went from 0.42 to 0.005 after parking. `scrollToTop()` scrolls instantly and releases everything, so the create page calls it after Generate.

### ui/feed/feed.ts · glide
- refers-to: ui/feed/feed.ts :: glide, gliding, GLIDE_MS, FADE_MS, GLIDE_CAP
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Structure changes (insert, remove, bind with a ratio change) run inside `glide`: measure every card, cancel the glides still running, mutate, then give each card that moved on screen a 220 ms transform animation from where it was seen to where it is, and new cards a 180 ms fade. It is skipped under reduced motion, when the feed is hidden, and above 600 cards. Cancelling first matters: measuring is visual (it includes the running transform), so the new inverse starts exactly where the card was drawn; before this was done a retry produced a visible jump and layout shift 0.032, afterwards 0.

### ui/feed/model.ts · jobProgress, usually; ui/feed/feed.ts · status
- refers-to: ui/feed/model.ts :: jobProgress, usually, queuePosition, stageOf, expectedSec; ui/feed/feed.ts :: status, tick
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The spec rows describe a capped made-up percentage; the build brief overrides that. A determinate bar and a percent appear only when the job is `running` and `progress` is a finite number. Otherwise the card shows the state (waiting in queue with the position, uploading, generating, saving), the elapsed time counted from `createdAt`, and "usually about N s" from `payload.expectedSec`, with an indeterminate bar. The hint is replaced by "taking longer than usual" once elapsed passes `max(1.5 x expected, expected + 20 s)`. Texts are patched once a second by `tick`; the clock uses tabular figures and the hint line has a reserved height so the card never changes size.

### ui/feed/card.ts · fc-fail (failed buttons)
- refers-to: ui/feed/card.ts :: SHELL; styles/feed.css :: .fc-fail, .fc-actions, .fc-state
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Retry, Recreate and Dismiss live in their own `.fc-fail` row inside `.fc-state`, not in the hover `.fc-actions` pill. With one shared container the pending-to-failed flip moved the container from the top right corner to the middle of the card and pushed the foot up (layout shift 0.0069 for two cards, 4x throttle); with two containers the same flip measures 0.0007. On wide failed tiles the prompt line is hidden and the message is clamped to two lines so a 21:9 card (about 136 px) still fits message and buttons.

### ui/feed/feed.ts · afterThumb, posterReady, pumpPosters
- refers-to: ui/feed/feed.ts :: afterThumb, posterReady, pumpPosters, posterDelay; ui/feed/card.ts :: reload, onThumb
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A video thumbnail the engine could not make yet comes back as a placeholder without `immutable` in `cache-control`. After the first thumb load (only the first: `onThumb` passes `first`, because the re-check of the plain URL after a reload read the cached placeholder and looped) the card is queued for a re-check with `r=<n>` cache busting: every 5 s for 2 minutes, every 15 s up to 10 minutes, every 60 s up to an hour, then it stops; it pauses while the document is hidden and is pulled forward 1 s after the tab returns. When the thumb is real, `reload` swaps the image source in place (same box, so layout shift 0). Checked with three videos whose thumbs turned real after 9 to 11 s: 2 or 3 polls each, one swap each.

### ui/feed/feed.ts · perform, retry, appeared
- refers-to: ui/feed/feed.ts :: perform, cancel, dismiss, retry, appeared, deleteMedia, copy; ui/feed/feed.ts :: FeedAction, FeedItem
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The contract lists nine actions. The feed performs six itself because every page would repeat the same code: cancel (`jobs.cancel`, the button shows "Cancelling" and ignores a second click), dismiss (`jobs.dismiss`), retry (`generate()` with a new `clientRequestId`, then `scrollToTop()`, then dismiss of the old job once the new job's card exists or after 2.5 s), download (`saveMedia`), delete (`confirmAndDelete`) and copy-prompt (clipboard with a toast). It forwards `recreate`, `make-video` and `open` to `onAction`; for a failed card `recreate` passes `{ job }` with no media. `open` also marks the card as last viewed.

### ui/feed/feed.ts · finished, markViewed, setClearance
- refers-to: ui/feed/feed.ts :: finished, markViewed, setClearance; ui/feed/prefs.ts :: lastViewed, rememberViewed
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Three methods beyond the contract. `finished()` returns the finished media in feed order for the lightbox (open at the clicked index, step in feed order). `markViewed(id)` sets the "Last viewed" marker when the lightbox steps to another item (stored per page under `formcraft.feedViewed`). `setClearance(px)` sets `--fc-feed-clear`, the bottom padding that keeps the last card above the floating prompt box; a page can also set the variable itself. `feed.el` is the scroll container and needs a definite height.

### ui/feed/card.ts · audio mini player
- refers-to: ui/feed/card.ts :: toggleAudio, stopAudio; ui/media/audio-player.ts :: trackPlayback
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Audio cards carry a small play button, a scrub track and a time label, built in the card so no waveform is decoded for a whole page of audio files. The card's `<audio>` element joins `trackPlayback` from the audio player module, so starting it pauses the lightbox player and the other way round, and the feed keeps its own one-at-a-time rule for its cards.

### styles/feed.css · isolation, toolbar, reserved bar
- refers-to: styles/feed.css :: .fc-feed, .fc-top, .fc-body, .fc-bar, .fc-meta
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`.fc-feed` is an isolated stacking context so its `--z-raised` card layers cannot leak into the page; the sticky toolbar uses `--z-selected` to stay above them, and `.fc-body` reserves the toolbar row at its top so Cancel buttons never sit under it. The progress bar of a pending card keeps its 4 px row (opacity 0 when there is nothing to show) so a bar appearing does not move the prompt above it.

### ui/feed/feed.ts · known limits
- refers-to: ui/feed/feed.ts :: removeSlots, libraryMedia
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Removing a card that is far above the viewport (a delete from another window) lets the visible cards of that one column glide up by the removed height; there is no scroll compensation because the other columns do not move. A result whose real ratio differs from the requested one by more than 6% changes its card height once, when it arrives (for example an "auto" ratio request). The feed lists `listMedia({ kind, source: 'generated' })` and relies on the engine's `source` and `jobId` filters (see the media list filters entry in the engine log); before those routes existed it was driven with `wait` and `import` jobs that carry `payload.page`, `label`, `expectedSec` and `request`, and with route mocks for the generation job shape.

---

## ui/library/library-modal.ts (v0.2.0) {#v020-library}

### ui/library/library-modal.ts · LibraryModal
- refers-to: ui/library/library-modal.ts :: LibraryModal, openLibraryPicker, openLibraryBrowser, PickerOptions
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One lazy singleton `LibraryModal extends Dialog` serves both the picker (kinds, max, excluded ids; resolves with the chosen `Media[]`) and the browser (no selection cap, delete available), so there is one grid, one set of prefs and one live-event subscription. It is built on the first open and kept; later opens patch the title, tabs and selection state. Picker mode shows the n/max count, disables tiles already in the deck (`is-added`) and hides tabs for kinds the caller does not take. Preferences (show uploads, columns 3 to 12, cover or contain) are stored under `formcraft.library.*` keys, every read and write inside try/catch.

### ui/library/library-modal.ts · Pager
- refers-to: ui/library/library-modal.ts :: Pager, LibraryModal.load
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The All tab merges per-kind streams (images, video, audio, 3D, other) k-way by creation time into pages of 100, so paging is correct without the engine needing a merged listing. Items are appended in the order the merge yields them and are never re-sorted afterwards: a re-sort with a different tie-break than the server's swapped tiles created in the same millisecond after each page and made the grid move under the pointer. The end line stays hidden until there is at least one item so the first load does not shift it. A server-side `source` filter is used for the show-uploads switch, with a client-side filter as the fallback.

### ui/library/library-modal.ts · LibraryModal.canInsert
- refers-to: ui/library/library-modal.ts :: LibraryModal.onEvent, LibraryModal.flush, LibraryModal.ingest, LibraryModal.canInsert, LibraryModal.insert, LibraryModal.release
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Live arrivals (`added` events) are held behind an "N new item(s)" button in the selection strip and merged only on click, unless the grid is empty. A first version glided new tiles in with FLIP; it looked right frame by frame but Chromium still reports the reflow, and a tile arriving while someone aims a marquee or a click is the worse failure, so arrivals never move the grid on their own. Removals from other windows do apply live, and the tiles after the removed one reflow; that is accepted.

### ui/library/library-modal.ts · LibraryModal.marquee
- refers-to: ui/library/library-modal.ts :: LibraryModal.beginDrag, LibraryModal.moveDrag, LibraryModal.capture, LibraryModal.tick, LibraryModal.endDrag, Drag, Cell
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Rubber-band selection records every tile's rectangle in scroll-content coordinates at pointer down (`Cell`), so the hit test is plain arithmetic while the grid scrolls underneath, and an edge auto-scroll zone keeps extending the box during a drag. Shift or Ctrl adds to the base selection. The pointer maths divides by the zoom factor `k`. In picker mode the selection is capped at max and a drag stops adding at the cap.

### ui/library/library-modal.ts · LibraryModal.focusout
- refers-to: ui/library/library-modal.ts :: LibraryModal constructor focusout handler
- kind: rationale
- logged: v0.2.0 · 2026-11-01

When a focused control inside the modal becomes hidden (the Delete button when the selection empties), the browser drops focus to the body and the dialog's Escape handler, which listens inside the dialog, stops hearing keys. A `focusout` handler on the root moves focus back to the scroll area when focus left to nothing, so Escape keeps closing the modal. The grid key handler is named `onGridKey` because `Dialog` already owns a private `onKey` and TypeScript rejects the shadow.

### styles/library-modal.css · .cv-dialog.fc-lib-dlg
- refers-to: styles/library-modal.css :: .cv-dialog.fc-lib-dlg
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`Dialog` writes `--cv-dialog-w` inline and the base dialog rule sets a `min-width`, which held the modal wide at UI zoom 125 percent. The modal rule sets `min-width: 0` and sizes itself with `calc(100vw / var(--cv-zoom, 1) - 48px)` because `100vw` and `100vh` are not pre-divided by the root `zoom`. Date group headers are sticky at `--z-selected`, the marquee and check marks use `--z-raised`, and no new z-index token was needed.

### engine behaviour · unreadable files import as kind other
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck.upload; backend library import route
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Observed against the engine on a scratch data folder: importing a `.jpg` of garbage bytes or a `.txt` returns a normal item with `kind: "other"` and `mime: "application/octet-stream"`; it does not fail. The deck drops such a card with a short note naming the file. The library grid shows these items under All with the generic file glyph. If the engine later rejects unreadable image, video and audio files at import, the deck check becomes a harmless second line.

---

## ui/lightbox/lightbox.ts, ui/media/audio-player.ts (v0.2.0) {#v020-lightbox}

### ui/lightbox/lightbox.ts · openLightbox
- refers-to: ui/lightbox/lightbox.ts :: openLightbox, Lightbox, ImageView, VideoView, AudioView, CardView
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One window is built on first open and kept; every later open or step patches it in place. Views are created once per kind and reused, so stepping through a run of images swaps the source of the same node and never rebuilds the stage. The image box is reserved before any bytes arrive: the stage-fit scale comes from the dimensions the library already holds, the thumbnail fills the box first and the full image fades over it when decoded, so the box rectangle does not change while loading. The window is not a modal: it uses `--z-temp`, no new token was needed, and the keyboard listener is a document capture listener that acts only while focus is inside the window or on the body, so the prompt box and dialogs keep their own keys.

### ui/lightbox/lightbox.ts · ImageView
- refers-to: ui/lightbox/lightbox.ts :: ImageView
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Zoom and pan are one transform, `translate(calc(-50% + tx), calc(-50% + ty)) scale(s)`, on an element centred in the stage, so fit, zoom about the cursor and pan clamp share one formula and nothing reads layout while moving. Zoom steps by 1.5 and is clamped between the fit scale and a ceiling; at the fit scale the pan offset is forced to zero. The zoom bar is revealed by hover or focus (opacity transition) instead of sitting over the image, because a permanent bar covered the lower edge of a fitted image.

### ui/lightbox/lightbox.ts · clampRect, fitRect
- refers-to: ui/lightbox/lightbox.ts :: clampRect, fitRect
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Move keeps at least 96 px of the title bar inside the viewport (`GRAB`) so the window can always be pulled back. `fitRect` additionally shrinks a stored or resized rectangle to the current viewport, and runs on open, on window resize and on restore from maximize, so a window saved on a large display never opens partly outside a small one. Size and position persist under `formcraft.lightbox` in a try/catch; a failed read falls back to the 1200 by 760 default.

### ui/lightbox/lightbox.ts · peek
- refers-to: ui/lightbox/lightbox.ts :: Lightbox.peek
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Below 760 px of window width the info panel becomes an overlay. The overlay is off on every fresh open (`peek` is reset), and the info button toggles it, so a narrow window opens on the media, not on the prompt text.

### ui/lightbox/lightbox.ts · Up and Down
- refers-to: ui/lightbox/lightbox.ts :: Lightbox.onKey, Lightbox.goGroup, Lightbox.drop
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Left and Right step one item. Up and Down jump to the first item of the previous or next job group, so a run of four images from one generation is one stop and the next generation is the next stop. Escape closes, plus and minus zoom and 0 fits (image view only), I toggles the info panel. The key listener ignores typing targets other than Escape and acts only while focus is inside the window or on the body. Remote deletes arrive as library events; the lightbox removes the item itself, steps to the neighbour and closes when the list is empty, so a caller never has to refresh it.

### ui/lightbox/lightbox.ts · onAction
- refers-to: ui/lightbox/lightbox.ts :: LightboxOptions, LightboxAction, Lightbox.fire, Lightbox.copyPrompt
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The lightbox owns no action logic. The caller passes the list of actions it supports and one `onAction(action, media)`. Recreate, make video, download, show in folder and delete show only where they apply to the item's kind and source. Copy prompt is the exception: the lightbox copies the prompt text itself and toasts the result, unless the caller lists `copy-prompt`, in which case the caller is called instead. Actions that start new work (recreate, make video) close the lightbox after the callback returns, because the feed behind it is where the new job appears.

### ui/lightbox/lightbox.ts · CardView
- refers-to: ui/lightbox/lightbox.ts :: CardView
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Model and splat media (and any other kind with no viewer) show a plain card with the kind glyph, the name and, for model and splat, the line "Preview arrives with the 3D tools". The 3D viewer, splat renderer and 3D upload rows belong to Phase 8; the card keeps the info panel, strip and actions working for those kinds meanwhile.

### ui/media/audio-player.ts · peaks
- refers-to: ui/media/audio-player.ts :: loadPeaks, AudioPlayer
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The file is fetched once and decoded through one shared `OfflineAudioContext(1, 1, 8000)`: a low rate keeps decode time and memory small, and 1024 peaks are enough for any bar count the player draws. Peaks are cached in a Map used as an LRU capped at 1024 entries, and a request for a source already decoding joins the in-flight promise, so two players on one file decode it once. Files over 48 MB skip decoding and draw plain bars, and so does any decode failure, so the player is always usable. The HTML audio element owns playback and the clock; the canvas only paints. Bars blend from the placeholder pattern to the real peaks over 240 ms so the waveform area never jumps from empty to full.

### ui/media/audio-player.ts · trackPlayback
- refers-to: ui/media/audio-player.ts :: trackPlayback
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One module-level set holds every registered media element; a `play` event on any pauses the rest. It is exported so the lightbox video view, the feed cards and any later player register with the same call and the rule holds across the whole window, not per component. The returned function unregisters; destroy paths call it.

### styles/lightbox.css · audio player rules
- refers-to: styles/lightbox.css :: .fc-ap
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The audio player has no stylesheet of its own: its rules are in `lightbox.css`, and `audio-player.ts` imports that file so any host gets them. The time label has a fixed minimum width and the volume range a fixed width, so the clock changing digits never moves the bar.

---

## ui/prompt/model-picker.ts, options-bar.ts, pick-pop.ts (v0.2.0) {#v020-picker}

### ui/prompt/pick-pop.ts · PickPop
- refers-to: ui/prompt/pick-pop.ts :: PickPop, closeActivePop, zoomOf
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Every popover in the prompt area is one class so they behave the same: `position: fixed` in `#overlay-root` at `--z-context` (above dialogs, so the picker still works when opened from one), glass tokens, no layout contribution. Built once and appended on first open, afterwards only hidden and shown, so opening never creates nodes. One open at a time through a module-level `active`. Placement prefers above the anchor (the prompt box sits at the bottom of the window), flips below when there is no room, clamps to 8 px from the viewport and pins `--fc-pop-room` so a filtered list does not resize the popover. The root element carries a CSS `zoom` for the interface-scale preference; measured in Chromium, rectangles come back in visual pixels (css pixels times zoom) while `style.left` and `style.bottom` are in css pixels, so `place()` divides every length it writes by the zoom and multiplies the margins it reads by it. A requestAnimationFrame loop re-places only while open and writes styles only when the rounded signature changes. Tab cycles inside the popover, Escape closes and returns focus to the anchor, and a capturing pointerdown outside closes it.

### ui/prompt/model-picker.ts · ModelPicker
- refers-to: ui/prompt/model-picker.ts :: ModelPicker, STYLE_KEY, GROUP_FROM, entries
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The pill has a fixed width (`--fc-mp-w`, 184 px) so no model name, Loading models or Models unavailable ever moves the options beside it; long names truncate with an ellipsis and the full name is in the title. Rows are created once per model id and patched (`paintRow`) on every catalogue change, so a key save flips Add your fal key to the price in place with no row rebuilt. Lists of 8 or more models show family headers, with a By family and Flat switch in the footer; the choice lives under `formcraft.pickerStyle` (read on each open so a Preferences control can change it) and older-tier models always sit under one Older models header. Fewer than 6 models hide the search box and the list takes type-ahead instead (letters typed within 700 ms extend one prefix). Choosing a model whose provider has no key is allowed: the pill turns its glyph to the warning colour and the row carries an Add your fal key button that opens Preferences on the Connections section through `hooks.openPreferences('connections')`. `hooks` is imported from `app.ts`; the cycle app.ts, model-picker.ts is safe because `hooks` is only read inside event handlers, never at module load. The popover height is pinned while filtering and the filter only toggles `hidden` on existing rows.

### ui/prompt/options-bar.ts · OptionsBar
- refers-to: ui/prompt/options-bar.ts :: OptionsBar, Stack, OWNED, FITS, claimed
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The bar is built once with every pill kind in a fixed order and each `sync()` only patches visibility, text and classes from the current model and values. A pill is shown only when the model has the option, its `requires` gate is met and its shape fits the control (`FITS`): a durationSec that is an int range gets the slider, an enum gets the same slider over its sorted values (ticks placed by index, so 4, 5, 6, 8, 10, 12, 15 are evenly spaced); a `count` int becomes the stepper; two to seven aspect values open as a grid with shape glyphs. Anything not claimed by a pill (including every `advanced` option and any key the catalogue invents) lands in the More popover as a row, sorted by `MORE_ORDER`, with a segmented control for up to 5 enum values and a native select above that, a toggle for bools, a slider with a number box for ranges and a text field or text area for strings. Options without a default carry an unset state (Auto, Random or Default) as a first menu entry or an Auto checkbox next to the number box; the duration slider has an Auto button that keeps its space with `visibility`.

### ui/prompt/options-bar.ts · Stack
- refers-to: ui/prompt/options-bar.ts :: Stack; styles/picker.css :: .fc-stack, .fc-stack-g, .fc-stack-cur
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Zero layout shift when a value changes: each value pill renders its text in a one-cell CSS grid together with an invisible copy of every candidate text (`.fc-stack-g`, `display: contents`, `visibility: hidden`), so the pill is always as wide as its widest possible value and the visible text is one span whose text node is patched. An earlier version kept the current value as one of the candidate spans and moved a class between them; when the current value was not a candidate a span was added and removed on every change, which the browser's mutation log showed as DOM churn, so the current text now has its own span and the candidates change only when the model changes. Measured in Chromium over aspect, resolution, duration, sound and count changes: 0 element nodes added or removed and every pill rectangle identical before and after. The duration readout inside the popover has a minimum width and right alignment for the same reason.

### ui/prompt/options-bar.ts · required options
- refers-to: ui/prompt/options-bar.ts :: paintLab, OptionsBar.missing, OptionsBar.reveal; styles/picker.css :: .is-need, .is-req
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A required option is marked in three places and never silently defaulted: its pill reads Choose with a warning-coloured border, the More pill shows a warning dot when a required row inside it is empty, and the row label carries a small dot (muted when set, warning when empty). The popover offers no Auto entry for it, the duration Auto button is inert, and the number box starts empty with the placeholder Choose. The prompt box blocks Generate on `bar.missing().length` and calls `bar.reveal()` to open the first pill that needs input.

### ui/prompt/options-bar.ts · DurationPill
- refers-to: ui/prompt/options-bar.ts :: DurationPill
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The duration pill carries a timer glyph because an unset duration reads just Auto, which is ambiguous beside the aspect pill. The popover slider moves over indices when the option is an enum (the real catalogue has uneven sets such as 4, 5, 6, 8, 10, 12, 15) and over the value when it is an int range; ticks are drawn for at most 16 steps. A model with a single duration value shows no pill at all, because a control with nothing to choose is noise.

### ui/prompt · checked (picker, options bar)
- refers-to: ui/prompt/model-picker.ts, ui/prompt/options-bar.ts, ui/prompt/pick-pop.ts
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Chromium (Playwright) against a scratch build with `/api/models` mocked from the catalogue data plus ten synthetic video models: picker open, filter, keyboard, flat and grouped, add-key logging, load and failure and retry states, refresh in place; aspect, resolution, duration (keyboard, snapping on model switch), sound, count, More rows, audio lyrics and tuning, required marks, `missing`, `reveal`, `promptNeed`; zoom 1.25 placement (gap 7.5 px = 6 px times 1.25), light theme, 420 px viewport; 0 added or removed element nodes and unchanged pill rectangles over value changes; Test button and `models.refresh()` against mocked key routes. Screenshots are in the scratch folder. `npm run typecheck` was clean for these files at the time; the one error then reported was in `ui/prompt/reference-deck.ts` (`relabelRoot` not exported by `ui/dom.ts`), which is the deck's file and is checked again in the deck section.

---

## ui/prompt/prompt-box.ts, editor.ts, fullscreen.ts (v0.2.0) {#v020-prompt}

### ui/prompt/editor.ts · MentionEditor
- refers-to: ui/prompt/editor.ts :: MentionEditor, raw, plain, chipHtml, tidy, render
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The editor is `contenteditable="true"` with `white-space: pre-wrap`, not `plaintext-only`, because only the true mode lets `execCommand('insertHTML')` place a non-editable chip as one undoable step; Ctrl+Z after a pick or after Backspace on a chip restores it. Everything that could create rich content is cut off at the source: `beforeinput` cancels every `format*` type, lists and links, paste, copy, cut and drop are handled by hand and carry plain text only, and `tidy()` rewrites any foreign element that still slips in (a `div` from a spell-check replacement, say) by re-rendering the plain text and putting the caret back by character index. The stored text is plain with `@Label` for each chip; `raw()` serialises the DOM (text nodes, chips as `@label`, `br` as a newline) and `plain()` strips the one trailing newline Chromium keeps as a placeholder at the end of a pre-wrap editable. `render()` adds that newline back when the text ends with one, so the last empty line is real and the caret can sit on it.

A zero-width space is the only caret landing spot Chromium accepts before a leading chip and after a trailing chip, so `render` and `convertAll` add one there; `raw()` removes it and a non-breaking space becomes a plain space, so neither ever reaches the stored text or the counter. The source writes both characters through `String.fromCharCode` constants because a literal in the file is invisible in review and the Write tool turned escapes into the real characters once.

Newline is the `insertLineBreak` command with `insertText('\n')` as the fallback. Enter is decided on keydown (`keyCode 229` and `isComposing` are ignored, so a candidate-confirming Enter never submits); `beforeinput insertParagraph` is the fallback for virtual keyboards that send no useful keydown, and it inserts a newline, never a submit. A composition suspends every DOM rewrite (no chip conversion, no menu, no `tidy`) until `compositionend`, which is why the IME check in the scratch run kept the chip node identity and showed no menu while `@Im` was being composed.

`edit(fn)` is the re-entrancy guard: our own command calls fire `input` and `beforeinput` synchronously, and without the flag a chip conversion inside an input handler would publish twice and re-open the menu.

### ui/prompt/editor.ts · chipOver, indexAt, caretTo
- refers-to: ui/prompt/editor.ts :: chipOver, replaceChip, indexAt, caretIndex, caretTo, confirmBeforeCaret, convertAll
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Caret positions are kept as an index into the plain text (`indexAt`, `caretTo`), so a re-render or a host `setText` can put the caret back without holding DOM nodes. A chip counts as `@` plus its label.

Found in the Chromium run: after `insertHTML` of a chip plus its trailing character, the browser leaves the caret at the end of the text before the chip, so the next typed word landed in front of the chip ("see and more@Image2"). `chipOver` and `replaceChip` therefore compute the target index before the insert (`indexAt(start) + 1 + label length + trailing length`) and call `caretTo` right after it. The same fix covers a pick from the menu and a typed `@Label` followed by a boundary character.

A typed `@label` becomes a chip when the next typed character is one of space, newline, `. , ; : ! ? ) ] } ' "`, and also on Enter, on blur and on `setMentions`; the match is case-insensitive and the chip takes the canonical casing of the mention. An unknown `@Name` stays text. `convertAll` skips the text node that holds the caret so a half-typed mention is never replaced under the user's hands.

### ui/prompt/editor.ts · mention menu and chip menu
- refers-to: ui/prompt/editor.ts :: MentionMenu, ChipMenu, menu, chips, context, evalMenu
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Both menus are singletons appended to `#overlay-root` with the family `cv-dd-pop` glass and `z-index: var(--z-portal)`, so they open above the fullscreen dialog's scrim (checked: `elementFromPoint` on the menu returns the menu while the dialog is open). Rows select on `pointerup` and `pointerdown` is cancelled, so the editor keeps focus and the caret while the menu is used.

The menu opens when the text before the caret has an `@` whose preceding character is not `[A-Za-z0-9_]` (so `a@b` and email addresses never open it), the query has no newline or second `@`, is at most 40 characters and does not start with a space. Up and Down move, Enter and Tab pick, Escape closes the menu only (the fullscreen dialog stays open on that Escape). With no rows (an unknown query) the menu is closed and Enter is an ordinary Enter.

The chip menu opens on click of a chip: Replace lists the other mentions of the same kind, Preview appears only when the host passed `onPreviewMention`, Remove deletes the chip and one following space through `execCommand('delete')`, so it is undoable. Tone (the colour a chip takes) is the number in the label modulo the palette size for that kind (Image1 and Image6 share a tone), else the order inside the kind.

### ui/prompt/prompt-box.ts · PromptBox
- refers-to: ui/prompt/prompt-box.ts :: PromptBox, makeParts, build, paint, take, setText, setMentions, setLimit, setCost, setHint, setCanSubmit
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The box is built once and every setter patches in place with compare-before-write helpers (`setText`, `setClass`, `setAttr`, `setHidden`, `setStyleVar`). `makeParts()` builds the bar (toolbar spot, cost slot, Generate) and the foot (hint, counter, Clear all) as one unit so the fullscreen frame gets a second identical set that `paint()` keeps in sync; the toolbar and the deck slot are single persistent elements that the options bar and the reference deck mount into once, and fullscreen moves them rather than rebuilding them.

Reserved space: the editor is two lines (44 px) when empty and grows by line to a cap of 88 px; the cost slot is a fixed 116 px (hidden under 640 px width); the foot line is one fixed row whose hint is a single ellipsised line; the counter has a minimum width in `ch` with tabular numbers. The measured run (1360 by 860) showed card, bar, foot, Generate, counter, Clear all, expand tab and fullscreen button at identical rectangles while typing, adding chips, showing a 400-character hint, changing the cost text, going busy and swapping placeholder for text. While lines are added the card grows upward from the bottom edge and the bar, foot and Generate keep their place.

Generate uses `aria-disabled`, never `disabled`, so it keeps focus and can explain itself. Blockers in order: busy (silent), blank (silent), over the limit (toast with the limit, through `tn`), host (`setCanSubmit(false, reason)`: toast with the reason). Its `title` is the host reason when blocked, else `Generate` with `(Enter)` when Enter-to-generate is on. A 400 ms guard after a submit stops a double click or a repeated Enter from sending twice. The box does not set busy itself: the host calls `setBusy(true)` inside `onSubmit` and `setBusy(false)` when the job has been accepted.

The counter counts code points (`Array.from(text).length`), reads `N / max` with grouping, turns `--danger` when over, and shows the infinity sign when `setLimit(null)`. A host `setText` does not emit `input` (the host already knows); typing does. Extras beyond the contract that the create page uses: `on('input' | 'release', fn)`, `setReferenceCount(n)` (feeds the Clear all confirmation), `destroy()`, the `onPreviewMention` option and the exported `PromptCost`, `HintKind` and `Mention` types. The cost text is formed locally (`about $0.30`, `free`, `price not published`) because the box must not import `engine/labels.ts`; the page may swap in `priceText`.

### ui/prompt/prompt-box.ts · onEnter
- refers-to: ui/prompt/prompt-box.ts :: onEnter, prefs cache
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`prefs.enterToGenerate` is read once and cached through `onPrefs`, not read per key press. With it on, a plain Enter submits and Shift, Ctrl, Alt or Meta with Enter insert a newline; with it off, every Enter inserts a newline and only the button submits. On a coarse pointer (`(pointer: coarse)`) Enter is always a newline, because a phone keyboard has no Shift. A plain Enter that cannot submit (blank, busy, host-blocked) is swallowed with no newline and no toast, except over the limit, which toasts: pressing Enter on a prompt that is too long must say why. Checked in Chromium with the preference both ways and with an emulated touch device.

### ui/prompt/prompt-box.ts · setBusy
- refers-to: ui/prompt/prompt-box.ts :: setBusy, BUSY_MS, SUBMIT_GAP_MS, delayedIndicator
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`setBusy(true)` blocks Generate and Enter at once and starts a 10 s timer. When it fires the box releases itself and emits `release`, so a request that never answers cannot lock the prompt for good (the host listens to `release` to drop its own pending flag). The spinner is a delayed indicator: it appears only after 300 ms and, once shown, stays at least 250 ms. A busy period under 300 ms never shows a spinner at all (checked with a mutation observer on the button), and the arrow and the spinner share one grid cell so swapping them moves nothing. The spinner animation is `paused` until `is-pending`.

### ui/prompt/prompt-box.ts · setExpanded
- refers-to: ui/prompt/prompt-box.ts :: setExpanded, readExpanded, writeExpanded, EXPANDED_KEY
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The tab straddling the top border expands the editor to `clamp(viewport height - 700, 120, 500)` pixels, written to the card as `--fc-pb-exp` and recomputed on resize (860 high gives 160, 1400 gives 500, 700 gives 120). The change animates through the Web Animations API on height, min-height and max-height for 180 ms with the family glass easing, and not at all under `prefers-reduced-motion` or `body.animations-disabled`; the card is bottom-anchored so the bar, foot and Generate never move. The state persists in `formcraft.prompt.expanded` (try/catch on both accessors; with storage blocked the box still expands in memory) and is read at construction, so a reload renders expanded on the first paint with no animation. The chevron direction swaps through two always-present icons shown and hidden by class, not by re-rendering.

### ui/prompt/prompt-box.ts · fullscreen
- refers-to: ui/prompt/prompt-box.ts :: openFullscreen, closeFullscreen, buildFullscreen; ui/prompt/fullscreen.ts :: FullscreenEditor
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`FullscreenEditor` is a `Dialog` (so focus trap, Escape, scrim and the registry that `anyDialogOpen()` reads all come for free) at 1120 px wide and the viewport height less 64 px. It holds a second `MentionEditor` and a second bar and foot built by `makeParts()`. On open the text and mentions are copied into it, the persistent `toolbar` and `deckSlot` elements are moved into the dialog (a comment node marks the deck's old place), and the inline card's `min-height` is locked to its current height so the page behind does not jump. On close everything moves back, the lock is released, the inline editor takes the text, and focus returns to the inline editor in a microtask (the Dialog restores its own previous focus after `onClose`, so a synchronous focus would be overwritten). Generate inside fullscreen closes the dialog first and then submits once.

### ui/prompt/prompt-box.ts · plug, guardDrag, onPaste, route
- refers-to: ui/prompt/prompt-box.ts :: plug, guardDrag, onPaste, route, active
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The box owns file drops on a create page (R-PRM-023). Each host (the card, and the fullscreen frame) gets a drop overlay that reads the kinds from the drag items and asks `accepts(kinds)`: green copy cursor and "Drop to add", or red none cursor and "This model cannot use these files". A drop goes through `route`, which hands accepted files to `onFiles` and, for the rest, shows one keyed toast naming the kinds this model takes ("Only videos can be added here.", or "This model does not take reference files."). Unknown kinds (empty MIME while dragging) are allowed through at drag time and judged at drop time.

Two window-level capture handlers back this up. `guardDrag` swallows a file drag that is outside the card and the fullscreen frame while the page is active (the page is visible and no foreign dialog is open), so the shell's own drop overlay and library import do not fire on a create page; a text drag is never touched. `onPaste` routes only files (clipboard images); text is left to the editor's own plain paste. Both step aside whenever `anyDialogOpen()` is true and the dialog is not the box's own fullscreen. The card also stops propagation of pointer, mouse, click, wheel and touch events, and of key events when the target is a typing element, so a shortcut bound to a bare key can never fire from inside the box (verified: window `keydown` count stayed 0 while typing, including in fullscreen).

### ui/prompt/prompt-box.ts · attempt, fail, retry
- refers-to: ui/prompt/prompt-box.ts :: attempt, safe, fail, retry
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Every public method and listener runs inside `attempt`. A throw is logged once (`[prompt-box]`) and shows an inline error with Try again in place of the card's inner content; the outer card, the toolbar and the deck slot stay where they are. Try again rebuilds only the inner DOM, re-attaches the same `toolbar` and `deckSlot` elements (identity kept, so the options bar and the deck keep working), and restores text, mentions, limit, cost, hint, busy and expanded state. Verified by forcing `paint` to throw.

### ui/prompt/prompt-box.ts · setBlankOk
- refers-to: ui/prompt/prompt-box.ts :: PromptBox.setBlankOk, blocker
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Added after the box was first written (three single-region edits in this file by the create page work). The blocker treated a blank prompt as always blocking, which made models with an optional prompt (the default video model, and Make video from an image) impossible to start without typing. `setBlankOk(true)` lets the page declare that blank is acceptable for the current model and references; the default stays false.

### styles/prompt.css · layout, chips, light themes
- refers-to: styles/prompt.css :: .fc-pb, .fc-ed, .fc-pb-bar, .fc-pb-cost, .fc-pb-foot, .fc-mn, .fc-mnm, .fc-cmenu, body.theme-light
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Tokens only (colour, space, radius, shadow, z-index); the card is the family glass (`--glass-bg`, `--glass-border`, `--glass-filter`, `--glass-shadow`) at a 1024 px maximum width. Line height is 22 px; a chip is 20 px tall inside that line, so a line holding chips is exactly as tall as one without (checked: 44 px both ways). Image chips are a pill with a 16 px round thumbnail; video and audio mentions are bold coloured text with no box, so they cost no width beyond the text. Chip text mixes the tone colour 78 percent with the text colour; in light themes it mixes 58 percent so the green and yellow tones stay readable on a cream surface, and the warning hint does the same (the screenshot run showed `--warn` alone nearly invisible on the light card). Every rule that sets `display` has an explicit `[hidden]` rule beside it, because the `hidden` attribute loses to a class that sets `display`.

### styles/tokens.css · mention colours
- refers-to: styles/tokens.css :: --fc-mn-image-1, --fc-mn-video-1, --fc-mn-audio-1
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Ten tones, one set for all themes: image blue, violet, teal, pink, lime; video orange, red, yellow; audio green, cyan. Colour is never the only carrier: image mentions have a thumbnail or a placeholder disc, and every mention keeps its `@Label` text.

### ui/prompt/prompt-box.ts, editor.ts, fullscreen.ts · checked, not tested
- refers-to: ui/prompt/prompt-box.ts, ui/prompt/editor.ts, ui/prompt/fullscreen.ts
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Chromium (Playwright, a scratch page outside the repo mounting the real module through a scratch Vite server): 233 checks in five scripts, all passing at the end of the run: Enter both ways, blocked states, busy and its timeout, limit, cost, hint, Clear all, mention menu and chips, undo, plain paste and copy, IME through the DevTools protocol, expand at four viewport heights with reload and resize, fullscreen with toolbar and deck moves, drag and drop accept and reject, window paste of files, error boundary, language relabel with a registered test table, light theme glance, 420 px phone, blocked storage, and DOM churn outside the editor. `npm run typecheck` clean.

Not tested: WebKit (macOS WKWebView, Linux WebKitGTK) and real Windows WebView2 with a real IME. `execCommand('insertHTML')` with non-editable spans and the caret rules after it are the parts most likely to differ there.

Rule for the popovers that open from the toolbar: they must sit above the fullscreen dialog's scrim (`--z-modal` plus the dialog layer, 1001 for the first open dialog), and they should detect outside clicks in the capture phase because the card stops pointer and mouse events in the bubble phase. `--z-context` is enough and is what the picker and options popovers use; only the editor's own mention and chip menus sit at `--z-portal`.

---

## ui/prompt/reference-deck.ts (v0.2.0) {#v020-deck}

### ui/prompt/reference-deck.ts · ReferenceDeck
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck, DeckOptions, DeckMode
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The deck is built once with five fixed groups (first, last, images, videos, audios) and a mode only decides which are visible, so a mode switch hides and shows nodes and never rebuilds them. Cards live in a uid-keyed node map, which is why a keyframe swap or a move between groups reuses the same DOM node and its loaded preview. Limits come from the model's input limits through `setLimits`, with the spec fallbacks (3, 3, 2 items, 15 s, video MP4 only) when a limit is absent; singular keys (`sourceImage`, `sourceAudio`, `startFrame`, `endFrame`) cap at one and emit a plain string, plural keys emit arrays. In audio mode the image cap is one and audio is capped at 600 s in total; audio and image are exclusive there, and a mixed drop keeps the first kind it sees. `value()` is read-only and `setValue` and `clear` never call `onChange`; user actions call it through one microtask-coalesced, signature-compared queue so a batch of adds is a single change.

### ui/prompt/reference-deck.ts · Gate
- refers-to: ui/prompt/reference-deck.ts :: Gate, uploadGate, previewGate, ReferenceDeck.addFiles
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Dropped files are admitted synchronously (type, size, duplicates, capacity, then a card in its reserved slot with a spinner) so the cards appear at once and in accepted order; extra files past capacity are ignored with one toast. Each file is then imported alone through `importMediaFiles` behind a three-wide gate, and previews are downscaled to 512 px behind a two-wide gate, so ten files never open ten decodes at once and each card finishes on its own. Duration and poster probing of video and audio runs one file at a time so the time budget is spent in the order the user chose; a total-budget overflow is fatal for the rest of the batch. After the engine answers, the card is checked again: a repeated media id is dropped with the already-attached toast, the engine's own duration is the authority for the budget, and a result whose kind differs from the slot's kind is dropped with a short note. That last check exists because the engine imports unreadable or unrecognised files (garbage bytes in a `.jpg`, a text file) as kind `other` with mime `application/octet-stream` rather than failing, so a card would otherwise stay ready with something that is not an image.

### ui/prompt/reference-deck.ts · ReferenceDeck.group slots
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck.makeAdd, ReferenceDeck.makeCard, ReferenceDeck.paint; styles/deck.css :: .fc-deck-cards, .fc-deck-list, .fc-deck-add
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Zero layout shift is done with geometry, not timing. The add card is the first child of its group and is never keyed, and the cards go into an inner `.fc-deck-list` with `display: contents`, so `patchList` (keyed by `dataset.key`, ignoring keyless children) patches only the cards and the add card never moves when a card arrives. Each group reserves its full capacity width through `--fc-slots` (`max + 1` slots, or one when the cap is one) with `width: min(100%, ...)`, so a group that fills up does not push the groups after it, and the seconds line of an omni add card is reserved with `data-time` and `min-height`. A cap-one group hides its add card once filled and the filled card takes the same slot. Card tags are digits only (the full label, such as Image 2, goes in the title and aria-label) because a long label truncated to a lone letter in a 56 px card.

### ui/prompt/reference-deck.ts · ReferenceDeck.drag
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck.onDown, ReferenceDeck.onDragMove, ReferenceDeck.reorderTo, ReferenceDeck.endDrag, ReferenceDeck.onKeys
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Reorder of the images group is a pointer drag with a 6 px threshold, hit-testing the slot rectangles captured at drag start, and a FLIP glide through the `translate` property so the dragged card follows the pointer without touching layout. Pointer and rectangle maths divide by `k = rect.width / offsetWidth` so it stays right under the root UI zoom. Window listeners carry the drag so leaving the deck does not drop it, Escape cancels and restores, and a click that follows a real drag is swallowed so a drag never opens the preview. Alt+Arrow reorders from the keyboard and keeps focus on the moved card; Delete removes the focused card. Known note: Chromium's layout-shift observer ignores an element's own transform changes, so a FLIP glide that is visually held on its first frame is still reported as the layout move; the in-test shift log therefore attributes only input-driven moves (drag, remove, mode switch) and those are accepted.

### ui/prompt/reference-deck.ts · ReferenceDeck.preview
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck.preview; ui/lightbox/lightbox.ts :: openLightbox
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The preview is the shared lightbox opened with `actions: []`, not a deck-private dialog, so images, video and audio get the same viewer, stepping and info panel as the rest of the app. The deck's own preview CSS was removed once this was settled.

### ui/prompt/reference-deck.ts · AddMenu
- refers-to: ui/prompt/reference-deck.ts :: AddMenu, menu
- kind: rationale
- logged: v0.2.0 · 2026-11-01

One Upload and From library menu is built on first use, mounted in `#overlay-root` at `--z-context`, and moved between add cards instead of one menu per group. It places itself with zoom-aware rectangle maths, supports arrow, Home, End, Enter and Escape, closes on outside press, and returns focus to the add card that opened it. A full group never opens it; clicking a full add card toasts the cap instead.

### ui/prompt/reference-deck.ts · ReferenceDeck.setValue
- refers-to: ui/prompt/reference-deck.ts :: ReferenceDeck.setValue, ReferenceDeck.hydrate, ReferenceDeck.accepts
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`setValue` shows ready cards at once from the ids alone, then `hydrate` looks each id up for its name, kind and duration and fills the card in place; an id the library no longer has (404) is dropped and, being a real change to what will be sent, that drop does call `onChange`. A library `removed` event splices the matching cards out of their lists as well as detaching them, because detaching alone left stale entries in `value()`. `accepts()` is the prompt box's drop test: it answers false for known non-media top-level types (3D mime types among them) and true for an empty or unknown type, since a dropped file with no type is more often an image than not.

### styles/deck.css, ui/prompt/reference-deck.ts · verification
- refers-to: ui/prompt/reference-deck.ts, ui/library/library-modal.ts, styles/deck.css, styles/library-modal.css
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Checked in Chromium through Playwright against a scratch engine and data folder (not committed), with sample images, MP4, audio and a 150-item library made by ffmpeg and Pillow. Suites: deck images 37, deck modes 70, library modal 52, UI zoom 4, add menu 20, type, size and failure rules 9, all passing; a 4x CPU throttle run passed; `npm run typecheck` is clean. The suites cover capacity and toast, order kept, drag and keyboard reorder, duplicates, keyframe swap, omni per-clip, total and count limits and non-MP4 rejection, audio at 600 s, audio and image exclusivity, setValue and hydrate with a 404 drop, live library delete, 100-item paging and the end line, date groups, tabs, search, the show-uploads switch, columns and fit, marquee with auto-scroll, delete with confirmation, held live arrivals, and every picker rule. The scratch suites are not in the repo. Layout-shift remainders that are accepted: removals reflow the cards or tiles after the removed one, mode switches change the deck height, and the first mount of the host.

---

## ui/upload/upload-dialog.ts (v0.2.0) {#v020-upload}

### ui/upload/upload-dialog.ts · openUploadDialog
- refers-to: ui/upload/upload-dialog.ts :: openUploadDialog, UploadDialog
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The dialog extends the shared `Dialog` shell (title "Upload files", 520 px wide) and returns a promise of the media that were stored, in the order the files were added, resolved on Done or close. Rows are built once per file with `patchList` and painted inside `create`, because `patchList` calls `update` only for existing nodes. Three uploads run at once; a 50 MB limit and the kind and extension tables are checked before any bytes are sent, so a refused file costs no request.

### ui/upload/upload-dialog.ts · request
- refers-to: ui/upload/upload-dialog.ts :: UploadDialog.start
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Uploads go through `request` with an `AbortSignal` and not through `importMediaFiles`, because a per-file abort (Remove, or closing the dialog) and per-file error text are needed, and the importer reports a batch. The engine stores the file in the library as soon as the request succeeds; a library event follows, so other views update without the dialog's help.

### ui/upload/upload-dialog.ts · kind mismatch
- refers-to: ui/upload/upload-dialog.ts :: UploadDialog.start
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The engine decides the kind of a stored file when it imports it. When that kind is not one the dialog was opened for, the file is already in the library (the import route has no undo, and the dialog does not delete on its own) and the row shows a plain error that names what the file turned out to be. The error is not retryable, since sending the same bytes gives the same answer. Network failures (status 0), 408, 429 and 5xx keep Retry; other refusals do not.

### ui/upload/upload-dialog.ts · drag events
- refers-to: ui/upload/upload-dialog.ts :: UploadDialog.wire
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The app has window-level drag and drop import. The dialog stops drag events at its scrim so a drop inside the dialog is imported once, by the dialog, and not a second time by the window handler.

### styles/upload.css · rows
- refers-to: styles/upload.css
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Dialog zone, list and rows for the upload dialog. No `z-index` line is set in this file (checked by grep on 2026-11-01); the dialog takes its layer from the shared `Dialog` scrim.

### Verification (lightbox, audio player, upload dialog)
- refers-to: ui/lightbox/lightbox.ts, ui/media/audio-player.ts, ui/upload/upload-dialog.ts
- kind: explainer
- logged: v0.2.0 · 2026-11-01

The lightbox, audio player and upload dialog were checked in Chromium (Playwright) against scratch builds, with ffmpeg and Pillow making the sample media; those scripts are scratch, not in the repo. The feed (see its section) imports `trackPlayback` from the audio player module.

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

## styles/* v0.2.0 {#styles-v020}

### src/styles · v0.2.0 stylesheets and where their entries are
- refers-to: styles/picker.css, prompt.css, deck.css, library-modal.css, feed.css, lightbox.css, upload.css, create.css
- kind: explainer
- logged: v0.2.0 · 2026-11-01

Eight stylesheets arrived with the Create pages; each is imported by the TS file that owns it, as the wave-2 rule says. The two entries below are theirs alone. The others sit with the component they style: `prompt.css` and the mention colours in `tokens.css` in the prompt-box section, `deck.css` in the reference-deck section, `library-modal.css` in the library section, `feed.css` in the feed section, `lightbox.css` (which also carries the audio player rules) in the lightbox section, `upload.css` in the upload section. The z-index use of all eight is in the layer table.

### styles/picker.css · tokens
- refers-to: styles/picker.css
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Every colour, radius, space, shadow, glass layer and z-index comes from `styles/tokens.css`; the only raw lengths are glyph and control sizes inside a pill (14 px glyph boxes, 22 px stepper buttons, 7ch readout) and the picker's fixed pill width and popover caps. `.fc-opts[hidden]` and the other `[hidden]` rules are explicit because `display: flex` and `display: inline-grid` on these elements would otherwise override the hidden attribute (found when a hidden bar still showed in the first browser check).

### styles/create.css · layout
- refers-to: styles/create.css :: .fc-cr, .fc-cr-head, .fc-cr-fade, .fc-cr-box, .fc-cr-pages
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Head: absolutely placed above the clearance, so its centre is the centre of the free area; opacity fades over 0.7 s and `visibility` flips after the fade (and immediately on return), so a faded head is never read by assistive tech or hit by the pointer. It uses `visibility: inherit` so the settling state hides it with the rest of the page; an explicit `visible` here let the head paint and shift one frame early. Feed layer fills the page; the fade layer is `--z-raised`, the dock `--z-rail`, and the dock itself ignores pointer events so the feed scrolls and selects through the gaps beside the box. `.fc-pb-deck:has(> .fc-deck[hidden])` drops the deck slot padding when the deck hides itself, otherwise a model with no reference inputs keeps 12 px of dead space over the text. The custom property `--fc-cr-clear` has a 200 px fallback so a page that has never been measured is close to right.

---

## F1 v0.2.0 fixes {#f1-v020}

Agent F1 closed four findings from the audits of the Create pages: D2-01 (the upload dialog and the library browser had no caller), D2-02 with UIC-026 (no cost view, no help button), D2-03 (the chip menu had no Preview) and D-07 of the end-to-end verifier (the estimate next to Generate only said "about" and had no accessible name). Three files are new (`ui/create/cost-view.ts`, `help-view.ts`, `dock-tools.ts`); everything else is a single-region hand edit.

### src/ui/menus.ts · registerLibraryCommands, buildMenus
- refers-to: src/ui/menus.ts :: registerLibraryCommands, buildMenus; src/ui/library/library-modal.ts :: openLibraryBrowser; src/ui/upload/upload-dialog.ts :: openUploadDialog
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Two commands: `upload-files` ("Upload Files...", group File, no default key) and `browse-library` ("Browse Library...", group Go, Mod+Shift+L). The File menu lists Upload Files right after Import; the Window menu lists Browse Library right after Home. Both reach the command search because it reads `commands.all()`.

Keys, checked against every binding in the registry (Mod+N, O, Q, Comma, K, Digit1 to 6, Z, Shift+Z, Y, X, C, V, A): Mod+Shift+L is free. Ctrl+L (address bar) and Ctrl+U (view source) were avoided because the window is also opened in a browser during development, and Ctrl+Shift+U is the Linux input method's Unicode entry, so Upload Files has no default key. It still appears, unbound, in Preferences, Keyboard (the end of `startApp` defines every keyless command), so the owner can bind it. The shortcut does nothing while a dialog is open (`wireKeyboard` returns early), so the library modal and upload dialog keep their own keys.

Where the commands are registered: `buildMenus` calls `registerLibraryCommands` first, and `mountTitleBar` calls `buildMenus` after `startApp` has registered its own commands. Registering at module load (as `importer.ts` does for Import) was rejected: the command search lists the first eight commands in registration order for an empty query, and these two would have taken the top places. `registerMissing` skips ids that exist, so the repeated `buildMenus` calls (window menu bar and the native build) add nothing. If the orchestrator prefers, the one call can move into `titlebar.ts` next to `registerEditCommands`.

`ui/native-menu.ts` needed no edit: `NativeMenus` builds from `buildMenus(true)`. Checked with a mocked `__TAURI_INTERNALS__` on a Mac platform string: the File submenu got 5 entries and the Window submenu 7, "Upload Files..." with no accelerator and "Browse Library..." with `CmdOrCtrl+Shift+L`. The two modules are now imported by `menus.ts` (the library modal was already in the main chunk through the reference deck; the upload dialog joins it, index JS 445.98 kB).

### src/ui/create/dock-tools.ts, page.ts, styles/create.css · Library button and Help button
- refers-to: src/ui/create/dock-tools.ts :: DockTools; src/ui/create/page.ts :: CreatePage (dock row); src/styles/create.css :: .fc-cr-row, .fc-cr-tools, .fc-cr-tool
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A second glass pill sits to the right of the page switcher: a Library button (library glyph and the word) and an icon-only Help button. The dock row is a three-column grid (`1fr auto 1fr`), the switcher in the middle column and the pill in the right one, so the switcher stays exactly centred as on the two Phase 8 placeholder pages (measured centre 679.99 against the window centre 680). The pill is 36 px tall like the switcher, so the dock height that the page measures for the feed clearance does not change. The row ignores the pointer and its children take it back, so the empty columns do not swallow clicks meant for the feed behind the dock. At 900 px and narrower the row becomes a centred wrapping flex (checked at 820 and 640 px: nothing overflows, the pill wraps under the switcher). The Phase 8 placeholder pages keep their floating switcher without the pill: they have no prompt box, feed or tips to point at.

The Library button runs the `browse-library` command instead of calling the modal, so the command stays the single entry; its title and accessible name read "Browse Library" plus the live shortcut label and follow rebinding and language changes. Tab order in the dock is the switcher (the dimmed Phase 8 buttons are still focusable, as before), then Library, then Help.

### src/ui/create/cost-view.ts, src/ui/prompt/prompt-box.ts, src/styles/prompt.css · cost view (D2-02, UIC-026, D-07)
- refers-to: src/ui/create/cost-view.ts :: CostView, CostCard; src/ui/prompt/prompt-box.ts :: PromptBox.makeParts, PromptBox.paint, PromptBoxOptions.onCostClick; src/ui/create/page.ts :: CreatePage.runPlan; src/styles/prompt.css :: .fc-pb-cost
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`.fc-pb-cost` in the prompt box is now a button (the fullscreen editor's copy of the bar too, both made by `makeParts`) that calls the new `onCostClick(anchor)` option. With no estimate it is empty, `aria-disabled`, `tabindex` -1 and `pointer-events: none`, and it keeps its slot, so nothing moves when the first plan arrives. The slot is 124 px wide (it was 116 px): "price not published", the longest text, measures 108.8 px at 12 px and the 4 px side padding left only 108 px, so it was clipped with an ellipsis. Measured after the change: the button box, the Generate button and the toolbar width are identical for the real plan, a fake $1,234.56, $0.00, $7.50 and null, and no text is clipped.

D-07: the visible text is "est. $0.15" (was "about $0.15") and the button has an `aria-label`: "Estimated cost about $0.15, show details", or "Estimated cost: price not published, show details" when there is no price. A Playwright `getByRole('button', { name })` lookup finds it. The tooltip keeps "Estimate: <basis>". "price not published" stays as it is, because "est. price not published" reads badly.

The popover is a `PickPop` (class `fc-cost-pop`): fixed in `#overlay-root` at `--z-context`, one popover open at a time, Escape closes and returns focus to the estimate, and a pointerdown outside is detected in the capture phase (checked: a press inside the prompt editor, on the counter, on the empty feed and on the title bar all close it, which a bubbling listener would miss because the card stops the event). One `CostCard` is built per anchor (a `WeakMap`), so the fullscreen editor gets its own and the main card is not rebuilt. The content is built once and patched with `setText`; warnings go through `patchList`. It shows: the total ("about $0.15", "Free", or "Price not published"), Per job, Jobs, Basis (the plan's own sentence, hidden when empty), Model price (`priceSummary(model.price)`), the plan's warnings in the warning colour, and one line: "This is an estimate from fal's published prices. The bill comes from fal." (World Labs for world models). The page feeds it the same `Plan` that Generate uses, and `runPlan` repaints an open popover after every answer; a failed plan closes it. Checked with the count stepper driven from the keyboard while the popover was open: total went from $0.15 to $0.30, no element was added or removed, the node identity held.

Found while checking, not changed: for `gpt-image-2` the engine's plan says "The provider publishes no price for this model." while the model's own price summary reads "from $0.006 per image", so the popover shows both. That is catalogue or planner data, not the window.

### src/ui/create/help-view.ts · tips popover
- refers-to: src/ui/create/help-view.ts :: HelpView, TIPS
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Four short tips per page, written fresh: what the page does, References, the Enter key, Results (the last one also says the figure beside Generate is an estimate and can be clicked). The Enter tip reads the preference when the popover opens and when a preference changes: "Enter adds a line and the Generate button starts the run..." with the preference off, "Enter starts the run and Shift+Enter adds a line..." with it on (it names Preferences, General, where the setting lives). Image, Video and Audio have their own first three tips. Same `PickPop` rules as the cost popover. Static strings use `data-en` and `relabel`; the English text is the only table entry for now. This is the small stand-in for the help content that the ledger assigns to Phase 21 (APP-044).

### src/ui/create/page.ts · previewMention (D2-03)
- refers-to: src/ui/create/page.ts :: CreatePage.previewMention, MENTION_KEYS; src/ui/prompt/prompt-box.ts :: PromptBoxOptions.onPreviewMention
- kind: rationale
- logged: v0.2.0 · 2026-11-01

`onPreviewMention` is passed to the prompt box, so the chip menu now offers Preview. A chip label is `Image1`, `Video2`, `Audio1` (the deck's own numbering inside each kind); the page maps it to the deck's value for that kind (`referenceImages` or `sourceImage`, `referenceVideos`, `referenceAudios` or `sourceAudio`), loads those media and opens the lightbox on that index with no actions, as the deck's own card preview does. While references are still uploading the label numbers and the ready list can disagree, so it says "Wait for the references to finish uploading." instead of guessing. Checked: two uploaded references, both chips, Preview showed the matching file for Image1 and for Image2 (the lightbox `img` sources carry the right media ids), Escape closes.

### Checked
- Setup: engine on 8351 (`FORMCRAFT_DEV=1`, scratch data folder, `FORMCRAFT_DIST` a scratch build of the final source), Chromium 153 through Playwright at 1360 by 860, a fake fal key saved through Preferences, Connections (the engine then listed fal as configured and the plans were real engine answers, no provider call). 82 checks passed, 0 failed: menus and command search 13, cost popover 29, dock, Help, Library and chip Preview 26, light theme, Tab order, fullscreen editor, narrow widths and the Keyboard panel 7, the estimate text, accessible name and box stability 7. Native menu build with the mocked Tauri internals: as described above.
- Cost popover: opens by click, Enter and Space; total, per job, jobs and basis equal the `/api/plan` answer; a real engine warning (the request was rewritten to ask for 3K, which the model does not offer; the engine answered "Resolution 3K is not offered by this model; 4K was used.") is listed; unpublished price explained; sits above the fullscreen editor and Escape closes only the popover.
- Layout: dock, box, switcher and pill rectangles identical before and after opening the popovers; layout-shift entries 0 across the cost, Help, Library and chip runs. Two things seen and not caused here: the model picker rows move 0.10 inside their own popover while filtering (input-attributed), and opening and closing the fullscreen editor shifts 0.0119 each way inside the prompt card, identical on the build from before these fixes.
- Light theme: popovers and pill drawn from tokens (screenshots in the scratch folder). Not run: a real Tauri window, WebKit and WebView2, the native macOS menu itself (only the calls to the menu API were captured), other languages.

---

## F2 v0.2.0 fixes {#f2-v020}

Agent F2 closed four window findings of the end-to-end verifier (D1, section 3): D-02 (new results sat behind the previous newest card while live but came first after a reload), D-03 (a card said "Waiting in queue" while the engine was still sending the request), D-04 (Escape stopped closing Preferences after Save, Test or Forget) and D-05 (every load asked for deleted result media and logged 404s). No file is new; everything is a single-region hand edit in `ui/feed/feed.ts`, `ui/feed/model.ts`, `styles/feed.css`, `ui/panels/connections.ts` and `ui/prefs-dialog.ts`.

### ui/feed/feed.ts · reflow, placeTopGroup (D-02)
- refers-to: ui/feed/feed.ts :: reflow, placeTopGroup, place, placeColumn, Spot, Where
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A reload places the newest-first list one card at a time into the shortest column. Live, a top arrival used to go on top of the column whose top card was oldest, which put new cards to the right of the previous newest one. That cannot be made to agree with a reload by choosing a column: for the previous newest card to sit right of the new one it has to leave its column. So a top arrival now runs the reload rule over the whole order (`reflow`): same greedy pass over `order` with the virtual heights, new `columns`, `heights` and `slot.col`, then the DOM is reconciled column by column (a card is moved only when it is not already at its index), inside the existing `glide`, so every card that changes place on screen slides from where it was seen and the new cards fade in. The sentence in the placeColumn entry above about a top arrival going to the column with the oldest top card is superseded by this. The `'top'` branch of `placeColumn` and `place` had no caller left and is removed (`Spot` is the type without `'top'`). List view is unchanged (a prepend is already the reload order). When the view is scrolled the arrivals still wait behind the "N new items" button, and scrolling back to the origin or pressing the button releases them into the same reflow. Moving a node drops keyboard focus, so `reflow` gives focus back to the element that had it.

Limits: finished results keep the place of their job (job creation time) while a reload sorts by media creation time, so two jobs that finish in the opposite order of their start can still swap on reload; a result whose real ratio differs from the requested one by more than 6% is reshaped in place without a reflow; removals still only reflow the column they leave.

### ui/feed/model.ts · sendingText; ui/feed/feed.ts · status (D-03)
- refers-to: ui/feed/model.ts :: sendingText; ui/feed/feed.ts :: status
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The engine now sets `payload.stage` to `sending` with `sendAttempt` and `sendAttempts` while it submits and retries, and `queued` only once the provider has accepted the request. The card shows "Sending to fal" for the first attempt and "Sending to fal, attempt 2 of 4" after that; the provider is named from `job.provider` (World Labs for `worldlabs`, with no name the text is "Sending"). Attempt fields that are missing or inconsistent (attempt below 2, above the total, not integers) fall back to the plain text. "Waiting in queue", "Next in line" and the position text belong to stage `queued` only. The stage and clock lines of a grid card now stretch to the card width (`align-self: stretch` in grid view) so a text that changes from "Sending to fal, attempt 3 of 4" to "Generating" no longer resizes and moves the line: the same flips measured 0.00005 to 0.0004 each before and 0 after (list view keeps its baseline alignment).

### ui/panels/connections.ts · gate; ui/prefs-dialog.ts · Escape fallback (D-04)
- refers-to: ui/panels/connections.ts :: KeyRow.gate, KeyRow.syncButtons, KeyRow.run; ui/prefs-dialog.ts :: PreferencesDialog constructor
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Preferences closes on Escape only while focus is inside it (the dialog's own key handler is on its scrim). `KeyRow.run` used to disable Save, Forget and Test for the whole request, and a focused button that becomes disabled drops focus to the body, so Escape went nowhere. Now the buttons are disabled only by state (nothing typed, no key stored); the busy guard that was always in `submit`, `remove` and `check` keeps a second press from doing anything, and the existing delayed `is-pending` dim is the busy cue. A button that becomes disabled while it has focus (Save after the field was cleared, Forget and Test after the key was forgotten) hands focus to the key field first (`gate`), so focus never falls to the body. In `prefs-dialog.ts` one document keydown listener closes Preferences on Escape when focus is on the body (a dialog's own key handler stops events at its scrim, so this only ever sees keys sent from outside it); it is the safety net for any other control that drops focus.

### ui/feed/feed.ts · resultsOf, fetchOne (D-05)
- refers-to: ui/feed/feed.ts :: resultsOf, settle, adoptResults, fetchOne, gone
- kind: rationale
- logged: v0.2.0 · 2026-11-01

A job that finished in the last two minutes is adopted on every load and reconnect (`adoptResults`), and a tracked job settles (`settle`); both asked for every result by id, so a result deleted since was a 404 in the network log on each load. `resultsOf` replaces both: results the engine reported removed (`gone`) are never asked for, results already in the feed are used as they are, and only when one is missing does the feed make one `listMedia({ jobId, kind, source: 'generated' })` call for that job, which cannot 404 and tells whether the result still exists. The answer keeps the order of `job.results`, which `settle` needs to bind slots. `fetchOne` (library events and results that arrived before the feed was ready) skips ids in `gone` and records a 404 as removed, so a media deleted between the event and the read is asked for once. Cost: no request at all when nothing is missing; one list call per recent job that has a deleted result. A result that the library deduplicated to media of another job (D-06) is no longer fetched by id here, so it is not surfaced at the top by this path.

### Checked
- Setup: engine on 8352 (`FORMCRAFT_DEV=1`, scratch data folder, `FORMCRAFT_DIST` a scratch build), the D1 contract mock of the fal queue on 8452 to 8456 (schema-validating, with scripted failures), Chromium through Playwright at 1360 by 860, dark theme. Each defect was reproduced on the build before the edits and re-run on the build after.
- D-02: a count 3 job submitted through the API with 12 older cards: before, live the previous newest card stayed first with the three new cards to its right, and a reload put the three new cards first; after, the first 12 cards match a reload position for position at the pending, finished and reloaded steps. Scrolled to 420 px: the button read "2 new items" through pending and finished, no card moved by one pixel, a click released both into positions equal to a reload, and scrolling back to the origin released a single card on its own (also equal to a reload). Keyboard focus on a card button survived an arrival. List view: the new cards were first at the pending and finished steps. Paging to the bottom after a reflow showed all 55 cards, one delete left 54, and a reload showed 54 with no page errors. Mid-glide screenshots show every card painted, none blank.
- Layout shift (4x CPU, `layout-shift` observer, three jobs 0.7 s and 0.3 s apart plus one Generate click): zero entries from the arrival of the cards; the entries that remain are the pending-to-finished foot and Cancel row of a card (0.0003 to 0.003, as before) and the bottom-right toast stack. The click path summed 0.0001.
- D-03: with the mock answering 500 four times, the card read "Sending to fal, attempt 2 of 4", "3 of 4", "4 of 4" and then "Generation failed" with the engine's message. Route-mocked jobs: "Sending to fal", "Sending to World Labs", "Sending to World Labs, attempt 3 of 4", "Sending to fal" for a send with no attempt fields, "Waiting in queue" and "Waiting in queue · 2 ahead" for stage `queued`.
- D-04: six flows in Preferences, Connections (fal Test; World Labs Save by click, Test, Forget, Save by Enter, Forget again): before, Escape did not close Preferences in five of six (focus on the body); after, it closed in six of six and focus was on the Test button after Test and on the key field after Save and Forget. With focus put on the body by hand, Escape closes through the fallback.
- D-05: a count 2 job, one result deleted, window opened within two minutes: before, `404 GET /api/media/<deleted id>` on the first load and on a reload; after, no response with a status of 400 or more over two loads and the three Create pages, and the only media calls were the four list reads plus the per-job list for the job with the deleted result.
- Not run: WebKit and WebView2, a real Tauri window, a World Labs job from the engine (the feed has no World page yet; the text was checked with route-mocked jobs).

---

## Regression fixes v0.2.0 {#reg-v020}

### ui/prompt/prompt-box.ts · appChord
- refers-to: ui/prompt/prompt-box.ts :: EDIT_CODES, appChord, the KEYS listener in the constructor
- kind: rationale
- logged: v0.2.0 · 2026-11-01

The box stops key events from typing targets so plain keys never reach studio shortcuts (R-PRM-001). That also swallowed app chords: the regression verifier (D4-03) found Mod+Shift+L, Mod+K and Mod+Comma dead while the caret was in the prompt, although the Library button advertises Mod+Shift+L. Keys with Ctrl or Cmd and without Alt now pass through, except the editing chords (select all, copy, paste, cut, undo, redo, bold, italic, underline) and the caret and Enter keys, which stay with the editor.

### engine/shortcuts.ts · adopt allowWhileTyping
- refers-to: engine/shortcuts.ts :: Shortcuts.adopt
- kind: rationale
- logged: v0.2.0 · 2026-11-01

Commands adopted from the command registry were never allowed while typing, so even a chord that reached the window was skipped in any text field. A command whose every binding is a Mod, Ctrl or Meta chord on a key other than A, C, V, X, Z or Y is now allowed while typing; Undo and Redo (Mod+Z, Mod+Shift+Z, Mod+Y) stay with the field. Checked in Chromium: Mod+Z in the prompt undid text there, Mod+Shift+L opened the library browser and Mod+Comma opened Preferences from inside the prompt.

---

## Library studio: io/api-library.ts, io/events.ts, ui/library/* (v0.3.0, W1) {#v030-w1}

### io/api.ts · Media, MediaQuery, listMedia
- refers-to: frontend/src/io/api.ts :: Media, MediaQuery, MediaSort, listMedia
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`Media` carries the five fields the engine now returns on every row (`favorite`, `hidden`, `coverId`, `folders`, `tags`) as required members, and `tidyMedia` (in `api-library.ts`) fills safe defaults for rows from an older engine so the window never branches on `undefined`. `MediaQuery` adds `folder` (an id, or `none` for items in no folder), `tag`, `favorite`, `hidden` and `sort` (`new`, `old`, `name`, `size`). The engine treats `hidden: true` as hidden-only and anything else as hidden-excluded, so the Hidden view asks with `hidden: true` and every other view omits it; the window never has to filter hidden rows out by hand.

### io/events.ts · onCollection
- refers-to: frontend/src/io/events.ts :: CollectionEvent, onCollection
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The engine publishes `collection` events (`kind` folder, tag, character or project; `op` added, changed or removed; `id`) on the same stream as `library` and `job`. `onCollection` is a third subscription on the one connection (no second EventSource), and a listener that throws does not stop the others. The folder store listens only for `folder` and `tag`; character and project kinds are left for their own windows.

### io/api-library.ts · applyTags, changeFolderItems
- refers-to: frontend/src/io/api-library.ts :: applyTags, changeFolderItems, setMediaTags, patchMedia, tidyMedia, tidyFolder
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Bulk tag edits go through `POST /api/tags/apply {ids, add, remove}` in one call (the engine answers `{updated}`), and folder changes through `POST /api/folders/{id}/items {add, remove, moveFrom}` so a move is one transaction instead of a remove and an add that could be interrupted. The engine skips the per-item `library` announcement when a call touches more than 64 items, which is why the studio treats its own bulk result as authoritative (see `echo` below) instead of waiting for events.

### ui/library/library-store.ts · library
- refers-to: frontend/src/ui/library/library-store.ts :: library, LibraryStore.ensure, flat, path, descendants, tagExists
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One shared cache of folders and tag counts for the sidebar, the folder picker, the tag editor and the picker modal, so a rename in one place repaints all of them. `ensure()` loads once and returns the same promise to concurrent callers; `refreshFolders` and `refreshTags` run on `collection` events with a short debounce. `children(null)` returns top level folders and also any folder whose parent id is not in the cache (an orphan after a race), so a folder is never unreachable. `flat()` is the depth-annotated tree used by every folder list, and `descendants(id)` is what the cycle check and the "cannot move into itself" disabling use. Reads never throw: a failed load sets `error` and the sidebar shows a retry row.

### ui/library/virtual-grid.ts · VirtualGrid, structure
- refers-to: frontend/src/ui/library/virtual-grid.ts :: VirtualGrid, GridHooks, Section, render
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The grid has to stay smooth at 10,000 items with date headers that stay pinned while their section scrolls. Three layers do that. (1) `.fc-ls-secs` holds one node per date section with an explicit pixel height (header plus whole rows), so the scroll height is exact and the native `position: sticky` header needs no JavaScript. (2) `.fc-ls-layer` holds a flat pool of tiles, each absolutely placed with CSS `translate` (not `transform`, so the Web Animations glide that FLIPs tiles to new places composes with it). (3) The viewport range is found by binary search over section offsets, then over rows inside the section, and only the tiles in range plus a small overscan exist; a tile that leaves the range goes back to the pool and is refilled in place. Measured at 9,887 items: 45 tiles and 1,066 nodes inside `.fc-ls` while scrolled (the document total is 12,191 including the rest of the app).

Tiles are fixed squares (`--fc-ls-t`), so cover versus contain changes only the image `object-fit`, never the box. Section and header heights come from a probe element (`.fc-ls-probe`, children sized by the same tokens as the real thing), so JavaScript and CSS cannot disagree about a row height. The grid reserves the full height of rows not yet loaded (`tail`), so paging more items in never moves anything on screen.

### ui/library/virtual-grid.ts · scroll anchor, setItems, insert, remove
- refers-to: frontend/src/ui/library/virtual-grid.ts :: setItems, append, insert, remove, patch, anchor
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Any change that alters heights above the viewport (items arriving, a delete, a column change) first records the first visible tile's offset from the top edge and restores it after the layout, so the thing you are looking at does not jump (`overflow-anchor` is off on purpose because the browser's own anchoring fights the pool). `insert` and `remove` glide the affected tiles with a FLIP animation unless the person prefers reduced motion (`stillMotion`). `patch(m)` updates a tile in place (favourite star, name, badge, cover) and returns whether the item is in the grid, so callers can decide to drop it from a filtered view.

### ui/library/virtual-grid.ts · selection and input
- refers-to: frontend/src/ui/library/virtual-grid.ts :: setSelection, selectAll, pointer handlers, keydown
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A plain click toggles the item (the person asked for gallery behaviour where a click selects), Shift extends from the last anchor by order, and Mod toggles without clearing; a double click or Enter opens. Dragging on empty space starts a marquee (pointer capture, edge auto scroll while held near the top or bottom); a drag that starts on a tile moves tiles instead (`drag` hook). Selection is a `Map` of id to item so it survives virtualisation and a bulk action can read items that are not currently in the DOM. Keyboard use roves through `aria-activedescendant` on the scroller (the pooled tiles are not focusable), with arrows, Home, End, Page keys, Space to toggle, Enter to open, F to favourite, Delete to delete, Mod+A to select every item loaded so far (the studio prefetches the rest of the list in the background, so on 10,000 items it covers everything within a few seconds).

### ui/library/virtual-grid.ts · cover hooks (W3 contract)
- refers-to: frontend/src/ui/library/virtual-grid.ts :: ensureCover, thumbs
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Model and splat rows draw their cover through the same thumbnail path as images once the item has a `coverId`; W3's `ensureCover` renders a missing one. A row with no cover and a missing file keeps the kind glyph and makes one request per pass, not one per frame. In a seeded test library with thousands of model rows whose files do not exist the renderer stalled (software WebGL), so the performance numbers in the measured-results entry below come from a library whose covers exist.

### ui/library/library-studio.ts · mountLibraryStudio
- refers-to: frontend/src/ui/library/library-studio.ts :: mountLibraryStudio, LibraryStudio
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`mountLibraryStudio(host)` builds the window once, replaces the host's children with it and returns; a second call is a no-op. It does no network work until the `library` studio is first active (`studios.on('active')`), or immediately if it already is, so starting the app costs nothing for people who never open the Library. Everything is created in the first build and patched afterwards (toolbar, selection bar, subfolder strip, stage with grid, folder overview cards, empty state, pending pill); nothing is created or removed on a view change.

### ui/library/library-studio.ts · specOf, matches, views
- refers-to: frontend/src/ui/library/library-studio.ts :: specOf, matches, TITLES
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`specOf(view)` turns a view name (`all`, `kind:image`, `favorites`, `source:generated`, `source:import`, `folder:<id>`, `nofolder`, `tag:<name>`, `hidden`, `folders`) into the kinds and engine filter to ask for, and `matches(view, m)` is its client-side twin used to decide whether a live or optimistic change keeps an item in the current view. Keeping both in one place is what makes "unfavourite in Favourites drops the tile" and "hide in All drops the tile" the same code path. Images, Videos, Audio, 3D objects and Worlds map to kinds (3D is `model`, Worlds is `splat`); Generated and Uploads map to `source`.

### ui/library/library-studio.ts · load, first, pull, prefetch
- refers-to: frontend/src/ui/library/library-studio.ts :: load, first, pull, prefetch, run
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Every load takes a run id and the old pager is cancelled (its in-flight requests are aborted, which the network panel shows as cancelled, not as errors). The first page replaces the grid; the rest is prefetched in pages of 500 rows, 24 ms apart, up to 20,000 items (`PREFETCH_CAP`), which is what lets select all and drag across the whole list work; past the cap pages are pulled when the viewport nears the loaded edge. `total` comes from the engine so the full scroll height is known at once. A soft reload (`keep`) is used after a reconnect or a bulk event: it swaps the list without resetting scroll or selection. A failed first load clears the grid and shows the error with a Try again button; a failed soft reload keeps what is on screen.

### ui/library/library-studio.ts · arrivals, settleChanges, echo
- refers-to: frontend/src/ui/library/library-studio.ts :: arrivals, settleChanges, applyPatch, dropIds
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Items that arrive from other windows (a finished job, an import) are held when the person is scrolled away from the top or is dragging or holding a selection, and a pill "N new items" appears in the selection bar (its space is reserved by the bar's fixed height); clicking it inserts them at the top with the glide. At the top with nothing selected they are inserted at once. `settleChanges` batches `library` events (about 120 ms) and fetches the changed rows; a row that no longer matches the view is dropped, one that still does is patched in place. Changes the studio made itself are remembered for 2.5 s (`LibraryActions.echo`) so the event that follows an optimistic patch is not applied twice.

### ui/library/library-actions.ts · optimistic edits and undo
- refers-to: frontend/src/ui/library/library-actions.ts :: LibraryActions, Change, Step, file, unfile, leave, remove
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Favourite, hide, rename, tags and folder membership are applied to the grid first (`ActionView.patch`) and sent to the engine second; on failure the previous values are patched back and a toast says what failed. Folder changes are expressed as `Change {media, before, after}` (the folder id lists before and after), reduced per folder into `add`, `remove` and `moveFrom` steps, and that same plan reversed is the undo toast's action, so Move, Add, Remove from folder and the drop of a drag all share one tested path. Delete uses the shared `confirmAndDelete` dialog; the lightbox Open action keeps Make video, Download, Show in folder (desktop only) and Delete.

### ui/library/library-actions.ts · chooseCover
- refers-to: frontend/src/ui/library/library-actions.ts :: chooseCover
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A folder cover is picked from the library picker modal restricted to images and one item (`openLibraryPicker({kinds: ['image'], max: 1})`), so there is one picker in the product and it gets the new folder and tag filters for free. A folder with no chosen cover shows the engine's automatic one (its newest items); there is no Clear cover action yet, and a cover whose item is deleted falls back to the automatic one on the engine side.

### ui/library/library-sidebar.ts · LibrarySidebar
- refers-to: frontend/src/ui/library/library-sidebar.ts :: LibrarySidebar, beginRename, springOpen, openMenu
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Static groups (All, Images, Videos, Audio, 3D objects, Worlds; Favourites; Generated, Uploads; Hidden) are built once. The folder tree and the tag chips are keyed lists patched in place by `patchList`, so a rename, a count change or a colour change repaints one row and nothing flashes. Expand state is stored under `formcraft.library.studio.folders` (try and catch guarded). Folder rows are drop targets for tiles (move; Alt adds) and for other folder rows (nest), with a spring-open delay on a collapsed folder; the root header and the No folder row are drop zones too (un-nest, remove from all folders). Deleting a folder never deletes media: items go to no folder and subfolders move to the top level, which the confirm dialog says in those words. The colour popover reuses `PickPop` with a fixed proxy anchor because the row can scroll while it is open. Tags show the top five plus the active tag, and "All tags" opens a word cloud.

### ui/library/context-menu.ts · ContextMenu
- refers-to: frontend/src/ui/library/context-menu.ts :: ContextMenu, MenuEntry, MenuRow
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One small menu for tiles, folders and overview cards: arrows, Home, End, Enter, Escape, type-ahead off, focus returns to the opener. Rows are rebuilt only when their keys change. Placement is zoom aware: the interface scale is CSS `zoom` on the root, so a fixed popup divides client coordinates by `zoomOf()` before placing, then flips left or up when it would leave the window (checked at 1.25: the menu opens at the pointer and flips at the right and bottom edges).

### ui/library/drag.ts · beginDrag
- refers-to: frontend/src/ui/library/drag.ts :: beginDrag, DragSpec, justDragged, dragging
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Pointer events on the window, a small ghost (up to three thumbnails and a count) in the overlay root, and `[data-drop]` zones that decide with `accept` and show a tip ("Move to Holiday", "Add to Holiday" while Alt is held). The Alt key's own keydown and keyup are stopped so pressing it mid-drag does not move focus to the menu bar. `justDragged()` lets the click that ends a drag be ignored. Escape cancels.

### ui/library/folder-picker.ts · pickFolder
- refers-to: frontend/src/ui/library/folder-picker.ts :: pickFolder
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A dialog with a search field, the folder tree as a keyed list and a New folder button that creates and selects in one step. `disabled` takes the ids that cannot be chosen (the folder being moved and its descendants), `top` adds a "Top level" row for nesting. Returns `{id}` (null id means top level or no folder) or `null` when cancelled.

### ui/library/tag-editor.ts · editTags, showAllTags
- refers-to: frontend/src/ui/library/tag-editor.ts :: editTags, showAllTags, cleanTag
- kind: rationale
- logged: v0.3.0 · 2026-11-01

For several items a tag can be on all of them, on some of them (shown as a dashed chip; click to add it to all) or on none, and the dialog returns only the diff `{add, remove}`. Typing and pressing Enter or a comma commits a tag; Backspace on an empty field removes the last chip. Spelling matches the engine: NFC, whitespace collapsed, 40 characters, case-insensitive identity with the stored spelling preferred.

### ui/library/grid-shared.ts · folderColor, zoomOf, Pager
- refers-to: frontend/src/ui/library/grid-shared.ts :: folderColor, zoomOf, Pager, PagerFilter
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Constants and helpers that the old picker modal owned are now shared with the studio, so both windows page, group by date and remember preferences the same way. `Pager` merges one stream per kind newest first and now passes the folder, tag, favourite, hidden and sort filter to the engine. `folderColor` accepts only a hex colour or a plain token-like word before it is used as a CSS value (a stored folder colour is data from the engine, not trusted markup).

### ui/library/library-modal.ts · folder and tag filters
- refers-to: frontend/src/ui/library/library-modal.ts :: paintFilters, fillSelect, setFilter, libraryChanged, matches, reload
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Two selects in the picker bar: folders (All folders, No folder, then the tree indented) and tags (All tags, then every tag with its count). Both are filled from `library` and patched in place, so the options update when a folder or tag is renamed while the modal is open, and their widths are fixed so filling them moves nothing. The choice resets on every open (like the search text). The filter goes to the engine through `Pager`, and `matches` applies the same rule to live events so an item whose tag was removed leaves the filtered list. A folder or tag deleted while selected drops the filter and reloads. The folder indent is two no-break spaces in the option text.

### styles/library-studio.css · .fc-ls-bar, .fc-ls-stage, .fc-ls-scroll
- refers-to: frontend/src/styles/library-studio.css :: .fc-ls-bar, .fc-ls-stage, .fc-ls-scroll
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

A layout shift found by observing with real browser input off: with 9,887 items the toolbar rendered 28px tall, and as soon as a search narrowed the list to a handful it grew to its declared 52px and pushed the whole column down 24px. The cause was flex shrink: the stage and the scroller had `flex: 1 1 auto`, so their huge content height made the column overflow and the toolbar (no `flex: none`) was squeezed. The fix is `flex: none` on the toolbar and `flex: 1 1 0` on the stage and the scroller; chrome rows (toolbar, selection bar, subfolder strip) are all fixed height and never shrink. Anything new added to this column must keep that.

### styles/library-studio.css · tokens
- refers-to: frontend/src/styles/library-studio.css
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Colours, spacing, radii, shadows and every `z-index` come from the tokens file (`--z-raised`, `--z-selected`, `--z-context`, `--z-toast`; see the layer table); the only literal pixel sizes are control internals (check badge 18px, ghost 64px). Folder colours are `--fc-folder-1` to `--fc-folder-8` in `tokens.css`, one line each, as the brief allows; the folder card shows its colour as a 3px top rule and the sidebar as the folder glyph tint.

### styles/library-modal.css · .fc-lib-fsel
- refers-to: frontend/src/styles/library-modal.css :: .fc-lib-fsel
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The two filter selects are 96px each, which keeps the picker bar on one line at the default dialog width (the view controls would otherwise wrap to a second row). The class is `fc-lib-fsel-folder` and `fc-lib-fsel-tag`, not `fc-lib-tag`, because `.fc-lib-tag` is the tile's "Added" badge and its absolute positioning would have applied to the select.

### ui/icons.ts · star, starFilled, tag, pencil, folderPlus, folderMove, sidebar, palette, user, sort
- refers-to: frontend/src/ui/icons.ts :: icons
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One-line additions: inline SVG with `currentColor`, 16px grid, no sparkle shape. `star` and `starFilled` are the favourite pair (the filled one is also used for a starred folder).

### Library studio · measured results
- refers-to: frontend/src/ui/library/library-studio.ts, virtual-grid.ts
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Run in a scratch build (the app plus `mountLibraryStudio(host)`) in headless Chromium with software WebGL, against the real engine on port 8521 with a scratch data directory of 9,887 media rows, 9 folders and 25 tags (the routers re-inserted by a scratch launcher, because `main.py` did not mount them yet at the time).

- Functional: 28 of 28 steps pass at interface scale 1 and 1.25 (click, Shift range, Mod toggle, Escape, select all, marquee, keyboard navigation, context menu, F favourite, create folder, empty folder state, drag move with tip, undo toast, add via picker, tags dialog, tag view, rename, colour, star, nest by drag, delete folder, search, sort persisted, columns persisted, fit toggle, live favourite from another client, Favourites drop on unfavourite, overview and card menu). Also checked: arrivals pill from a real import and its flush, Hide then Show again in Hidden, delete, subfolder strip and chip, folder card menu, error state with Try again, no-match state, picker modal folder and tag filters (368, 337 and 10 rows, matching the engine counts).
- DOM: 28 to 45 tiles and 825 to 1,066 nodes inside the studio at 9,887 items; scroll height 461,304px known up front.
- Scroll: 60,000px of wheel scrolling in 14 s on a shared 2-core machine with load average 3 to 5 and no GPU: p50 16.7 ms, p95 50 to 67 ms, five percent or fewer frames over 100 ms. The profile of that run is 63 percent native paint and raster, 31 percent idle and about 6 percent JavaScript (render 197 ms, thumbPass 111 ms over 14 s), so the cost is rasterising thumbnails in software, not the grid code. A machine with a GPU should be well inside 16.7 ms.
- Layout shift (PerformanceObserver, 4x CPU throttle, real mouse and keyboard, events from another client, imports): no shift attributed to the studio. The only entries are the Home count label (value 0.0000025, not this window) and the toast stack moving when one toast closes (0.0012, the shared toast host). Playwright `fill` on the sort select and the columns slider reports 0.09 because it does not mark itself as input; a real slider drag and arrow keys report none that are not covered by recent input.

### Library studio · not built
- refers-to: frontend/src/ui/library/virtual-grid.ts, library-studio.ts
- kind: todo
- logged: v0.3.0 · 2026-11-01

There is no draggable scrubber rail (scrollbars are hidden app wide, so jumping through 10,000 items is by wheel, keyboard Page keys, Home and End, or by narrowing with search, folders and tags). The picker modal still marks model and splat tiles `has-thumb` only for image and video (the thumbnail itself loads for all four). Select all covers the items loaded so far; on a very large library pressed within the first seconds after opening a view it selects only the pages that have arrived (the count in the selection bar says how many). The Characters entry in the sidebar calls `openCharacters()` from `ui/library/characters.ts` (see the next section). Mounting is in `src/app.ts` (see its v0.3.0 entry).

---

## Characters, prompt history, tags and favourite, jobs prompt line, feed reload order (v0.3.0, W2) {#v030-w2}

### io/api-characters.ts · listCharacters, listPrompts
- refers-to: frontend/src/io/api-characters.ts :: listCharacters, listPrompts, characterAvatarUrl
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Both reads accept a bare array or an object with `characters` / `items` (the engine returns the object form). `listOf` normalises the two so a later engine change to either shape does not blank the dialog. `characterAvatarUrl(id, version)` appends the character's `updatedAt` as `?v=`, because the avatar route is cached by the webview and a replaced image would otherwise show the old face on the chip until a reload. Nothing here holds a key: characters and history are engine data, read through the same `request` helper as the library.

### engine/characters.ts · CharacterStore.refresh, again
- refers-to: frontend/src/engine/characters.ts :: CharacterStore, refresh
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`refresh` keeps one request in flight; a second call while one runs sets `again`, and the store runs once more after the first returns. Without that, an event arriving mid-request (a character finishing) was dropped and the card stayed on "Creating" until the next poll. The dialog patches its cards by id and the editor patches its chips by label, so only changed fields repaint when the list is replaced. A failed refresh keeps the previous list and sets `failed`; it never empties the store, so a flaky engine does not wipe the `@` list while someone is typing.

### engine/characters.ts · POLL_MS, FAIL_AFTER_MS, isExpired, statusOf
- refers-to: frontend/src/engine/characters.ts :: POLL_MS, FAIL_AFTER_MS, isExpired, statusOf
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Creation is asynchronous (the engine prepares the avatar), so a new character shows as a pending card and the store polls every 5 s while any character is processing, and pauses while the document is hidden. A character still processing 3 minutes after `createdAt` is shown as failed by the window (`statusOf`), whatever the engine row says, so a stuck runner never leaves a spinner forever; the engine row is untouched and a later `ready` wins. The poll also stops by itself once nothing is processing. The `collection` event (kind `character`) and a reconnect both trigger a refresh, but the poll is the floor: the feature works with no event at all.

### engine/characters.ts · mentionLabel, usable, byLabel
- refers-to: frontend/src/engine/characters.ts :: mentionLabel, usable, byLabel
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Only `ready` characters are mentionable (`usable`): a pending or failed one has no avatar image the model can use. `mentionLabel` trims the name and collapses inner whitespace, and the editor matches labels longest-first with the same boundary rule as image chips, so "@Mia Chen" is one chip even when "@Mia" also exists. Names are not forced unique by the engine; when two characters share a label the first usable one wins, which is the newest because the engine lists newest first, and the form shows a duplicate-name hint instead of blocking, because a hard block on a name someone already used would trap an existing character in the edit form.

### ui/library/characters.ts · openCharacters, CharactersDialog
- refers-to: frontend/src/ui/library/characters.ts :: openCharacters, CharactersDialog
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One `Dialog` with two panes built once (list and form) and toggled with `hidden`, so switching between them does not rebuild nodes or shift the frame: the dialog keeps a fixed width and the list pane has a reserved minimum height, which is what makes the empty, loading and populated states the same size. `openCharacters({ pick, max })` resolves with the chosen characters (empty on cancel), so the caller never needs to know whether the dialog was used to manage or to pick. In pick mode a card click toggles a tick and the primary button reads `Use selected (n)`; at `max` a further click refuses with a toast, not a silent ignore. The pencil and trash actions sit on each card and stay available in pick mode, so a character can be fixed without leaving the flow.

### ui/library/characters.ts · create form, edit form, remove
- refers-to: frontend/src/ui/library/characters.ts :: CharactersDialog
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Create takes an image from the library picker (`openLibraryPicker`, images only, one), a name and an optional description. An empty trimmed name is refused on Save with a hint and focus back on the field, on create and on edit alike (R-PRM-041), and a create with no image is refused the same way. Edit changes name and description only; the face is fixed at creation so the avatar and the reference image the model receives cannot drift apart. Delete goes through `confirmAction` with the character's name in the text; the card leaves only after the engine confirms. Escape in the form returns to the list instead of closing the dialog (a capture listener on the frame), because losing a half-typed form to one Escape press was the most likely mistake. The dynamic foot buttons delete their `data-en` so `relabel` on open does not reset a label such as `Use selected (2)` back to its source text.

### ui/prompt/history.ts · PromptHistory
- refers-to: frontend/src/ui/prompt/history.ts :: PromptHistory
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The popover is a `PickPop` anchored to the History button, so placement, outside-click, Escape and focus return come from the shared component. Rows are keyed by `jobId` and patched with `patchList`, which is why typing in the search box swaps rows in place instead of rebuilding the list. The list shows at most 20 entries (`LIMIT`), asked of the engine with `limit` and cut again on the window side; the footer says how many. The search is debounced 250 ms and aborts the previous request, and a late reply is dropped by sequence number. The busy dim on the list is a `delayedIndicator`, so a fast reply never flashes it.

### ui/prompt/history.ts · fetch failure, shown
- refers-to: frontend/src/ui/prompt/history.ts :: PromptHistory.fetch
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`shown` remembers which query produced the rows on screen. A failed reload of the same query keeps its rows and replaces the count with a note that the list could not be refreshed. A failed reload of a different query empties the list and shows the retry state, because keeping the old rows under a new search term would present them as results for it. The empty and error panes have a reserved height so the popover does not collapse between states.

### ui/prompt/history.ts · choose
- refers-to: frontend/src/ui/prompt/history.ts :: PromptHistory.choose; frontend/src/engine/handoff.ts :: recreate
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Choosing a row calls `recreate` with the entry's prompt, model, options and media, the same path a failed card's Recreate and the lightbox use, so history restores exactly what those do (model switch, option patch, references re-added) and there is one place that knows how. `recreate` reports whether the entry's model is still offered; when it is not, a toast says the other choices were restored. The popover closes on choose and focus returns to the History button.

### ui/prompt/editor.ts · MentionKind 'character', TONES, KIND_WORD, pictured, chipped, mentioned
- refers-to: frontend/src/ui/prompt/editor.ts :: MentionKind, TONES, KIND_WORD, pictured, chipped, mentioned
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Characters are a fourth mention kind. They reuse the chip machinery whole: a character chip is built, converted from typed text, patched and removed by the same code as an image chip, and `pictured` and `chipped` name the two places where "has a thumb" and "is a chip kind" were hard-coded to the image kind. The `@` menu row prints the kind word from `KIND_WORD` ("Character"), which is what tells a character from a reference image of the same name. Chip colour is a third tone (`--fc-mn-character-1..3`) so characters read apart from images, videos and audio. `mentioned(text, items)` is the pure scan the page uses to decide which saved characters the prompt actually names, with the same longest-match and boundary rules as the editor, so what the request adds and what the chips show cannot disagree.

### ui/prompt/prompt-box.ts · deckMentions
- refers-to: frontend/src/ui/prompt/prompt-box.ts :: deckMentions
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

This is the one edit outside the History button named in the ownership row, kept to two call sites. Clear all enabled itself when the mention list was non-empty, and the list now carries character mentions that belong to the page, not the deck. A character chip alone would have switched Clear all on while there was nothing deck-side to clear. `deckMentions` filters character mentions out for the `idle` computation and for the clear itself, so Clear all still means "reset the prompt and the references" and a prompt that only names a character is cleared by emptying the text as before.

### ui/prompt/reference-deck.ts · referenceRoom
- refers-to: frontend/src/ui/prompt/reference-deck.ts :: referenceRoom
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`referenceRoom()` returns the free slots and the total of the `referenceImages` group, and null for any deck whose image group is not `referenceImages`. That is the single test for "this model can take characters": it is null on models with no reference images (Characters entry hidden, R-PRM-042), on a `sourceImage` model (a source image is not a reference), and on video keyframe mode, where the deck has first and last frame slots and no images group. In keyframe mode a character's image would have had no legal route into the request, so the entry is simply not offered there; switching the video page to References brings it back. The deck's own fallback cap of 3 when a model gives no maximum applies unchanged.

### ui/create/page.ts · characterPlan, withCharacters, characterNote
- refers-to: frontend/src/ui/create/page.ts :: characterPlan, withCharacters, characterNote, paintState
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A mentioned character adds its image to `media.referenceImages` at request time (`withCharacters`), not to the deck: the deck is what the person placed, the character is a name in the prompt. `characterPlan` walks the characters named in the prompt in prompt order and fills the free reference slots; a character whose image is already in the deck counts as sent and takes no slot; one that finds no room is dropped, never silently, and the request never exceeds the model's cap (R-PLT-041). The result feeds one line of hint text: "@A, @B are sent as reference images." or, when something was dropped, "No room for @C. This model takes up to N reference images." The drop message is a warning and outranks plan warnings; the sent message is info and shows last, so a missing key, a missing option or a blocking plan error always wins the single hint line. The plan request and the submit both go through `request()`, so the cost estimate counts the character images too.

### ui/create/page.ts · charsOn, paintChars, characterMentions
- refers-to: frontend/src/ui/create/page.ts :: charsOn, paintChars, characterMentions
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The Characters toolbar button is created once and toggled with `hidden` from `paintChars`, which runs after the deck changes, on a model change, on a language change and when the character list changes; the button never appears or disappears by node insertion, so the toolbar does not shift. The toolbar order is model picker, History, Characters, mode switch, option bar. `charsOn` is false on the `solid` pages (3D and worlds, which have no `@` mentions) and wherever `referenceRoom` is null. `characterMentions` hides a character whose label is already taken by a deck reference, so the `@` list never offers two things with the same name.

### ui/create/page.ts · pickCharacters, previewMention
- refers-to: frontend/src/ui/create/page.ts :: pickCharacters, previewMention
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The pick dialog is limited to the model's total image slots (at least 1), and the chosen names are appended to the prompt as `@Name ` through `promptStore.patch(..., 'characters')`, with a space inserted only when the text does not already end in one; characters already named in the prompt are not added twice. The patch goes through the store, not the editor, so the editor and the saved draft stay in step. Preview from a character chip opens the lightbox on the character's image (`getMedia(imageId)`) rather than on a deck item, because a character is not a deck item.

### ui/lightbox/tags-editor.ts · TagsEditor
- refers-to: frontend/src/ui/lightbox/tags-editor.ts :: TagsEditor
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Commit on comma, Enter or blur; Backspace on an empty input removes the last chip (R-PRM-082). Suggestions are the library's tag names (`listTags`, cached for 30 s), starts-with first then contains, cut at 8, in a fixed popover appended to the overlay root so the side panel's scroll never clips it. Arrow keys move, Enter or Tab take the highlighted option, and a pointer press on the list does not blur the input. Escape closes the suggestions first; with text typed and no list it clears the text; only then does Escape reach the lightbox, through a document capture listener that consumes the key while the editor has something to give up.

### ui/lightbox/tags-editor.ts · schedule, flush, sameSet
- refers-to: frontend/src/ui/lightbox/tags-editor.ts :: schedule, flush, sameSet
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Every change replaces one pending job and restarts a 450 ms timer, so a burst of commits is one `PUT /api/media/{id}/tags`; while a save runs, newer edits wait in `pending` and go out right after it, so two saves never race and the last state wins. The engine returns tags sorted; when the returned set equals what is on screen the on-screen order is kept, otherwise chips would reorder a moment after typing. On failure the chips go back to the last saved tags and a toast says the tags could not be saved. The media object held by the lightbox is mutated in place so the feed and the next open see the new tags without a refetch; a library `changed` event for the shown item, outside a 1.5 s echo window around our own writes, triggers one background refetch so an outside edit shows up.

### ui/lightbox/tags-editor.ts · FavouriteToggle
- refers-to: frontend/src/ui/lightbox/tags-editor.ts :: FavouriteToggle
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The star flips at once (optimistic) and the `PATCH /api/media/{id}` goes out in the background; rapid clicks collapse to the final value, with `prev` remembered from before the first click so a failure restores the real earlier state and toasts. It carries `aria-pressed` and a label that says what a press will do. It sits at the front of the lightbox tool row and the tags section sits above the references section; both are inserted once in the lightbox constructor and filled in `render()`, so opening a different item patches text and state without rebuilding the panel.

### ui/lightbox/lightbox.ts · tags, fav
- refers-to: frontend/src/ui/lightbox/lightbox.ts :: Lightbox
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

W3 owns this file and edited it at the same time (viewer slots, see the next W3 section). W2's footprint is five small regions: one import, two fields, one constructor line pair (`refSec.before(tags.el)` and a `prepend` on the tool row), and one `show` pair at the end of `render()` after `renderActions`. Nothing else in the file was touched. If a later merge reflows the panel, keep those five.

### ui/jobs-list.ts · Parts.prompt
- refers-to: frontend/src/ui/jobs-list.ts :: Parts, ROW, paint
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Each row template gains a `<p class="cv-jobs-prompt" hidden>` under the title. For a `gen.*` job `paint` fills it with `jobPrompt(job)` (the request prompt, from the feed model so the list and the feed read it the same way) and clears `hidden`; other kinds leave it hidden, so rows for imports and character preparation keep their height. The line is clamped to two lines in CSS, so one long prompt cannot stretch the panel, and it is plain text set with `setText`.

### ui/feed/feed.ts · primeJobs, start, mergePage
- refers-to: frontend/src/ui/feed/feed.ts :: primeJobs, start, mergePage
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Verifier finding D4-01: after a reload, failed cards sat together at the top while live ones had been interleaved with results by time. Cause: the first page of results was composed as soon as the library list returned, and the jobs list arrived later; failed cards were then added by `unshift`, which puts them first whatever their time. Fix in two parts. `start` now waits for the library page and a shared `jobs.resync()` together (`primeJobs`, one promise for every page's feed, failure tolerated), so the failed jobs are known when the first compose runs. And the path that composes while gated now goes through `mergePage`, which merges by time and then reflows or reorders in one pass instead of appending.

### ui/feed/feed.ts · admit, spotFor, insert(exact)
- refers-to: frontend/src/ui/feed/feed.ts :: admit, spotFor, insert
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`admit` no longer assumes a late card belongs at the top: `spotFor(group)` finds where the card's time falls among the cards already shown (top, bottom, or after a given slot) and `insert(group, where, true)` places it there. The `exact` flag makes the grid call `reflow()` after an insert into the middle, so the columns pack as if the card had always been there and later cards do not keep stale positions. A card arriving at the top of the list still takes the same smooth path as before; only the middle and bottom cases changed. Measured with a layout-shift observer at 4x CPU on 5 results and 5 failures, with the jobs response delayed 0 and 1700 ms, in grid and list: reading order newest first with each failure beside its time slot, layout shift 0.0000 in every run bar one 0.0396 reading in a single grid run under load that did not repeat in five reruns.

### styles/characters.css · .fc-tg-sug, .fc-hx-pop, .fc-ch-form
- refers-to: frontend/src/styles/characters.css :: .fc-tg-sug, .fc-hx-pop, .fc-ch-form
- kind: explainer
- logged: v0.3.0 · 2026-11-01

One sheet for the window's character, history and tag styling, imported by the four files that use it (`ui/library/characters.ts`, `ui/prompt/history.ts`, `ui/lightbox/tags-editor.ts` and `ui/jobs-list.ts`). The only stacked element is the tag suggestion list, which is fixed at `var(--z-context)` in the overlay root; the history popover and the character dialog take their layers from `PickPop` and `Dialog`. The history empty and error panes carry a `min-height` of 232px and the character list pane a reserved minimum, so a state change swaps text and never moves the frame. `[hidden]` is restated on the panes whose `display` is set in the sheet, because an author `display` beats the attribute. Colours, spacing, radii and shadows are tokens throughout.

### styles/tokens.css · --fc-mn-character-1, --fc-mn-character-2, --fc-mn-character-3
- refers-to: frontend/src/styles/tokens.css :: --fc-mn-character-1, --fc-mn-character-2, --fc-mn-character-3
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Three chip tones for character mentions, added next to the existing mention tones: orchid, rose and sky. The existing palette already uses most hues, so a character chip is told apart from an image chip by more than colour: it carries the avatar, and the `@` list prints the word "Character" on its row. One-line additions, as the brief allows.

---

## 3D and splat viewers, covers: ui/viewers/*, io/api-covers.ts (v0.3.0, W3) {#v030-w3}

### ui/viewers · shell and core split
- refers-to: frontend/src/ui/viewers/ :: model-viewer.ts, splat-viewer.ts, viewer-shell.ts, stage.ts, model-core.ts, splat-core.ts
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`three` and Spark are 3 MB of code that most sessions never need. The viewers are therefore written as a light shell (DOM, toolbar, loading note, state) and a heavy core (`stage.ts`, `model-core.ts`, `splat-core.ts`), and a shell reaches its core only through `await import('./model-core')` or `await import('./splat-core')`. Nothing in the main bundle names `three` or Spark, even if a shell is imported statically: the glue that stays in main is `cover.ts`, `kinds.ts`, `lightbox-views.ts` and `api-covers.ts` (3,754 bytes by source map, plus the small edits listed below). The built chunks are `stage` 613.9 kB (gzip 152.9), `model-core` 76.1 kB (22.6), `splat-core` 2,518 kB (896.6, Spark with its WebAssembly and worker source inlined), and the three shells at 2.5 to 3.4 kB each. Opening a model fetches `stage` and `model-core`; opening a splat fetches `stage` and `splat-core`; `stage` is shared.

Rule for later edits: a file under `ui/viewers/` that imports `three`, `three/addons/*` or `@sparkjsdev/spark` must be one of the three core files. `viewer-shell.ts` takes `StageColors` as a type only. If a shell ever imports a core statically, Vite reports INEFFECTIVE_DYNAMIC_IMPORT and the viewer code lands in the main bundle; the last `npm run build` has no such warning.

### ui/viewers/stage.ts · Stage
- refers-to: frontend/src/ui/viewers/stage.ts :: Stage, rootZoom, disposeTree, disposeMaterial
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Frames are drawn on demand: `request()` arms one animation frame, `tick` runs the content hook (the animation mixer) and `controls.update()`, renders, and re-arms only while one of them reports movement. An open viewer that nobody touches costs no GPU time. Lighting for models is a 0.5 intensity room environment through PMREM, a hemisphere light, a key and a fill light and a light fixed to the camera, with neutral tone mapping; splats use no lights. Camera: 50 degree field of view, placed on the (1, 0.7, 1) diagonal at the distance where the bounding sphere fits the narrower axis plus 10 percent (`PAD`), near plane at 1 percent of the radius and far plane at the distance plus 200 radii, so a model at any normalised size has a usable depth range.

`rootZoom()`: the app scales its UI with `document.documentElement.style.zoom`. `clientWidth` is in unscaled CSS pixels, so a canvas sized from it is too small on screen at zoom above 1 and the picture is stretched. `resize()` multiplies the host size by the zoom factor and gives the controls a `rotateSpeed` and `panSpeed` equal to the factor, so a drag of N screen pixels turns the view by the same angle at every zoom. Checked at 1, 1.25 and 0.8: canvas backing size 600x400, 750x500, 480x320, the model fills the same fraction of the frame (width 0.32, height 0.545) and stays centred.

`frame()` drains orbit momentum before it places the camera. OrbitControls damping is per frame, not per second, so after a drag it keeps coasting; calling `Fit` while it coasts moved the camera a few degrees away from the framing after the click (measured: 3.6 degrees after 1.5 s on software GL). `frame()` now runs one `controls.update()` with damping off at the old position, which consumes the leftover without moving the new camera; Fit then returns to the exact starting camera (2.4132, 2.6892, 2.4132 before and after an orbit plus a wheel zoom).

`snapshot(size, background, settle)` is async: it hides the grid (the only helper that must not appear in a cover; a skeleton drawn for a mesh-less rig stays, so such a file gets a skeleton cover), sets pixel ratio 1 and a square size, puts the camera on the 45 degree diagonal at aspect 1, awaits `settle` (Spark needs its sort to finish, see splat-core), renders, encodes PNG with `toBlob`, and restores everything in `finally`.

`release()` and `dispose()`: `release()` stops the loop, disconnects the resize observer and disposes the controls; `dispose()` calls it first, then frees the grid, the scene tree, the environment target and the renderer, calls `forceContextLoss()` and removes the canvas. They are separate because OrbitControls registers a key listener on the canvas root node (the document while the canvas is attached) and removes it from `canvas.getRootNode()` on dispose. If the canvas has already left the page, the root node is the canvas itself, the removal misses, and the listener on the document keeps the whole stage alive. Disposing the controls while still attached is therefore a rule, which is why the splat core calls `release()` synchronously and delays only the GPU teardown (see splat-core).

### ui/viewers/model-core.ts · ModelCore
- refers-to: frontend/src/ui/viewers/model-core.ts :: ModelCore, NodeLines, describe
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Normalisation: the loaded scene sits under a pivot that is scaled to 2 / (largest edge of its bounding box), centred on x and z, and stood on y = 0. A model authored in millimetres, metres or at a node scale of 37,000 (the test file) therefore frames identically, and the camera planes never need tuning. The box is exact (per vertex) up to 400,000 vertices and by object bounds above that, to keep a large file from stalling the open. Non-finite boxes fall back to scale 1.

Animation: the first clip plays on open. "Rest pose" stops every action and restores the position, rotation and scale of every node and the morph influences captured before the mixer ever ran. A clip change starts the new action from the rest pose, so a clip that animates only some bones does not inherit the previous clip's pose.

Skeleton: a `SkeletonHelper` when the file has bones, drawn on top (`depthTest` off, render order 10). A file with a node hierarchy and clips but no mesh and no bones gets `NodeLines`, a line list from each node to its parent that follows the animated world matrices, because a rig exported without a skin would otherwise show an empty frame. A mesh-less rig opens with the skeleton on. The lines are one pixel wide (a WebGL limit for lines) and use the accent colour; on a bright texture they are easy to miss, which is a known cosmetic limit.

Loading: the file is fetched by `download()` with an abort signal and handed to `GLTFLoader.parseAsync`, instead of `loadAsync`, because `loadAsync` cannot be cancelled and a stalled download kept the cover queue blocked past its 30 s limit (measured 36 s before the change, 30.1 s after). `dispose()` aborts the fetch. Meshopt compression is supported (the decoder ships inside `three`; a 15 kB torus encoded with the meshoptimizer encoder loads). Draco and KTX2 are not: the loader is given no decoder and `describe()` turns the loader's error into "This file is Draco compressed, which the viewer does not read yet." and the KTX2 equivalent. Adding them means shipping the Draco decoder and the Basis transcoder as same-origin files (no CDN under the CSP) and is left for the owner to decide.

### ui/viewers/splat-core.ts · SplatCore
- refers-to: frontend/src/ui/viewers/splat-core.ts :: SplatCore, bounds, orient, settle, drain, INIT_MS, DRAIN_MS
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Fit uses a trimmed box, not the true extents. Trained splats carry stray floaters far from the subject; a plain bounding box frames the floaters and shrinks the subject to a dot. `bounds()` samples up to 80,000 centres, sorts each axis and drops 2 percent at each end. The test file has 25 far floaters among 5,225 Gaussians and frames on the pillar and disc; the floaters are visible at the frame edge, as they should be.

Orientation: files from training pipelines are y-down, so the default is a half turn about x (a quaternion of (1, 0, 0, 0)), with a toolbar toggle "Flip upside down" for files that are already y-up. The fit is computed for the flipped or unflipped box, so the toggle re-frames. The default is a guess about the common case, not a property of the format; check it against the first real world file the generation path returns.

Settling: Spark sorts splats in a worker and draws a half-sorted frame until it finishes. `settle()` renders until Spark reports no sort in flight for four polls (60 ms apart, at most 9 s) before a cover is read, so a cover never captures an unsorted frame. Capture of the 5,225-splat file takes 2.0 to 3.4 s on software GL.

Initialisation guard: `INIT_MS` is 60 s. With WebAssembly blocked (CSP without `wasm-unsafe-eval`) `mesh.initialized` never settles and the viewer showed "Loading" forever; it now fails with the normal "could not be read" note after the limit.

Disposal, in this order: `abort()` the download, `stage.release()` (controls and observers, synchronously, while the canvas is still attached), remove the mesh, then `drain()`. `drain()` waits up to 3 s (`DRAIN_MS`) for `spark.sorting` to be false before disposing Spark and the stage. Disposing while a sort is in flight made an unhandled rejection: the depth read-back polls a GPU fence that fails once the context is lost, and three rejects that promise with `undefined`. It cannot be caught from outside Spark (it was traced to three's fence poll with the debugger), and by Spark's source a pending sort call would also reject with "Worker terminate" if the worker were ended mid-sort (not observed here). The teardown therefore waits for the pipeline to go idle. Before the wait existed, 16 of 20 close cycles raised the first rejection.

Spark keeps three static full-screen quads (`PackedSplats`, `Readback`, `SplatAccumulator`) that it never disposes. Each new renderer registers dispose listeners on their shared geometry and material, and those listeners close over that renderer, so every closed splat viewer stayed in memory with its lost context and canvas (20 of 20 retained after 20 cycles). `drain()` disposes the three quads and their materials after Spark itself; after the change 0 of 20 are retained (checked with a heap snapshot after a full collection). Cost: a splat viewer that closes while another splat viewer is open makes the other re-upload one quad and recompile one program on its next frame. These statics are typed in Spark's declarations but are not documented; the version is pinned at 2.3.1 and the lines should be rechecked when it moves.

Workers: Spark keeps a shared decode pool of up to four workers that is never torn down (private `workerPool`); one stays alive after the viewers close. The sort worker and the level-of-detail worker belong to the renderer and end with `spark.dispose()`: over 20 cycles workers created minus workers ended stayed at 1. One Spark texture also remains undeleted on the dying context (6 textures at context loss against 5 for an empty stage); the context loss frees it.

### ui/viewers/cover.ts · ensureCover, coverKey, onCover
- refers-to: frontend/src/ui/viewers/cover.ts :: ensureCover, coverKey, onCover, CoverOptions, TIMEOUT_MS, RETRY_MS, MAX_BYTES
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The engine stores a cover per item (`coverId`) and serves it as the thumbnail; the window makes it, because only a browser can render a GLB or a splat. `ensureCover(media, opts)` never rejects and returns when the cover is stored or the attempt is over.

One queue (`tail`): jobs run one at a time, so a library of 300 uncovered models never holds more than one WebGL context. Six simultaneous requests were checked: peak live contexts 1, five covers made, the unreadable file failed and is remembered.

Limits: 30 s per job (`TIMEOUT_MS`). The abort releases the viewer at once and `Promise.race` against the abort ends the wait even if the load or the capture hangs, so one stuck file cannot block the queue (checked with a file served for 36 s: the job ended at 30.1 s, one context created and lost, no canvas left). A failure is remembered for 10 minutes (`RETRY_MS`) so a scrolling library does not retry a bad file on every bind. Files over 96 MB are skipped unless the caller supplies the file itself (`source`), because decoding them in the page would stall it.

`still()`: the library grid passes a check that the tile is still mounted. The check runs when the job reaches the head of the queue, so tiles scrolled away while waiting cost nothing (five jobs queued, tiles unmounted after 1.2 s: one context created, four skipped).

World with a reference image: a splat whose job has an image in `payload.request.media` takes that image as its cover through `PUT cover {mediaId}` with no rendering (checked: 25 ms, 0 contexts, `coverId` becomes the image's id). A splat whose job has no image, an imported splat and every model are rendered.

`coverKey(m)` is the cache-busting stamp: the time of a cover made in this session, else the engine's `coverId`. Thumbnail URLs append `&c=<key>`, so the browser fetches the new picture when a cover changes and a covered item is not refetched otherwise. `onCover(fn)` tells the feed card, the library grid and the picker modal when a cover lands (the upload dialog waits on the promise instead); each listener is guarded so one failing view never stops the rest.

W4 calls `ensureCover` for finished mesh and splat jobs (`ui/create/covers.ts`); nothing else in this window needs wiring.

### ui/viewers/lightbox-views.ts · ThreeView; ui/lightbox/lightbox.ts
- refers-to: frontend/src/ui/viewers/lightbox-views.ts :: ThreeView; frontend/src/ui/lightbox/lightbox.ts :: viewerFor, model, splat, NO_PREVIEW
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`ThreeView` is the lightbox's view slot for a model or a splat. `show(m)` is a no-op for the item already shown; otherwise it creates the viewer lazily (first use pays the import), loads the file and, if the lightbox moved on in the meantime, drops the result by ticket. `stop()` disposes the viewer and empties the slot, so only one WebGL context exists at a time even while stepping through a mixed set (7 items stepped, one canvas and one live context throughout, 0 layout shift entries, 0 CSP violations). `lightbox.ts` got the two slots, the `viewerFor` choice by `previewable(m)`, the entry in the stop list on close, and the model line of `NO_PREVIEW` now reads "This 3D format cannot be previewed here" (only a model that is neither GLB nor glTF reaches it). The edit is small because W2 also works in this file (see the W2 section, tags and fav).

`ThreeView` imports `viewers.css` itself: the lightbox slot class `.fc-lb-three` must be styled before the lazy shell has loaded, or the slot would flash unstyled on the first open.

### ui/feed/card.ts, ui/library/virtual-grid.ts, ui/library/library-modal.ts · 3D thumbnails
- refers-to: frontend/src/ui/feed/card.ts :: load, coverFor, offCover; frontend/src/ui/library/virtual-grid.ts :: url, coverArrived, bind; frontend/src/ui/library/library-modal.ts :: loadThumb, coverReady, revive
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A model or splat shows its glyph until it has a cover, then the cover, in place, through the same image swap the other kinds use, so nothing reflows (tile and card sizes are fixed by their aspect ratio). Card: `load()` waits for a cover key, remembers which key it painted (`coverFor`), and repaints on `onCover`. Grid: `bind()` asks for a cover only for tiles that are mounted (`still`), `coverArrived` resets the tile's thumb state and requeues it. Picker modal: the tile is observed like an image tile; when it scrolls into view and has no cover, `loadThumb` asks for one and returns; `coverReady` re-observes it when the cover lands, and a kept tile with no thumb is observed again on re-render so a job skipped as stale is retried. The `has-thumb` class is set on the first painted cover, as the image tiles have it from the start. Checked with real tiles: seven grid tiles, six covers made one after another (21 s in all on software GL) and swapped in; picker with twelve items, two fresh splats covered in about four seconds each, the unreadable file stays on its glyph.

`library-modal.ts` and `virtual-grid.ts` belong to W1; the edits are the smallest that give 3D tiles a cover and were made against the current text of each file.

### ui/upload/upload-dialog.ts · 3D and splat rows
- refers-to: frontend/src/ui/upload/upload-dialog.ts :: DEFAULT_KINDS, Row.cover, cover, paintThumb
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`DEFAULT_KINDS` gains `model` and `splat`; the accept list adds `.glb .gltf .obj .stl .usdz .fbx .ply .dae .spz .splat .ksplat` (the engine decides the final kind; `.fbx` is accepted for the library but the viewer does not read it, no conversion is made). After a model or splat import, `cover()` runs `ensureCover(item, { source: row.file })` using the local `File`, so the cover is made without downloading the file again. The row shows "<size> · Making cover..." in its sub line (an existing line, so no reflow) and the thumb switches to the cover when it lands. Three files (GLB, PLY, glTF) went through the real dialog: each got a 96 px cover thumb. Layout-shift entries during that run: 0.0293, 0.0001, 0.0001. The first is on the dialog opening or the rows being added; it was not traced, because the dialog list is the existing component and the cover work only changes an existing text line and an image source.

### frontend/package.json, package-lock.json · dependencies
- refers-to: frontend/package.json :: dependencies, devDependencies
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`three` 0.186.1 and `@sparkjsdev/spark` 2.3.1 in dependencies, `@types/three` 0.186.0 in devDependencies, all exact pins (Spark needs three at 0.180 or newer; one copy of three is installed, deduped). Spark brings `fflate` 0.8.3. `@types/three` pulls in dev-only packages (listed in LICENSES.md, section 4) that never ship. Both runtime packages are loaded only through dynamic `import()` from the three core files. `src/version.ts` reads `package.json` for the version and Vite inlines the whole object, so the dependency names appear as strings in the main bundle; that is not code. Licences and notices: LICENSES.md section 3 and NOTICE.

### ui/icons.ts · gridFloor, skeleton, flipView
- refers-to: frontend/src/ui/icons.ts :: gridFloor, skeleton, flipView
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Three inline `currentColor` glyphs for the viewer toolbar, added after `help` as one line each. Other windows edit this file in the same wave.

### ui/viewers · window policy (engine side)
- refers-to: backend/app/core/window.py :: policy
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

The viewers need `script-src 'wasm-unsafe-eval'` (Spark and the Meshopt decoder compile WebAssembly) and `connect-src blob: data:` (embedded GLB textures, self-contained glTF buffers). Both were added in `backend/app/core/window.py`; the full entry is in `backend/HASHOUT_LOG.md` under app/core/window.py. Without them every viewer and every cover render fails with a CSP page error.

### ui/viewers · not built
- refers-to: frontend/src/ui/upload/upload-dialog.ts, frontend/src/ui/viewers/ :: (spec rows R-PRM-085, R-PRM-086, R-PRM-088, R-PRM-089)
- kind: todo
- logged: v0.3.0 · 2026-11-01

- R-PRM-086 asks for character and animation uploads with rig types, a required animation duration, skeleton-only detection and double-submit protection. Only the GLB side is built: the shared upload dialog accepts GLB and glTF and makes their covers, the viewer detects a mesh-less rig and opens with its skeleton on, and importing the same file twice returns the same item (observed: the engine de-duplicates by content), so a double submit cannot make a second copy. The rig type and the animation duration are not asked for or stored: the engine has no field that carries either, and nothing is stubbed in the window. Add them with the engine row. R-PRM-085 (SPZ accepted, snapshot cover attached), R-PRM-088 and R-PRM-089 are built as described above.
- No FBX, OBJ, STL, USDZ or Collada preview and no conversion (R-PRM-086 without FBX conversion): those files import and get a glyph tile, and the lightbox says "This 3D format cannot be previewed here".
- Draco and KTX2 (see model-core).
- `.sog` is read by the splat viewer (Spark file type `PCSOGSZIP`) but the engine's `services/mediatypes.py` has no mapping for the extension, so a `.sog` import is stored as "other" and never reaches the viewer, and the upload dialog does not list it. One line in the engine's map plus one in the dialog's extension table would enable it; `.ksplat` has the same viewer support and is mapped, but no `.ksplat` sample could be made here, so it is untested.
- Splat cover for a world uses the reference image only when the job payload carries one; no other image source exists.
- Orientation default for splats (see splat-core) is untested on a real generated world.
- The Spark WebAssembly module's Rust crate licences were not audited (see LICENSES.md, section 11).

### ui/viewers · SEDO note (W3)
- refers-to: frontend/src/ui/viewers/stage.ts :: Stage.snapshot
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Every change to a file that existed before this window was made with hand `Edit` calls. One slip: the first rewrite of `Stage.snapshot` (to make it async with the settle step) was applied with a short Python script, on `stage.ts`, which was a new file of this window at that time. The result was read back and is correct, but it is outside the letter of the rule and is recorded here. Scratch test scripts, sample generators and the harness (all outside the repository) used scripts freely.

---

## Create pages: 3D objects and worlds, ui/create/solids.ts, covers.ts (v0.3.0, W4) {#v030-w4}

### ui/create/defs.ts · DEFS.object, DEFS.world, PageDef.deck, PageDef.solid, PageDef.actions
- refers-to: frontend/src/ui/create/defs.ts :: DEFS, PageDef
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Three fields were added to `PageDef` so `CreatePage` stays one class for all five pages instead of growing a subclass per medium. `deck` is the reference deck mode (`images` for both new pages; `null` keeps the old video rule that follows the keyframes or reference switch). `solid` marks a page whose results are 3D files: it turns on the cover work, the front-view note and the page-level blockers, and it switches off the `@` mentions and the character picker (a 3D model has no prompt text to name a reference in, and characters are an image and video idea). `actions` is the lightbox action list for the page; 3D pages list `recreate`, `download` and `delete` only, because "Make video" applies to still images. Job kinds are `gen.mesh` (media kind `model`) and `gen.splat` (media kind `splat`). The default model on each page comes from the catalogue order the engine returns, not from the window: it lands on Hunyuan 3D 3.1 Pro for objects and the cheapest Marble (Marble 1.0 Draft) for worlds.

### ui/create/solids.ts · folded, deckInputs, toRequest, toDeck
- refers-to: frontend/src/ui/create/solids.ts :: folded, deckInputs, toRequest, toDeck
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The planner takes 3D images as two inputs, `sourceImage` (the front view) and `views` (more angles), and the reference deck only knows `referenceImages`. Rather than teach the deck a third slot, a model that has `sourceImage` and `views` and no `referenceImages` is shown as one ordered list: `deckInputs` gives the deck a synthetic `referenceImages` limit of `1 + views.max` (`maxMB` and `types` come from the front-view slot, else from `views`), and `toRequest` splits the deck value back into `{sourceImage: first, views: rest}` on the way to the planner and the job. The prompt store keeps the request shape (so a job's saved `request.media` can be restored by Recreate unchanged) and `toDeck` folds it for display. Order is meaning: the first card is the front view, so dragging a card to the front changes the route. Models with `referenceImages` (world pages, the image page) pass through untouched. A model with a single image slot (`views` absent) is not folded and shows one card.

### ui/create/solids.ts · block
- refers-to: frontend/src/ui/create/solids.ts :: block, FREE_IMAGES
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Two things the planner does not refuse, so the page does. First, World Labs takes 4 images, or 8 when the request asks it to reconstruct the layout; the catalogue limit is 8 and the planner only checks that limit, so 5 to 8 images without Auto layout would reach the provider and fail there after the money is committed. `block` returns a hint when the model has the `reconstructImages` option, more than `FREE_IMAGES` (4) images are in the deck and the option is not on; the hint replaces the Generate state and `submit` toasts it. Second, the object picker listed models that edit an existing mesh (`sourceMesh` with `min` of 1: Smart Topology, Part, and the other repair models). Those cannot be run from this page until the mesh tools exist, so choosing one shows "works on an existing 3D model" instead of a request that cannot be built. The better fix was to not list them: the orchestrator moved those four catalogue entries to the page key `mesh-tools` (see backend/HASHOUT_LOG.md, app/catalogue/vocab.py), so this path no longer fires on the object page and stays as a guard. Coupling to keep: `reconstructImages` is the catalogue option key for World Labs "Auto layout"; if it is renamed, `block` must follow.

### ui/create/solids.ts · deckNote
- refers-to: frontend/src/ui/create/solids.ts :: deckNote; frontend/src/styles/create.css :: .fc-cr-note
- kind: explainer
- logged: v0.3.0 · 2026-11-01

A folded model needs one sentence the deck's own note does not carry: which image is the front. The note sits in the same slot as the deck (`deckSlot`), under the deck's own line, and is hidden for models that are not folded. A model that takes one extra view (`views.max` of 1) says the second image is the back view; a model with more says to add other angles after the first. Its height appears and disappears when the person picks another model, which is a response to their own click; no layout shift was recorded for it in the checks once the click was a real one.

### ui/create/covers.ts · coverJob, sweepCovers, queueCover
- refers-to: frontend/src/ui/create/covers.ts :: coverJob, sweepCovers, queueCover; frontend/src/ui/create/page.ts :: wire, onShow
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A mesh or splat result has no picture of itself, so the feed card shows a glyph until a cover exists. The cover is drawn by the window (the viewer renders one frame) and stored by the engine through `ensureCover`, which already queues, times out (30 s), remembers failures for ten minutes and, for a splat made from pictures, copies the first reference image instead of rendering. This file only decides which media to hand to it. `coverJob` runs when a job of the page's kind succeeds while the page is the active one and the job finished less than two minutes ago; it reads each result and queues it. `sweepCovers` runs each time the page is shown and queues the newest 40 generated items of the page's media kind that have no `coverId`, which is how results from a run that finished while another page was open, or from before this version, get their cover on next view. Both skip items that already have a cover, are not generated, or are not `model` or `splat`. The card repaints through `onCover` in the feed, so nothing here touches the DOM. The viewers chunk (about 3 MB for the splat renderer) is not pulled in by this file: `ensureCover` imports the viewer modules only when it renders.

### ui/create/page.ts · solid wiring
- refers-to: frontend/src/ui/create/page.ts :: wire, onShow, deckMode, applyStore, configure, afterDeck, request, blocked, paintNote, paintState, submit, open
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Small edits, all behind `def.solid` or `def.deck` so the image, video and audio pages behave as before. The deck reads and writes through `toDeck` and `toRequest` at four points (store apply, limits, the value that goes to the planner and the value that goes into the job), and nowhere else. `blocked()` runs inside `paintState` after the upload check and before the planner's own errors, and again in `submit`, so the Generate button, its title and the keyboard path agree. `open()` passes `def.actions` to the lightbox. Download goes through `saveMedia`, which is the generic path: the engine names the file from the model name and the stored extension (`.glb`, `.spz`, `.ply`), so a GLB is saved as a GLB and a splat as the splat file the provider returned. Not done: "Open in Scene". The lightbox action row is a closed list (`LightboxAction`) in a file outside this window's ownership.

### ui/create/page-switcher.ts · PageSwitcher
- refers-to: frontend/src/ui/create/page-switcher.ts :: PageSwitcher; frontend/src/ui/create/index.ts :: mountCreatePages
- kind: removed-code
- logged: v0.3.0 · 2026-11-01

Removed: the `LATER` set, the `is-later` class and "Phase 8" tag markup on the 3D object and World buttons, the click guard that ignored them, the `floating` constructor flag and the extra floating switchers that `mountCreatePages` appended to the two placeholder pages. Every page now builds a `CreatePage` and the switcher is one `<nav>` with five buttons. The matching CSS (`.fc-cr-pages.is-floating`, `.fc-cr-pg.is-later`, `.fc-cr-pg-tag`) is gone from `styles/create.css`.

### engine/prompt-store.ts · CreatePageId, PAGE_IDS
- refers-to: frontend/src/engine/prompt-store.ts :: CreatePageId, PAGE_IDS
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`CreatePageId` and `PAGE_IDS` grew from three ids to five. This file is outside this window's ownership row, but the per-page session state, the history and the controller are all keyed by it, and a page cannot exist without its id there; the edit is one union member each and nothing else in the file changed.

### ui/create · end-to-end results and findings
- refers-to: frontend/src/ui/create/solids.ts; frontend/src/ui/create/covers.ts; frontend/src/ui/create/defs.ts
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

Checked with a scratch engine, a provider mock and Chromium: request bodies from the window were validated against the saved provider schemas by the mock (no unknown fields, no violations). Object page: text only; one image (image route, `input_image_url` set); two images (`back_image_url`); four images (multiview route, four `image_urls`); a fifth image refused by the deck at the cap; Rodin keeps four; Trellis trims to one with the "Some references were removed" toast; Hunyuan Part blocked with its hint. World page: text only (`world_prompt` type `text`); three images (`multi-image`, `reconstruct_images: false`); five images blocked until Auto layout is on, then sent with `reconstruct_images: true` and five entries; eight images accepted and sent; a ninth refused by the deck cap; blank prompt blocked; TripoSplat blocked without an image and sent with one (PLY result). Results: cards land in the feed with glyphs, covers are made (live in 11 to 18 s with software GL, on next view for older ones), the card repaints without a reload, the lightbox opens the model or splat viewer, Download saves `.glb` and `.spz` files with the right bytes, Recreate on a world or object card restores prompt, model, option and the deck (8 images with Auto layout; 4 views). Layout shift at 4x CPU with real clicks: none while switching pages, adding images and picking models, except one 0.0015 shift of the toast stack when a toast leaves; at 900 px and in the light theme the same.

Findings outside this window, with their status at v0.3.0. (1) The engine's Content-Security-Policy had no `'wasm-unsafe-eval'` and the checks ran with the browser's CSP bypass because opening a 3D result or finishing a 3D job froze the window: resolved in `backend/app/core/window.py` by W3 (see its entry); `src-tauri/tauri.conf.json` keeps a `csp` without it, which does not reach the engine-served main window (see the backend log). (2) `GET /api/projects` answered 404 until the projects router was included: resolved, `main.py` includes it. (3) The lightbox hides Recreate for `model` and `splat` (`applicable('recreate')` allows image, video and audio only); the feed card's own Recreate icon works. Still open.

---

## Tool pages: Angles, Remove background and the tool page frame (v0.3.0, W5) {#v030-w5}

### ui/tools/tool-shell.ts · ToolShell
- refers-to: src/ui/tools/tool-shell.ts :: ToolShell, ToolShellOptions
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One frame for every tool page (Remove a region and Frame extractor import it too): a header (tool name, the action slot `actions`, the model picker slot), an empty state with Upload and Choose from library, a body with the work area, a side slot, a dock and a foot, and a hidden file input. The tree is built once; `setSource(media | null)` flips `data-state` between `empty` and `editor` and toggles `hidden` on the three sections, so nothing is created or destroyed when an image arrives. The page code appends to `work`, `dock` and `actions` and never touches the rest.

The root class is `fc-toolpage`, not `fc-tool`: `styles/feed.css` already owns `.fc-tool` (the 32 px feed toolbar buttons) and the first draft of the frame collapsed to a 48 px strip because of it. All other frame classes are `fc-tool-*` and do not collide (the only other file using `fc-tool-btn` scopes it under `.fc-mr-dock-r`).

The model picker is one `ModelPicker` node that moves between the empty card (before an image exists) and the header (once there is one). Remove background runs the moment an image is chosen, so without the card slot a user could not choose a model before the first run. `ModelPicker` is created with a no-op `onChange` and the page hears the choice through `models.on('selected')` filtered by page key, which is what `onModel` receives.

Files are taken only in the empty state: the card handles `dragenter`, `dragover`, `drop` and stops propagation, so the app's window-level drop overlay (which imports into the library and does nothing else) does not open on top of it. Once an image is set, a drop goes to the global overlay as everywhere else; the "+" tile and Change image are the in-page ways to swap the image. Import goes through `importMediaFiles` (so size, kind and duplicate rules are the library's), the first result is adopted, and a library pick goes through `openLibraryPicker({kinds, max: 1})`.

### ui/tools/tool-shell.ts · HistoryStrip
- refers-to: src/ui/tools/tool-shell.ts :: HistoryStrip, StripItem
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The strip is a keyed list drawn with `patchList`: tiles are created once per key and updated in place (class, label, `src`), so a pending placeholder becomes its result without a rebuild and a tile never reloads its thumbnail unless the URL changed. Tiles have a fixed `--fc-tile` box (64 px on Angles, 56 px on Remove background) and the image fades in on `load`, which keeps the strip at its final height from the first paint. Thumbnails use `mediaThumbUrl(id, 128)` (the engine's 128 bucket). Keyboard: Enter or Space picks, Delete or Backspace removes a removable tile. The optional "+" tile and the clear button are part of the same frame and are shown or hidden, never inserted.

### ui/tools/tool-shell.ts · RunBar, CostChip, runHint
- refers-to: src/ui/tools/tool-shell.ts :: RunBar, CostChip, runHint
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`RunBar` is the cost chip, the primary button and a two-line hint that is always in the layout (empty text, same height), so a plan error, a missing-key line or a failure notice appears without moving the button. The busy spinner inside the button goes through `pendingClass` (the shared delayed indicator), so a fast submit shows none. `CostChip` reads `plan.cost` and opens the shared `CostView`; it prints "price not published" for a null price and "free" for zero. `runHint` turns model, plan and plan error into `{blocked, hint, hintKind}` in one order: caller block, models not loaded, plan errors (first message plus "(+n more)"), missing provider key (the button stays enabled so the click can explain it), plan warnings, then a failed plan request. The hint carries the whole text in `title` because it is clamped to two lines.

### ui/tools/tool-shell.ts · PlanLoop, runGenerate
- refers-to: src/ui/tools/tool-shell.ts :: PlanLoop, runGenerate
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`PlanLoop` calls `planRequest` 250 ms after the last change, aborts the call before it, ignores a stale answer by sequence number and keeps the request signature, so `matching(req)` returns the plan only when it was computed for exactly the request about to be sent. A slider drag therefore costs one plan request, not one per step. `runGenerate` is the single send path: no key means a toast with an Open Preferences action (and the page's own `onError`), a plan error is shown and nothing is sent, a run at or above `COSTLY_USD` asks first unless `confirmCostly` is off, then `generate` with a fresh `clientRequestId`. After the response it resyncs the job store if the event stream has not yet delivered one of the new jobs. It returns the jobs or null, never throws.

### ui/tools/tool-shell.ts · trackJob
- refers-to: src/ui/tools/tool-shell.ts :: trackJob, untrackJob, Tracker
- kind: rationale
- logged: v0.3.0 · 2026-11-01

R-PGS-045 says results that arrive while the user is on another tool are still recorded. The page objects live as long as the window (mounted once, hidden by the studio switcher, never destroyed), so the module keeps one map of job id to handler and one `jobs.on('change')` listener. A handler runs whether or not the page is visible: on success it reads every result with `getMedia` and calls `done(job, media[])`; on any other final status it calls `fail(job, message)` with the engine's text, or a fresh one for cancelled, timed out or empty. A job that is already final when tracking starts (a very fast run) settles at once. `untrackJob` is called when the user removes a pending tile, clears the history or changes the image, together with `jobs.cancel`, so a late result for a thrown-away run is not recorded.

### ui/tools/orbit-sphere.ts · OrbitSphere
- refers-to: src/ui/tools/orbit-sphere.ts :: OrbitSphere, snapRotation, snapTilt, stepRotation, stepTilt, DEG_PER_PX
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Canvas 2D, not three. The widget is a 160 px wireframe with one small model; a second 3D context per page (and the dynamic import of a 0.186.1 module) would cost more than the 150 lines of projection it saves, and there is no new dependency. The canvas backing store is 160 times the device pixel ratio and is resized only when the ratio changes.

Drawing: unit sphere scaled to 40 percent of the box (64 px), eye at distance 6 on the z axis, perspective factor 6 / (6 - z). Twelve meridians every 30 degrees and parallels at 0, 30 and 60 degrees both sides; alpha 0.06 at rest, 0.12 while dragging; back-facing line segments are drawn at 55 percent of the front alpha. The camera is built from boxes plus a 20-sided lens, aimed at the origin, painted back to front with back-face culling and a fixed light. It sits at (sin r cos t, sin t, cos r cos t). Occlusion is done by order: a camera in the back hemisphere is drawn before a translucent disc, a camera in the front one after, so it dims behind the sphere and is solid in front. Colours are read from `--text-primary`, `--accent-color`, `--danger` and `--bg-node` at draw time, and a `MutationObserver` on the root and body redraws on a theme change; nothing is hard-coded.

Drag maths (R-PGS-048): 0.8 degrees per pixel, right adds to rotation, up adds to tilt, tilt clamped to the model's allowed range; the live values are floats and only the picture follows them. Pointer capture keeps the drag going outside the widget; release, cancel and lost capture all end the drag the same way. On end the rotation is wrapped into 0 to 360 and snapped to the nearest of 0, 45 ... 315 with no wrap-around candidate, so 337.5 and everything above it becomes 315 and an exact tie goes to the lower value (22.5 gives 0); tilt snaps to the nearest allowed value. `onChange` fires only if the committed pair differs from the previous one, so a click without movement is silent. The arrows step: up and down move one tilt notch and stop at the ends (the end arrow gets `aria-disabled`, not `disabled`, so it keeps focus); left and right step the rotation and wrap between 0 and 315. Arrow keys on the focused canvas do the same.

### ui/tools/angles.ts · AnglesPage
- refers-to: src/ui/tools/angles.ts :: AnglesPage, mountAngles
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Request: `{model, page: 'angles', prompt: '', options: {horizontalAngle, verticalAngle, zoom}, media: {sourceImage}, subscriberId: 'tool:angles'}`, the contract of R-PGS-044. Stored rotation is 0 to 315; the slider shows -180 to 180 (stored above 180 shown as stored minus 360) and `storedRotation` maps it back, so dragging the slider to -180 stores 180 and the thumb re-syncs to 180 when the pointer is released (a `holding` flag keeps the sync from fighting the thumb mid-drag). The sphere, the three sliders and the readouts always show the same triple; any one of them calls `configChanged`.

Choices that differ from a literal reading of the spec rows:
- Zoom starts at the catalogue's default (5, the normal medium shot) rather than 0, read through `optionDefaults`; the three allowed values 0, 5 and 10 are intersected with the model's `zoom` min and max.
- Tilt is intersected with the model's `verticalAngle` min and max, so a model that stops at 30 does not offer 60; the sphere clamps its drag and arrows to the same list (`setTilts`).
- A history entry stores the rotation, tilt and zoom that were sent, not whatever the controls say when the result arrives, so its tile label stays true after the user moved on.
- Download is disabled while any generation is pending (R-PGS-046) and while the source image (not a result) is active; the title says why.
- Removing a pending tile, Clear, and Change image cancel the pending jobs and untrack them; the library keeps anything already generated (every result is a library file).
- When one request creates more than one job, each job gets its own placeholder; a result that is already in the list (the library de-duplicates identical files) is not added twice.
- A failure puts an inline notice in the run bar hint ("That angle could not be made. ...") and drops the placeholder; the next change of any control clears it. The engine's own failure toast still shows; the inline line is for the user who missed it.

Layout: the stage is a fixed aspect box (`--ar` from the source) inside a container-query area, so the image fades in without changing the box, the status chip sits over the image bottom left and is toggled with `hidden`, and the panel under it is a three-column grid (orbit, sliders, run bar) that stacks under 760 px.

### ui/tools/remove-background.ts · RemoveBackgroundPage
- refers-to: src/ui/tools/remove-background.ts :: RemoveBackgroundPage, mountRemoveBackground
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Choosing an image runs the removal at once (R-PGS-050). While it runs the original shows at 30 percent under a scrim with the shared spinner (the veil is `hidden` until the mode is `busy`). The result is revealed with an 800 ms left-to-right wipe: the original lies over the checker and the result, its `clip-path` goes from `inset(0 0 0 0%)` to `inset(0 0 0 100%)` with a cubic ease-out through `Element.animate`, and a white edge bar travels with it. The bar moves by `transform: translateX(px)` computed from the stage width at the start, not by `left`: the first version animated `left` and a layout-shift observer at 4x CPU counted every frame of it (sum 0.009); with the transform the wipe adds nothing. `clip-path` and `transform` do not lay out. The wipe is skipped (straight to done) when the page is hidden, when `animations-disabled` is on the body, or under reduced motion. Measured as the time between `data-mode` becoming `wipe` and `done`: 829 ms in one run and 1088 ms in another, both on a loaded software-rendered Chromium (the cause of the longer one was not isolated; the animation itself is set to 800 ms).

Hold to compare: pointer down on the button shows the original, and `pointerup`, `pointercancel`, window `blur` and `mouseleave` on the document element all release, so releasing anywhere works, including outside the window; Space and Enter hold while pressed. Its two labels ("Hold to compare", "Showing original") sit in the same grid cell and one is `visibility: hidden`, so the button never changes width and the centred action row does not move. Selecting a history tile shows its pair at once with no wipe (R-PGS-051).

Failure (R-PGS-052, an improvement over the reference): any failure (no key, plan error such as a WebP source on a JPEG and PNG only model, submit error, job failure, cancelled, no image in the result) sets mode `error`, keeps the original on the stage, writes the reason in the note, shows Try again, and leaves the "+" tile and every earlier result usable. After a failed Run again the earlier tile is still there and picking it recovers the page. A successful run says "Saved to your library as {name}." (every generated file is already a library file). The file the provider returns can be identical to an earlier one (the library keeps one copy and the engine says so in a toast); the strip then keeps one tile and re-shows it with the wipe instead of adding a second tile for the same file.

The guided model's `autocrop` option is not exposed: the page has no option controls (the spec row lists none) and the catalogue default is used. Run again exists so a different model can be tried on the picture that is on screen.

### styles/tools.css · tool page styles
- refers-to: src/styles/tools.css
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Tokens only: no hex, no rgb, no raw z-index (nothing in these pages stacks above its parent, so none is needed; the source menu pop uses `PickPop`, which has its own layer). `--ar` (stage aspect ratio) and `--fc-tile` (tile edge) are set inline by the page. The stages use `container-type: size` on `.fc-tool-work` and `cqw`, `cqh` units so the stage is the largest box of the source's aspect ratio that fits, with no JavaScript measuring. `.fc-checker` is the transparency pattern for both pages; `.fc-range`, `.fc-slide-track` and `.fc-ticks` are reused from `picker.css`, not copied.

### ui/tools · open items and not run (W5)
- refers-to: src/ui/tools/orbit-sphere.ts, angles.ts, remove-background.ts, tool-shell.ts
- kind: todo
- logged: v0.3.0 · 2026-11-01

- Not run: a real Tauri window, WebKit (macOS) and WebView2 (`clip-path` animation through `Element.animate` is assumed from browser support), a real fal key (everything ran against the mock), a real image where the removal result has real alpha (the mock's cut-outs are opaque ellipses on a checker).
- The orbit canvas takes focus on pointer down, so a mouse drag leaves a focus ring on the widget in Chromium; left as is because it also makes the arrow keys work straight after a drag.
- The Angles page shows the two catalogue models' tilt and zoom limits only through `verticalAngle` and `zoom` min and max; if a later model adds options, the page ignores them.
- The two failure lines (the engine's toast and the inline notice) repeat each other when the user is on the page; the toast is the foundation's and was left alone.

---

## Tool pages: Remove a region and Frame extractor (v0.3.0, W6) {#v030-w6}

### ui/tools/mask-painter.ts · MaskPainter
- refers-to: src/ui/tools/mask-painter.ts :: MaskPainter, PainterState, MaskExport
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The mask is a list of vector operations (a stroke with tool, size and points; clear; invert), never a bitmap history. Undo and redo move one operation between two arrays and replay the rest onto a cleared canvas, so a 40-step history costs a few kilobytes and never a canvas copy per step. A stroke is drawn incrementally while the pointer moves (`drawStroke` resumes from the last drawn point) and the committed stroke is replayed identically on undo, so the live result and the replayed result differ only by edge anti-aliasing (measured: 47 of 28353 pixels).

The work canvas is the source size capped at 2048 on the long edge (`WORK_MAX`); a 3000 x 2000 photo paints on 2048 x 1365 and is scaled up at export. A second 128 px mirror canvas receives every stroke and answers one question cheaply: is anything painted (`filled`, any alpha of 24 or more). Scanning the work canvas on every pointer-up would cost milliseconds on large images; the mirror keeps Remove gating and the Clear and Invert buttons honest at no cost. The brush size is in screen pixels, converted to source pixels when a stroke starts (`size * natW / box.clientWidth`), so the circle under the pointer is the circle that gets painted at any fit scale. The ring and the pointer maths use `getBoundingClientRect` ratios rather than offsets, so the page `zoom` preference (root CSS zoom) does not skew them (checked at 0.8, 1 and 1.25: the painted pixel and the ring centre sat on the pointer).

`exportMask(edit)` draws the work canvas into a canvas of the source size, thresholds alpha at 128 and writes pure black or pure white RGB with alpha 255, white where the edit happens when `edit` is `white`, inverted when it is `black`. Polarity is applied here and only here: the overlay the person sees is always the tint on the picture, whatever the model wants. Measured on 800 x 600, 333 x 497 and 3000 x 2000 sources: exact source dimensions, exactly two colours, painted pixel count equal to the white (or black) count. An image above 100 million pixels is refused with a message instead of allocating canvases. The painter reads its tint from the CSS variable `--fc-mr-tint` (set to `--danger` in `tools-region.css`) so the overlay follows the theme.

Known gap: browsers apply EXIF orientation to `<img>`, so for a rotated JPEG the painter works on the displayed (rotated) size while the stored file may carry the raw size and an orientation tag. If the engine does not normalise orientation on import, a mask can differ in dimensions from the file it is sent with. Phone photos are the likely case; the fix belongs in the engine's import (bake the rotation in), not here.

### ui/tools/remove-region.ts · editColour
- refers-to: src/ui/tools/remove-region.ts :: editColour, BLACK_EDITS
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The catalogue has no field for mask polarity, only the model note. Three `remove-region` models send white as the erase area (`flux-pro-erase`, `finegrain-eraser`, `ideogram-object-removal`); `ideogram-4-5` (page `image`, `referenceImages` + `mask`) treats BLACK as the edit area, which its note says in words ("the mask is BLACK where the edit happens"). `editColour` matches that sentence (`mask is black where`, or `black marks|is the edit|erase|erased|removed area|region`) and defaults to white. The planner does not invert and does not know polarity, so the window is the only place it can be decided. This is a text match on prose, which is fragile if a note is reworded; the sound fix is a catalogue field (suggested: `"maskEdit": "white" | "black"` on a model's `inputs.mask`, validated in `catalogue/validate.py`, delivered by `/api/models`) and a one-line change in `editColour`. Verified with a scratch catalogue entry on page `remove-region` that copies the `ideogram/v4.5/edit` route: the uploaded mask was white-erase for the three real models and black-edit for the test model, in all cases binary at the source size, and every body validated against the saved schemas.

Request media keys follow the model: `sourceImage` when the model declares it, otherwise `referenceImages` (the black-polarity edit route), plus `mask`. `subscriberId` is `tool:remove-region` so the page's own job tracking (`trackJob`) sees only its jobs.

### ui/tools/remove-region.ts · RemoveRegion.request
- refers-to: src/ui/tools/remove-region.ts :: RemoveRegion
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The cost chip needs a plan before a mask exists, and a plan for a model that requires `mask` fails without one. The plan request therefore carries the source image's id as a stand-in for the mask; only the media count matters to the planner and to the price rules (no price here depends on the mask's content). The real request, sent by Remove, carries the uploaded mask's id. The stand-in never reaches `/api/generate`.

Remove exports the mask, imports it as a hidden library item (below), then calls `runGenerate` and `trackJob` from `tool-shell.ts`. The painter shows a busy veil from the first click ("Preparing the mask", then "Removing the region"); the veil is revealed by a 300 ms delayed CSS animation, so a fast export never flashes it. A successful run adds a history tile and loads the result as the new picture (the mask is cleared: the region is gone). A failed or cancelled run keeps the mask and its history so the person can retry. Cancel hangs over the cost row of the Remove button (absolutely positioned inside the dock's right column) so showing it moves nothing: when it was an in-flow button the Remove button jumped 91 px sideways on every run (measured 0.0015 layout shift, now 0).

### ui/tools/hidden-import.ts · importBlob
- refers-to: src/ui/tools/hidden-import.ts :: importBlob
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Masks (and frames parked for Create Video) must exist in the library because the engine hands providers a library id, but they must not clutter the library. `importBlob` uses the raw `importMediaFiles`, then `PATCH /api/media/{id}` `{hidden: true}`. The library is content-addressed: importing bytes that already exist returns the existing item. Hiding that item would hide something the person owns and can see. So an import is hidden only if the item is fresh (its `createdAt` is within 5 s before the call began) and was never imported visibly in this session; a visible import (Save) un-hides a duplicate that an earlier hidden import left hidden (measured: Turn into video, then Save on the same frame, leaves one visible item). PATCH errors are swallowed on purpose: a mask that stays visible is a nuisance, a failed run is a loss. The 5 s grace is a guess about clock skew between the window and the engine on one machine; both are local.

### ui/tools/remove-region.ts · video region removal (decision)
- refers-to: backend/app/catalogue/data/utility.json :: remove-region
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Video object or watermark removal was searched through fal's public model search (queries: remove object video, video erase, video eraser, video inpaint, video mask removal, video watermark). Active candidates found, schemas and `llms.txt` price text read: `bria/video/erase/mask` and `bria/bria_video_eraser/erase/mask` (input `video_url` and `mask_video_url`, both required; price text "$0.14 per seconds"; the video "must be less than 5s", `auto_trim` defaults on), `bria/video/erase/keypoints` (`keypoints` array, no mask), `bria/video/erase/prompt` (listed active, prompt driven, schema not read) and `fal-ai/void-video-inpainting` (`video_url` and `prompt` required, optional `quad_mask_video_url` or `mask_prompt`; "$0.05 per video", $0.1 with pass 2, SAM-3 mask +$0.05). No video model was added to `utility.json`, and the page lists images only.

Reason: the mask models want a mask VIDEO. Painting a static region would need a window or engine step that renders the painted mask into an mp4 at the source's size, frame rate and duration (frames of the mask repeated, binary), and the planner's input vocabulary (`planner/vocab.py`, `inputs.py`) has no mask-video input to carry it, nor a keypoints input. The window cannot encode mp4 without a new dependency, and engine routes and vocab are outside W6's files. The text and keypoints variants take no painted mask, so they do not fit a tool whose point is painting. To add video later: a vocab input `maskVideo`, an engine route that renders a PNG mask to a video matching the source (ffmpeg `-loop 1 -framerate <fps> -t <duration>`), a catalogue entry with the `$0.14 per second` price rule and the 5 s limit, and the page accepting kind `video`. The Bria endpoints are the best first candidates (binary mask, known price, short clips).

### ui/tools/frame-extractor.ts · FrameExtractor.extract
- refers-to: src/ui/tools/frame-extractor.ts :: FrameExtractor, frameTimes, clock
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Frames are taken in the window, not the engine: the video element already holds the decoded file, no round trip is needed, and the result is exactly what the person saw. For each time the page sets `video.currentTime`, waits for `seeked` (5 s timeout, then a message instead of a hang), waits one animation frame so the decoded frame is presented, draws the element onto a canvas of the video's native size and encodes PNG with `toBlob`. Times are `start + i * spacing` and stop at the first time past the duration (`frameTimes`, epsilon 1e-6); a time exactly at the end is clamped to the duration, and the seek is clamped 1 ms earlier (`END_GUARD`) because a seek to the exact duration shows the last frame inconsistently. Count is 1 to 50 and spacing at least 1 ms; out-of-range or empty input snaps back on change. The status line says "Only N frames fit before the end of the video" before the run, and Extract is disabled when no time fits.

Checked against `ffprobe -show_entries frame=pts_time` on a 6 s, 25 fps, 150-frame test clip whose frame index is drawn as 12 black or white blocks (robust to compression): eleven extracted frames across three runs (start 2.4 s at 500 ms, a start taken while the video was playing, a start of 5.5 s at 200 ms clipped to three frames) plus the last frame of a run from 5.0 s at 500 ms that ends on 6.000 s all decoded to the frame ffprobe says is on screen at that time (frame 60 at 2.4 s, 72 at 2.9 s, 149 at the clamped end), at 640 x 360, with zero mismatches. The player is paused for the run and restored afterwards: same position, and playing again if it was playing. Stop ends the loop between frames; tiles that were never filled are removed. A `SecurityError` from a tainted canvas gets its own message (it cannot happen for engine-served files, but a library entry could one day be remote). Tiles reserve their aspect ratio before the PNG exists (`aspect-ratio` set inline from the video size, with a pulsing skeleton), so a frame arriving moves nothing.

Save imports the frame as a visible library item through `importBlob(..., {hidden: false})` and the label becomes Saved. Turn into video imports it hidden (or reuses the saved item) and calls `makeVideo` from `engine/handoff.ts` rather than `toVideo`: `toVideo` takes a media list and opens Create Video with references, `makeVideo(imageId)` sets the start frame, keyframes mode and a model that accepts a start frame, which is what a still pulled from a video is for. Verified: Create Video opened with the frame as its first frame and the hidden item present in `GET /api/media?hidden=true`.

### styles/tools-region.css · layout
- refers-to: src/styles/tools-region.css :: .fc-mr, .fc-fx
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Tokens only, no z-index (stacking is DOM order inside the painter box: picture, compare picture, mask canvas, ring, busy veil). The box is sized in JS from the fit box's `clientWidth` and `clientHeight` (layout pixels, so the zoom preference does not double-scale it), upscaling to at most 3x. The prompt field keeps its place when a model has no prompt (`visibility: hidden` instead of `display: none`) so switching model does not move the Remove button. The Frame extractor's player is `fit-content` wide with a 480 px floor and its control row stretches to the video's width, so the seek bar tracks the picture; the view's height is `min(56cqh, 560px)` with the aspect ratio set from the library item before the video's metadata loads, so nothing resizes when it does. Measured at 4x CPU throttle with a layout-shift observer: loading a video, setting count and spacing, extracting, Save, painting, toolbar operations, switching model, generating, comparing and picking a history tile each scored under 0.002, and with a result of the same aspect ratio as the source the only shifts left are the global toast stack and the centred history strip gaining a tile (not this page). A result with a different aspect ratio (the mock returns square images) resizes the box once, 0.015.

### ui/tools · todo (W6)
- refers-to: src/ui/tools/remove-region.ts, mask-painter.ts
- kind: todo
- logged: v0.3.0 · 2026-11-01

Open: video region removal is not built (see the decision entry above); mask polarity is a text match on the model note until the catalogue gets a `maskEdit` field; a rotated JPEG can give a mask whose dimensions differ from the stored file unless the engine bakes EXIF rotation in on import.

---

## Storyboard tool: ui/tools/storyboard/*, io/api-projects.ts (v0.3.0, W7) {#v030-w7}

### io/api-projects.ts · project client
- refers-to: src/io/api-projects.ts :: listProjects, createProject, getProject, saveProject, patchProject, deleteProject, exportProject, importProjectFile, importProjectPath
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Written first because Home and projects import it. One function per route in the engine contracts table; document bodies are `Record<string, unknown>` with `{ $media: id }` as the only media reference form (the engine accepts 32-hex ids). `saveProject` is the whole-document PUT and the Storyboard never sends a partial doc. `exportProject(id, path = null, overwrite = false)` posts `{ path, overwrite }`; a null path lets the engine pick its default folder, and the Storyboard sends `overwrite: true` only when the person chose the path in a save dialog (the dialog already asked about replacing). `patchProject` takes `{ name?, coverId?, opened? }`; the Storyboard never sends a null cover (the engine would clear it), so removing the first shot's picture leaves the last cover in Recent until another picture is set, instead of blanking the card while a person is mid-edit.

### ui/tools/storyboard/model.ts · layout, indexAt, previousStart
- refers-to: src/ui/tools/storyboard/model.ts :: layout, indexAt, previousStart, nextStart, clampSec, parseDoc, toDoc
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Time is the only truth: a shot owns `[start, end)` computed by summing durations, and the selected shot during playback is `indexAt(playhead)`, never a stored value that could drift from the clock. A playhead exactly on a boundary belongs to the later shot; the last shot owns its end, so the head at the total still selects it. Previous follows the brief: more than 0.3 s into the shot goes to that shot's start, otherwise to the previous shot's start (the first shot stays at 0). The comparison runs on whole milliseconds (`Math.round(x * 1000) > 300`) so exactly 0.3 s counts as "not yet past the threshold" and goes to the previous shot instead of flickering on float error. Durations are clamped to 0.5..600 s and rounded to 0.1 s: at 80 px/s a pixel is 12.5 ms, and tenths keep the saved document and the length field readable. The 0.5 s floor also applies to the length field, not only to the resize handle. `parseDoc` accepts anything the engine stored (missing fields become empty strings, bad durations the default, an image that is not a `{ $media }` object becomes none, ids rebuilt when absent or duplicated) and `toDoc` writes the single `version: 1` shape.

### ui/tools/storyboard/store.ts · Store
- refers-to: src/ui/tools/storyboard/store.ts :: Store
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Playback is a requestAnimationFrame loop over wall time: `head = h0 + (performance.now() - t0) / 1000`, rebased (`h0`, `t0` reset) whenever the head is set by a seek or a structure change, so a frame that runs late or a throttled tab never makes playback slow; the clock cannot drift because frames only read it. Measured in Chromium against the clock: worst error 8.9 ms at 1x CPU (under one 16.7 ms frame); at 4x CPU the clock stays wall-derived and one boundary frame took 27.9 ms of main-thread work. Playing from the end restarts at 0; End pauses; leaving the tool, a hidden tab and focusing a text field pause. Editing durations or reordering while playing keeps the same absolute time under the head when the playing shot still exists (anchored to the shot and the offset inside it), and falls to the neighbouring shot when it was deleted. Events are split (`shots` with kind and id, `head`, `select`, `play`, `dirty`, `reset`) so each view repaints only what changed.

### ui/tools/storyboard/session.ts · Session
- refers-to: src/ui/tools/storyboard/session.ts :: Session, DEFAULT_NAME, LAST_KEY, readLast
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A storyboard is a project of kind `storyboard`. Creation is lazy: New and an empty first launch show an empty board and no project exists until the first change, then `POST /api/projects` once; everything after is `PUT`. This keeps Recent free of empty "Untitled storyboard" rows. Autosave waits 1000 ms after the last change and at most 5000 ms from the first unsaved one (a person typing continuously still gets saves); one `run` loop serializes saves so two never overlap and the newest document always goes last. A PUT answered 404 (the project was deleted elsewhere) recreates it and says so in a toast; any other failure keeps the dirty state, shows the engine's sentence, and retries after 5 s. Leaving the tool and a hidden tab call `settle()`, which flushes the sketch (`guard`) and then waits for the save. The cover is `coverId` of the first shot's picture, patched after a save and only when it changed. The last open project id lives in `localStorage` `formcraft.storyboard.last` (try/catch) and is reopened when the tool is first shown; a 404 for it quietly starts an empty board. Open also sends `{ opened: true }` so the engine's Recent order follows.

### ui/tools/storyboard/index.ts · mountStoryboard, transport commands, project opener
- refers-to: src/ui/tools/storyboard/index.ts :: mountStoryboard, Storyboard, registerCommands
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The studied app showed Space, Left, Right, Home and End hints it never bound; here they are real commands (`storyboard-play`, `-previous`, `-next`, `-start`, `-end`) registered through `commands.register` and `shortcuts.adopt`. The shortcut registry has no Storyboard surface (its surfaces are global, create, canvas, scene, board, edit), so they sit on `global` and gate themselves with `enabled()`: the tool must be the active studio, Home must not be covering it (`.cv-home:not([hidden])`), and there must be at least one shot. The app's key handler already declines while focus is in a text field, and skips Space and Enter on buttons, so typing and button activation are untouched; sliders and colour inputs keep their own arrow keys because the tool root stops those keys from bubbling. Follow-up (open): add a `storyboard` surface to `SURFACES` in `engine/shortcuts.ts` and `SURFACE_TEXT` in `ui/keyview.ts`, so the cheat sheet lists these five under Storyboard and not "Everywhere". Opening a project from outside goes through the Home and projects contract: the tool calls `registerProjectOpener('storyboard', ...)` at mount and, on first show, `takePendingProject('storyboard')` before the last-project memory, so a project opened from Home before the tool ever loaded is the one that shows (verified: one `GET /api/projects/{id}` for it, no second load; opening the project that is already open does nothing). "Open a file..." in the tool's own Open dialog calls `openProject()` from `ui/projects`, which also covers the desktop picker. Deleting a shot has no confirm: it shows a toast with Undo that restores the shot at its old place with its picture.

### ui/tools/storyboard/sketch.ts · SketchPad
- refers-to: src/ui/tools/storyboard/sketch.ts :: SketchPad, contentId, exists
- kind: rationale
- logged: v0.3.0 · 2026-11-01

1280x720 canvas, white, pencil in the chosen colour and size (1..32, default 4), eraser at three times the size (cursor `cell`), single click draws a dot, strokes are smoothed with midpoint quadratic curves over coalesced pointer events. Undo keeps 20 `ImageData` snapshots; Clear is one undoable step. After every stroke the canvas is encoded (`toBlob`) and held locally (`Pictures.hold`), so the filmstrip, timeline and stage show the picture straight away (measured 37 ms); the library upload waits for 1200 ms of idle, for Done, or for leaving the tool, so a stroke burst makes one upload. Starting a sketch on a shot that has a picture draws that picture first, fitted inside the canvas with its aspect kept (the studied behaviour stretches it; stretching distorts every non-16:9 picture, and a sketch over a photo is the common use). Library ids are content hashes with dedupe, so a snapshot may be an image the person already owns. Before each upload the pad computes the id (`crypto.subtle` SHA-256, first 32 hex) and asks `GET /api/media/{id}`; a 404 means the upload creates the file and the pad owns it. Only owned snapshots are deleted when superseded (never a library image the person chose), and only after the save that points the shot elsewhere has gone through and no other shot references it. The 404 probe shows as one line in the browser console per upload; there is no route that answers "does this id exist" without a 404. A blank sketch cleared back to white would hash like another blank, which is exactly why ownership is decided before the upload rather than by file name.

### ui/tools/storyboard/filmstrip.ts, timeline.ts, reorder.ts · transform-only geometry
- refers-to: src/ui/tools/storyboard/filmstrip.ts :: Filmstrip, FILM; src/ui/tools/storyboard/timeline.ts :: Timeline, TL; src/ui/tools/storyboard/reorder.ts :: Reorder
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Every shot thumbnail, timeline block, ruler tick, the playhead, the add button and the drop caret is placed with `transform: translateX()`; only a block's width is set inline. Nothing is positioned by flow, so adding, deleting, renumbering, resizing and reordering move boxes without layout (the layout-shift observer sees nothing). `patchList` keeps the nodes keyed by shot id, so a reorder moves nodes rather than rebuilding them and thumbnails do not reload. Reorder drags (both views) start after 5 px, move the item with the CSS individual `translate` property (separate from the `transform` that holds its slot), show a caret at the drop position, scroll the strip near its edges, and Escape cancels; a press without movement is a click that selects. The timeline resize handle uses pointer capture and `store.setDuration` per move, clamped at 0.5 s, so the block stops at 40 px. View metrics (`scrollLeft`, `clientWidth`) are cached by a scroll listener and a ResizeObserver, so the playhead follow-scroll never reads layout inside the frame loop. Delete and Backspace remove the selected shot and Alt+Left and Alt+Right move it, but only while the filmstrip itself has focus: they are not global commands, so Delete never clashes with text fields or other tools.

### ui/tools/storyboard/open-dialog.ts, bar.ts · fixed-size dialog and delayed state
- refers-to: src/ui/tools/storyboard/open-dialog.ts :: OpenDialog; src/ui/tools/storyboard/bar.ts :: Bar
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The Open dialog keeps its note line and a fixed-height list (`min(46vh, 340px)`) from the first paint, so "Loading..." turning into rows does not resize or re-centre the dialog (a 0.052 shift was measured before this and 0 after). The bar shows "Unsaved changes", "Saved" and a failed state in a reserved 112 px box; "Saving..." only appears after 400 ms (`delayedIndicator` idea), so quick saves never flash it.

### styles/storyboard.css · layout and themes
- refers-to: src/styles/storyboard.css :: .fc-sb
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Fixed grid rows `44px minmax(0, 1fr) 124px 108px 52px` (bar, stage, filmstrip, timeline, transport) and a 280 px editor column (224 px under 960 px wide), so no row changes size with content. The stage frame is 16:9 by container query inside the free area; the dock row under it is 44 px for both the caption and the sketch tool bar (swapped with `hidden`). The editor column scrolls inside itself with `scrollbar-gutter: stable`; the length field sits on one line with its label so the whole form fits a 900 px high window. A caption number box has `min-width: 8ch` and tabular numerals, so "Shot 1" to "Shot 4" no longer nudges the title (3 px shifts measured before). Timeline blocks that show a picture use `--text-on-accent` over the dark scrim, so labels stay legible in light themes. The only literal colour is the white sketch paper. Every `z-index` is `--z-raised` or `--z-selected`.

### ui/icons.ts · sbSkipStart, sbSkipEnd, sbStepBack, sbStepForward, sbPencil, sbEraser
- refers-to: src/ui/icons.ts :: sbSkipStart, sbSkipEnd, sbStepBack, sbStepForward, sbPencil, sbEraser
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Six one-line additions after `maskCompare`: inline `currentColor` strokes for the transport (jump to start, previous, next, jump to end) and the sketch tools. Other windows add icons to the same file in the same turn; the line breaks around these six are untouched.

### ui/tools/storyboard · SEDO note (W7)
- refers-to: frontend/src/ui/tools/storyboard/ (one file new to this window)
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

The orchestrator records that W7 used one Python rewrite on one of its own new files, which is outside the letter of the single-region hand Edit rule. The W7 fragment itself carries no SEDO statement and does not name the file or the step, so none is named here. Recorded as reported.

---

## Home and projects: ui/projects/*, Home, menus (v0.3.0, W8) {#v030-w8}

### ui/projects/kinds.ts · KINDS, kindDef, blankDoc
- refers-to: src/ui/projects/kinds.ts :: KINDS, kindDef, blankDoc
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Five kinds are listed, the engine accepts one (`storyboard`; `services/projects.py` `KINDS`). The four others (canvas, scene, board, edit) are rows with `ready: false`: the New project dialog dims them and says "Arrives with <studio>", and `showProject` refuses to open one (a file made by a later version still imports and sits in Recent, the window says which studio it needs). Flipping a kind on when its studio lands is `ready: true` here plus the engine adding the kind. `kindDef` gives an unknown kind a capitalised label and the file glyph, so a project from a newer engine still draws. `blankDoc('storyboard')` is `{version: 1, selected: null, shots: []}`, the document the Storyboard's `parseDoc` writes for an empty storyboard; any other kind gets `{}`.

### ui/projects/store.ts · projectStore
- refers-to: src/ui/projects/store.ts :: ProjectStore, projectStore, summaryOf
- kind: rationale
- logged: v0.3.0 · 2026-11-01

One module-level list for the Start strip, the Recent grid and anything that wants it later (the same idea as the Home files feed). `GET /api/projects` is read once when the first view is built. A `collection` event with `kind: "project"` and `op: "removed"` drops the row at once; `added` and `changed` schedule one full list read after 300 ms, coalesced (a storyboard autosaves every second while it is open, so refetching each event would be wasteful; the list endpoint returns summaries only, no documents). While no view is on screen (`watching(false)`, Home hidden) events only set a flag and the list is read when a view is shown again. After the event stream was lost and came back (`retrying` then `open`) the list is read again. The order is the engine's (opened, then updated); only a project the window itself just created or opened is moved to the front before the engine's answer arrives. A failed read keeps what was loaded and shows the engine's message only if nothing was.

### ui/projects/session.ts · showProject, registerProjectOpener, takePendingProject, onProjectShown
- refers-to: src/ui/projects/session.ts :: showProject, registerProjectOpener, takePendingProject, onProjectShown
- kind: explainer
- logged: v0.3.0 · 2026-11-01

The contract between "open this project" and the studio that edits it, with no import in either direction. `showProject(summary)`: refuses a kind whose studio is not ready (toast); `PATCH /api/projects/{id} {opened: true}` so the engine's Recent order and `openedAt` change (a 404 there means the project is gone: it is dropped from the list and nothing opens); records the project as pending for its kind; activates the kind's studio (`studios.activate`); emits `shown` (Home listens and hides itself, which also covers the case where the studio was already the active one and so no `active` event fires); if the studio registered an opener, clears the pending entry and calls it. A studio uses either way, not both: `registerProjectOpener(kind, fn)` at mount (called on every later open) or `takePendingProject(kind)` at mount for the one that arrived before the studio was ready. The Storyboard uses both (see its section) and loads `getProject(summary.id)` in its opener.

### ui/projects/new-project.ts · NewProjectDialog, newProject
- refers-to: src/ui/projects/new-project.ts :: NewProjectDialog, newProject
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A `Dialog` subclass built once and reused. Body: a radio group of the five kinds (only ready ones are selectable; arrow keys move between ready kinds) and a Name field that starts as "Untitled storyboard" and follows the kind until the person types. Create posts `{kind, name, doc: blankDoc(kind)}`, closes the dialog, then `showProject` opens it (so the new project is the most recent one and the studio is shown). Enter in the name field creates; Escape and the scrim cancel (the `Dialog` base). While the request runs the Create button is disabled and the frame carries `aria-busy`; an error shows the engine's sentence in a keyed error toast and leaves the dialog open. `newProject()` returns at once (the dialog is not awaited), so the `new` command and Mod+N do not stay pending.

### ui/projects/open-project.ts · openProject, openProjectPaths, openProjectFiles, openDroppedProjects
- refers-to: src/ui/projects/open-project.ts :: openProject, openEach, openProjectPaths, openProjectFiles, openDroppedProjects, isProjectFile, pickPath, filePicker
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Desktop (`inDesktop()`): `invokeHost('pick_open_path', {title, filters: [{name: "formcraft project", extensions: ["fcrft"]}]})` returns an absolute path or null (cancel, nothing happens, no toast); the path goes to `POST /api/projects/import {path}`, so the engine reads the file and the window never holds its bytes. A rejected invoke is a string from the shell and is shown as the error toast. Browser: one hidden `<input type="file" accept=".fcrft">` created on first use; its `click()` runs before any `await` so the browser still counts it as the person's gesture. The chosen file is posted as multipart (`importProjectFile`). `openProjectPaths(paths)` is for the shell's `open-paths` event (a file opened from the file manager, a second launch handing over, a macOS Finder open): only names ending in `.fcrft` in any case, duplicates dropped, imported one after another; if several came, a toast says so and the last one is opened. `openProjectFiles(files)` and `openDroppedProjects(files)` do the same for `File` objects (a drop on the window, where the shell has no path: `disable_drag_drop_handler` hands the page the files); `openDroppedProjects` returns the files that are not projects so the caller can hand those to the media importer. All of them share `openEach`: a busy toast "Opening project..." appears only after 300 ms (`delayedIndicator`), every failure is its own keyed error toast with the engine's sentence ("This is not a formcraft project file: it is not a zip archive."). Importing the same file twice makes two projects: the engine creates a new project on every import (`_import_archive` inserts a fresh row with `file_path` set to the origin). Reusing the entry whose `filePath` matches would be an engine decision; the window does not guess which copy is newer.

### ui/projects/recent.ts · RecentProjects
- refers-to: src/ui/projects/recent.ts :: RecentProjects
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Two instances, both in Home: `{limit: 8, compact: true}` on Start (a horizontal strip of 264 px cards, one row, scrolls sideways) and `{limit: 60}` on the Recent page (a wrapping grid above the files list). The card is a 72 px tall row: a 72 by 54 cover (the project's `coverId` through `/api/media/{id}/thumb`, swapped in after it has decoded with `swapMedia`; the kind's glyph until then and when there is no cover), the name, and "<Kind> · <time>" (the later of `openedAt` and `updatedAt`, text from `whenText`, repainted every minute while shown). A button at the right edge (visible on hover and keyboard focus, its width reserved in the text column so the name never moves) deletes the project after a confirmation that says the pictures and clips stay in the library (`DELETE /api/projects/{id}`; the engine keeps media). Rows are keyed by id and patched in place (`patchList`); only the shown instance renders. No layout shift: the items box has a `min-height` of one card row plus the top padding (84 px) from first paint, the empty sentence and the loading state sit inside that box (absolute, centred), so an empty list, a loading list and a filled strip are the same height (measured 84 px in all three, layout-shift observer at 4x CPU: zero entries on a cold load with six projects and after create, import, delete). The Recent page grid can grow when it holds more than one row of cards; it is loaded long before that page is first opened.

### ui/projects/tiles.ts · LATER, tileBadge, softenLaterTools
- refers-to: src/ui/projects/tiles.ts :: LATER, NEW_THROUGH, tileBadge, softenLaterTools, onPlaceholder
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Badge rules, one function, evaluated on the live DOM so nothing goes stale: `Phase 15` (and a dimmed, disabled, inert tile) for the ids in `LATER` (Background change); `Soon` (muted) while the tile's host still holds the shell's `.fc-placeholder` (for a studio with pages, while every page does); `New` (accent) for the five tools built in 0.3 (Angles, Remove background, Remove a region, Frame extractor, Storyboard) while the app's major.minor is at or below 0.3 (`NEW_THROUGH`, compared as major * 1000 + minor, read from `VERSION`), so the badge disappears by itself in 0.4. Home repaints the badges when it is shown, on a language change and once in a microtask after mount (the hosts are filled by `app.ts` after `mountHome`, still before the first reveal). `softenLaterTools()` makes the `tool-background-change` command report `enabled() === false` and gives it the label "Background change (Phase 15)", by assigning to the registered `Command`; this is how the Tools menu (in-window and native macOS), the command search and the Home tile agree. It is idempotent and runs from `buildMenus`. A tool tile that is not `LATER` is never disabled: it opens its host, which shows the real page once it is mounted and the placeholder until then.

### ui/home.ts · Projects sections, tile
- refers-to: src/ui/home.ts :: tile, recentProjectsBlock, homeHtml, mountHome (paintTiles, startProjects, recentProjects)
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Start gains a "Projects" section between the hero and Studios (heading, See all to Recent, the strip); the former "Recent" section is now "Recent files". The Recent page gains "Projects" (the grid) above a "Files" heading and the unchanged files list; its subtitle now says projects come first. Tiles carry `data-tile` and a head row (title plus a badge chip that is always in the markup, `hidden` when empty, so a badge appearing never moves a box); a `LATER` tile is a `disabled` button with `is-later`. Opening a project hides Home through `onProjectShown`. The two project views are made active with the same rule as the files views (`open && page === ...`), which also drives the store's `watching` flag.

### ui/home-files.ts · whenText
- refers-to: src/ui/home-files.ts :: whenText
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`whenText` was module-private; it is exported (one word) so the project cards say "3 min ago" exactly as the file cards do.

### ui/menus.ts · buildMenus
- refers-to: src/ui/menus.ts :: buildMenus
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`buildMenus` calls `softenLaterTools()` next to `registerLibraryCommands()`. The Tools menu list itself is unchanged (`toolIds()` still lists every `tool-*` command): Background change is now a disabled row reading "Background change (Phase 15)". The File menu keeps New Project... and Open Project... (the commands are `new` and `open` from `app.ts`; their hooks are `newProject` and `openProject` from `ui/projects`, see the app.ts entry).

### styles/projects.css
- refers-to: src/styles/projects.css :: .fc-rp*, .fc-np-*, .fc-home-tile-head, .fc-home-badge, .fc-home-tile.is-later
- kind: explainer
- logged: v0.3.0 · 2026-11-01

Tokens only; the one `z-index` is `--z-raised` (the delete button over its card). Imported by `projects/new-project.ts`, `recent.ts` and `tiles.ts`. The dimmed kind row and the dimmed tile are `opacity` 0.55 and 0.6; a muted badge is outlined, an accent badge is tinted.

### src-tauri · pick_open_path (shell side)
- refers-to: src-tauri/src/external.rs :: pick_open_path; src-tauri/build.rs :: APP_COMMANDS; src-tauri/capabilities/default.json; src-tauri/src/main.rs :: generate_handler!
- kind: explainer
- logged: v0.3.0 · 2026-11-01

`openProject()` on the desktop calls the new shell command `pick_open_path`. Its entries are in `src-tauri/HASHOUT_LOG.md` (external.rs, build.rs, capabilities/default.json, main.rs).

### ui/projects · not built and open (W8)
- refers-to: src/ui/projects/, src/ui/home.ts
- kind: todo
- logged: v0.3.0 · 2026-11-01

- Not built: File > Open Recent (the menu system takes command ids, so it needs a fixed set of slot commands, and the native macOS menu is built once and would go stale); the window's document tab and title do not take the project's name (`mountTitleBar(m).setDocument(name, modified)` exists and nothing calls it; it can be called from `onProjectShown`); Rename on a Home card (Storyboard has its own).
- Importing the same `.fcrft` twice makes two projects (engine decision, see the backend log).
- The native open dialog is a separate top-level window on Linux (GTK, no parent link under the portal), modal on macOS and Windows by `set_parent`.
- Not run: macOS and Windows.

---

## src/app.ts (v0.3.0) {#v030-app}

### src/app.ts · mountTool, tool and Library mounts
- refers-to: src/app.ts :: mountTool, startApp (mountTool calls)
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`mountTool(m, id, mount)` looks up `m.hosts.get(id)` and calls `mount(host)` when the host exists. `startApp` uses it after `mountCreatePages(m)` for `angles` (`mountAngles`), `remove-background` (`mountRemoveBackground`), `remove-region` (`mountRemoveRegion`), `frame-extractor` (`mountFrameExtractor`), `storyboard` (`mountStoryboard`) and `library` (`mountLibraryStudio`). Each mount replaces the host's placeholder once and builds its DOM once; the Library studio does no network work until it is first active. `background-change` is still a placeholder host (its tile and command are dimmed as Phase 15). The earlier W1 note that `app.ts` was not edited by that window and the orchestrator adds the import and the mount call is closed by this entry.

### src/app.ts · project hooks, open-paths, dropped .fcrft files
- refers-to: src/app.ts :: hooks.newProject, hooks.openProject, openPaths, listenOpenPaths, onFilesDropped
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`hooks.newProject` and `hooks.openProject` are set to `newProject` and `openProject` from `ui/projects`, so the `new` and `open` commands (Mod+N, Mod+O, the File menu, Home) no longer show the "arrives in a later phase" toast. `openPaths` now calls `openProjectPaths(paths)` for the paths the shell sends in its `open-paths` event (a file opened from the file manager, a second launch, a Finder open), which imports each `.fcrft` and opens it as a project; the old toast "Opening project files arrives with projects in a later phase." and the `hooks.openProject()` call without the paths are gone. `onFilesDropped` hands the dropped files to `openDroppedProjects(files)` first: a dropped `.fcrft` opens as a project, and only the rest goes to `importMediaFiles`. The Tauri path is code-complete; the shell side was run on Linux under Xvfb (see `src-tauri/HASHOUT_LOG.md`), not on macOS or Windows. The routers the library, characters and projects windows call were verified against scratch launchers before `main.py` included them; they are registered now (see `backend/HASHOUT_LOG.md`, app/main.py).

---

## F1 v0.3.0 fixes {#f1-v030}

Agent F1 closed ledger gaps in the window: D2-01 with PRM-048 and D2-05 (the lightbox had no hand-offs to Remove background, 3D object and World, and no Open in Scene note), D2-02 with PLT-039 (a generation batch took one tile per file), D2-07 (mask polarity came from a note regex) and D2-08 (hidden imports were a visible import followed by a hide), plus one change the orchestrator added after F2 landed (a character's image is now a private hidden copy with another media id, so the Create page could send the same picture twice). One file is new (`ui/create/scene-note.ts`); `ui/tools/hidden-import.ts` was replaced whole instead of by single-region edits (a process slip, disclosed here; the 31 lines were written by hand, no tooling). Everything else is a single-region hand edit.

### src/engine/handoff.ts · registerIntake, toRemoveBackground, makeObject, makeWorld
- refers-to: src/engine/handoff.ts :: registerIntake, toRemoveBackground, takesImage, solidModelForImage, toSolid, makeObject, makeWorld; src/ui/tools/remove-background.ts :: receiveBackgroundSource
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`makeVideo` already wrote the destination's input into the prompt store and then switched studios (`go`), which is how R-PGS-073 is met: the destination reads the store when it becomes visible, so the image is there on its first paint. `makeObject` and `makeWorld` follow the same path. The model is chosen so the hand-off never lands on a page that cannot take the picture: the page's current model if it accepts an image (`sourceImage` or `referenceImages`) and does not require a mesh, else the page default if available, else the first available model that takes an image. The key is `sourceImage` when the model has it (Hunyuan and most object models) and `referenceImages` otherwise (Rodin, Marble, TripoSplat). Checked on the scratch engine: Object landed on Hunyuan 3D 3.1 Pro with one reference (the add tile read 1/2), World on Marble 1.0 Draft with one reference (1/8).

Remove background is a tool that holds its own state, not a page with a store, so the engine layer must not import `ui/tools`. The tool registers a receiver at mount (`registerIntake('remove-background', receiveBackgroundSource)`, called from `mountRemoveBackground`, which `app.ts` runs at start for every tool) and `toRemoveBackground(media)` calls it and only then activates the studio. The receiver returns false when a cut-out is still running (a toast says so) and the studio is then not switched, so a click never loses a run in flight.

### src/ui/lightbox/lightbox.ts · ACTIONS, HAND_OFFS, TAKE, applicable, renderActions
- refers-to: src/ui/lightbox/lightbox.ts :: LightboxAction, ACTIONS, HAND_OFFS, TAKE, applicable, Lightbox.fire, Lightbox.renderActions
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The four new buttons live in the lightbox, not in the callers, so `ui/library/library-actions.ts` (whose `open` lists `make-video`, `download`, `reveal`, `delete`) needed no edit and every caller gets them: the Library studio, the three Create feeds and any later one. The rule is `HAND_OFFS`: they are offered whenever the caller passed any action at all (`config.actions.length > 0`), because a caller that passes `actions: []` (the deck preview, the mention preview, the character avatar) wants a plain viewer. `TAKE` holds what runs for the three real ones: it runs inside `fire()`, closes the lightbox only when the hand-off took the item, and otherwise falls through to the caller's `onAction` as before. A button with the `disabled` attribute returns at the top of `fire()`.

`applicable()`: Make video, Remove background, Make 3D object and Make 3D world are for images; Open in Scene is for `model` and `splat`; Recreate is now also for generated `model` and `splat` (the v0.3.0 open item said it was hidden for them; the feed card's icon already worked). The Library studio's own list still has no `recreate`, so Recreate shows on the Create pages (checked on the Object and World pages: Recreate, Open in Scene (disabled), Download, Delete) and not in the studio, which is `library-actions.ts` and not changed here.

Open in Scene is a disabled button with `title` and `data-en-title` "Arrives with the Scene studio" (translated by `relabel`), so it explains itself and does nothing until the Scene studio exists. The disabled look is the shell's `.cv-btn:disabled` (opacity 0.45); no lightbox CSS was added.

The action bar wraps (`flex-wrap`) and now holds up to four rows for an image at the 280 px info column. Stepping between items of different kinds changes the bar's height (an image has six buttons, a mesh three), which moves the info rows above it; measured 0.019 over two steps, input-attributed, and the kind-driven rows (size, duration, prompt) moved before this change too. Not reserved: a fixed bar height would waste a row on every model.

### src/ui/tools/remove-background.ts · take, receiveBackgroundSource
- refers-to: src/ui/tools/remove-background.ts :: RemoveBackgroundPage.take, receiveBackgroundSource, mountRemoveBackground
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`take(media)` does what choosing the file in the tool does, in the same order: set the aspect ratio, set the original image's `src`, `shell.setSource(media)` and start the cut-out. All of it runs in the click task, before `studios.activate`, so the tool is shown with the picture already in the stage (checked at 4x CPU: at the synchronous probe after the click the host was `remove-background`, the `.fc-bg-orig` source was the clicked file and `complete` with a width, the stage was `busy`; the lightbox itself closes on its 0.16 s transition, so it is still in the DOM for a few frames, as it is after Make video). The cut-out result lands in the library as the tool always does (a "Bria RMBG 2.0" item appeared).

### src/ui/create/scene-note.ts, page.ts, styles/create.css · SceneNote
- refers-to: src/ui/create/scene-note.ts :: SceneNote; src/ui/create/page.ts :: CreatePage (dock row, `def.solid`); src/styles/create.css :: .fc-cr-scene
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A disabled glass pill "Open in Scene" with the scene glyph sits in the dock row's first grid column on the 3D object and World pages only (`def.solid`), so the page switcher keeps its centre (the row is `1fr auto 1fr`; the Library and Help pill is in the third column). Its title and `data-en-title` say "Arrives with the Scene studio". The pill is 36 px tall like the switcher and holds its place from the first paint. Checked at 1360, 820 and 560 px: no overlap with the switcher (at 560 px the dock stacks and the pill sits above it). It is a `<button disabled>` so it is not in the tab order and a click does nothing.

### src/ui/create/page.ts · learnOrigin, characterPlan
- refers-to: src/ui/create/page.ts :: CreatePage.characterPlan, CreatePage.learnOrigin, CreatePage.origin, CreatePage.asked; backend/app/services/characters.py :: image_id, create (copy_hidden)
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Since F2 a character's `imageId` is a hidden copy with a derived media id, so `taken.has(c.imageId)` no longer saw the same picture already in the deck, and a mention would have added it a second time. The `Character` object carries no source id, so the check is by content. Media ids are `sha256(bytes)[:32]` and the copy is byte for byte, so the source id can be recovered: `learnOrigin(imageId)` fetches the copy once, hashes it with `crypto.subtle` and keeps the first 32 hex digits in `origin`; `characterPlan` treats the character as already present when the deck holds either the copy's id or that content id, and records both once it adds it. The first plan that meets a character starts the hash and repaints when it arrives (`onCharacters`), so by the time someone types the mention and presses Generate it is known. If the hash fails (no secure context, a missing file) the plan falls back to comparing ids, which is the old behaviour.

Checked on the Image page with model Nano Banana Pro: a character made from "a quiet forest road" (copy id 166799d6..., source 36b809e5...), the same picture in the deck and `@Forest Ranger` in the prompt: the request sent `referenceImages: [36b809e5...]` once; with an empty deck it sent the copy once. Left open: if Generate is pressed in the first few milliseconds after a character appears and before any plan ran, the copy would still be added next to the source.

### src/ui/library/library-store.ts · Batch, batchGroups
- refers-to: src/ui/library/library-store.ts :: Batch, batchGroups
- kind: rationale
- logged: v0.3.0 · 2026-11-01

A batch is the set of loaded items with the same `jobId` (two or more). It is computed across the whole list, not as runs of neighbours: concurrent jobs interleave by `createdAt` (seen on the scratch library, a fox batch of four and a lighthouse batch of three were mixed with a third job's file), so a contiguous-run rule would have missed most batches and the lightbox's `goGroup` (which steps over equal `jobId` neighbours) would have broken inside one. `members` are indices into the list the caller passed, first member first (the newest, since the list is newest first). A job with one loaded file is not a batch. The grid and the modal both use this one function; the grid passes its sorted entries, the modal its entries.

### src/ui/library/virtual-grid.ts · compose, slots, toggleBatch, bind (PLT-039, D2-02)
- refers-to: src/ui/library/virtual-grid.ts :: VirtualGrid.compose, slots, slotIdx, order, flat, items, stamp, folded, members, toggleBatch, bind, build, click, key; src/ui/library/library-store.ts :: batchGroups; src/styles/library-studio.css :: .fc-ls-group
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The grid used to lay out one tile per entry. It now lays out one tile per slot. `compose()` runs inside `rebuild()` (so on every set, append, insert and remove) and builds `slots` (slot to entry index), `slotIdx` (entry index to slot, a map because an expanded batch breaks ascending order) and `order` (the display order of all entries). Date view only (`grouped`); other sorts keep one slot per entry. A collapsed batch is one slot, its lead the first member, with a layers glyph and the count in a chip, a 4 px accent bar along the bottom and an `aria-expanded` chip; expanded, the members become slots right after the lead, which keeps the chip (now accent coloured) to collapse again and gets a faint accent border on every member. The members are placed at the lead's position and take its date section (`stamp`), so a batch never splits across "Today" and "Yesterday".

Expanding is in place: `toggleBatch` anchors on the lead (its viewport offset), runs the change under `glide()` (the existing FLIP animation used by removals) and restores the anchor, so the lead and everything above it do not move; measured at a 520 px scroll, the lead stayed at y 558 with scrollTop unchanged through expand and collapse, and layout-shift entries were 0 at 4x CPU. The tile pool re-binds a mounted tile when `layout` differs from `layoutId`, so a tile that stays mounted across a compose repaints its chip and classes.

Selection: clicking, shift-ranging, the marquee, the context menu and keyboard selection act on a slot's `members()`, so a collapsed tile selects all of its files (the count line reads "4 selected" and the menu's Download and Delete take four); Select all still covers every entry. The chip toggles by click (pointerdown and double click ignore it) and the `g` key toggles the batch under the rover. There is no Expand or Collapse item in the context menu: that menu is built in `library-studio.ts`, which this change did not touch.

The lightbox is given `items`, a cached list of the entries in `order`, so the siblings of a batch are adjacent and the existing `goGroup` (ArrowUp and ArrowDown), the thumbnail strip and the "n / total" count work as they are. Checked: opening the lead of a four-file batch shows `4 / 12` and four strip thumbnails, ArrowRight steps through the four siblings (5, 6, 7 of 12) and then to the next item (8, strip empty), ArrowUp goes back to the start of the batch and ArrowDown to the next group. The list is invalidated in `compose` and `patch`.

Live changes: deleting a batch's lead through the engine moved the lead to the next member and the chip went 3 to 2, then to a plain tile at one file (no layout shift); new arrivals stay behind the "N new items" control as before and release grouped.

### src/ui/library/library-modal.ts · render, shut, covered, toggleBatch (PLT-039)
- refers-to: src/ui/library/library-modal.ts :: LibraryModal.render, shown, batchOf, opened, shut, covered, toggleBatch, activate, fillTile, onGridKey, paintDrag; src/styles/library-modal.css :: .fc-lib-run
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Same rule as the studio, in the picker's CSS grid. `render()` emits, for each lead, either the lead alone (collapsed) or all members at the lead's position (expanded, in `opened`, cleared in `present()`), counts the group header by files (`members.length`), and keeps `shown`, the display order, which shift-range selection uses (minus collapsed leads, which cannot be selected). Clicking a collapsed lead expands it instead of selecting (a pick of four files is still possible by expanding and choosing, or by the marquee, which takes all members of a collapsed tile); the chip toggles; `g` toggles at the focused tile. The picker's room limit still applies to every path. Expansion uses the dialog's `glide`. Checked in the image picker of Remove background and of the Image page deck: the batch chips show 4 and 3, expanding gives eight tiles with the four members next to the lead, collapse restores the first positions exactly, shift-range over expanded members selected three, the marquee across the first row selected ten files (one row of five tiles holding two batches), the "0 / 14 selected" line followed the picks. The layout-shift entries for expand are input-attributed (0.057, tiles after the batch move down), none unexpected.

The chip's class is `fc-lib-run`, not `fc-lib-group`: the date sections of the picker are already `<section class="fc-lib-group">`, and the first draft of the chip rule (position absolute) collapsed the whole grid. Found by opening the picker, fixed before the end of the task.

### src/styles/library-studio.css, library-modal.css · batch chip
- refers-to: src/styles/library-studio.css :: .fc-ls-group, .fc-ls-tile.is-batch, .fc-ls-tile.in-batch; src/styles/library-modal.css :: .fc-lib-run, .fc-lib-tile.is-batch, .fc-lib-tile.in-batch
- kind: rationale
- logged: v0.3.0 · 2026-11-01

In the studio the chip is at the top left, beside the selection check (offset `2 * space-1 + 18px`), because the hover bar (favourite and More) is drawn over the top right of the hovered tile and covered a top-right chip exactly (a click on the chip was intercepted by the hover bar in the first check). The picker has no hover bar, so its chip is at the top right and moves the "Added" tag and the file-type badge of non-thumbnail tiles left of itself (`has-chip`). Colours, radii, the 4 px bar and the z-index (`--z-raised`) all come from tokens.

### src/ui/tools/remove-region.ts, src/io/api.ts · editColour, InputLimit.edit (D2-07)
- refers-to: src/ui/tools/remove-region.ts :: editColour, BLACK_EDITS; src/io/api.ts :: InputLimit.edit
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`InputLimit` gained `edit?: 'white' | 'black'`, the catalogue's statement of which colour marks the area to change on a mask input (F2's contract: absent means white; ideogram-4-5 is black, the others listed are white). `editColour` returns the declared value when it is `white` or `black` and only otherwise falls back to the old note regex, so a model without the key (`gpt-image-1-5`) and an older engine still behave as before. Checked by painting a stroke in Remove a region, pressing Remove and reading the mask the tool sent (`payload.request.media.mask`, a hidden `region-mask.png`) with PIL: FLUX Pro Erase as served (white declared) gave white under the stroke and black elsewhere; the same model with `edit: "black"` injected into `/api/models` gave black under the stroke and white elsewhere; with the key removed and the note rewritten to "The mask is black where content is erased" it gave black (regex fallback); with the key removed and the plain note it gave white. No remove-region model is black in the catalogue (ideogram-4-5 is an Image page model), so the black path was exercised through the injected answer.

### src/ui/tools/hidden-import.ts · importBlob (D2-08)
- refers-to: src/ui/tools/hidden-import.ts :: importBlob, showAgain; src/ui/tools/remove-region.ts :: generate; src/ui/tools/frame-extractor.ts
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Removed: the earlier version imported visibly and then PATCHed the item hidden, kept a set of ids it had hidden and a grace window to cover a library event that arrived in between. The engine now takes `POST /api/media/import?hidden=1`, which stores the item hidden from the start and emits no library event, so the grid never sees the mask. `importBlob(blob, name, { hidden })` sends that one request. A hidden import of a file already visible leaves it visible (checked on the engine). A visible import (the frame extractor's "keep" path) of bytes whose row is still hidden comes back `hidden: true` from the engine, so `showAgain` sends the one PATCH that shows it again; if that fails the item is returned as it was. Checked: pressing Remove in Remove a region made exactly one media write, `POST /api/media/import?hidden=1`, and no library event reached the page between the click and the job.

### Checked
- Setup: engine on 8551 (`FORMCRAFT_DEV=1`, scratch data folder, `FORMCRAFT_DIST` a scratch build of the final source), the D1 provider mock on 8561 to 8565 (fal queue, files, platform API, World Labs) so Hunyuan, Marble and TripoSplat jobs produced a real GLB, SPZ and PLY, Chromium through Playwright at 1360 by 860 with a layout-shift observer (input-attributed entries kept apart) and CDP CPU throttling at 4x.
- Hand-offs from the Library lightbox on an image: Remove background (host `remove-background`, source set and `complete` at the synchronous probe, run started), Make 3D object (Object page, Hunyuan 3D 3.1 Pro, one reference), Make 3D world (World page, Marble 1.0 Draft, one reference of eight), Make video as before. On the Create pages the deck card is in place at the first frame and its thumbnail attaches a few frames later with the deck's own fade, the same timing as Make video (the deck's code, not changed). Layout-shift entries 0 for all four.
- Open in Scene: disabled with its title in the lightbox on mesh and splat items, and on the Object and World pages; Recreate offered on those items on the Object and World pages.
- Batches in the studio: 12 items drawn as 7 tiles with chips 4 and 3, expand to 10 and collapse back to identical positions, the `g` key, click on a collapsed tile selects four, context menu on it works on four, a 57-item library scrolled to 520 px kept the lead in place; modal as above. Layout-shift entries 0 unexpected in every run.
- `npm run typecheck`: clean. `npm run build`: succeeded (the frontend's large-chunk warning is the existing splat chunk).
- Seen and not caused here: `pageerror: Error: Worker terminate` from `splat-core` `dispose` appears in about one run in two when a splat lightbox is closed and another opened soon after (reproduced from the World page without any hand-off); `No available adapters` from the software WebGL in the test browser.
- Not run: WebKit and WebView2, a real Tauri window, a real fal or World Labs key, languages other than English, the light theme for the new chips and pill.

---

## F3 v0.3.0 fixes {#f3-v030}

Agent F3 closed the window defects of the independent end-to-end verifier (D-01 to D-05, D-07, D-12, D-14, D-15 window half) and the Library studio's missing Recreate. Every edit is a single-region hand edit; no file is new. Each defect was reproduced on a build of the pre-fix source first, using the verifier's own scripts where it named them, then fixed and run again on a rebuild.

### src/ui/tools/tool-shell.ts · ToolShell.setLoading (D-01)
- refers-to: src/ui/tools/tool-shell.ts :: ToolShell.setLoading, ToolShell.setSource, ToolShell.adopt
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`setLoading` disabled every button inside the empty-state card. `setSource` moves the model pill between `.fc-tool-card-pick` (empty) and `.fc-tool-pick` (header) and `adopt` runs before the `finally` that calls `setLoading(false)`, so by then the pill was outside the card and nothing ever enabled it again. The pill is now set from `picker.el` directly, wherever it sits. It is disabled only while a file is being imported and enabled again with the same call, so it is enabled whenever no import or job is in flight; no tool disables it for a running job (a model change during a run only affects the next request). Applies to Angles, Remove background and Remove a region, the three tools with a `page`; the Frame extractor has no picker. Before: `pill.disabled` true after load in all three, click refused. After: false in all three, the popover opens and a second model can be chosen after the image is loaded and after a Remove background run finished.

### src/ui/feed/feed.ts · mediaSort, ranked, learnJobs, known (D-02)
- refers-to: src/ui/feed/feed.ts :: Feed.mediaSort, Feed.ranked, Feed.jobOf, learnJobs, known, Feed.compose, Feed.mergePage, Feed.appendPage, Feed.slotForMedia, Feed.libraryMedia
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Live order is the job's `createdAt` (a pending card is placed there and bound in place when the file arrives); the reload path placed results by the file's own `createdAt`, which is the completion time, and failed or pending cards by the job's. Two clocks. Results now take the key of their job through `media.jobId` in every path that makes a media slot (`compose`, `slotForMedia`, the held-arrival key in `libraryMedia`), so a card has the same key before and after the file lands and after a reload. A batch keeps the job's `results` order (`ranked` sorts by key, then by index in `job.results`); before, a reload listed a batch of three newest first while live listed it in result order.

The job comes from the window's job store, then from `known`, a map of `createdAt` and `results` filled once per window session by `GET /api/jobs?includeDismissed=1` (`learnJobs`, started with the first page read, retried at the next feed start if it failed). Without it a dismissed job (Clear finished) was unknown after a reload and its files fell back to completion time, so the two clocks came back. The engine lists the 500 newest jobs; a file whose job is older than that, or has no job, falls back to its own `createdAt`.

Paging is by file time on the engine, so a job that overlaps the boundary of two pages can land a row off from where a full load would put it; the next page is appended at the bottom (no insertion above visible cards, so no layout shift) and is not re-sorted. Checked on the scratch engine with six jobs submitted in order (slow, failed submit, fast, failed result, mid, a batch of 3): live `[batch x3, mid, failed result, fast, failed submit, slow]`, reload the same, and the same again after Clear finished and a reload (failed cards go with their jobs, results keep their places). Before: live order differed from reload on out-of-order completion (mid, fast, slow live against slow, mid, fast after a reload) and failed cards sank below every result after a reload.

### src/ui/tools/storyboard/store.ts · noteSelection (D-03)
- refers-to: src/ui/tools/storyboard/store.ts :: Store.noteSelection, Store.setHead, Store.pause, Store.load, Store.loading, Store.noted; src/ui/tools/storyboard/session.ts :: Session.touch
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The selected shot is the shot under the playhead, and a bare selection only moved the playhead: `dirty` came from `commit` alone, so the autosave never saw it and the document kept the id from the last edit. `setHead` now calls `noteSelection` when the active shot changes while not playing; it bumps `version` (the session skips a save when the version is unchanged) and emits `dirty`, so the existing one second autosave stores it. Playback does not save at every shot boundary: `pause` calls `noteSelection` once, so the shot the playhead stopped on is kept. `load` sets `noted` to the loaded selection and holds `loading` across its own `pause`, so opening a project never marks it modified. A selection click shows the bar's "Unsaved changes" and "Saved" for a second, like any edit. Before: selecting shot B then restarting the engine and reloading reopened on shot D (`doc.selected` index 3 of 4); after: index 1, reopened on shot B.

### src/engine/studios.ts, src/ui/home.ts · reselect (D-04)
- refers-to: src/engine/studios.ts :: Studios.activate, StudioEvents.reselect; src/ui/home.ts :: mountHome (studios.on 'reselect')
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Home hid itself on the `active` event, which `activate` only emits when the studio changes; choosing the studio that is already active (the usual state after a reload, with Home covering the restored studio) was a silent success. `activate` now emits `reselect` with the id in that case and Home hides on it as well, so a menu command, a chord or any hand-off that asks for a studio always shows it. The Home tiles already hid Home before running their command and are unchanged. Before: Tools, Storyboard, Angles and Remove background after a reload left Home on top. After: Home hides and the tool is shown in all three.

### src/ui/library/virtual-grid.ts · VirtualGrid.render, successor (D-05)
- refers-to: src/ui/library/virtual-grid.ts :: VirtualGrid.render, VirtualGrid.successor
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Reproduced with the verifier's case (search a name that matches one of the newest items, press Escape): the tiles were already at the right places on screen (bounding boxes in API order, checked), but the DOM order was not. Tiles are pooled and positioned with `translate`; a mounted tile kept its node where it was and every tile that came after it, including the ones for earlier slots, was appended behind it, so the first node in the DOM was the surviving search hit (`querySelectorAll` and the reading order of the listbox, the only things the verifier's script saw, put it first). The same happened when scrolling back up. A new tile is now inserted before the mounted tile that holds the next higher slot (`successor`, a scan over the mounted tiles, about 30 to 45) instead of appended; tiles that stay mounted are never moved, so nothing is reattached and nothing flashes. Checked: after a search and Escape the DOM order equals the order on screen for the verifier's case and a second one; across scrolls to 900, 2400, 6000, 3000, 800 and 0 px (30 to 45 tiles mounted) the DOM order equals the order on screen at every stop; layout shift 0.0000 at 4x CPU.

### src/styles/tokens.css · body.theme-light --danger-text (D-07)
- refers-to: src/styles/tokens.css :: body.theme-light; src/styles/status.css :: .cv-st-sum.is-failed
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`--danger-text` was one light red (`#fca5a5`) for dark surfaces. In every light theme it is now `color-mix(in srgb, var(--danger-fill-hover) 65%, var(--text-primary))`, a dark red that follows the theme's ink; the status rule is unchanged because it already reads the token, and the other readers of the token (Jobs list errors, feed failure reason, Remove background notes, Storyboard save error and the others) gain contrast on light surfaces too. The mix was chosen from a computation over every theme in `themes.ts` against the status bar background and the other three surfaces: 65 percent keeps the lowest light-theme figure above 4.5 on all four (4.63) and the status bar above 6. Measured in the app (computed colour against the status bar's own background, for all 28 themes): light themes before 1.15 (Pro Light Gray), 1.23 (90s), 1.49 (Classic), 1.70 to 1.82 (the rest); after 6.20 (Pro Light Gray, lowest), 7.21, 7.97, 8.34 to 9.16. Dark themes are unchanged: 5.05 (Pro Medium Gray, lowest) to 10.43. The muted status text ("Engine", "GPU") is 3.3 to 4.6 on most themes; the verifier noted it and it is not changed here.

### src/ui/tools/remove-region.ts · BRUSH_STEPS (D-12)
- refers-to: src/ui/tools/remove-region.ts :: BRUSH_STEPS, RemoveRegionPage.onKey
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`[` and `]` changed the size by 15 percent of the current size, so they did not undo each other (40, 46, 39). They now move along a fixed list, `4, 6, 8, 12, 16, 24, 32, 40, 56, 72, 96, 128, 160, 200, 240` (the slider's own bounds and the default are in it): `]` goes to the first step above the current size and `[` to the last step below it, so from any listed size the two keys return to it, and from a size the slider left between steps they land on the neighbours. At the ends they stay. Before: 40, 46, 39, 45, 52, 44. After: 40, 56, 40, 56, 72, 56, 40, 32, 24, 16, 12, 8, 6, 4 and back up to 240.

### src/styles/storyboard.css · .fc-sb-meta > .fc-sb-f:last-child (D-14)
- refers-to: src/styles/storyboard.css :: .fc-sb-meta, .fc-sb-imgbtns
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The editor column is a scroller whose content is taller than the row at a normal 860 px window (447 against 430 at 1360 wide, 477 against 430 at 900), so the Picture buttons sat under the filmstrip's edge. The Picture block is now `position: sticky` at the bottom of the column with the column's own surface behind it and a hairline above, so the buttons are always inside the column and the fields scroll beneath it. CSS only, so nothing moves at first paint. Checked at 900 by 860, 1360 by 860 and 900 by 700: all four buttons inside the column (before at 900 by 860: three of four clipped); layout shift 0.0000.

### src/ui/library/library-actions.ts · LibraryActions.open, again (Recreate in the Library studio)
- refers-to: src/ui/library/library-actions.ts :: LibraryActions.open, LibraryActions.again, PAGE_OF
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`open` now offers `recreate` first (before Make video) and runs `again`: the Create page is chosen from the file's kind (image, video, audio, `object` for a mesh, `world` for a splat), the job comes from the window's store or `GET /api/jobs/{id}`, and when its saved request names a Create page it goes through `engine/handoff.recreate` with that request (model, options and references), as the Create pages do. A file made by a tool (a request for Angles or Remove background, which is not a Create page) is recreated from its prompt only when it has one, else an error toast says there is nothing to recreate from. The lightbox already limits the button to generated files. The request is accepted without a prompt, which the Create page's own handler refuses; a world made from pictures alone now opens the World page with its references. Before: a generated mesh, a world and an image in the Library studio showed Download and Delete (plus Make video for the image). After: Recreate shows on all three; on a mesh it opened the Object page with the prompt "A brass compass" and Hunyuan 3D 3.1 Pro, on a world the World page on Marble 1.0 Draft, on an image the Image page with its prompt and Nano Banana Pro.

### src/ui/tools/storyboard/model.ts · mediaId (D-15, window half)
- refers-to: src/ui/tools/storyboard/model.ts :: MEDIA_ID, mediaId, parseDoc
- kind: rationale
- logged: v0.3.0 · 2026-11-01

`parseDoc` kept any non-empty string as a shot's picture id, so a document with `{"$media": "../../../etc/passwd"}` asked the engine for `/api/media/..%2F..%2F..%2Fetc%2Fpasswd/file`. It now keeps only 32 lower-case hex characters, the engine's id format, and drops anything else without a message (the shot opens with no picture). Checked with a project document stored through the API holding one traversal id, one upper-cased real id and one real id: the shots listed were "bad ref" and "upper hex" without a picture and "good ref" with one, and no request carried the traversal text. The engine side (rejecting such references on import and save) is another agent's.

### Checked
- Setup: engine on 8553 from `backend/venv` (`FORMCRAFT_DEV=1`, a scratch copy of the verifier's 2,000-item data folder), the D1 provider mock on 8563 to 8567, a scratch build of the source served by the engine, Chromium through Playwright, the verifier's scripts (`t52`, `t52b`, `t90`, `t91`, `t96*`) and new ones in the scratch folder for each defect. Before runs were on a build of the pre-fix source, after runs on the final source.
- Layout shift at 4x CPU (CDP throttle), 1360 by 860 and 900 by 860, input-attributed entries kept apart: Create image feed opened from Home, Library clear search and scroll, Storyboard open, add shot and select shot, Angles, Remove region and Remove background after an image loads and with the model popover open, Home open and Home to the same tool from the menu. Zero in all but three: Home open 0.0126 (the Recent project cards after a new storyboard project exists), and Remove background load 0.0011 at 1360 and 0.0131 at 900 (the 0.0070 of it is a leaving toast); none of them touch the changed code.
- Playwright clicks on lightbox buttons and Home tiles take several seconds on this machine while a WebGL lightbox or a full feed is on screen (software WebGL slows the animation frames the click waits for); the page itself answers `evaluate` in 4 ms and the CPU profile of opening Create shows 13 ms of script, so those runs used `element.click()` from the page.
- `npm run typecheck`: clean. `npm run build`: succeeded.
- Not run: WebKit and WebView2, a real Tauri window, a real fal or World Labs key, languages other than English.

---

## F4 v0.3.0 fixes {#f4-v030}

Agent F4 took five items of the second verification: D-06 (every closed 3D or world viewer stayed in memory), D-08 (posters for 3D and world tiles froze the library while scrolling), the `Worker terminate` page error when world viewers are closed quickly, D-11 (copy toast for a re-imported project) and, with the engine, D-15. The engine side is in `backend/HASHOUT_LOG.md` and the Linux package side in `src-tauri/HASHOUT_LOG.md`, both under the same heading.

### src/ui/viewers/stage.ts · shared textures keep a dead renderer alive (D-06)
- refers-to: src/ui/viewers/stage.ts :: sharedSeen, sharedRefs, forgetShared, Stage.dispose
- kind: rationale
- logged: v0.3.0 · 2026-11-01

three registers `onTextureDispose` on a texture the first time a renderer uploads it, and that listener is a closure over the renderer's texture manager (its property map, GL context and canvas). A texture that lives in module scope, such as the lookup texture three uses for lit materials and the small empty data textures Spark keeps as statics, outlives every renderer, so each viewer that used one stayed in memory with its canvas and GL context after `dispose()`. Giving each renderer its own copy is not possible (the textures are inside three and Spark), and `renderer.dispose()` does not remove the listeners.

`stage.ts` now wraps `EventDispatcher.prototype.addEventListener` once, at module load: when a texture receives a `dispose` listener it is kept in a list of weak references (a `WeakSet` stops duplicates, a `WeakRef` lets the texture go if it ever dies). `Stage.dispose` calls `forgetShared(renderer)` just before `renderer.dispose()`: for each listed texture that this renderer has uploaded (`renderer.properties.has(texture)`) it calls `texture.dispose()`, which fires every listener, and three's own listener removes itself and frees the GL object. A shared texture that another live viewer also uses is freed on that viewer's context too and uploaded again on its next frame (a one-frame cost, never a wrong image). Where `WeakRef` does not exist the wrap is skipped and nothing changes.

Found with a retainer path from a heap snapshot after six open and close cycles. Warning for whoever measures this next: Playwright's `page.waitForSelector` returns an element handle, and an undisposed handle is a global root in the page ("Global handles, DevTools console"), so a harness that calls it once per cycle pins every closed viewer's DOM, closures and canvas by itself and shows a leak that is not the page's. The first measurement here (heap +1.6 MB, nodes +560 and listeners +40 per 10 cycles) was inflated that way. Use `locator(...).waitFor()`.

### src/ui/viewers/cover.ts, idle.ts, stage.ts, model-core.ts, model-viewer.ts, splat-core.ts, splat-viewer.ts · posters off the scroll path (D-08)
- refers-to: src/ui/viewers/cover.ts :: ensureCover, CoverOptions, drive, pick, attempt, build, stored, holds; src/ui/viewers/idle.ts :: calm; src/ui/viewers/stage.ts :: snapshot, sheet, readBack, light; src/ui/viewers/model-viewer.ts :: ViewerOptions.pace, open; src/ui/viewers/model-core.ts :: ModelCore.pace, load; src/ui/viewers/splat-core.ts :: SplatCore.pace, load; src/ui/library/virtual-grid.ts :: bind, onScreen; src/ui/library/library-modal.ts :: loadThumb, inView
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Three things blocked the main thread while a library of 2,000 files scrolled: every tile that mounted without a poster started its own viewer at once (so a screenful ran several WebGL contexts, model parses and PMREM builds in parallel), each capture ended in `canvas.toBlob` on a WebGL canvas (a synchronous GPU read-back, about 1.3 s each in software GL), and nothing looked at whether the tile was still on screen. Measured on the verifier's 2,000-item copy (scratch engine, software GL), 60 wheel steps of 400 px at 16 ms: 18 long tasks, the longest 13.9 s, 18.6 s in all, frames up to 13.9 s.

What changed:
- `ensureCover` queues instead of starting. One poster at a time (`drive`), newest request first (`pick`, by a counter that a repeated request bumps), a 300 ms rest between posters. A request carries `still` (the tile node or the mounted tile is still there; if not the request is dropped and its promise resolves) and `shown` (the tile is inside the scroll box; if not it waits, nothing renders for it). The virtual grid passes `onScreen(id)` (tile position against `scrollTop` and the cached `viewH`, no layout read) and the library modal passes `inView(node)` (one `getBoundingClientRect` pair). Both predicates are wrapped in `holds` so a throwing one counts as false.
- `calm()` (`idle.ts`) is the gate in front of every step: it resolves when 350 ms have passed since the last wheel, scroll, pointer-down, key, touch move or drag and an idle callback reports at least 12 ms left (a timeout of 800 ms where the browser gives no idle time, a 12 ms timer where there is no `requestIdleCallback`). It listens in the capture phase and passive, once for the page.
- The viewers take `pace` (a `calm()` that also restarts the 30 s watchdog of that poster) and call it between the heavy steps: before the viewer module is imported, before the core is built, before the lighting and PMREM step (`Stage` option `later`, `light()` made public and idempotent), after the download and before the glTF parse, before the splat bounds pass, and before the capture. A step that is already running cannot be cut, so the longest uninterrupted piece is one of those steps.
- Before rendering anything the engine is asked again (`stored`: `getMedia(id).coverId`), so a cover another window or an earlier run already stored is announced, not rebuilt; tiles that arrive with `coverId` from the list never call the renderer at all (`coverKey`). A failed poster is not tried again for 10 minutes, files over 96 MB are skipped, as before.
- `Stage.snapshot` no longer calls `toBlob`. It renders, then reads the pixels into a `PIXEL_PACK_BUFFER`, polls `clientWaitSync` on a fence every 8 ms (the thread is free between polls), reads the buffer once the GPU is done, flips the rows by hand, puts them on an `OffscreenCanvas` and encodes with `convertToBlob`. Without WebGL2 or `OffscreenCanvas` it falls back to the old `toBlob`. The picture is the same size and orientation as before (compared by eye with posters made by the old path, upright, same colours).

Not changed on purpose: the grid still shows a tile's glyph until its poster arrives, the poster is still 512 px, and a lightbox viewer (no `pace`) opens exactly as before.

### src/ui/viewers/splat-core.ts · Worker terminate on quick close (D-08 companion)
- refers-to: src/ui/viewers/splat-core.ts :: SplatCore.dispose, busy, drain, DRAIN_MS
- kind: rationale
- logged: v0.3.0 · 2026-11-01

Closing a world viewer while Spark was sorting (opening and closing lightboxes in quick succession, with a busy machine) threw an unhandled `Worker terminate` from `SplatWorker.dispose`, which rejects every call still waiting on the worker. The old `drain` waited for `spark.sorting` to clear for 3 s and then disposed regardless, and a sort could also start again after the check because `sortDirty` was still set. Reproduced with 24 randomised open and close cycles on the world list (seed 1): 2 page errors, the worker terminated with a `sortSplats32` call waiting.

`dispose` now sets `spark.sortDirty = false` before it starts to drain, `busy()` is true while `spark.sorting` or while the sort or LOD worker still has messages waiting, `drain` polls every 40 ms until neither holds and only then disposes Spark, the shared full-screen quads and the stage, and the deadline is 20 s (it was 3 s) so a slow machine does not reach the terminate path in practice. If the 20 s pass the old behaviour (dispose and let the error surface) is what happens.

### src/ui/projects/open-project.ts · copy toast (D-11)
- refers-to: src/ui/projects/open-project.ts :: Opened, bring, openEach
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The engine now names a re-imported project `<name> (2)` and answers `copyOf` with the name the file asked for (`backend/HASHOUT_LOG.md`, same heading). `openEach` reads `copyOf` on each opened project and shows one info toast, "{name} is already in your projects, so this one was added as {copy}.", keyed `project-copy:<id>` so a second toast for the same project replaces the first. The names go in through function replacers, so a name that contains `$&` or `$1` is shown as written. The toast is the only change in `ui/projects`; the project still opens as before.

### src/ui/viewers/stage.ts · the 2D sheet must live on the CPU
- refers-to: src/ui/viewers/stage.ts :: sheet
- kind: warning-context
- logged: v0.3.0 · 2026-11-01

`OffscreenCanvas.getContext('2d')` may give a GPU-backed canvas, and `convertToBlob` on it is a synchronous round trip to the GPU process. With the library modal open (its backdrop blur keeps the GPU process busy) that took 2.0 s on the main thread, in the middle of the poster, which is the `toBlob` stall again under another name. `sheet()` asks for `{ willReadFrequently: true }`, which keeps the canvas in memory; the call then costs milliseconds. Do not take that option out.

### Checked here (container, Linux x86_64, Chromium through Playwright with software WebGL, scratch engine on port 8554 over a copy of the verifier's 2,000-item library)
- refers-to: the entries above
- kind: explainer
- logged: v0.3.0 · 2026-11-01

D-08, Library studio: 60 wheel steps of 400 px, 16 ms apart, over the 2,000 items. Before: 18 long tasks, the longest 13,943 ms, 18,633 ms in all, frames up to 13,949 ms (33 over 50 ms), the scroll took 25.4 s, two posters stored while scrolling. After: 2 long tasks, the longest 64 ms, 116 ms in all, frames up to 167 ms (9 over 50 ms), the scroll took 5.2 s, no poster was stored during it. With three uncovered 3D tiles and their neighbours on screen: five posters stored in about 13 s, 6 long tasks, the longest 268 ms, 658 ms in all (the read-back is gone from the profile; what is left is module evaluation, the glTF parse and shader compile, each its own task). Posters were compared by eye with ones the old path stored: same upright orientation and colours, for a GLB and a PLY. Library modal, a GLB poster after searching for its name: before 10 long tasks, the longest 8,354 ms, 21.8 s in all; after 6, the longest 1,206 ms, 1.8 s in all, and none of the remaining tasks is a poster step (the modal's own render costs a 2.1 to 2.3 s task when it opens, with or without this change, and the first poster was stored 10 s later). That open-time task is not in the files this item may touch.

D-06, 20 open and close cycles of the lightbox (open, wait for ready, Escape), garbage collected twice before each sample, harness corrected as described above. Model: before, heap 8.36, 9.56, 9.74 MB at cycles 0, 10, 20, canvases 5, 15, 25, GL contexts 1, 11, 21; after, heap 8.43, 9.40, 9.40 MB, canvases 4, 4, 4, GL contexts 0, 0, 0, DOM nodes 29,277 and listeners 1,569 at all three samples. World: before, heap 10.48, 12.15, 12.45 MB, canvases 6, 16, 26, GL contexts 1, 11, 21, nodes +88, listeners +22; after, heap 10.52, 11.99, 11.99 MB, canvases 5, 6, 6, GL contexts 0, 1, 1 (the last viewer is still draining), nodes 29,261, 29,299, 29,299. The first ten world cycles carry a one-off 1.5 MB (Spark's shader programs and module state); a 40-cycle run read 11.99 MB at cycles 10, 20 and 40 and 12.09 at 30.

`Worker terminate`, 24 randomised open and close cycles on the world list (waits of 0 to 900 ms, then Escape): before, unthrottled seed 1 gave 2 page errors with a `sortSplats32` call waiting when the worker was terminated and seeds 2 to 4 gave none; at 3x CPU throttle seeds 1 and 2 gave one each (stack: `SplatWorker.dispose`, `SparkRenderer.dispose`, `drain`) and seed 3 none. After: seeds 1 to 4 unthrottled and 1 to 3 throttled, 0 page errors and no worker terminated with a call waiting.

`npm run typecheck` clean and `npm run build` succeeded (again inside `./formcraft desktop build`). The measuring scripts were scratch files outside the repository. Not run: WebKit and WebView2 (the fence, `PIXEL_PACK_BUFFER` and `OffscreenCanvas` paths are standard WebGL2 but only Chromium was driven), a GPU that is not software.

---

## Release fixes v0.3.0 {#release-v030}

### styles/status.css · status text contrast
- refers-to: styles/status.css :: .cv-st-gpu, .cv-st-engine:not([data-state="offline"]) .cv-st-engine-text
- kind: rationale
- logged: v0.3.0 · 2026-11-01

The regression run (D4-02) measured the engine version and GPU text in the status bar at 3.29:1 in the light theme (the family's muted ink on the bar). Those two items now use a mix of 45 percent muted and 55 percent secondary ink, which measures at least 4.59:1 on every one of the 28 themes (computed from each theme's own values; GitHub Dark is the lowest). The failed count keeps its danger colour, and an offline engine keeps the danger colour from its parent. The family's shared `.cv-status` rule is unchanged.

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

v0.3.0 supersedes parts of this list: the studio and tool placeholders (Angles, Remove background, Remove a region, Frame extractor, Storyboard and the Library are built), the `newProject` and `openProject` hooks and the `openPaths` bullet (now wired), and the v0.2.0 Object and World placeholders. The current state is in the last section, Open items v0.3.0.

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
- Preferences with no reader yet: `enterToGenerate`, `openAsTabs`, `defaultImageCount`, `confirmCostly`, `preferWebGpu`, `previewQuality`, `comfyuiUrl` (the owning module calls `loadPrefs()`); the first six are hidden from Preferences behind notes until their studio mounts the row (see the E2 entry). `reopenLastStudio` and `rememberStudio` are read by `startApp` since E2. Commands registered after `startApp` without keys need their own `shortcuts.define`. v0.2.0: `enterToGenerate` is now read by the prompt box, and `defaultImageCount` and `confirmCostly` by the Create page (`ui/create/page.ts`), with their rows in the Behavior and Generation groups; `openAsTabs`, `preferWebGpu`, `previewQuality` and `comfyuiUrl` still have no reader outside the Preferences dialog and the Connections panel.
- E2 leftovers: the desktop paths of `saveMedia` (`pick_save_path`, `pick_folder`) ran only against a mock; selection has no touch gesture; the toast stack shifts older toasts up when one is added (foundation, see the E2 entry); Library and Outputs studios should call `saveMedia` and `confirmAndDelete` rather than their own routes; `download-batch` creation failures are reported by `save-media.ts`, not by the job-create hook.
- F1 leftovers (D-06 in the verification report): rows added to an open Jobs popover still move its header and rows (0.060 for four jobs created at once; a fixed-height popover with transform-animated rows would remove it but changes the look), and the toast stack still shifts when a toast changes width or leaves (0.002 to 0.009 each; it needs transform-positioned toasts). The "N new items" control exists only on the Home file views; the nav counts still follow the feed at once. D-09 (Mac key glyphs) is the owner's call.
- Foundation nits found by wave 2: `Dialog.open` re-appended the scrim on every open (fixed by F1, see the dialog entry); `icons.ts` lacks `pfInterface`, `pfPerformance`, `pfFold` (registered from `prefs-dialog.ts`); the foundation dialogs do not divide `vh` and `vw` sizes by `--cv-zoom`; `JobsList.sync` pre-removes rows that `patchList` now removes itself.
- Owner calls: keep or move the Preview dialog (`home-files.ts`); `export-finished` sound has no emitter until the editor exports. The pinned cheatsheet and its button were built by E2 (the owner can still drop them).
- Cross-side, for the engine log: re-importing a file whose soft-deleted row still exists restores the old row under its old name; an environment override for the allowed dev origins would remove the need to rewrite `Origin` when a test server runs on a port other than 5290 or 5291.
- v0.2.0, not exercised: the Create pages, prompt area, feed, library modal, lightbox and upload dialog were checked in Chromium through Playwright against scratch engines and mocks. WebKit (macOS WKWebView, Linux WebKitGTK), Windows WebView2 with a real IME, and a real Tauri window were not run; `execCommand('insertHTML')` with non-editable chips and the caret rules after it are the parts most likely to differ there.
- v0.2.0: no generation has met a real fal or World Labs key (see the providers todo in the engine log); the pages were driven against a mock of the fal queue and the engine's own runners.
- v0.2.0: the Object (3D) and World pages are still Phase 8 placeholders with a page switcher on them, and the lightbox shows a plain card for model and splat media.
- v0.2.0 layout-shift remainders accepted and recorded in their entries: removals reflow the cards or tiles after the removed one, deck mode switches change the deck height, the feed card moves a few pixels between queued and finished (0.005 per run), and a far-above removal in the feed glides the visible cards of one column.

---

## Open items v0.3.0 {#open-v030}

Built in v0.3.0 and no longer open: Angles, Remove background, Remove a region, Frame extractor, Storyboard and the Library studio are mounted; the 3D object and World pages are real; `hooks.newProject`, `hooks.openProject`, the `open-paths` import and dropped `.fcrft` files work. Still placeholders: Canvas, Scene, Board, Edit (their project kinds are dimmed in New project) and Background change (dimmed as Phase 15). `quit` is still an unset hook.

- Shortcuts: add a `storyboard` surface to `SURFACES` in `engine/shortcuts.ts` and `SURFACE_TEXT` in `ui/keyview.ts` so the cheat sheet lists the five transport shortcuts under Storyboard (see the Storyboard section).
- Document tab and title: nothing calls `mountTitleBar(m).setDocument(name, modified)` when a project opens or changes; File menu Save, Save As, Export and Close Project commands do not exist (the Storyboard bar has its own name, save state, New, Open and Export); File > Open Recent and Rename on a Home card are not built (Home and projects section).
- Lightbox: closed by F1 v0.3.0 (Recreate for `model` and `splat`, a disabled Open in Scene, hand-offs to Remove background, 3D object and World). The Library studio's own action list now passes `recreate` (F3 v0.3.0). Still open: the studio's context menu has no Expand or Collapse batch item (`ui/library/library-studio.ts`); the `g` key and the chip do it.
- Viewers: Draco and KTX2 files are refused with a plain message (decoders would have to ship as same-origin files, an owner decision); FBX, OBJ, STL, USDZ and Collada import but are not previewed; the `.sog` extension has no engine mapping; the splat orientation default (y-down files) and the character and animation upload fields of R-PRM-086 are untested or not built (3D and splat viewers section).
- Library studio: no scrubber rail for very long lists; Select all covers the items loaded so far (Library studio section).
- Remove a region: images only (no video model is wired, see its decision entry); mask polarity is read from `inputs.mask.edit` since F1 v0.3.0 (the note regex is only a fallback for a model without the key); a rotated JPEG can give a mask of other dimensions than the stored file.
- Not exercised outside Chromium and Linux: WebGL, WebAssembly and `clip-path` animation paths of the viewers and tool pages in WebKit (macOS, Linux) and WebView2; the native open dialog on macOS and Windows; every v0.3.0 window was run against scratch engines and provider mocks, with no real fal or World Labs key.
- Licences: the Spark WebAssembly module's Rust crate licences were not audited (LICENSES.md, sections 3 and 11).
