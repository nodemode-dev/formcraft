from __future__ import annotations

from . import words
from .ctx import Ctx


def _wanted(cond, n: int) -> bool:
    if cond is True:
        return n >= 1
    if cond is False:
        return n == 0
    return n >= cond.get("min", 1)


def condition_failures(route: dict, ids: dict) -> list[tuple[str, str]]:
    out = []
    for name, cond in route.get("when", {}).items():
        n = len(ids.get(name, ()))
        if not _wanted(cond, n):
            out.append(("absent" if cond is False else ("missing" if cond is True else "short"), name))
    return out


def capacity(spec: dict) -> int | None:
    if "fields" in spec:
        return len(spec["fields"])
    return None if spec["list"] else 1


def mapping_failures(route: dict, ids: dict) -> list[tuple[str, str]]:
    out = []
    media = route.get("media", {})
    for name, items in ids.items():
        if not items:
            continue
        spec = media.get(name)
        if spec is None:
            out.append(("unmapped", name))
        elif capacity(spec) is not None and len(items) > capacity(spec):
            out.append(("single", name))
    return out


def has_positive(route: dict) -> bool:
    return any(cond is not False for cond in route.get("when", {}).values())


def choose(model: dict, ids: dict, ctx: Ctx | None = None) -> dict | None:
    routes = model["routes"]
    for route in routes:
        if not condition_failures(route, ids) and not mapping_failures(route, ids):
            return route
    if ctx is None or ctx.strict:
        return None
    for route in routes:
        if not condition_failures(route, ids) and has_positive(route):
            left = [name for kind, name in mapping_failures(route, ids) if kind == "unmapped"]
            for name in left:
                ids.pop(name, None)
            for kind, name in mapping_failures(route, ids):
                if kind == "single":
                    ids[name] = ids[name][: capacity(route["media"][name])]
            if left:
                ctx.warn("This kind of request does not use " + words.join_or([words.many(n) for n in left]) + "; they were left out.")
            return route
    return None


def explain(model: dict, ids: dict, ctx: Ctx) -> None:
    present = [name for name, items in ids.items() if items]
    best, best_failures = None, None
    for route in model["routes"]:
        found = condition_failures(route, ids) + mapping_failures(route, ids)
        if best_failures is None or len(found) < len(best_failures):
            best, best_failures = route, found
    if not best_failures:
        ctx.error("model", "no_route", "This model cannot take that combination of files.")
        return
    kind, name = best_failures[0]
    others = [p for p in present if p != name]
    together = f" together with {words.a_an(words.one(others[0]))}" if others else ""
    if kind == "missing":
        subject = [p for p in present if p != name]
        if subject:
            ctx.error(name, "required", f"{words.cap(words.a_an(words.one(subject[0])))} needs {words.a_an(words.one(name))} as well.")
        else:
            ctx.error(name, "required", f"This model needs {words.a_an(words.one(name))}.")
    elif kind == "short":
        need = best["when"][name].get("min", 1)
        ctx.error(name, "too_few", f"This kind of request needs at least {need} {words.many(name)}.")
    elif kind == "single":
        room = capacity(best["media"][name])
        ctx.error(name, "too_many", f"This kind of request takes only {'one ' + words.one(name) if room == 1 else str(room) + ' ' + words.many(name)}.")
    else:
        ctx.error(name, "unsupported_combination", f"This model cannot use {words.a_an(words.one(name))}{together}.")
