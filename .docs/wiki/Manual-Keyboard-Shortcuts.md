# Keyboard shortcuts

Every action in formcraft has a name, a group and, for most, a default key. Preferences, Keyboard lists them all. In these tables Mod means Ctrl on Windows and Linux and Command on a Mac.

## Find a shortcut

- Hold Ctrl (Command on a Mac) on its own for a moment and the cheatsheet appears. It lists the keys of the studio you are in, and in the Scene studio the keys of the mode you are in (Build or Record). Let go and it closes. The hold time is set in Preferences, Keyboard, from 1 to 5 seconds (1 by default).
- Press Keep open on the cheatsheet to leave it up until Esc. Change shortcuts opens Preferences, Keyboard.
- Help, Shortcut Cheatsheet opens it from the menu, and Help, Keyboard Shortcuts opens the settings.
- Search commands (the magnifier in the title bar) finds every action by name and shows its key.

## Change a shortcut

In Preferences, Keyboard:

1. Search for the action by name or by key, or press the key combination to look for it.
2. Press Record next to the action and press the new keys. Esc cancels.
3. If another action already uses those keys, formcraft says which one. Choose Swap to exchange the keys, Rebind anyway to take them, or Cancel.

Reset sets one action, one section or everything back to the preset. Changed from the preset marks the actions you changed.

## Presets

A preset is a starting set of keys. Choose it at the top of Preferences, Keyboard. Your own changes stay on top of the preset.

| Preset | What it changes |
| --- | --- |
| FormCraft | the defaults: W A S D fly the Scene camera, T R G are the move, rotate and scale tools |
| Blender-like | G grabs with an axis lock, R rotates, S scales, Shift+A adds, X deletes, Z opens the display menu, Tab switches mode, N and T show panels, the numpad sets the view |
| Maya/Unity-like | W moves, E rotates, R scales, F frames the selection, Alt-drag orbits, the camera flies on the numpad |

## Import and export

Export writes your changes and the preset you chose to a small JSON file. Import reads such a file, replaces your changes with the ones in it, and says how many it took. A file that is not a formcraft shortcuts file is refused with a message and nothing changes. Use this to move your keys to another computer.

## Everywhere

| Action | Keys |
| --- | --- |
| Studios Create, Canvas, Scene, Board, Edit, Library | Mod+1 to Mod+6 |
| New project, Open project | Mod+N, Mod+O |
| Save, Save As | Mod+S, Mod+Shift+S |
| Close the project in the studio | Mod+W |
| Preferences | Mod+Comma |
| Show or hide Agents | Mod+Backquote |
| Open Claude Code in the agent dock (desktop only) | Mod+Shift+Backquote |
| Show or hide the Scene panels | Mod+Backslash |
| Show Library (the floating Library window) | Mod+Alt+L |
| Browse Library... | Mod+Shift+L |
| Show Jobs (the Jobs list in the title bar) | Mod+Alt+J |
| Undo, redo in a text field | Mod+Z, Mod+Shift+Z or Mod+Y |
| Quit | Mod+Q |

## Scene studio

These are the FormCraft preset keys. Some act only in Build mode or only in Record mode.

| Action | Keys |
| --- | --- |
| Fly the camera | W A S D, Q down, E up. Arrow keys look around |
| Move, rotate, scale tool | T, R, G |
| World or local space, pose mode, snapping | X, K, N |
| Frame the selection, frame everything | F |
| Reset the view | Home |
| Front, right, top view | 1, 3, 7 (number row or numpad) |
| Back, left, bottom view | Alt+1, Alt+3, Alt+7, or Mod+numpad 1, 3, 7 |
| Perspective or orthographic | 5 |
| Display menu, wireframe on or off | Z, Shift+Z |
| Show or hide the grid | H |
| Look through the camera, play or pause | Space |
| Add from presets | B |
| Undo, redo, copy, paste, duplicate | Mod+Z, Mod+Shift+Z, Mod+C, Mod+V, Mod+D |
| Group, ungroup | Mod+G, Mod+Shift+G |
| Delete | Delete, Backspace |
| Save, save a copy | Mod+S, Mod+Shift+S |
| Show or hide the timeline | Shift+T |
| Key the transform | I |
| Switch between Build and Record | Tab |
| Capture a still, record | C, R (Record mode) |
| Stop a capture or recording | Esc |

## Edit studio

| Action | Keys |
| --- | --- |
| Play or pause | Space, K |
| Seek one second back or forward | J, L |
| Next or previous frame | Right arrow, Left arrow |
| Set the in point, set the out point | I, O |
| Clear the in and out points | Alt+X |
| Loop playback on or off | Shift+L |
| Split at the playhead | S, Mod+B |
| Cut | Mod+X |
| Delete | Backspace, Delete |
| Duplicate, undo, redo | Mod+D, Mod+Z, Mod+Shift+Z |
| Snapping on or off | N |
| Bookmark | M |
| Zoom in, zoom out, zoom to fit | Equal, Minus, Shift+Z |
| Add or remove a keyframe | Shift+K |

## Canvas and Board

| Action | Keys |
| --- | --- |
| Canvas: fit to screen, zoom to 100 percent | Mod+0, Mod+1 |
| Canvas: export as PNG, copy the image | Mod+Shift+E, Mod+Shift+C |
| Board: undo, redo in the grid | Mod+Z, Mod+Shift+Z |
| Board: export the board as a picture (free canvas) | Mod+Shift+E |

## On Android

With a keyboard connected to an Android tablet or Chromebook the same keys work, with Ctrl as Mod. Without a keyboard, use the menus and the command search instead; the cheatsheet needs a held Ctrl key, so open it from Help, Shortcut Cheatsheet.

How the shortcut registry works is described for developers in [[Frontend-Shell]].
