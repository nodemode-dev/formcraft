---
name: engine-builder
description: "Changes the formcraft Python engine: a FastAPI route, a service, a job runner, a provider client, a setting, a database migration, project import or export, ffmpeg handling. Load when a task touches backend/app, backend/formcraft_engine.py, services/jobs.py, services/projects.py or services/settings.py."
---

# Engine builder

## Purpose

Own the engine. Keep routers thin, put logic in services, keep secrets inside the engine, and hand back a route or runner that the window and the MCP tools can both call.

## Preconditions

Read `references/engine-routes.md` and the matching sections of `backend/HASHOUT_LOG.md` (jobs, generation, media, projects, runtime).

## Procedure

1. Write the logic in `backend/app/services/`. No FastAPI import in a service.
2. Add a router function in `backend/app/routers/` with a validated pydantic body and `ApiError(status, code, message)` for refusals; register the router in `app/main.py` (one region).
3. Jobs: a runner registers in the lifespan (`builtin_runners.py`, `generation.py`); respect `LANE_LIMITS`, the six statuses and the rule that a cancelled run is never stored.
4. Money: generation goes through `planner.plan()` and `costs.estimate()`; a paid call must be reproducible from a `clientRequestId`.
5. Providers: official APIs and the user's own keys only (fal, World Labs). Keys are read from `services/secrets.py` inside the engine and never returned or logged.
6. Settings: a new key joins `services/settings.py` `KEYS` with validation. Anything the engine must enforce cannot live in window localStorage.
7. Database: add a numbered migration in `core/db.py`; never edit an old one.
8. Files the engine writes are atomic (`core/durable.py`, or a `.part` then `os.replace`).
9. Log in `backend/HASHOUT_LOG.md`.

## Gate

- `python3 -m py_compile` on each changed file and `python backend/formcraft_engine.py --selfcheck` pass.
- A scratch engine on a free port with its own data folder answers the new route and returns the documented error codes.
- No secret appears in any response, log line or error.

## Hands back

Routes and services added, migration number if any, files edited with regions, command output.

## Owned resources

- `references/engine-routes.md`, `references/architecture.md`, `references/verification.md`.
