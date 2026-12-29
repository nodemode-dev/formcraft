from __future__ import annotations

import asyncio
import base64
import importlib
import io
import json
import os
import time
from pathlib import Path

from app.services.mcp_protocol import ToolError

DEFAULT_WAIT = 120
MAX_WAIT = 600
FRAME_EDGE = 1024
FRAME_BYTES = 700_000
NEVER_EXPOSED = ("keys", "settings", "encode", "cover", "agents")


class _Lazy:
    def __init__(self, base: str) -> None:
        self._base = base

    def __getattr__(self, name: str):
        module = importlib.import_module(f"{self._base}.{name}")
        setattr(self, name, module)
        return module


svc = _Lazy("app.services")
rts = _Lazy("app.routers")


def _pkg(name: str):
    return importlib.import_module(name)


async def _t(fn, *args, **kwargs):
    from starlette.concurrency import run_in_threadpool

    return await run_in_threadpool(fn, *args, **kwargs)


def _p(kind, desc, **extra) -> dict:
    return {"type": kind, "description": desc, **extra}


def _s(desc, **x):
    return _p("string", desc, **x)


def _i(desc, **x):
    return _p("integer", desc, **x)


def _n(desc, **x):
    return _p("number", desc, **x)


def _b(desc, **x):
    return _p("boolean", desc, **x)


def _o(desc, **x):
    return _p("object", desc, **x)


def _a(items, desc, **x):
    return _p("array", desc, items=items, **x)


def _null(kind, desc, **x):
    return _p([kind, "null"], desc, **x)


HINTS = {"R": (True, False, True), "A": (False, False, False), "U": (False, False, True), "D": (False, True, True)}
TOOLS: dict[str, dict] = {}


def tool(name, title, desc, props=None, req=(), hint="R", out=None, risky=None):
    flags = HINTS[hint[0]]
    schema = {"type": "object", "properties": props or {}, "additionalProperties": False}
    if req:
        schema["required"] = list(req)
    entry = {
        "name": name,
        "title": title,
        "description": desc,
        "inputSchema": schema,
        "annotations": {"title": title, "readOnlyHint": flags[0], "destructiveHint": flags[1], "idempotentHint": flags[2], "openWorldHint": "N" in hint[1:]},
    }
    if out:
        entry["outputSchema"] = {"type": "object", "properties": out}

    def deco(fn):
        TOOLS[name] = {"def": entry, "fn": fn, "risky": risky}
        return fn

    return deco


def definitions() -> list[dict]:
    return [t["def"] for t in TOOLS.values()]


def get(name: str) -> dict | None:
    found = TOOLS.get(name)
    return found["def"] if found else None


def names() -> set[str]:
    return set(TOOLS)


def is_risky(name: str, args: dict) -> bool:
    rule = TOOLS.get(name, {}).get("risky")
    if rule is None:
        return False
    return bool(rule(args)) if callable(rule) else bool(rule)


def approval_cost(name: str, args: dict):
    if name != "generate":
        return None
    try:
        request = _gen_request(args)
        cost = _pkg("app.planner").plan(request, args.get("strategy") or svc.settings.strategy()).public.get("cost") or {}
        return None if cost.get("openEnded") else cost.get("usd")
    except Exception:
        return None


def validate(schema: dict, value, path: str = "arguments") -> str | None:
    kind = schema.get("type")
    if kind is not None:
        kinds = kind if isinstance(kind, list) else [kind]
        if not any(_is(k, value) for k in kinds):
            return f"{path} must be {' or '.join(kinds)}."
    if "enum" in schema and value not in schema["enum"]:
        return f"{path} must be one of {', '.join(map(str, schema['enum']))}."
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0):
            return f"{path} is too short."
        if len(value) > schema.get("maxLength", 1 << 30):
            return f"{path} is too long."
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if value < schema.get("minimum", float("-inf")):
            return f"{path} must be at least {schema['minimum']}."
        if value > schema.get("maximum", float("inf")):
            return f"{path} must be at most {schema['maximum']}."
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0):
            return f"{path} needs at least {schema['minItems']} items."
        if len(value) > schema.get("maxItems", 1 << 30):
            return f"{path} takes at most {schema['maxItems']} items."
        if isinstance(schema.get("items"), dict):
            for index, item in enumerate(value):
                problem = validate(schema["items"], item, f"{path}[{index}]")
                if problem:
                    return problem
    if isinstance(value, dict) and ("properties" in schema or schema.get("required")):
        props = schema.get("properties") or {}
        for key in schema.get("required") or []:
            if key not in value:
                return f"{path}.{key} is required."
        for key, item in value.items():
            if key in props:
                problem = validate(props[key], item, f"{path}.{key}")
                if problem:
                    return problem
            elif schema.get("additionalProperties") is False:
                return f"{path}.{key} is not a known argument. The arguments are: {', '.join(props) or 'none'}."
    return None


def _is(kind: str, value) -> bool:
    if kind == "string":
        return isinstance(value, str)
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool) or (isinstance(value, float) and value.is_integer())
    if kind == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "object":
        return isinstance(value, dict)
    if kind == "array":
        return isinstance(value, list)
    if kind == "null":
        return value is None
    return True


def out(text: str, structured=None, images=None) -> dict:
    return {"__out": True, "text": text, "structured": structured, "images": images}


def _plain(value):
    return json.loads(json.dumps(value, default=str))


async def run(name: str, args: dict, ctx) -> dict:
    result = await TOOLS[name]["fn"](args, ctx)
    if isinstance(result, dict) and result.get("__out"):
        return {"text": result["text"], "structured": _plain(result["structured"]) if result["structured"] is not None else None, "images": result["images"]}
    return {"text": None, "structured": _plain(result), "images": None}


