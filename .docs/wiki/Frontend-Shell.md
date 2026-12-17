# Frontend shell

The window's shell is everything around the studios: the studio registry, the command and shortcut registries, the title bar and menus, Preferences, Home, notices, tooltips and the theme. It is vanilla TypeScript built by Vite, with no framework. The rule it follows is that state lives in DOM-free stores and registries under `frontend/src/engine/`, and the interface under `frontend/src/ui/` is built once and patched in place.

## Layout

| Path | What lives there |
| --- | --- |
| `frontend/src/main.ts`, `frontend/src/app.ts` | the entry; `startApp` registers the studio list, the base commands, mounts the shell, the dock and the studios, and starts the agent bridge |
| `frontend/src/engine/studios.ts` | the studio registry: studios, Create pages, tools, the active one |
| `frontend/src/engine/commands.ts`, `command-meta.ts` | the command registry (id, label, group, keys, enabled, checked, risky) and the descriptions agents see |
| `frontend/src/engine/shortcuts.ts`, `shortcut-presets.ts` | the shortcut registry, user overrides, import and export, and the three presets |
| `frontend/src/ui/menus.ts`, `menu.ts`, `native-menu.ts` | the eight menus as data, the in-window menu bar, and the macOS native menu built from the same data |
| `frontend/src/ui/titlebar.ts`, `titlebar-tools.ts`, `caption-buttons.ts` | the title bar, Search commands, the Agents, terminal, theme and gear buttons, the window buttons on Windows and Linux |
| `frontend/src/ui/prefs-dialog.ts`, `prefs-providers.ts`, `prefs-agents.ts`, `prefs-updates.ts`, `keybinds-panel.ts` | Preferences and its sections |
| `frontend/src/ui/home.ts`, `tool-menu.ts`, `first-run.ts`, `frontend/src/ui/help/` | Home, the all-studios menu, the welcome, Help and the tours |
| `frontend/src/ui/cheatsheet.ts` | the hold-Ctrl cheatsheet |
| `frontend/src/ui/position.ts`, `tooltip.ts`, `toasts.ts`, `notices.ts` | the one placement helper, the one tooltip, notices |
| `frontend/src/ui/themes.ts`, `ui-scale.ts`, `interface-size.ts`, `i18n.ts` | themes and accent, interface size, the language table (English only) |
| `frontend/src/ui/android.ts`, `termux.ts`, `ollama-tab.ts`, `assistant.ts` | the Android form factor and bridge, and the dock tabs formcraft adds |
| `frontend/src/io/` | the engine client (`api.ts` and one `api-*.ts` per area), events, providers, the updater, the window key |
| `frontend/src/styles/` | the tokens and every stylesheet |

## How it works

`startApp` in `app.ts` registers the studios from `STUDIO_LIST`, then the base commands (one per studio, Create page and tool, plus Home, About, zoom and theme), mounts the title bar and status bar, and mounts each studio lazily through `mountTool`. Every menu item is a command id; `buildMenus` in `menus.ts` turns the ids into the in-window menu bar, and on macOS `native-menu.ts` builds the menu bar at the top of the screen from the same list, without Preferences and Quit in File because the formcraft menu has them. Search commands, the cheatsheet, Preferences, Keyboard, the Assistant and the agent command catalogue all read the one command registry, so a command added once shows everywhere.

Keys are resolved by `shortcuts.ts`: each command's default keys, then the chosen preset, then the user's own changes. `shortcuts.adopt` takes the keys of every registered command, and commands without keys still get an entry so they can be bound.

On Android the shell reads `window.__FORM_PLATFORM__`, which the Kotlin shell injects before the first paint, and sets `data-form` (desktop, tablet or phone) on the root element. Desktop-only commands (terminals, Claude Code, the Install commands) are disabled there.

## The contract

1. A new studio is registered in `app.ts` with `studios.register`, mounted lazily, and keeps its state in a DOM-free store under `frontend/src/engine/`.
2. Every user action is a command with a label and a group, and every key goes through the shortcut registry, so Preferences, the cheatsheet, the menus and the agents see it. Presets and user changes only override keys; they never add actions.
3. Build the interface once and patch it in place. Colours, spacing and every `z-index` come from the tokens; icons are inline `currentColor` SVG.
4. Menus, tooltips and pop-ups are placed through `position.ts`, inside the window, below the title bar and above the status bar.
5. A desktop-only command is disabled on Android through `onAndroid()`, not hidden by a separate code path.

## Gotchas

- The Edit menu's items (`registerEditCommands` in `menus.ts`) are enabled only while a text field has focus and act on that field; each studio's undo and redo are the studio's own actions with the same keys.
- The Help menu's What's New item still names 0.11 (`frontend/src/ui/help/whats-new-data.ts`), because its notes were not updated after v0.11.
- The language picker has only English; `i18n.ts` holds the table and the right-to-left list for later.

## Related

[[Architecture]] · [[Studio-Internals]] · [[Manual-Menus]] · [[Manual-Keyboard-Shortcuts]]
