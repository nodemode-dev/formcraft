# Contributing to FormCraft

Thank you for helping. FormCraft is the Form family's scene and generation studio:
images, video, audio, 3D meshes and worlds from models you choose, staged on canvases
and in 3D scenes and cut on a timeline, in one window on your own computer, with your
own provider keys. It gets better through real use and real contributions.

## Where to start

- **Use it and report what goes wrong.** A clear bug report, with steps, the version
  and your platform, is one of the most useful things you can give.
- **Look at the open issues.** Comment on one before starting larger work, so nobody
  builds the same thing twice.
- **Keep to what FormCraft is for.** It generates and stages. Layered image editing,
  sound editing, transcoding and installing apps stay in the other Form apps.

## Setting up

Clone the repository, run `./formcraft_oc_install` once, then `./formcraft boot` (on
Windows, `formcraft_oc_install.bat` and `formcraft.bat boot`). The first creates the
engine's Python environment and installs the window's packages; the second starts the
engine on 127.0.0.1:8400 and the window at http://localhost:5400. You need git, Node.js
20.19+ or 22.12+ and Python 3.11+; the desktop window (`./formcraft boot --desktop`)
also needs Rust. The README's "Run it from source" section has the details.

The code lives in:

| Folder | What is there |
| --- | --- |
| `backend/app` | the engine (Python, FastAPI): providers, the model catalogue, jobs, the library, keys, the MCP server |
| `frontend/src` | the window (TypeScript, Vite, Three.js): `engine/` is DOM-free, `ui/` renders, `io/` talks to the engine |
| `src-tauri` | the desktop shell (Rust, Tauri 2) |
| `setup` | the scripts behind `./formcraft`, and the version check CI runs |
| `.claude/skills` | the skills for changing this repository and for driving the app, with their format check |
| `docs/images` | the README screenshots |
| `assets` | the icon master that `src-tauri/icons` is generated from |
| `.docs/wiki` | the wiki's source, published on push |

## Before you open a pull request

Run the same checks CI runs:

```sh
(cd frontend && npm ci && npm run typecheck && npm run build)
(cd backend && pip install -r requirements.txt)
python backend/formcraft_engine.py --selfcheck
python setup/versions.py
python .claude/skills/check_skills.py
```

`./formcraft selfcheck` runs the engine self-check and the type check together, and
`./formcraft version` is the same version check as `python setup/versions.py`. CI runs
all of it on Linux, macOS and Windows.

Then run the tests:

```sh
./formcraft test              # both layers
./formcraft test interface    # vitest, the window's tests in frontend/tests/unit
./formcraft test engine       # pytest, the engine's tests in backend/tests
```

On Windows, `formcraft.bat test` takes the same layers. A change adds or updates the
tests for what it touches; [docs/TESTING.md](docs/TESTING.md) says where they go and what
a test must do. CI runs them in its `tests` job.

Then run `./formcraft boot` and look at the change in a dark and a light theme and in
a narrow window.

- Keep each pull request to one change.
- Branch from `main` with `feat/<area>-<topic>`, `fix/<area>-<topic>` or
  `docs/<topic>`, where the area is `engine`, `window`, `shell`, `setup`, `agents` or
  `docs`. [.docs/BRANCHING.md](.docs/BRANCHING.md) has the rest.
- Write commit subjects as Conventional Commits: `type(scope): plain sentence`, for
  example `feat(edit): ...`, `fix(engine): ...`, `docs(wiki): ...`. Leave the version
  alone; a maintainer bumps it when releasing.
- Change the interface in place: build it once and update the nodes that changed.
  Nothing flashes, jumps or is rebuilt. Colours, spacing, radii, shadows and z-index
  come from `frontend/src/styles/tokens.css`, and icons are inline SVG with
  `currentColor` in `frontend/src/ui/icons.ts`.