async def precheck(name: str, args: dict, ctx=None) -> None:
    if name == "generate":
        await _t(_pre_generate, args)
    elif name == "library_import":
        _check_read(args["paths"], ctx)
    elif name == "library_save_copy":
        _check_write(args.get("dir"), ctx)
        _check_write(args.get("path"), ctx)
        if not args.get("dir") and not args.get("path"):
            _check_write(str(svc.settings.download_dir()), ctx)
    elif name == "projects_export":
        _check_write(args.get("path"), ctx)
    elif name == "projects_import":
        _check_read([args["path"]], ctx)
    elif name in ("scene_save", "scene_export"):
        _check_write(args.get("path"), ctx)
    elif name == "scene_open" and isinstance(args.get("path"), str):
        _check_read([args["path"]], ctx)


def _model(cls, **kw):
    try:
        return cls(**kw)
    except Exception as err:
        if err.__class__.__name__ == "ValidationError":
            first = (err.errors() or [{}])[0]
            where = ".".join(str(p) for p in first.get("loc", ()))
            raise ToolError("invalid_arguments", f"{where}: {first.get('msg', 'invalid value')}.") from None
        raise


def _roots(ctx) -> tuple[list[str], list[str]]:
    roots = ctx.roots if isinstance(getattr(ctx, "roots", None), dict) else {}
    return [r for r in roots.get("root", []) if isinstance(r, str)], [r for r in roots.get("read", []) if isinstance(r, str)]


def _inside(path: str, bases: list[str]) -> bool:
    target = Path(os.path.realpath(os.path.expanduser(path)))
    for base in bases:
        root = Path(os.path.realpath(os.path.expanduser(base)))
        if target == root or root in target.parents:
            return True
    return False


def _check_read(paths: list[str], ctx) -> None:
    write, read = _roots(ctx)
    if not (write or read):
        return
    for path in paths:
        if not _inside(path, [*write, *read]):
            raise ToolError("path_outside_root", f"{path[:200]} is outside the folders this MCP server was started with (--root, --read-root).")


def _check_write(path: str | None, ctx) -> None:
    if not path:
        return
    write, _ = _roots(ctx)
    bases = write or [str(svc.settings.download_dir())]
    if not _inside(path, bases):
        raise ToolError("path_outside_root", f"{path[:200]} is outside the folders agents may write to ({'--root' if write else 'the download folder'}).")


def _job(job: dict) -> dict:
    payload = job.get("payload") or {}
    return {
        "id": job["id"], "kind": job["kind"], "title": job["title"], "status": job["status"], "progress": job["progress"],
        "provider": job["provider"], "model": job["model"], "page": payload.get("page"), "createdAt": job["createdAt"],
        "startedAt": job["startedAt"], "finishedAt": job["finishedAt"], "error": job["error"], "results": job["results"],
    }


def _need(row, what: str = "library item"):
    if row is None:
        raise ToolError(f"{what.split()[0]}_not_found", f"No {what} with that id.")
    return row


@tool("app_status", "App status", "Engine version, platform, which providers have a key (never the key), ffmpeg, running jobs, whether agents are allowed and whether the FormCraft window is connected.", out={"version": _s("v"), "agentsAllowed": _b("a")})
async def app_status(a, ctx):
    secrets = svc.secrets
    keys = await _t(secrets.status)
    caps = await _t(rts.system.capabilities)
    jobs = await _t(svc.jobs.list_jobs)
    running = [j for j in jobs if j["status"] in ("queued", "running")]
    return {
        "version": caps["version"], "platform": caps["platform"], "dataDir": caps["dataDir"], "keyStore": caps["keyStore"],
        "providers": {n: {"configured": keys[n]["set"]} for n in secrets.PROVIDERS},
        "ffmpeg": caps["ffmpeg"], "videoEncode": caps["videoEncode"],
        "jobs": {"active": len(running), "queued": sum(1 for j in running if j["status"] == "queued"), "running": sum(1 for j in running if j["status"] == "running")},
        "agentsAllowed": svc.settings.agents_allowed(), "windowConnected": svc.agents.bridge.connected(),
    }


@tool("models_list", "List models", "Catalogue models with provider, pages, whether a key is set and the option keys. Pass id for one model in full (options, inputs, price).", {
    "id": _s("A model id for the full entry."), "page": _s("Filter by page, for example image, video, audio, object, world."), "provider": _s("fal or worldlabs."),
    "kind": _s("Filter by output kind."), "q": _s("Text to find in the label, family or maker."), "limit": _i("At most this many (default 40).", minimum=1, maximum=200), "offset": _i("Skip this many.", minimum=0),
})
async def models_list(a, ctx):
    catalogue = _pkg("app.catalogue")
    page = a.get("page")
    if page is not None and page not in catalogue.pages():
        raise ToolError("unknown_page", f"formcraft has no page called {page[:40]}.")
    data = await _t(catalogue.window_models, page)
    models = data["models"]
    if a.get("id"):
        found = [m for m in models if m["id"] == a["id"]]
        if not found:
            raise ToolError("unknown_model", "That model is not in the catalogue.")
        return {"model": found[0]}
    q = (a.get("q") or "").lower()
    rows = [m for m in models if (not a.get("provider") or m["provider"] == a["provider"]) and (not a.get("kind") or m["kind"] == a["kind"]) and (not q or q in f"{m['label']} {m['family']} {m['maker']} {m['id']}".lower())]
    offset, limit = a.get("offset", 0), a.get("limit", 40)
    items = [{k: m.get(k) for k in ("id", "label", "family", "maker", "kind", "pages", "provider", "tier", "available", "blurb")} | {"options": [o["key"] for o in m.get("options", [])], "priceNote": (m.get("price") or {}).get("note")} for m in rows[offset:offset + limit]]
    return {"total": len(rows), "items": items, "defaults": data["defaults"], "providers": data["providers"]}


_GEN_PROPS = {
    "model": _s("Model id from models_list."), "page": _s("The page the model runs on, for example image."), "prompt": _s("The prompt text."),
    "options": _o("Option values by key, see models_list with id."), "media": _o("Input name to library id or list of ids, from library_search."),
    "strategy": _s("How a mismatch between inputs and the model is handled.", enum=["upgrade", "downgrade", "strict"]),
}


