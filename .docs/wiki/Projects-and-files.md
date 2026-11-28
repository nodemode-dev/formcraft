# Projects and files

A project is a document made by a studio: a storyboard, scene, canvas, board or edit. Projects live in the engine's database and autosave. They leave the app as `.fcrft` files.

## The `.fcrft` file

A `.fcrft` file is a zip archive.

| Member | Contents |
| --- | --- |
| `manifest.json` | `format` (`fcrft`), `version`, `app`, `appVersion`, `kind`, `name`, `createdAt`, `updatedAt`, `coverId` and an index of the media files |
| `project.json` | the studio's document |
| `media/<id>.<ext>` | every library file the document uses, named by a 32 character hexadecimal id |

Export writes to a hidden `.part` file and then renames it, so a failed export never leaves a half-written project. Import is hardened: it checks the manifest, limits the number of entries, sizes and compression ratios, rejects paths that leave the archive, and keeps the id of media that is identical to media already in your library. A scene exported and opened on another computer keeps its characters' reference pictures. An export also writes `<file>.preview.webp` beside the project (at most 256 KB, made from the cover) so FormPortal can show a preview.

## Open, save and move

- New Project and Open Project are in the File menu (Mod+N, Mod+O); the desktop app uses a native dialog. Home lists recent projects.
- Double-click a `.fcrft` in your file manager, or drop it on the window. A second launch hands the file to the running window (single instance).
- Export from a studio's file menu to write a `.fcrft` anywhere. Save as copy never overwrites an existing file.
- Closing a window with unsaved work asks first. Boards and edits save themselves, and the close waits for the last save.

## Media

Imports and results go into one content-addressed library under the data folder, so the same file is stored once. Downloads and saved copies follow the naming scheme in Preferences, Library and Files and never overwrite.

## Agents

`projects_list`, `projects_get`, `projects_create`, `projects_update`, `projects_export`, `projects_import` and `projects_delete` work on the same projects. A project open in the window reloads when an agent changes it. See [[Agents-and-MCP]].

## Source map

| Path | What lives there |
| --- | --- |
| `backend/app/services/projects.py` | kinds, export, import, covers |
| `backend/app/routers/projects.py` | `/api/projects` routes |
| `backend/app/services/media.py`, `library.py` | the content-addressed library |
| `src-tauri/src/opens.rs`, `instance.rs` | open by argument, single instance |
| `src-tauri/linux/` | MIME type and desktop file for `.fcrft` |

## Contract

- Never rename a field in the manifest or a document. Add fields; readers must tolerate unknown ones.
- Every write to disk goes through a temporary file and a rename.
- The extension `.fcrft` and the MIME type `application/x-formcraft-project` must match in `tauri.conf.json`, the Linux MIME file and the release registry entry.