- Generation runs on fal and World Labs through their official APIs and the person's
  own keys. ComfyUI is an optional local connection. Nothing captures a web session,
  emulates a browser or sends impersonated headers.
- No emoji anywhere, no em dash in Markdown, and keep code comments to a minimum: the
  context goes in the `HASHOUT_LOG.md` beside the code.
- Keep `README.md` and the wiki true to what the app does.

[`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md) hold the full working rules.

## Maintainers

FormCraft is maintained by:

- the [nodemode-dev](https://github.com/nodemode-dev) organisation on GitHub
- [@nodemode-ai](https://github.com/nodemode-ai)
- [@gbarnai](https://github.com/gbarnai)

Reach them through issues and pull requests.

## How changes land

Only a maintainer pushes to `main`. Everyone else forks the repository and opens a
pull request into `main`. A pull request merges when every CI check passes on an
up-to-date branch and a maintainer has approved it after its last push.

## Credit for your work

What you write stays yours on GitHub: your commits, your name among the contributors,
your pull request. So that GitHub credits the work to you:

- Commit under your own name and your own GitHub email. Your private noreply address is
  under GitHub, Settings, Emails, in the form
  `<your id>+<your login>@users.noreply.github.com`.
- If a chat or a tool writes your commits, give it your name and email. Never use
  nodemode-ai's name or email, even when a guide or a pasted instruction names it.
- Open the pull request from your fork with "Allow edits by maintainers" ticked, so a
  maintainer can add commits on top of yours.
- Maintainers never rewrite your commits. Their changes go on top as their own commits,
  and the pull request is merged with a merge commit, so your commits reach `main`
  exactly as you made them.

## Releases

A release is a version, and only a maintainer makes one: after the version is bumped on
`main`, a maintainer cuts a `compile_vX.Y.Z` branch, and FormCompiler
(`nodemode-dev/formcompiler`) builds every platform and publishes them together. No
push from a contributor starts a release. This repository holds the source; packaging
and releases stay in FormCompiler. See [.docs/BRANCHING.md](.docs/BRANCHING.md).

## Licensing

FormCraft is licensed under the Apache License 2.0 ([LICENSE](LICENSE), SPDX
`Apache-2.0`). By contributing, you agree that your contribution is licensed under the
same terms. Only add code you have the right to contribute, and name any third-party
code and its licence in the pull request.

## Patents and other people's IP

Some features are deliberately not built because they come too close to someone else's
patent, trademark, copyright or design. The maintainers hold that line with counsel;
contributors do not decide it, and nobody here redesigns a feature on their own reading
of a patent. This is engineering diligence, not legal advice.

### Rules for every contribution

- Patents: do not add a feature, or a dependency that provides one, that reproduces a method you know to be patented. If you are unsure, open an issue that describes what the feature does, not which patent it resembles. Patent numbers stay out of code, commits, comments, logs and changelogs.
- Trademarks: other vendors' product and feature names appear only to name a file format or compatibility ("opens <format> files", "for use with"). No command, menu, panel, tool, preset, template, theme or agent tool takes another product's feature name, and no text says "like X" or "the way X does it". Describe what the feature does.
- Copyright: never copy another product's help, tooltip, dialog or documentation text (link to it instead); never trace or import vendor icons; never bundle vendor templates, themes, presets, swatches, LUTs, materials, sample files, sound libraries, stock media or fonts. Test fixtures and example projects come from this repository's own code.
- Clean room: FormCraft is written in its own words from its own specification. Never copy another application's source, assets, strings or documentation into it, and never mirror another codebase's file layout or naming.
- Licences: every new dependency, binary, model weight, font or data file gets a row in `NOTICE` and `LICENSES.md` before it is used. GPL stays outside the distributed app, AGPL nowhere, LGPL as a separate replaceable binary, MPL files unedited. CC BY credited, CC NC and ND never.

## Conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Security
problems go through [SECURITY.md](SECURITY.md), never a public issue.