def _gen_request(a: dict) -> dict:
    request = {k: a[k] for k in ("model", "page", "options", "strategy") if a.get(k) is not None}
    request["prompt"] = a.get("prompt") or ""
    request["media"] = {k: v for k, v in (a.get("media") or {}).items() if v}
    request.setdefault("options", {})
    return request


@tool("plan_generation", "Plan a generation", "Check a generation request without spending anything: the resolved route, options, number of jobs, warnings, errors and the price estimate.", _GEN_PROPS, ("model", "page"))
async def plan_generation(a, ctx):
    return await _t(lambda: _pkg("app.planner").plan(_gen_request(a), a.get("strategy") or svc.settings.strategy()).public)


@tool("estimate_cost", "Estimate cost", "The price estimate for a generation request, in US dollars, with its basis. Same arguments as plan_generation.", _GEN_PROPS, ("model", "page"), out={"cost": _o("usd, perJob, basis")})
async def estimate_cost(a, ctx):
    public = await _t(lambda: _pkg("app.planner").plan(_gen_request(a), a.get("strategy") or svc.settings.strategy()).public)
    return {"ok": public.get("ok"), "model": public.get("model"), "provider": public.get("provider"), "jobs": public.get("jobs"), "cost": public.get("cost"), "warnings": public.get("warnings"), "errors": public.get("errors")}


def _pre_generate(a: dict) -> None:
    cid = a.get("clientRequestId")
    if cid and svc.generation.replay(cid) is not None:
        return
    public = _pkg("app.planner").plan(_gen_request(a), a.get("strategy") or svc.settings.strategy()).public
    errors = public.get("errors") or []
    if not public.get("ok") or errors:
        raise ToolError("plan_invalid", (errors[0].get("message") if errors else None) or "That request cannot be run. Check the model, prompt and options.")
    usd = (public.get("cost") or {}).get("usd")
    accept = a.get("acceptCostUsd")
    shown = "not known" if usd is None else f"${usd:.2f}"
    if isinstance(accept, bool) or not isinstance(accept, (int, float)):
        raise ToolError("cost_not_accepted", f"generate spends money. The estimate is {shown}. Pass acceptCostUsd at or above it to confirm.")
    if usd is not None and float(accept) + 1e-9 < usd:
        raise ToolError("cost_not_accepted", f"acceptCostUsd {accept} is below the estimate {shown}. Pass at least the estimate to confirm.")
    provider = public.get("provider") or ""
    if not _pkg("app.providers").configured(provider):
        raise ToolError("provider_not_configured", f"Add your {svc.generation.provider_name(provider)} key in Preferences, Connections to use this model.")


@tool("generate", "Generate", "Start generation jobs with a cloud provider. This spends the owner's money: acceptCostUsd must be at or above the plan estimate (see plan_generation) and the owner is asked to approve in the window. Returns job ids; follow them with job_wait.",
      {**_GEN_PROPS, "acceptCostUsd": _n("Maximum cost in US dollars you accept; at or above the estimate.", minimum=0), "clientRequestId": _s("Your own id; repeating it within ten minutes returns the same jobs.", minLength=1, maxLength=100)},
      ("model", "page"), hint="AN", risky=True)
async def generate(a, ctx):
    body = _model(rts.generate.GenerateBody, model=a["model"], page=a["page"], prompt=a.get("prompt") or "", options=a.get("options") or {}, media=a.get("media") or {}, strategy=a.get("strategy"), clientRequestId=a.get("clientRequestId"))
    result = await rts.generate.generate(body)
    return {"jobs": [_job(j) for j in result["jobs"]], "cost": result.get("cost"), "warnings": result.get("warnings") or [], "next": "Call job_wait with a job id."}


@tool("jobs_list", "List jobs", "Recent jobs, newest first, with status, progress and result library ids.", {"status": _s("Only this status.", enum=["queued", "running", "succeeded", "failed", "cancelled", "timed_out"]), "includeDismissed": _b("Include dismissed jobs."), "limit": _i("At most this many (default 30).", minimum=1, maximum=200)})
async def jobs_list(a, ctx):
    rows = await _t(svc.jobs.list_jobs, bool(a.get("includeDismissed")))
    if a.get("status"):
        rows = [j for j in rows if j["status"] == a["status"]]
    return {"jobs": [_job(j) for j in rows[: a.get("limit", 30)]]}


@tool("job_get", "Get a job", "One job in full: status, progress, error, results and its request.", {"id": _s("Job id.")}, ("id",))
async def job_get(a, ctx):
    job = _need(await _t(svc.jobs.get, a["id"]), "job")
    return {**_job(job), "request": (job.get("payload") or {}).get("request")}


@tool("job_wait", "Wait for a job", "Wait until a job reaches a terminal status (succeeded, failed, cancelled, timed_out) or the timeout passes. A timeout is not an error: done is false and the job is returned.",
      {"id": _s("Job id."), "timeoutSec": _n(f"Seconds to wait, default {DEFAULT_WAIT}, at most {MAX_WAIT}.", minimum=1, maximum=MAX_WAIT)}, ("id",), out={"done": _b("terminal"), "timedOut": _b("timeout")})
async def job_wait(a, ctx):
    limit = min(max(float(a.get("timeoutSec", DEFAULT_WAIT)), 1.0), float(MAX_WAIT))
    end = time.monotonic() + limit
    epoch = svc.agents.bridge.epoch
    last = None
    while True:
        job = _need(await _t(svc.jobs.get, a["id"]), "job")
        if job["status"] in svc.jobs.TERMINAL:
            return {"done": True, "timedOut": False, "job": _job(job)}
        if ctx.cancelled:
            raise ToolError("cancelled", "The wait was cancelled.")
        if svc.agents.bridge.epoch != epoch:
            raise ToolError("stopped", "The owner stopped agent work.")
        mark = (job["status"], job["progress"])
        if mark != last:
            last = mark
            await ctx.progress(float(job["progress"] or 0), 1.0, job["status"])
        if time.monotonic() >= end:
            return {"done": False, "timedOut": True, "job": _job(job)}
        await asyncio.sleep(min(0.5, max(0.05, end - time.monotonic())))


