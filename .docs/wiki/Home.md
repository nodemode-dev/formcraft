# formcraft

formcraft is the form family's scene and generation studio. It generates images, video, audio, 3D objects and explorable worlds from your own provider keys, stages them in a 2D canvas, a moodboard and a 3D scene, and cuts the results in a built-in multi-track video editor. Everything lives in a local library on your own computer. There is no account and there are no credits.

Version 0.13.x · Tauri 2 shell, vanilla TypeScript with Vite and Three.js, a Python FastAPI engine · macOS, Windows and Linux · built by two people and their coding agents.

The source of truth for this wiki is `.docs/wiki/` in the code repository. Edit it there, in the same change as the code it describes, and publish it to the GitHub wiki. Do not edit pages in the GitHub web interface: the next publish overwrites them.

## Status at a glance

formcraft is built and released for macOS, Windows and Linux, compiled and published by FormCompiler. Every studio (Create, Canvas, Board, Scene and Edit), the library and `.fcrft` projects, the starter library and demos, and the agents over MCP are in the release. The in-app updater starts updating on its own once the owner's signing key and the published update feed are in place.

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
