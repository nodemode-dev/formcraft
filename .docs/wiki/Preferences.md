# Preferences

Open Preferences with Mod+Comma or the gear in the title bar. Settings are kept on this computer. The engine keeps the ones that change what it does (the output folder, agents, the file name template) and the window keeps the ones that change how it looks.

| Section | What is in it |
| --- | --- |
| General | what shows at start (Home, or the studio you used last), how Enter works in prompt boxes, and Reset, which puts every preference back and keeps your library and projects |
| Interface | theme, accent and its intensity, light and dark choices, match the system appearance, language (English for now), interface scale, reduced motion |
| Workspace | keeps the page you last used in each studio |
| Generation | images per run, asking before a run that costs a dollar or more, what to do when a model does not offer a size or length, how the model picker lists models |
| Connections | the fal and World Labs keys, with Save or Replace, Test and Remove, and a line under each key that says where it is kept |
| Files and Output | the output folder and the file name template, see below |
| Library and Files | where the engine's data folder is (the library, thumbnails, jobs, logs) |
| Rendering | the ffmpeg in use, the default video format and quality, FormEncoder, see below |
| Performance | nothing to set yet |
| Keyboard | cheatsheet hold time, presets, your shortcuts, import and export, see [[Keyboard-shortcuts]] |
| Alerts and Sounds | short tones for events, off until you turn them on |
| Agents | the switch, the token, each agent's level, spending, the Allowed list, recent calls and setup, see [[Agents-and-MCP]] |
| Updates | the version, and updating when the build has an update feed |

## Connections: where a key is kept

Under each key a line says where it is stored: "Stored in macOS Keychain", "Stored in Windows Credential Manager", "Stored in your system keyring" (the Secret Service on Linux), "Stored in KWallet", or "Stored in a file only you can read" when the computer has no keyring. Before a key is saved the line says where it will go. If an older version left a key in the private file and the computer has a keyring, formcraft moves the key into the keyring the first time it reads it, without asking, and clears the file entry once the keyring returns the same key. If the keyring will not take it, the key stays in the file and keeps working. The key itself is never shown. See [[Providers-and-keys]].

## Files and Output

- Output folder: where finished files are saved. Change opens a folder picker in the desktop app (in a browser, type the path). Open shows the folder in your file manager. Use default goes back to the standard folder. A file that already exists is never replaced: a number is added.
- Ask where to save each time: with it on, each file asks for its place. With it off, files go to the output folder.
- Save every finished result automatically: with it on, results are copied to the output folder as they finish. With it off, they stay in the library until you save them.
- File name template: type a name made of tokens, or click a token to insert it. The tokens are `{date}`, `{time}`, `{model}`, `{prompt}` (the first words), `{kind}`, `{project}`, `{seed}` and `{n}` (the number in a batch). The file type is added for you. Leave it empty for the standard name, model and date. A preview shows the name you would get, and a problem with the template is shown under it. Use standard name clears it.

File, Open Output Folder opens the output folder from the menu.

## Rendering

- ffmpeg: formcraft runs ffmpeg as a separate program. It looks for a copy bundled with the app, then the Form family download (formai-binaries), then one installed on the computer, then one shared by another Form app. The section shows which one is in use, its version, its path and whether it matches the family record (Matches, Differs, or Not recorded). Check binaries looks again. Download ffmpeg fetches the family build and checks every file against the record.
- Output: the format (MP4 or WebM) and quality the Edit export starts with. You can still change them in the export panel.
- FormEncoder: turns on Send to FormEncoder in the Edit export and on library items. The section says whether FormEncoder is open, installed or missing.

## Source map

| Path | What lives there |
| --- | --- |
| `frontend/src/ui/prefs-dialog.ts` | the sections |
| `frontend/src/ui/panels/files-output.ts`, `output-files.ts` | Files and Output |
| `frontend/src/ui/rendering.ts` | Rendering and Send to FormEncoder |
| `backend/app/services/binaries.py`, `render.py`, `formencoder.py` | the ffmpeg lookup, the render job, the FormEncoder hand-off |
