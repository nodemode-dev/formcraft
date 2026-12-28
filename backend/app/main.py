import asyncio
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core import config, db, errors, runtime
from app.core.local_guard import LocalGuard
from app.core.window import WindowFiles
from app import catalogue, providers
from app.routers import agents as agents_router, mcp as mcp_router, characters as characters_router, costs, edit as edit_router, events as events_router, folders, generate, jobs as jobs_router, keys, media as media_router, models as models_router, pack as pack_router, plan, projects, prompts, scene, settings as settings_router, system, tags
from app.services import agents, bodies, builtin_runners, characters, edit_encode, encode_sessions, encoders, events, ffmpeg_fetch, generation, jobs, media, secrets
from app.routers import terminal as terminal_router
from app.services import claude_code, outbox, terminal as terminals

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/svg+xml", ".svg")


@asynccontextmanager
async def lifespan(_: FastAPI):
    data = config.ensure_layout()
    runtime.claim(data)
    runtime.start_logging(data)
    agents.ensure_token()
    db.open_db()
    loop = asyncio.get_running_loop()
    events.bus.bind(loop)
    terminals.bind(loop)
    claude_code.sweep()
    if config.is_android():
        await loop.run_in_executor(None, outbox.sweep)
    events.close_on_signals()
    builtin_runners.register_all()
    generation.register_all()
    characters.register_all()
    await loop.run_in_executor(None, catalogue.load)
    await jobs.manager.start()
    loop.run_in_executor(None, secrets.warm)
    loop.run_in_executor(None, media.sweep_partials)
    loop.run_in_executor(None, media.purge_trash)
    loop.run_in_executor(None, bodies.sweep)
    loop.run_in_executor(None, media.reclassify_models)
    loop.run_in_executor(None, ffmpeg_fetch.start, media.backfill_probe)
    loop.run_in_executor(None, encoders.warm)
    try:
        yield
    finally:
        terminals.close_all()
        claude_code.revoke_all()
        events.bus.close()
        encode_sessions.shutdown()
        edit_encode.shutdown()
        await jobs.manager.stop()
        await providers.close()
        db.close()
        runtime.stop_logging()
        runtime.release(data)


app = FastAPI(
    title=config.APP_NAME,
    version=config.VERSION,
    lifespan=lifespan,
    docs_url="/api/docs" if config.is_dev() else None,
    openapi_url="/api/openapi.json" if config.is_dev() else None,
    redoc_url=None,
)
errors.install(app)
if config.is_dev():
    app.add_middleware(CORSMiddleware, allow_origins=config.cors_origins(), allow_methods=["*"], allow_headers=["*"])
app.add_middleware(LocalGuard, origins=config.window_origins)

for _router in (system.router, settings_router.router, keys.router, jobs_router.router, events_router.router, media_router.router, costs.router, models_router.router, plan.router, generate.router, folders.router, tags.router, characters_router.router, prompts.router, projects.router, scene.router, pack_router.router, edit_router.router):
    app.include_router(_router, prefix="/api")
app.include_router(agents_router.router, prefix="/api")
app.include_router(mcp_router.router)
app.include_router(terminal_router.router, prefix="/api")
from app.routers import render as render_router  # noqa: E402
app.include_router(render_router.router, prefix="/api")
from app.routers import starter as starter_router  # noqa: E402
app.include_router(starter_router.router, prefix="/api")
from app.routers import demos as demos_router  # noqa: E402
app.include_router(demos_router.router, prefix="/api")
from app.routers import bodies as bodies_router  # noqa: E402
app.include_router(bodies_router.router, prefix="/api")
from app.routers import patina as patina_router  # noqa: E402
app.include_router(patina_router.router)
from app.routers import providers as providers_router  # noqa: E402
app.include_router(providers_router.router, prefix="/api")
if config.is_android():
    from app.routers import window_store as window_store_router
    app.include_router(window_store_router.router, prefix="/api")
from app.routers import android as android_router  # noqa: E402
app.include_router(android_router.router, prefix="/api")
app.add_middleware(claude_code.TabBearer)

_dist = config.dist_dir()
if _dist is not None:
    app.mount("/", WindowFiles(directory=str(_dist), html=True), name="frontend")
