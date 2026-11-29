# Starter library and demos

formcraft ships with things to start from: a library of free CC0 assets and six demo projects. Neither needs a key.

## Demos

Home lists the demos under Demos. Each card has a picture, the studio it opens in and a short description. Open demo makes a copy as a new project in your list, so you can change it and the original is never touched. The first time you start formcraft, the welcome offers Explore without a key, which opens a demo.

| Demo | Studio | What it shows |
| --- | --- | --- |
| Scifi Corridor Walk | Scene | keyframes, cameras, lights, groups, lens |
| Product Turntable | Scene | keyframes, cameras, three-point lighting, materials |
| Stage the Cast | Scene | mannequins, animation clips, cameras |
| Night Drive Moodboard | Board | notes, colours, sections, ratings |
| Night Horizon Canvas | Canvas | layers, shapes, brush, mask |
| Night Drive Cut | Edit | three clips, an animated title, a crossfade, a fade to black, music |

The demos are `.fcrft` files in `assets/demos/`, listed with their covers in `assets/demos/demos.json`. They are original to formcraft. A demo that cannot be found says "This demo could not be opened."

## Starter library

The starter library is a set of CC0 1.0 assets that ship inside the app. Everything in it is public domain: free for any use, with no credit needed. formcraft records the licence, author and source on every item you add anyway.

| Kind | Files | What |
| --- | --- | --- |
| 3D models | 294 | KayKit and Kenney sets (characters' gear, city, dungeon, furniture, restaurant, space base, prototype shapes, racing, arena, platformer, FPS) and two Khronos sample models |
| Textures | 120 | ambientCG PBR materials, shown as 40 materials with their maps |
| HDRI skies | 12 | Poly Haven |
| Pictures | 49 | 41 Cleveland Museum of Art open access works and 8 colour palettes derived from the textures |
| Sprites | 782 | Kenney 2D sets: background elements, board game pieces, hexagon tiles, particles and stamps, platformer, space shooter |
| Video | 29 | clips generated for formcraft by NodeAgentc, Inc. |
| Audio | 149 | Kenney interface, casino, RPG, sci-fi, jingle and UI sounds, and 19 sounds generated for formcraft by NodeAgentc, Inc. |

That is 31 packs, 1,435 files and about 43 MB, which every installer carries. `assets/starter/CREDITS.md` names every pack, its author, its source and the version it was taken from.

### Using it

- In the Library studio, choose Starter in the sidebar. In other studios, the Add media menus and the Material and Environment sections have From the starter library, and the command search has Starter library.
- Tabs filter by kind (All, 3D, Textures, HDRIs, Images, Video, Audio). Search by name or tag, and use the category chips.
- Add to library copies the file into your library and keeps the source on the item. Use in current studio places it where you are: a model, picture or clip into the Scene, a texture as the material of the selected object, an HDRI as the scene environment, a picture onto the Canvas, a picture or clip onto a Board, a clip, sound or picture onto the Edit timeline. About this asset shows the pack, author, licence and source.
- Textures that belong together show as one item, and Add to library adds every map.
- 3D models with no picture show a placeholder, then a picture drawn once in the window and kept, so it is instant next time.
- Help, About, Starter library credits lists every pack and its licence.

If a pack has no CC0 licence text, or an item's file is missing, the engine skips it and writes the reason in its log, and the rest still load. A build with no starter folder says "No starter packs are in this build."

The two agent tools `starter_pack_status` and `starter_pack_install` belong to the older optional download pack. They do not read the bundled starter library.

## Source map

| Path | What lives there |
| --- | --- |
| `assets/starter/` | the packs: `3d`, `2d`, `video`, `audio`, each pack with `pack.json` and `LICENSE.txt` |
| `assets/demos/` | the demo projects, covers and `demos.json` |
| `backend/app/services/starter.py`, `routers/starter.py` | reading the packs and the `/api/starter` routes |
| `backend/app/services/demos.py`, `routers/demos.py` | the `/api/demos` routes and making a copy |
| `frontend/src/ui/library/starter/` | the picker, credits, thumbnails and Use in current studio |
| `frontend/src/ui/home.ts`, `first-run.ts` | the Demos list and the welcome |
| `src-tauri/tauri.conf.json` | the resources that put both folders in the installer |

## Where the engine looks

The starter folder: `FORMCRAFT_STARTER_DIR` when set, then the app's resource folder `starter`, then `assets/starter` in a clone. The demos: `FORMCRAFT_DEMOS_DIR` when set, then the app's resource folder `demos`, then `assets/demos` in a clone. The starter folder is kept out of the frozen engine on purpose, because the Linux and Windows engines unpack their data on every start.

## Contract

- Only CC0 1.0 content goes into `assets/starter/`. A pack needs `pack.json`, `LICENSE.txt` and a source, and is recorded in `NOTICE` and `LICENSES.md`.
- A demo is original work, made for formcraft, and opens without a key.
