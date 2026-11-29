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
| 3D models | 27 | Poly Haven models (furniture, props, tools, fruit) as GLB |
| Textures | 258 | 26 Poly Haven and 60 ambientCG PBR materials, shown as 86 materials with their maps |
| HDRI skies | 16 | Poly Haven, as real `.hdr` files with previews |
| Pictures | 176 | 117 works from the Metropolitan Museum of Art, the Cleveland Museum of Art and the Art Institute of Chicago, 10 photographs from Negative Space, 41 Cleveland photographs and 8 colour palettes derived from the textures |
| Video | 46 | 17 archival film clips from the Prelinger Archives and 29 clips generated for formcraft by NodeAgentc, Inc. |
| Audio | 130 | 101 field recordings and foley sounds and 10 music tracks published as CC0 by their creators on the Internet Archive, and 19 sounds generated for formcraft |

That is 17 packs, 653 items and about 118 MB, which every installer carries. `assets/starter/CREDITS.md` names every pack, its author, its source, its licence evidence and the version it was taken from.

### Where it comes from

Every pack comes from its publisher's own website or API: Poly Haven, ambientCG, the Met, the Cleveland Museum of Art, the Art Institute of Chicago, Negative Space, the Prelinger Archives and CC0 audio on the Internet Archive. Nothing comes from a GitHub mirror, and nothing was fetched from a site whose `robots.txt` asks AI agents not to, which is why some earlier packs were taken out. Each licence was confirmed by two statements read on the publisher's site, normally the site-wide licence page and the item's own page or API record naming CC0 for that item. Both addresses and the date are kept in the pack's `pack.json` under `licence_evidence`, the statement as fetched is at the top of its `LICENSE.txt`, and About this asset links to them. The Prelinger clips carry the Creative Commons Public Domain Dedication and show "Public domain dedication"; everything else is CC0 1.0.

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
