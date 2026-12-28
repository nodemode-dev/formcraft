# Engine routes

## Contents

- Conventions
- Routes by router
- Agent routes
- Jobs, events and errors
- Settings and keys
- Adding a route

## Conventions

All routes sit under `/api` (router files in `backend/app/routers/`, mounted in `app/main.py`). Errors are `ApiError(status, code, message)` answered as `{"error": {"code", "message"}}` by `app/core/errors.py`. Request bodies are pydantic models or `Body(...)`. Routers stay thin and call a service. The guard in `app/core/local_guard.py` admits only a loopback client with a loopback Host and an allowed Origin (or none). A route that starts a paid run or changes a key or a setting also depends on `window_key.require` (`app/core/window_key.py`). Secrets never appear in a response, a log or an error.

## Routes by router

| Router file | Routes |
| --- | --- |
| `system.py` | `GET /health`, `GET /capabilities`, `GET /notices` (THIRD-PARTY-NOTICES.txt as text; 404 `no_notices` when a build lacks it) |
| `models.py` | `GET /models` (paged by `page`) |
| `plan.py` | `POST /plan` |
| `costs.py` | `POST /costs/estimate` (provider, model, kind, options, media counts, promptChars) |
| `generate.py` | `POST /generate` (model, page, prompt, options, media, strategy, subscriberId, clientRequestId) |
| `jobs.py` | `GET /jobs`, `POST /jobs`, `POST /jobs/dismiss-finished`, `GET /jobs/{id}`, `POST /jobs/{id}/cancel`, `POST /jobs/{id}/resume`, `POST /jobs/{id}/dismiss` |
| `events.py` | `GET /events` (SSE, a `ping` event each 15 s; `stream` names it), `POST /events/ping` (`stream`, `n`: the answer comes over that stream as `pong`) |
| `android.py` | Android only, window key: `POST /android/outbox?name=` (raw body), `/android/outbox/media`, `/android/outbox/project`, `/android/outbox/drop` |
| `window_store.py` | Android only, window key: `PUT /window/store` (the kept copy of the window's settings) |
| `media.py` | `GET /media`, `POST /media/import` (`created` lists the ids that were not in the library before), `POST /media/download-batch`, `GET`, `PATCH`, `DELETE /media/{id}`, `PUT /media/{id}/tags`, `PUT`, `DELETE /media/{id}/cover`, `GET /media/{id}/file`, `GET /media/{id}/frame`, `GET /media/{id}/thumb`, `POST /media/{id}/world/complete`, `POST /media/mask-video`, `POST /media/used`, `POST /media/name-preview`, `POST /media/{id}/download` |
| `edit.py` | `GET /edit/capability`, encode sessions `POST /edit/encode`, `PUT .../frames`, `PUT .../audio`, `POST .../finish`, `POST .../cancel`, `DELETE`; `GET /media/{id}/probe`; `GET /sounds`, `GET /sounds/{id}/file`, `POST /sounds/{id}/import` |
| `scene.py` | scene recording encode sessions: `POST /scene/encode`, `PUT .../frames`, `POST .../finish`, `DELETE` |
| `folders.py` | `GET`, `POST /folders`, `GET`, `PATCH`, `DELETE /folders/{id}`, `POST /folders/{id}/items` |
| `tags.py` | `GET /tags`, `POST /tags/apply`, `PATCH`, `DELETE /tags/{name}` |
| `characters.py` | `GET`, `POST /characters`, `GET`, `PATCH`, `DELETE /characters/{id}`, `GET .../image`, `GET .../avatar` |
| `prompts.py` | `GET /prompts` |
| `projects.py` | `GET`, `POST /projects`, `POST /projects/import`, `GET`, `PUT`, `PATCH`, `DELETE /projects/{id}`, `PUT /projects/{id}/cover`, `POST /projects/{id}/export`; recovery copies `GET /autosave`, `POST /autosave/hold` (sets the copies of the last run aside and lists them), `PUT /autosave/{kind}`, `DELETE /autosave/{name}` |
| `pack.py` | `GET`, `DELETE /pack`, `POST /pack/install`, `GET /pack/file/{key}` |
| `render.py` | `GET /render/binaries`, `POST /render/binaries/check`, `GET /render/presets`, `POST /render`, `POST /render/{job_id}/cancel`, `GET /render/formencoder`, `POST /render/formencoder/send` |
| `starter.py` | `GET /starter`, `GET /starter/credits`, `GET /starter/packs/{pack_id}/licence`, `GET /starter/items/{pack_id}/{item_id}`, `GET .../file`, `GET`, `PUT .../thumb`, `POST .../add` |
| `demos.py` | `GET /demos`, `GET /demos/{demo_id}/cover`, `POST /demos/{demo_id}/open` |
| `settings.py` | `GET`, `PUT /settings` |
| `keys.py` | `GET /keys`, `PUT`, `DELETE /keys/{provider}`, `POST /keys/{provider}/check` |

## Agent routes

Added in v0.8.0 in `routers/agents.py` and `routers/mcp.py`, logic in `services/agents.py` and `services/mcp_protocol.py`. The tool-map reference has the bridge table. `/mcp` and agent reads require the bearer token from the token file beside `engine.lock`; the window's own agent routes are same-origin and pass `LocalGuard` without a bearer.

## Jobs, events and errors

Job statuses: `queued`, `running`, `succeeded`, `failed`, `cancelled`, `timed_out` (`services/jobs.py`). The event stream is fed by `services/events.py`; the window's `engine/jobs.ts` resyncs on every reconnect. A cancelled run is never stored. Provider errors are categorised in `providers/http.py`. Common codes: `plan_invalid` (400), `provider_not_configured` (409), `invalid_kind`, `not_a_project_file`, `unsupported_project_kind`, `unknown_setting`, `invalid_setting`.

## Settings and keys

`services/settings.py` `KEYS` holds `downloadDir`, `namingScheme`, `autoDownload`, `askLocation`, `strategy` (`upgrade`, `downgrade`, `strict`), and in v0.8.0 `agentsAllowed`. Window preferences are localStorage and cannot gate the engine, so anything the engine must enforce is an engine setting. Keys live in the OS keyring through `services/secrets.py` (service `formcraft`); the window never stores one.

## Adding a route

1. Service first: logic in `app/services/`, no FastAPI imports there.
2. A thin router function with a validated body and `ApiError` for refusals.
3. One line in the router list of `app/main.py`.
4. A client function in `frontend/src/io/api-*.ts` if the window uses it.
5. A section in `backend/HASHOUT_LOG.md` (map, route, reason).
6. `python3 -m py_compile` on the files and `python backend/formcraft_engine.py --selfcheck`.
