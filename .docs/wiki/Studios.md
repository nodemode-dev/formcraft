# Studios

The window is a set of studios you switch between from the studio switcher, the Go menu or the keyboard. The first five studios take Ctrl+1 to Ctrl+5 (Command on a Mac) and the Library takes Ctrl+6. Every studio saves itself as a project where it has one, and every shortcut can be rebound in Preferences, Keyboard.

| Studio | Shortcut | What it is for |
| --- | --- | --- |
| Create | Mod+1 | Image, Video, Audio, 3D object and World pages |
| Canvas | Mod+2 | A layered 2D canvas for painting, masks and composites |
| Scene | Mod+3 | A 3D stage for blocking out shots |
| Board | Mod+4 | A moodboard of pictures, videos, notes, colours and links |
| Edit | Mod+5 | A multi-track video editor, see [[Edit-studio]] |
| Library | Mod+6 | Everything you made or imported |

## Create

Each page has a prompt box, a model picker, the options that the chosen model really has, references from your files or library, and a feed where runs appear at once and land as results. When a page has many models, the model picker pins your favourites at the top (the star on a model), then the models you used most recently on that page, then the recommended one, then all models. Results in the feed, the lightbox and the library offer the same actions: Recreate, Variations, Edit image, Make video, Remove background, Upscale, Make 3D object, Make 3D world, Add to scene, canvas, board or edit timeline, Use as reference, Download, Show in folder, Copy and Delete, with the ones that fit the kind of file. A dollar estimate shows before every run, and Preferences, Generation can ask before runs of one dollar or more. Characters saved from an image can be mentioned with `@` on the Image and Video pages. Recreate and Make video start a new run from a result. The model catalogue holds 122 models as data in `backend/app/catalogue/data`.

## Canvas

Start from files, the library or a blank canvas in nine sizes. Paint, erase, draw shapes, place pictures and 3D models in layers, and paint an inpainting mask. A docked side panel holds the Layers list (bring forward, send backward, duplicate, delete) and can be hidden, resized or put back with Reset layout. The tool rail also has Text (T), an Eyedropper, Crop and canvas size (C, which can extend the page past the picture), and Rectangle (M) and Lasso (L) selection; a selection bar offers Fill, Clear, Invert, Feather and Selection to mask. Layers have opacity, six blend modes (Normal, Multiply, Screen, Overlay, Darken, Lighten), groups, merge down and merge visible. Above the prompt box are three plain choices for generating: Change the whole image, Change only the masked area, and Extend the image. Generate sends the composed picture and, where it applies, the mask, with your references. A placeholder with Cancel sits over the area being changed, and a review card lets you step through, compare, accept or discard each result. Results stay in a strip beside the canvas. Export or copy the canvas as a PNG (Mod+Shift+E, Mod+Shift+C).

## Scene

Stand inside a World Labs world at true scale or on a set. Place rigged characters and props (generated from a prompt or picture in the scene, or from the CC0 starter library), pose them, and add up to six cameras. Describe the shot in the prompt bar and Generate from the camera. Capture saves a PNG, Record renders an MP4 at the timeline's frame rate, and a still can become a clip. The studio is docked, with resizable columns and a Reset layout, you move around it with orbit, pan, zoom and fly controls and view presets, and objects can show as wireframe or bounding boxes. See [[Scene-studio]] for the controls, the display modes and recording.

## Board

Boards of pictures, videos, notes, colours and links in a fast grid with sections, ratings, tags, search and a palette. The grid has undo and redo. Present shows a board full screen, Use as reference sends items to a prompt, and Make prompt writes a prompt from the board. A free canvas view adds groups, snapping (hold Shift to skip it), Fit to grid, Pack collage and Auto-group. Its Align and arrange menu aligns edges, centres and middles, distributes, duplicates, locks, and draws an arrow between selected items (Shift+C) that follows them when they move; every step can be undone, and Export and send writes the board, the board at double size, or the selection as a picture. Boards save themselves.

