# Testing formcraft

Two layers, each run where its code lives.

| Layer | Where | Runner | What it tests |
| --- | --- | --- | --- |
| Interface | `frontend/tests/unit` | vitest with happy-dom | The TypeScript logic under `frontend/src`: engine (commands, shortcuts, studios, jobs), io, and interface logic |
| Engine | `backend/tests` | pytest | The FastAPI engine in process: the local guard, routes, services, the planner, the catalogue, and the repository's own scripts |

## Running

```bash
./formcraft test              # both layers
./formcraft test interface    # vitest only
./formcraft test engine       # pytest only
```

On Windows, `formcraft.bat test` takes the same layers.

By hand, inside each side:

```bash
cd frontend && npm test                              # every interface test
cd frontend && npx vitest run tests/unit/engine      # one folder
cd backend && python -m pip install -r requirements-test.txt
cd backend && python -m pytest                       # every engine test
cd backend && python -m pytest tests/test_harness.py # one file
```

CI runs both in the `tests` job of `.github/workflows/ci.yml` on every push and pull request.

## Layout

- An interface test mirrors its source: `frontend/src/engine/commands.ts` is tested in `frontend/tests/unit/engine/commands.test.ts`. Tests import the code through the `@src` alias set in `frontend/vitest.config.ts`. Shared stand-ins live in `frontend/tests/unit/_support`.
- Engine tests are grouped by area under `backend/tests` (for example `core`, `planner`, `catalogue`, `services`, `routes`, `mcp`, `scripts`).
- `backend/tests/conftest.py` points the engine at a throwaway data folder for the whole session, then gives every test its own:
  - `data_dir`: a fresh folder set as `FORMCRAFT_DATA_DIR`.
  - `window_headers`: what the window sends: its `Origin` (the first of `config.window_origins()`) and the window key (`window_key.HEADER` with `window_key.KEY`).
  - `client`: a test client on a loopback peer and host (`127.0.0.1`, the engine port) that carries `window_headers`, so the local guard and the window key checks let it in.
  - `anon_client`: the same loopback client with no `Origin` and no window key, as a local program would call. The local guard admits it; routes that call `window_key.require` refuse it with 403 `window_key_required`.
  - `foreign_client`: the loopback client with a foreign `Origin`, as a page from another site would call. The local guard refuses it with 403 `forbidden_origin` on every route.
- The session also sets `FORMCRAFT_DIST` to a missing folder (no built window is mounted), `FORMCRAFT_FFMPEG_AUTO=0` (nothing is downloaded), `XDG_DATA_HOME` to a temporary folder (no shared ffmpeg is found) and `PYTHON_KEYRING_BACKEND=keyring.backends.null.Keyring` (keys go to the data folder's `settings/keys.json`, never to the system keychain), and clears `FORMCRAFT_DEV`, `FORMCRAFT_PORT` and the other engine switches. The real home folder is never written.
- The clients do not start the engine's lifespan. A test that needs the database, the job manager or the agent token enters `with client:` to run the full start and stop.

## What a test must do

- Assert behaviour a person or a caller can observe: results for inputs, refusals, edge cases, round trips, limits.
- Be able to fail. A test that cannot go red when the behaviour breaks is removed.
- Be hermetic: no network, no real provider call, no real sleeping, no real child programs, no dependence on order or on today's date, nothing written outside a temporary folder.
- Never hardcode the app version. `frontend/tests/unit/version.test.ts` is the one test that reads every version site and holds them equal; engine tests compare with `config.VERSION`.
- Follow the house rules: no emoji, no em dash, near-zero comments, test names as plain sentences.
- When a test finds a real fault, the fault is reported and fixed in the source; a test never blesses wrong behaviour.

## Not covered

- The desktop shell under `src-tauri` has no tests yet.
- Code that needs a real GPU, WebGL, real codecs or a real browser: happy-dom has no canvas context, WebGL, WebGPU, AudioContext or codecs.
- Generation against the live fal and World Labs services.
- `tsc` checks `frontend/src` only; the test files are run, not type checked.