@tool("job_cancel", "Cancel a job", "Cancel a queued or running job. A world job may still be charged by the provider.", {"id": _s("Job id.")}, ("id",), hint="U")
async def job_cancel(a, ctx):
    job = _need(await svc.jobs.manager.cancel(a["id"]), "job")
    return _job(job)


_SEARCH = {
    "kind": _s("image, video, audio, mesh, world and so on."), "q": _s("Text to find in names."), "offset": _i("Skip this many.", minimum=0), "limit": _i("At most this many (default 50).", minimum=1, maximum=200),
    "source": _s("import or generated.", enum=["import", "generated"]), "jobId": _s("Only results of this job."), "folder": _s("A folder id, or none for unfiled."), "tag": _s("A tag name."), "tagged": _b("Only tagged or only untagged."),
    "favorite": _b("Only favourites."), "hidden": _b("Show hidden items."), "sort": _s("Sort order, default new."), "role": _s("Item role."),
}


@tool("library_search", "Search the library", "List library items (images, video, audio, 3D, worlds), newest first, with filters.", _SEARCH, out={"items": _a(_o("item"), "items"), "total": _i("total")})
async def library_search(a, ctx):
    return await _t(
        rts.media.list_media, kind=a.get("kind"), q=a.get("q"), offset=a.get("offset", 0), limit=min(a.get("limit", 50), svc.media.MAX_LIST), source=a.get("source"), jobId=a.get("jobId"), folder=a.get("folder"),
        tag=a.get("tag"), tagged=a.get("tagged"), favorite=bool(a.get("favorite")), hidden=bool(a.get("hidden")), sort=a.get("sort", "new"), role=a.get("role"),
    )


@tool("library_item", "Get a library item", "One library item with its metadata and, for video, audio and image, the probe (size, duration, fps, streams).", {"id": _s("Library item id.")}, ("id",))
async def library_item(a, ctx):
    row = _need(await _t(svc.media.live_row, a["id"]))
    item = await _t(svc.media.item, row)
    probe = None
    if row["kind"] in rts.edit.PROBED:
        try:
            probe = await _t(rts.edit.probe_media, a["id"])
        except Exception as err:
            probe = {"unavailable": getattr(err, "message", "probe failed")}
    return {"item": item, "probe": probe}


def _png_capped(data: bytes) -> tuple[bytes, int, int]:
    from PIL import Image

    image = Image.open(io.BytesIO(data))
    image.load()
    if image.mode not in ("RGB", "RGBA"):
        image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
    edge = FRAME_EDGE
    while True:
        copy = image.copy()
        copy.thumbnail((edge, edge))
        buffer = io.BytesIO()
        copy.save(buffer, "PNG", optimize=True)
        if buffer.tell() <= FRAME_BYTES or edge <= 128:
            return buffer.getvalue(), copy.width, copy.height
        edge = int(edge * 0.75)


def _frame(media_id: str, at: float):
    row = svc.media.live_row(media_id)
    if row is None:
        raise ToolError("media_not_found", "No library item with that id.")
    if row["kind"] == "video":
        raw = svc.maskvideo.frame(media_id, at)
    elif row["kind"] == "image":
        path = svc.media.file_path(row)
        if not path.is_file():
            raise ToolError("file_missing", "The file for this item is missing from the library.")
        raw = path.read_bytes()
    else:
        raise ToolError("not_a_frame_source", "Only a video or an image has a frame to look at.")
    return _png_capped(raw)


@tool("library_frame", "Look at a frame", "A PNG of a video frame at t seconds, or of an image, as an image block (long edge at most 1024 px, under 700 KB).", {"id": _s("Library item id."), "t": _n("Seconds into the video, default 0.", minimum=0)}, ("id",))
async def library_frame(a, ctx):
    png, width, height = await _t(_frame, a["id"], float(a.get("t", 0)))
    info = {"id": a["id"], "t": a.get("t", 0), "width": width, "height": height, "bytes": len(png)}
    return out(f"Frame of {a['id']} at {a.get('t', 0)} s, {width}x{height}.", info, [{"mime": "image/png", "base64": base64.b64encode(png).decode()}])


@tool("library_update", "Update a library item", "Rename an item, set favourite or hidden, set its role or meta, or replace its tags.", {
    "id": _s("Library item id."), "name": _s("New name.", maxLength=1000), "favorite": _b("Favourite flag."), "hidden": _b("Hidden flag."), "role": _null("string", "Role, or null to clear."), "meta": _o("Metadata object."),
    "tags": _a(_s("tag"), "The full tag list for the item.", maxItems=200),
}, ("id",), hint="U")
async def library_update(a, ctx):
    changes = {}
    if "role" in a:
        changes["role"] = a["role"]
    if "meta" in a:
        changes["meta"] = a["meta"]
    plain = any(k in a for k in ("name", "favorite", "hidden")) or changes
    if not plain and "tags" not in a:
        raise ToolError("invalid_arguments", "Send at least one of name, favorite, hidden, role, meta and tags.")
    if plain:
        await _t(lambda: svc.media.update(a["id"], name=a.get("name"), favorite=a.get("favorite"), hidden=a.get("hidden"), **changes))
    if "tags" in a:
        await _t(svc.library.set_tags, a["id"], a["tags"])
    return {"item": await _t(svc.media.get, a["id"])}


