from __future__ import annotations

from dataclasses import dataclass, field

from app import catalogue
from app.catalogue import vocab

from . import body as body_mod
from . import inputs as inputs_mod
from . import options as options_mod
from . import pricing, routes as routes_mod
from .ctx import Ctx

DEFAULT_STRATEGY = "upgrade"


@dataclass
class PlanResult:
    public: dict
    calls: list[dict] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return bool(self.public.get("ok"))


def _failed(model_id, ctx: Ctx) -> PlanResult:
    public = {
        "ok": False,
        "model": model_id if isinstance(model_id, str) else None,
        "provider": None,
        "available": False,
        "route": None,
        "jobs": 0,
        "options": {},
        "cost": pricing.unknown("There is no price for an unknown model."),
        "warnings": ctx.warnings,
        "errors": ctx.errors,
    }
    return PlanResult(public)


def _dict(value, name: str, ctx: Ctx) -> dict:
    if value is None:
        return {}
    if isinstance(value, dict):
        return value
    ctx.error(name, "invalid_request", f"{name} must be an object.")
    return {}


def plan(request, strategy: str | None = None) -> PlanResult:
    if hasattr(request, "model_dump"):
        request = request.model_dump()
    ctx = Ctx(DEFAULT_STRATEGY)
    if not isinstance(request, dict):
        ctx.error("request", "invalid_request", "The request must be an object.")
        return _failed(None, ctx)
    chosen = request.get("strategy") or strategy or DEFAULT_STRATEGY
    if chosen in vocab.STRATEGIES:
        ctx.strategy = chosen
    else:
        ctx.error("strategy", "invalid_strategy", "The mismatch strategy must be upgrade, downgrade or strict.")
    model = catalogue.model(request.get("model"))
    if model is None:
        ctx.error("model", "unknown_model", "That model is not in the catalogue; it may no longer be offered. Pick another model.")
        return _failed(request.get("model"), ctx)

    page = request.get("page")
    if isinstance(page, str) and page and page not in model["pages"]:
        ctx.error("page", "wrong_page", f"{model['label']} is not offered on the {page} page.")

    prompt_in = request.get("prompt")
    if prompt_in is not None and not isinstance(prompt_in, str):
        ctx.error("prompt", "invalid_request", "The prompt must be text.")
        prompt_in = ""
    text = (prompt_in or "").strip()
    raw_options = _dict(request.get("options"), "options", ctx)
    raw_media = _dict(request.get("media"), "media", ctx)

    spec = model["prompt"]
    ids, failed = inputs_mod.read(model, raw_media, ctx)
    inputs_mod.check_required(model, ids, failed, ctx, text)

    route = None
    if not any(e["field"] in vocab.INPUTS for e in ctx.errors):
        route = routes_mod.choose(model, ids, ctx)
        if route is None:
            routes_mod.explain(model, ids, ctx)

    route_prompt = route.get("prompt", True) if route else True
    first = Ctx(ctx.strategy)
    if text and (spec["field"] is None or not route_prompt):
        reason = "This model does not use a prompt" if spec["field"] is None else "This kind of request does not use a prompt"
        if first.strict:
            first.error("prompt", "unsupported", reason + ".")
        else:
            first.warn(reason + "; it was left out.")
        text = ""
    limit = spec.get("maxChars")
    if text and limit and len(text) > limit:
        first.error("prompt", "too_long", f"The prompt has {len(text)} characters; this model takes at most {limit}.")
    if spec["required"] and route_prompt and not text:
        first.error("prompt", "required", "Write a prompt for this model.")
    ctx.errors[:0] = first.errors
    ctx.warnings[:0] = first.warnings

    final = options_mod.resolve(model, route, raw_options, ctx)
    jobs, per_job = options_mod.split(model, route, final)

    if spec["field"] and route_prompt and not spec["required"] and not text and not any(ids.values()) and not failed and not any(e["field"] in vocab.INPUTS for e in ctx.errors):
        extra = any(o["type"] == "string" and final.get(o["key"]) and o["key"] != "negativePrompt" for o in model["options"])
        if not extra:
            ctx.error("prompt", "required", "Write a prompt or add a file to start from." if model["inputs"] else "Write a prompt for this model.")

    counts = {name: len(items) for name, items in ids.items() if items}
    cost = pricing.cost(model, final, counts, jobs, per_job, len(text), inputs_mod.source_seconds(ids), inputs_mod.billed_input_seconds(model, ids))
    calls: list[dict] = []
    if not ctx.errors and route is not None:
        seed_given = not options_mod.blank(raw_options.get("seed"))
        for index in range(jobs):
            payload, placed = body_mod.build(model, route, text, ids, final, per_job, index, seed_given)
            calls.append(
                {
                    "provider": model["provider"],
                    "model": model["id"],
                    "route": route["endpoint"],
                    "body": payload,
                    "media": placed,
                    "outputs": dict(model["outputs"]),
                    "expectedSec": model["expectedSec"],
                    "label": model["label"],
                    "kind": model["kind"],
                    "count": per_job,
                }
            )
    public = {
        "ok": not ctx.errors,
        "model": model["id"],
        "provider": model["provider"],
        "available": catalogue.configured(model["provider"]),
        "route": route["endpoint"] if route else None,
        "jobs": jobs,
        "options": final,
        "cost": cost,
        "warnings": ctx.warnings,
        "errors": ctx.errors,
    }
    return PlanResult(public, calls)


def estimate(model_id, options: dict | None = None, media_counts: dict | None = None, strategy: str | None = None, chars: int | None = None) -> dict:
    model = catalogue.model(model_id)
    if model is None:
        return pricing.unknown("That model is not in the catalogue.")
    ctx = Ctx(strategy if strategy in ("upgrade", "downgrade") else DEFAULT_STRATEGY)
    ids = {}
    for name, n in (media_counts or {}).items():
        if name in model["inputs"] and isinstance(n, int) and not isinstance(n, bool) and n > 0:
            ids[name] = [None] * n
    route = routes_mod.choose(model, ids, ctx)
    final = options_mod.resolve(model, route, options if isinstance(options, dict) else {}, ctx)
    jobs, per_job = options_mod.split(model, route, final)
    counts = {name: len(items) for name, items in ids.items() if items}
    return pricing.cost(model, final, counts, jobs, per_job, chars)
