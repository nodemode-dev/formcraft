# Starter library

Bundled CC0 1.0 assets that ship inside the desktop app and show in the Library under **Starter**. Everything here is public domain: free for any use, credit not required.

## Layout

```
assets/starter/<section>/<pack>/
  pack.json      facts about the pack and its items
  LICENSE.txt    the CC0 1.0 text or the source's own CC0 statement
  <files>        the assets, referenced from pack.json by a path inside the pack folder
```

Sections: `3d`, `2d`, `video`, `audio`.

## pack.json

```
{"id", "name", "kind": "3d" | "texture" | "hdri" | "image" | "sprite" | "video" | "audio",
 "licence": "CC0-1.0", "author", "source_url", "source_commit_or_version", "retrieved", "licence_evidence",
 "items": [{"id", "name", "file", "category", "tags": [], "bytes", "seconds"?}]}
```

The engine (`backend/app/services/starter.py`) reads every `*/*/pack.json` at run time and skips, with a logged reason, any pack that is not CC0-1.0, lacks a field or a `LICENSE.txt`, and any item whose file is missing or outside its pack folder. A picture beside a file with the same stem (`.webp`, `.png` or `.jpg`) is used as its thumbnail; 3D files and HDRIs without one show a neutral placeholder.

## Where it is found

1. `FORMCRAFT_STARTER_DIR`, when set.
2. In the packaged app, the Tauri resource folder `starter/` (bundled by `bundle.resources` in `src-tauri/tauri.conf.json`): `Contents/Resources/starter` on macOS, beside the app on Windows, `/usr/lib/FormCraft/starter` on Linux.
3. From source, this folder.

It is kept out of the PyInstaller engine on purpose: the Linux and Windows engines are one-file binaries that unpack their data on every start.

## Size

The folder is copied as is, so it adds its own size to every installer: run `du -sh assets/starter`. At the time of writing (31 packs, 1,435 files) that is 43 MB: 16 MB 3D, 13 MB 2D, 11 MB video, 3.6 MB audio. Installers compress it a little, as GLB, WebP, MP4 and OGG files are already compressed.

## Grouping

Texture files that share a `material:<name>` tag show as one item (the colour map), with the other maps listed under About this asset; Add to library adds every map and links them on the colour map's `meta.credit.maps`. A JPG that sits beside an `.hdr` or `.exr` of the same name is used as that HDRI's thumbnail and is not listed on its own.

## 3D thumbnails

A 3D item with no picture beside it is rendered once in the window (off screen, with the app's model viewer, paced to idle time), sent to `PUT /api/starter/items/{pack}/{item}/thumb` and kept in the app data folder under `thumbs/starter/`, so it is instant next time. Until then it shows a neutral placeholder.

## Routes

`GET /api/starter` (catalogue: `kind`, `category`, `pack`, `q`, `offset`, `limit`), `GET /api/starter/credits`, `GET /api/starter/items/{pack}/{item}` with `/file` (range requests) and `/thumb?w=`, `GET /api/starter/packs/{pack}/licence`, `POST /api/starter/items/{pack}/{item}/add` (copies the file into the library and records licence, author and source under `meta.credit` on the library item).

Credits for each pack are in `CREDITS.md` and in the app under Help, About, Starter library credits.