@tool("library_import", "Import files", "Import files from absolute paths on this computer into the library. The owner is asked to approve.", {"paths": _a(_s("Absolute path."), "Files to import.", minItems=1, maxItems=200), "hidden": _b("Import as hidden items.")}, ("paths",), hint="A", risky=True)
async def library_import(a, ctx):
    _check_read(a["paths"], ctx)
    items = await _t(rts.media._import_paths, a["paths"], bool(a.get("hidden")))
    return {"items": items}


@tool("library_save_copy", "Save a copy", "Copy library items out to a folder on disk, or one item to an exact path. Folders are limited to the download folder unless the server was started with --root.", {
    "ids": _a(_s("id"), "Library item ids.", minItems=1, maxItems=100), "dir": _s("Target folder; default the download folder."), "path": _s("Exact file path, for a single id."), "overwrite": _b("Replace a file that exists."),
}, ("ids",), hint="AN", risky=lambda a: bool(a.get("overwrite")))
async def library_save_copy(a, ctx):
    ids = list(dict.fromkeys(a["ids"]))
    _check_write(a.get("dir"), ctx)
    _check_write(a.get("path"), ctx)
    if not a.get("dir") and not a.get("path"):
        _check_write(str(svc.settings.download_dir()), ctx)
    if a.get("path"):
        if len(ids) != 1:
            raise ToolError("invalid_arguments", "path takes exactly one id.")
        saved = [{"id": ids[0], "path": str(await _t(lambda: svc.media.download(ids[0], None, path=a["path"], overwrite=bool(a.get("overwrite")))))}]
        return {"saved": saved, "failed": []}
    folder = await _t(svc.media.resolve_dir, a.get("dir"))
    return await _t(rts.media._download_inline, ids, folder)


@tool("library_delete", "Delete library items", "Move library items to the trash. The owner is asked to approve.", {"ids": _a(_s("id"), "Library item ids.", minItems=1, maxItems=50)}, ("ids",), hint="D", risky=True)
async def library_delete(a, ctx):
    done = []
    for media_id in dict.fromkeys(a["ids"]):
        done.append({"id": media_id, "deleted": bool(await _t(svc.media.delete, media_id))})
    return {"results": done}


@tool("folders_list", "List folders", "All library folders with counts.")
async def folders_list(a, ctx):
    return {"folders": await _t(svc.library.list_folders)}


@tool("folders_create", "Create a folder", "Create a library folder.", {"name": _s("Folder name.", maxLength=1000), "parentId": _null("string", "Parent folder id."), "color": _null("string", "Colour name.", maxLength=64)}, ("name",), hint="A")
async def folders_create(a, ctx):
    return await _t(svc.library.create_folder, a["name"], a.get("parentId"), a.get("color"))


@tool("folders_update", "Update a folder", "Rename, move, recolour or star a folder, or set its cover.", {
    "id": _s("Folder id."), "name": _s("New name.", maxLength=1000), "parentId": _null("string", "New parent."), "color": _null("string", "Colour.", maxLength=64), "starred": _b("Starred."), "coverId": _null("string", "Cover library id."),
}, ("id",), hint="U")
async def folders_update(a, ctx):
    fields = {k: a[k] for k in ("name", "parentId", "color", "starred", "coverId") if k in a}
    if not fields:
        raise ToolError("invalid_arguments", "Send at least one of name, parentId, color, starred and coverId.")
    if fields.get("name", "") is None or fields.get("starred", False) is None:
        raise ToolError("invalid_arguments", "name and starred need a value.")
    return await _t(svc.library.update_folder, a["id"], fields)


@tool("folders_delete", "Delete a folder", "Delete a folder; its items stay in the library. The owner is asked to approve.", {"id": _s("Folder id.")}, ("id",), hint="D", risky=True)
async def folders_delete(a, ctx):
    await _t(svc.library.delete_folder, a["id"])
    return {"deleted": True}


@tool("folders_add_items", "Add items to a folder", "Add items to, remove items from, or move items into a folder.", {"id": _s("Folder id."), "add": _a(_s("id"), "Library ids to add.", maxItems=500), "remove": _a(_s("id"), "Library ids to take out.", maxItems=500), "moveFrom": _s("A folder to move the added items out of.")}, ("id",), hint="U")
async def folders_add_items(a, ctx):
    return await _t(svc.library.change_folder_items, a["id"], a.get("add", []), a.get("remove", []), a.get("moveFrom") or None)


@tool("tags_list", "List tags", "All tags with counts.")
async def tags_list(a, ctx):
    return {"tags": await _t(svc.library.list_tags)}


@tool("tags_apply", "Apply tags", "Add and remove tags on many items.", {"ids": _a(_s("id"), "Library ids.", minItems=1, maxItems=500), "add": _a(_s("tag"), "Tags to add.", maxItems=200), "remove": _a(_s("tag"), "Tags to remove.", maxItems=200)}, ("ids",), hint="U")
async def tags_apply(a, ctx):
    return await _t(svc.library.apply_tags, a["ids"], a.get("add", []), a.get("remove", []))


@tool("tags_rename", "Rename a tag", "Rename a tag everywhere.", {"name": _s("Current name."), "newName": _s("New name.", maxLength=1000)}, ("name", "newName"), hint="U")
async def tags_rename(a, ctx):
    return await _t(svc.library.rename_tag, a["name"], a["newName"])


@tool("tags_delete", "Delete a tag", "Remove a tag from every item. The owner is asked to approve.", {"name": _s("Tag name.")}, ("name",), hint="D", risky=True)
async def tags_delete(a, ctx):
    await _t(svc.library.delete_tag, a["name"])
    return {"deleted": True}


@tool("characters_list", "List characters", "Saved characters (a name, a description and a reference image).")
async def characters_list(a, ctx):
    return {"characters": await _t(svc.characters.list_characters)}


@tool("characters_get", "Get a character", "One character.", {"id": _s("Character id.")}, ("id",))
async def characters_get(a, ctx):
    return await _t(svc.characters.get, a["id"])


