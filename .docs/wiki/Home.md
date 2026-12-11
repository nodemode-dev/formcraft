# formcraft

formcraft is the form family's scene and generation studio. It generates images, video, audio, 3D objects and explorable worlds from your own provider keys, stages them in a 2D canvas, a moodboard and a 3D scene, and cuts the results in a built-in multi-track video editor. Everything lives in a local library on your own computer. There is no account and there are no credits.

Version 0.10.x · Tauri 2 shell, vanilla TypeScript with Vite and Three.js, a Python FastAPI engine · macOS, Windows and Linux · built by two people and their coding agents.

The source of truth for this wiki is `.docs/wiki/` in the code repository. Edit it there, in the same change as the code it describes, and publish it to the GitHub wiki. Do not edit pages in the GitHub web interface: the next publish overwrites them.

## Status at a glance

formcraft is released and still being actively developed and tested. The table says what has and has not been run.

| Area | State | What has and has not been run |
| --- | --- | --- |
| Create (Image, Video, Audio, 3D object, World) | Built, in testing | Checked against the providers' published schemas and a mock of their services. No run against the real fal or World Labs services from the build environment |
| Canvas, Board | Built, in testing | Checked in Chromium and against the engine |
| Scene studio | Built, in testing | Software rendering only. The 0.10 docked layout, navigation, display modes and frame-by-frame recording have not been run on a real Mac or Windows PC. Recording needs an H.264 encoder |
| Edit studio | Built, in testing | Checked in Chromium. Not yet on WebKitGTK, WKWebView or WebView2, or with real H.264 sources |
| Library, projects (`.fcrft`) | Stable on Linux | Import is hardened and exports are atomic. Not yet run on a real Mac or Windows PC |
| Saving, autosave, keys in the system keyring | New in 0.10, in testing | The native Save dialog, Reveal, recovery after a crash and the Keychain and Credential Manager paths have not been run on a real Mac or Windows PC |
| Starter library and demos | New in 0.10, in testing | 31 CC0 packs and 6 demos are read by the engine. They have not been through a real installer yet |
| Agents (MCP) | Released in 0.9.x, in testing | Checked with a protocol-level client. No run with a real Claude Code, Claude Desktop, Codex, Cursor or Antigravity session yet. The 0.10 approval levels and the 93 tools are newly added |
| In-app updater | Released in 0.9.x, not live | Needs the owner's signing key and a published update feed |
| Installers and release | Contract written, not run | A release build has not been made on macOS or Windows. See [[Packaging-and-Release]] |

## Where to go

| If you want to | Read |
| --- | --- |
| Install and start formcraft | [[Install]] |
| Know what each studio does | [[Studios]] |
| Stage, move around and record a 3D scene | [[Scene-studio]] |
| Cut a video | [[Edit-studio]] |
| Start from a demo or the free CC0 starter library | [[Starter-library-and-demos]] |
| Find or change a keyboard shortcut | [[Keyboard-shortcuts]] |
| Set the output folder, file names, ffmpeg or FormEncoder | [[Preferences]] |
| Let Claude Code, Claude Desktop, Codex, Cursor, Antigravity or Grok drive formcraft | [[Agents-and-MCP]] |
| Save, move and open `.fcrft` project files | [[Projects-and-files]] |
| Add fal and World Labs keys | [[Providers-and-keys]] |
| Cut a release | [[Packaging-and-Release]] and `.docs/BRANCHING.md` |
| Fix something that does not work | [[Troubleshooting]] |

## Publishing this wiki

The workflow `.github/workflows/wiki.yml` publishes `.docs/wiki/` to the GitHub wiki on every push to `main` that changes it, and can be started by hand from the Actions tab. The wiki must have one first page created in the GitHub web interface once, or the workflow stops and says so. To publish by hand instead, run these from a clone of the code repository, once the change is merged.

```shell
git clone https://github.com/nodemode-dev/formcraft.wiki.git ../formcraft.wiki
cp .docs/wiki/*.md ../formcraft.wiki/
cd ../formcraft.wiki
git add -A
git commit -m "docs: sync wiki from .docs/wiki"
git push
```

## Writing rules for this wiki

- Full words. The compressed style of the README does not apply here.
- No emoji and no em dash (U+2014). Use the interpunct, a comma, a colon or parentheses.
- Name real paths and real commands. A page that cannot be checked against the repository is not finished.
- Say what has not been run. A status table that marks everything stable is not a status table.
- formcraft is written in its own words. No page names or compares itself with another application.
- Links between pages use the double-bracket form with the page name and no extension.
