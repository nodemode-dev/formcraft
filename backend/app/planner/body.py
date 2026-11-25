from __future__ import annotations

import copy

from . import options as opts_mod
from . import size


def put(target: dict, path: str, value) -> None:
    parts = path.split(".")
    for part in parts[:-1]:
        nxt = target.get(part)
        if not isinstance(nxt, dict):
            nxt = {}
            target[part] = nxt
        target = nxt
    target[parts[-1]] = value


def build(model: dict, route: dict, prompt: str, ids: dict[str, list[str]], final: dict, per_job: int, job_index: int, seed_given: bool) -> tuple[dict, dict[str, str]]:
    body: dict = {}
    nested = route.get("body")
    holder = body
    for key, value in model.get("fixed", {}).items():
        put(body, key, copy.deepcopy(value))
    if nested:
        holder = {}
        put(body, nested, holder)
    for key, value in route.get("fixed", {}).items():
        put(holder, key, copy.deepcopy(value))
    field = model["prompt"]["field"]
    if field and prompt and route.get("prompt", True):
        put(holder, field, prompt)
    placed: dict[str, str] = {}
    prefix = f"{nested}." if nested else ""
    lists: dict[str, list[str]] = {}
    for name, spec in route["media"].items():
        items = ids.get(name)
        if not items:
            continue
        if "fields" in spec:
            for path, ident in zip(spec["fields"], items):
                put(holder, path, {"$media": ident})
                placed[f"{prefix}{path}"] = ident
        elif spec["list"]:
            lists.setdefault(spec["field"], []).extend(items)
        else:
            put(holder, spec["field"], {"$media": items[0]})
            placed[f"{prefix}{spec['field']}"] = items[0]
    for path, items in lists.items():
        put(holder, path, [{"$media": i} for i in items])
        for index, ident in enumerate(items):
            placed[f"{prefix}{path}[{index}]"] = ident
    for opt in model["options"]:
        key = opt["key"]
        if opt["field"] is None or key not in final or not opts_mod.applies(opt, route):
            continue
        value = final[key]
        if key == "count":
            value = per_job
        elif key == "seed" and seed_given and isinstance(value, int):
            value = value + job_index
            if "max" in opt and value > opt["max"]:
                low = int(opt.get("min", 0))
                value = low + (value - low) % max(1, int(opt["max"]) - low + 1)
        put(body, opt["field"], opts_mod.wire(opt, value))
    size.apply(model, route, final, body, put)
    return body, placed
