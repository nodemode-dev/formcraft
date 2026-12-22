# formcraft

formcraft is the form family's scene and generation studio. It generates images, video, audio, 3D objects and explorable worlds from your own provider keys, stages them in a 2D canvas, a moodboard and a 3D scene, and cuts the results in a built-in multi-track video editor. Everything lives in a local library on your own computer. There is no account and there are no credits.

**Current version:** v0.19.1 · **Stack:** Tauri 2 shell (Rust), vanilla TypeScript with Vite and Three.js, a Python FastAPI engine with a Rust character engine on form3d, a Kotlin and Chaquopy Android shell · **Platforms:** macOS, Windows, Linux, Android (in testing) · built by two people and their coding agents.

The source of truth for this wiki is `.docs/wiki/` in the code repository. Edit it there, in the same change as the code it describes. Do not edit pages in the GitHub web interface: the next publish overwrites them.

## Status at a glance

| Area | State |
| --- | --- |
| Desktop app on macOS, Windows and Linux | Stable, released by formcompiler |
| Studios: Create, Canvas, Scene, Board, Edit, the Tools and the Library | Stable |
| Characters made, dressed and moved in the Scene studio | New in v0.16.0 to v0.19.1, on a computer only, see [[Manual-Characters]] |
| `.fcrft` projects, autosave and recovery | Stable |
| Starter library and demos | Stable on the desktop; not in the Android app |
| Agents over MCP, the agent dock | Stable on the desktop |
| Assistant with your own language model provider | New in v0.14.0, **in testing** |
| Android app | New in v0.14.0, **in testing**: the APK is in the release but has not been run on a physical device; it has no save sheet (ACTION_CREATE_DOCUMENT) yet, see [[Android]] |
| Generation against the live providers | Checked against published schemas and a mock, not in CI |
| In-app updater | **Not on** until formcompiler writes the updater public key into the build |
| Interface languages | English only |

## Where to go

| If you want to | Read |
| --- | --- |
| Use formcraft: the manual's overview and index | [[User-Manual]] |
| Know what each studio does | [[Manual-Studios]] |
| Stage, move around and record a 3D scene | [[Manual-Scene]] |
| Cut a video | [[Manual-Edit]] |
| Find any menu item | [[Manual-Menus]] |
| Find or change a keyboard shortcut | [[Manual-Keyboard-Shortcuts]] |
| Save, move and open `.fcrft` project files | [[Manual-Projects-and-Files]] |
| Add fal and World Labs keys, or a language model provider | [[Manual-Providers-and-Keys]] |
| Set the output folder, file names, ffmpeg or FormEncoder | [[Manual-Preferences]] |
| Start from a demo or the free CC0 starter library | [[Manual-Starter-Library-and-Demos]] |
| Use the agent dock and the Assistant | [[Manual-Agents-and-Assistant]] |
| Use formcraft on a phone or tablet | [[Manual-Android]] |
| Install, run from source and build | [[Getting-Started]] |
| See how the parts fit | [[Architecture]] |
| Change the window's shell, menus or shortcuts | [[Frontend-Shell]] |
| Change a studio | [[Studio-Internals]] |
| Change the engine | [[Engine]] |
| Change the desktop shell | [[Desktop-Shell]] |
| Build or change the Android app | [[Android]] |
| Let Claude Code, Claude Desktop, Codex, Cursor, Antigravity, Grok Build or OpenCode drive formcraft | [[Agents-and-MCP]] |
| Follow the conventions and pass CI | [[Development-Workflow]] and `.docs/BRANCHING.md` |
| Cut a release | [[Releasing]] |
| Fix something that does not work | [[Troubleshooting]] |

## Editing this wiki

The source of truth is `.docs/wiki/`. The workflow `.github/workflows/wiki.yml` publishes it to the GitHub wiki on every push to `main` that changes it, and can be started by hand from the Actions tab; it mirrors the folder, so a page removed or renamed here is removed from the GitHub wiki too, and direct edits in the GitHub wiki UI are overwritten. The wiki must have one first page created in the GitHub web interface once, or the workflow stops and says so. To publish by hand instead, run these from a clone of the code repository, once the change is merged.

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