@tool("characters_create", "Create a character", "Create a character from a library image.", {"name": _s("Name.", maxLength=1000), "description": _s("Description.", maxLength=10000), "mediaId": _s("Library id of the image.")}, ("name", "mediaId"), hint="A")
async def characters_create(a, ctx):
    return await _t(svc.characters.create, a["name"], a.get("description"), a["mediaId"])


@tool("characters_update", "Update a character", "Change a character's name or description.", {"id": _s("Character id."), "name": _s("Name.", maxLength=1000), "description": _s("Description.", maxLength=10000)}, ("id",), hint="U")
async def characters_update(a, ctx):
    fields = {k: a[k] for k in ("name", "description") if k in a}
    if not fields:
        raise ToolError("invalid_arguments", "Send at least one of name and description.")
    return await _t(svc.characters.update, a["id"], fields)


@tool("characters_delete", "Delete a character", "Delete a character. The owner is asked to approve.", {"id": _s("Character id.")}, ("id",), hint="D", risky=True)
async def characters_delete(a, ctx):
    await _t(svc.characters.delete, a["id"])
    return {"deleted": True}


@tool("prompt_history", "Prompt history", "Past prompts with the model, options and results, newest first.", {"q": _s("Text to find."), "page": _s("Only this page."), "limit": _i("At most this many (default 30).", minimum=1, maximum=200), "offset": _i("Skip this many.", minimum=0)})
async def prompt_history(a, ctx):
    return await _t(svc.library.prompt_history, a.get("q"), a.get("page") or None, min(a.get("limit", 30), svc.library.HISTORY_MAX), a.get("offset", 0))


@tool("projects_list", "List projects", "Saved projects of every studio (storyboard, scene, canvas, board, edit), without their documents.", {"kind": _s("Only this kind.", enum=["storyboard", "scene", "canvas", "board", "edit"])})
async def projects_list(a, ctx):
    return {"projects": await _t(svc.projects.list_projects, a.get("kind"))}


@tool("projects_get", "Get a project", "One project. The document is left out unless includeDoc is true.", {"id": _s("Project id."), "includeDoc": _b("Include the document.")}, ("id",))
async def projects_get(a, ctx):
    if a.get("includeDoc"):
        return await _t(svc.projects.get, a["id"])
    return await _t(svc.projects.get_summary, a["id"])


@tool("projects_create", "Create a project", "Create a project from a document.", {"kind": _s("Studio kind.", enum=["storyboard", "scene", "canvas", "board", "edit"]), "name": _s("Name."), "doc": _o("The document.")}, ("kind", "name", "doc"), hint="A")
async def projects_create(a, ctx):
    return await _t(svc.projects.create, a["kind"], a["name"], a["doc"])


@tool("projects_update", "Update a project", "Replace a project's document, rename it or set its cover image. A project open in the window reloads. Replacing the document asks the owner to approve.", {"id": _s("Project id."), "name": _s("New name."), "doc": _o("A new document."), "coverId": _null("string", "Cover library id.")}, ("id",), hint="U", risky=lambda a: "doc" in a)
async def projects_update(a, ctx):
    if "doc" in a:
        name = a.get("name") or (await _t(svc.projects.get_summary, a["id"]))["name"]
        result = await _t(svc.projects.replace, a["id"], name, a["doc"])
        if "coverId" in a:
            result = await _t(svc.projects.update, a["id"], {"coverId": a["coverId"]})
        return result
    changes = {k: a[k] for k in ("name", "coverId") if k in a}
    if not changes:
        raise ToolError("invalid_arguments", "Send at least one of name, doc and coverId.")
    if "name" in changes and changes["name"] is None:
        raise ToolError("invalid_name", "Give the project a name.")
    return await _t(svc.projects.update, a["id"], changes)


@tool("projects_export", "Export a project", "Write a project and its media to a .fcrft file. Replacing an existing file asks the owner.", {"id": _s("Project id."), "path": _s("Full file path; default beside the saved file, or the app's projects folder."), "overwrite": _b("Replace an existing file.")}, ("id",), hint="A", risky=lambda a: bool(a.get("overwrite")))
async def projects_export(a, ctx):
    _check_write(a.get("path"), ctx)
    return await _t(svc.projects.export, a["id"], a.get("path"), bool(a.get("overwrite")))


@tool("projects_import", "Import a project", "Import a .fcrft file from a full path.", {"path": _s("Full path of the file.")}, ("path",), hint="A")
async def projects_import(a, ctx):
    _check_read([a["path"]], ctx)
    return await _t(svc.projects.import_path, a["path"])


@tool("projects_delete", "Delete a project", "Delete a project. The owner is asked to approve.", {"id": _s("Project id.")}, ("id",), hint="D", risky=True)
async def projects_delete(a, ctx):
    await _t(svc.projects.remove, a["id"])
    return {"deleted": True}


@tool("mask_video", "Render a mask video", "Render a mask image over a video into a new mask video in the library.", {"videoId": _s("Library id of the video."), "maskId": _s("Library id of the mask image."), "invert": _b("Invert the mask.")}, ("videoId", "maskId"), hint="A")
async def mask_video(a, ctx):
    return await _t(svc.maskvideo.render, a["videoId"], a["maskId"], bool(a.get("invert")))


@tool("sounds_list", "List sounds", "The built-in sound effects.", {"query": _s("Text to find."), "category": _s("Category."), "offset": _i("Skip this many.", minimum=0), "limit": _i("At most this many.", minimum=1, maximum=200)})
async def sounds_list(a, ctx):
    return await _t(svc.sounds.search, a.get("query"), a.get("category") or None, a.get("offset", 0), min(a.get("limit", 50), svc.sounds.MAX_LIMIT))


@tool("sounds_import", "Import a sound", "Add a built-in sound to the library.", {"id": _s("Sound id from sounds_list.")}, ("id",), hint="U")
async def sounds_import(a, ctx):
    return await _t(svc.sounds.import_sound, a["id"])