## Tools

Tools are single-purpose pages in the studio switcher: Angles (an orbit sphere for camera angles), Remove background, Remove region (paint a mask on an image or a video frame), Frame extractor, Background change (swap a video's background from a reference picture), Storyboard and Mesh tools (split, segment, clean and remesh a model). FBX files convert to GLB on upload. GLB, glTF, FBX, OBJ and STL open and can be placed in a scene. OBJ and STL are converted to GLB in the window and show in neutral grey, because the library keeps no material file beside them. USDZ and DAE are stored in the library but cannot be previewed or placed yet.

## Library

Folders (nested, coloured, starred), tags, favourites, hidden items, characters, search, sort, marquee selection, a context menu and bulk actions over a grid that stays smooth at ten thousand items. Imports and results are stored by content with thumbnails and posters. Saved copies never overwrite a file. The Starter entry in the sidebar opens the bundled CC0 starter library, see [[Starter-library-and-demos]].

## Home, menus and notices

Home asks "What do you want to make?" and lists Continue (your recent projects), Demos, the Starter library, every studio and tool, and recent files. Click the logo at the top left, from any studio, for one menu of every studio and tool with a line about each. The Agents button at the top right opens the agent dock, and the View menu has Show Agents, Show Panels (Scene), Show Terminal and a Claude Code terminal. The Jobs list in the status bar groups jobs as Running, Waiting, Done and Failed.

The Jobs button in the title bar (Ctrl+Alt+J) shows a count of running and waiting jobs and opens a short list with Cancel, Retry, Edit prompt, Open result and Recreate; Scene recordings and Edit exports appear there too, and Open full list shows them all. When you press Generate and the model's provider has no key, a key sheet opens over the prompt box: paste the key, Test it and press Save and generate, and your prompt stays as it was if you press Esc. The Media button in Scene, Canvas and Board (or View, Show Library) opens a floating Library window with Library, Starter and Outputs tabs. Move it by its title and resize it from any edge; each studio remembers where you put it. Drag an item onto the studio, or double-click it, to use it there: a starter HDRI becomes the scene environment, a texture the material of the object under it.

Each studio shows a short tour the first time it opens, one control at a time, and never covers the control it points at. Esc leaves it. Help has Tour This Studio, Getting Started, Open a Demo, What's New, Report a Problem and Show Logs Folder, and Preferences, General, Studio Tours has Show the Tours Again. Notices appear in a strip kept free at the bottom, above the status bar, at most three at a time, so they do not cover the studio. Hovering a notice keeps it up. Hover a button for a tooltip with its shortcut. Menus, tooltips and pop-ups place themselves inside the window, below the title bar and above the status bar, so they do not collide.

## Source map

| Path | What lives there |
| --- | --- |
| `frontend/src/app.ts` | the shell, the studio list and the base commands |
| `frontend/src/engine/` | DOM-free stores and registries: `studios.ts`, `commands.ts`, `shortcuts.ts`, `scene/`, `canvas/`, `board/`, `edit/` |
| `frontend/src/ui/create`, `canvas`, `scene`, `board`, `edit`, `tools`, `library` | the studios' interfaces |
| `frontend/src/ui/home.ts`, `tool-menu.ts`, `first-run.ts` | Home, the all-studios menu and the welcome |
| `frontend/src/ui/position.ts`, `tooltip.ts`, `toasts.ts` | the one placement helper for menus and pop-ups, the one tooltip, and notices |
| `backend/app/routers/` | one router per area, for example `generate.py`, `media.py`, `projects.py` |

## Contract for a new studio

- Register it in `app.ts` with `studios.register`, mount it lazily, and keep its state in a DOM-free store under `frontend/src/engine/`.
- Register every user action as a command with a label and group, and every key through the shortcut registry, so Preferences and the agent catalogue see it.
- Build the interface once and patch it in place. Colours, spacing and every `z-index` come from the tokens file; icons are inline `currentColor` SVG.
