# User Manual

This manual is for the person using formcraft. formcraft makes images, video, audio, 3D models and explorable worlds with your own provider keys, lets you arrange them on a 2D canvas, a moodboard and a 3D stage, and cuts the results into a video. Everything is kept in a library on your own computer or device. There is no account and there are no credits.

The manual describes formcraft v0.14.1. In these pages Mod means Ctrl on Windows, Linux and Android, and Command on a Mac.

## The window

| Part | Where | What it does |
| --- | --- | --- |
| Brand mark | top left | opens one menu of every studio and tool, with a line about each |
| Menus | the title bar on Windows, Linux and Android; the menu bar at the top of the screen on a Mac | File, Edit, View, Studio, Create, Tools, Window and Help, see [[Manual-Menus]] |
| Studio switcher | the title bar | Create, Canvas, Scene, Board, Edit and Library (Mod+1 to Mod+6) |
| Document title and Saved label | the title bar | the project's name and Saved, Edited or Saving; click the label to show the file |
| Search commands | the magnifier in the title bar (Mod+K) | finds any action by name and shows its key |
| Jobs | the title bar (Mod+Alt+J) | running and waiting generations, recordings and exports |
| Agents | the title bar (Mod+Backquote) | the agent dock with the Assistant and the agent programs, see [[Manual-Agents-and-Assistant]] |
| Preferences | the gear (Mod+Comma) | every setting, see [[Manual-Preferences]] |
| Status bar | the bottom edge | the Jobs list and notices |

Home asks "What do you want to make?" and lists Continue (your recent projects), Demos, the Starter library, every studio and tool, and recent files. The brand mark opens it at any time.

## The pages of this manual

| Page | What it covers |
| --- | --- |
| [[Manual-Studios]] | Create, Canvas, Scene, Board, Edit, the Tools and the Library, Home, the Jobs list and the tours |
| [[Manual-Scene]] | the 3D stage: layout, moving around, display modes, materials, capture and record |
| [[Manual-Characters]] | characters in the 3D stage: parts, face shapes, poses, motions, things attached to a bone |
| [[Manual-Edit]] | the video editor: timeline, transitions, effects and export |
| [[Manual-Menus]] | every menu and every item in it |
| [[Manual-Keyboard-Shortcuts]] | the cheatsheet, changing keys, presets and the default keys |
| [[Manual-Projects-and-Files]] | `.fcrft` projects, saving, opening, autosave and recovery |
| [[Manual-Providers-and-Keys]] | the fal and World Labs keys, cost, and the language model for the Assistant |
| [[Manual-Preferences]] | every section of Preferences |
| [[Manual-Starter-Library-and-Demos]] | the free CC0 starter library and the six demo projects |
| [[Manual-Agents-and-Assistant]] | the agent dock, the Assistant, and letting outside agents use formcraft |
| [[Manual-Android]] | formcraft on an Android phone or tablet |

## Common tasks

### Make your first image

1. Open Preferences (Mod+Comma), then Connections, paste your fal key, press Save, then Test.
2. Press Mod+1 for Create, then choose Image.
3. Type what you want in the prompt box, check the dollar estimate under it, and press Generate.
4. The run appears in the feed at once and turns into the result. Use the actions on the result (Variations, Make video, Add to canvas and the rest) to carry on.

### Try formcraft without a key

1. On Home, under Demos, choose a demo and press Open demo. A copy opens, so the original is never changed.
2. In the Scene demos switch to Record mode with Tab, then press C for a still or R to record.

### Record a 3D shot

1. Press Mod+3 for Scene. Add models from the Media button, the starter library or a prompt.
2. Add a camera, frame the shot, and key the transforms with I on the timeline.
3. Press Tab for Record mode, then R. The video lands in the library, see [[Manual-Scene]].

### Cut and export a video

1. Press Mod+5 for Edit. Add clips with the add button on the timeline (From your files, From library, From starter library).
2. Trim, split with S, add a cross dissolve with Ctrl+T on a clip.
3. Open the export panel, pick MP4 or WebM and export. The file goes to the output folder, see [[Manual-Edit]].

### Save and open a project

1. File, Save (Mod+S) writes a `.fcrft` file. The first time, the desktop app asks where.
2. File, Open Project... (Mod+O) or a double-click on a `.fcrft` opens it again. See [[Manual-Projects-and-Files]].

## Desktop differences

- **macOS:** the menus are only in the menu bar at the top of the screen, with About formcraft, Preferences..., Hide and Quit in the formcraft menu.
- **Windows and Linux:** formcraft draws its own title bar with the menus, the window buttons and resize edges. On Linux, Preferences, Interface, "Use the desktop's titlebar" (also in the View menu as "Use the Desktop's Titlebar") lets the desktop draw it from the next start, with formcraft's menus in a row under it.
- **Linux AppImage:** formcraft adds itself to the applications menu the first time it starts, and says so once with a Remove button.
- **Android:** see [[Manual-Android]].

The developer pages start at [[Home]].