@tool("starter_pack_status", "Starter pack status", "Whether the optional starter pack is installed and what it holds.")
async def starter_pack_status(a, ctx):
    return await _t(svc.pack.status)


@tool("starter_pack_install", "Install the starter pack", "Download the starter pack as a job. The owner is asked to approve.", {"ids": _a(_s("id"), "Only these files.", maxItems=500)}, hint="UN", risky=True)
async def starter_pack_install(a, ctx):
    return await _t(svc.pack.start_install, a.get("ids"))


@tool("body_status", "Character bases", "Whether characters can be made and shaped here, the character bases to choose from, and which character packs are installed.")
async def body_status(a, ctx):
    return await _t(svc.bodies.status)


@tool("body_sliders", "Body sliders", "The body sliders with their groups, ranges and defaults in the units people read: centimetres, years, or -100 to 100. Ids that have sides also take .left and .right. looks holds the skin sliders (0 to 100) and skin presets.")
async def body_sliders(a, ctx):
    return await _t(svc.bodies.sliders)


@tool("motions_list", "Motion library", "The motions a character made in formcraft can play, with their category, length and whether they travel. Two idles are always there; the rest need the motion pack from body_status. Put one on the timeline with motionId in scene_character_clip.", {"query": _s("Text to find in the name."), "category": _s("Only this category, such as walk, sit, talk or idle."), "offset": _i("Skip this many.", minimum=0), "limit": _i("At most this many (default 60).", minimum=1, maximum=500)})
async def motions_list(a, ctx):
    found = await _t(svc.bodies.motions)
    text = (a.get("query") or "").lower()
    rows = [row for row in found["motions"] if (not a.get("category") or row["category"] == a["category"]) and text in row["name"].lower()]
    start = a.get("offset", 0)
    return {"installed": found["installed"], "total": len(rows), "categories": sorted({row["category"] for row in found["motions"]}), "motions": rows[start : start + a.get("limit", 60)]}


@tool("poses_list", "Pose library", "The poses a character made in formcraft can take, by category: full, hands, face, eyes and mouth. They need the pose pack from body_status. Face, eye and mouth poses work only on a base whose shapes is true. Put one on with library in scene_character_pose.", {"category": _s("Only this category.", enum=["full", "hands", "face", "eyes", "mouth"])})
async def poses_list(a, ctx):
    found = await _t(svc.bodies.poses)
    return {**found, "poses": [row for row in found["poses"] if not a.get("category") or row["category"] == a["category"]]}


@tool("base_meshes_list", "Base meshes", "Blender Studio's separate sculpting meshes: heads with their shapes, a skull, a skeleton, hands, feet, eyes and jaws. The child heads stand alone and are never joined to a body. They need the meshes pack from body_status. Put one in the scene with scene_base_mesh_add.")
async def base_meshes_list(a, ctx):
    return {"meshes": await _t(svc.bodies.meshes)}


@tool("body_pack_install", "Install a character pack", "Download one of the character packs from body_status as a job. The owner is asked to approve.", {"id": _s("Pack id from body_status.")}, ("id",), hint="UN", risky=True)
async def body_pack_install(a, ctx):
    return await _t(rts.bodies.install_pack, a["id"])


def _patina(fn, *args):
    module = svc.form_patina
    why = svc.patina.unavailable()
    if why:
        raise ToolError("not_on_android", why)
    try:
        return fn(*args)
    except module.PatinaError as err:
        hint = next((d["hint"] for d in err.diagnostics if d["severity"] == "error" and d.get("hint")), "")
        raise ToolError("recipe_failed", f"{err} {hint}".strip()) from None


_RECIPE = {
    "id": _s("Preset id from formmaterials_info, such as form/oak_plank_oiled, patina/red_brick_wall or yours/my-wall, or the draft/... a preview of your text answered.", maxLength=120),
    "text": _s("A recipe you wrote or changed, in place of the text of id.", maxLength=400_000),
}


@tool("formmaterials_info", "Read the FormMaterials presets and guide", "Read what FormMaterials knows, the material maker that the person can download from the window. topic status: whether it is on this computer; recipes: the shelves and how many presets each has, or with words in name (oak floor, a shelf) the presets that have them; recipe: one recipe's text (name is its id); guide: how to write a recipe, on one page (name layers, materials or checks for the longer pages); nodes: every tool a recipe can use; node: one of them in full; shapes: the models it can build; kinds: the starting materials the person can measure a picture with.", {"topic": _s("What to read.", enum=["status", "recipes", "recipe", "guide", "nodes", "node", "shapes", "kinds"]), "name": _s("Words to find presets by, the recipe id, the guide page or the node.", maxLength=120)}, ("topic",))
async def formmaterials_info(a, ctx):
    return out(await _t(_patina, svc.form_patina.told, a["topic"], a.get("name")), {"topic": a["topic"]})


@tool("formmaterials_preview", "Preview a FormMaterials preset", "Draw a FormMaterials preset and answer the picture: a lit ball and the surface in low light, or with sheet true every map. Give id or text, a recipe you wrote or changed. A mistake in the text comes back with its line and a hint. Nothing is added to the library. Look at the picture before you use a material.", {**_RECIPE, "sheet": _b("Every map beside the lit pictures.")})
async def formmaterials_preview(a, ctx):
    made = await _t(_patina, svc.form_patina.preview, a.get("id"), a.get("text"), bool(a.get("sheet")))
    png, width, height = await _t(_png_capped, Path(made["path"]).read_bytes())
    info = {"id": made["id"], "warnings": made["warnings"], "seconds": made["seconds"], "width": width, "height": height}
    return out(json.dumps(_plain(info)), info, [{"mime": "image/png", "base64": base64.b64encode(png).decode()}])


@tool("formmaterials_add", "Add a FormMaterials preset to the library", "Make a FormMaterials preset's maps and add them to the library as one material: colour, normal, roughness and, where there is metal, metalness. Give the answered mediaId as materialMediaId to scene_add or scene_update to put it on a shape or a model; sizeM is how wide one tile is in metres, so set tiling to the object's length divided by it. The first use of a material takes a few seconds on a graphics card and up to a few minutes without one.", {**_RECIPE, "name": _s("With text or a draft: also keep it under this name among the person's own recipes.", maxLength=80), "size": _i("Width and height of the maps in pixels (default 1024).", enum=[512, 1024, 2048, 4096])}, hint="A")
async def formmaterials_add(a, ctx):
    made = await _t(_patina, svc.form_patina.make, a.get("id"), a.get("text"), a.get("name"), a.get("size", 1024))
    row = await _t(svc.patina.add_material, made)
    return {"mediaId": row["id"], "name": made["title"], "recipe": made["recipe"], "sizeM": made["size_m"], "maps": row["meta"]["credit"]["maps"]}


@tool("formmaterials_shape", "Add a FormMaterials model to the library", "Build one of the models of FormMaterials (formmaterials_info with topic shapes lists them), new or worn, and add it to the library as a 3D model in metres. Put it in the scene with scene_add. The first build takes from one to several minutes.", {"shape": _s("Shape id.", maxLength=60), "wear": _n("0 is new, 1 a wreck (default 0).", minimum=0, maximum=1)}, ("shape",), hint="A")
async def formmaterials_shape(a, ctx):
    made = await _t(_patina, svc.form_patina.build_shape, a["shape"], float(a.get("wear", 0)))
    row = await _t(svc.patina.add_shape, made)
    return {"mediaId": row["id"], "name": made["title"], "triangles": made["triangles"], "sizeM": made["size_m"]}


@tool("garments_list", "Garments", "The garments a character made here can wear, which bases each one fits, and whether FormFabric is open for fitting more. Put them on with wear in scene_character_create or scene_character_shape.")
async def garments_list(a, ctx):
    return await _t(rts.bodies.read_garments)


@tool("garment_fit", "Fit a garment", "Have FormFabric, open on this computer, draft a sample garment for a body and drape it, as a job; the finished job's payload.garment is the new garment id. The garment is then tried in a row of poses, and the job fails with the name of the pose when the body comes through. FormFabric asks the person there as well. Refuses when FormFabric has a project open: replace true replaces it. The owner is asked to approve.", {"base": _s("Base id from body_status."), "sliders": _o("The body's sliders, as in scene_character_get character."), "sample": _s("What to draft.", enum=["tshirt", "shorts", "trousers", "skirt", "dress"]), "name": _s("Name for the garment."), "replace": _b("Replace the project open in FormFabric.")}, ("base", "sample"), hint="A", risky=True)
async def garment_fit(a, ctx):
    return await _t(svc.garments.start, a["base"], a.get("sliders") or {}, a.get("name") or "", a["sample"], None, bool(a.get("replace")))


@tool("edit_capability", "Video export capability", "Whether the engine can export video and which formats and limits apply.")
async def edit_capability(a, ctx):
    return await _t(rts.edit.edit_capability)


RESOURCE_TEMPLATES = [
    {"uriTemplate": "formcraft://models/{page}", "name": "models", "title": "Models of a page", "mimeType": "application/json"},
    {"uriTemplate": "formcraft://library/{id}", "name": "library-item", "title": "A library item", "mimeType": "application/json"},
    {"uriTemplate": "formcraft://project/{id}", "name": "project", "title": "A project with its document", "mimeType": "application/json"},
]


async def list_resources() -> list[dict]:
    pages = _pkg("app.catalogue").pages()
    return [{"uri": "formcraft://jobs", "name": "jobs", "title": "Recent jobs", "mimeType": "application/json"}] + [{"uri": f"formcraft://models/{p}", "name": f"models-{p}", "title": f"Models for {p}", "mimeType": "application/json"} for p in pages]


async def read_resource(uri: str) -> dict:
    kind, _, rest = uri.removeprefix("formcraft://").partition("/")
    if uri == "formcraft://jobs":
        data = {"jobs": [_job(j) for j in (await _t(svc.jobs.list_jobs))[:50]]}
    elif kind == "models" and rest:
        data = await _t(_pkg("app.catalogue").window_models, rest)
    elif kind == "library" and rest:
        data = await _t(svc.media.item, _need(await _t(svc.media.live_row, rest)))
    elif kind == "project" and rest:
        data = await _t(svc.projects.get, rest)
    else:
        raise ToolError("resource_not_found", "No resource at that address.")
    return {"uri": uri, "mimeType": "application/json", "text": json.dumps(_plain(data), ensure_ascii=False)}


_PROMPTS = {
    "shot_workflow": ("Plan, generate and review one shot.", "Make one shot in formcraft. Call plan_generation first and show the estimate, ask before spending, then generate with acceptCostUsd, wait with job_wait, and look at the result with library_frame. Topic: {topic}"),
    "edit_workflow": ("Assemble a cut in the edit studio.", "Build a cut in the formcraft edit studio. Read edit_state, add media from library_search with edit_add_media, trim and split, then export. The studio tools need the window open. Topic: {topic}"),
    "generate_safely": ("Spend money with care.", "Before any generate call: plan_generation, read the cost and warnings, confirm the provider key is set with app_status, pass acceptCostUsd at or above the estimate, and use clientRequestId so a retry does not charge twice. Topic: {topic}"),
}


def prompt_list() -> list[dict]:
    return [{"name": n, "title": n.replace("_", " ").title(), "description": d, "arguments": [{"name": "topic", "description": "What to make.", "required": False}]} for n, (d, _) in _PROMPTS.items()]


def prompt_get(name, arguments) -> dict | None:
    found = _PROMPTS.get(name) if isinstance(name, str) else None
    if found is None:
        return None
    topic = str((arguments or {}).get("topic", "")) if isinstance(arguments, dict) else ""
    return {"description": found[0], "messages": [{"role": "user", "content": {"type": "text", "text": found[1].format(topic=topic or "not given")}}]}
