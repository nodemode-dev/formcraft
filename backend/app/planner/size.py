from __future__ import annotations

import re

from . import options as opts_mod

RULE = {"multiple": 16, "maxEdge": 3840, "minPixels": 655360, "maxPixels": 8294400, "maxRatio": 3.0}
TIER_RE = re.compile(r"^(\d+(?:\.\d+)?)k$", re.I)


def _edges(longest: int, ratio: float, multiple: int) -> tuple[int, int]:
    if ratio >= 1:
        w, h = longest, longest / ratio
    else:
        w, h = longest * ratio, longest
    return int(w // multiple) * multiple, int(h // multiple) * multiple


def dimensions(tier: str, ratio: float, rule: dict) -> tuple[int, int] | None:
    found = TIER_RE.match(str(tier).strip())
    if not found or max(ratio, 1 / ratio) > rule["maxRatio"]:
        return None
    step = int(rule["multiple"])
    longest = min(int(round(float(found.group(1)) * 1024)), int(rule["maxEdge"]))
    w, h = _edges(longest, ratio, step)
    while w * h < rule["minPixels"] and longest < rule["maxEdge"]:
        longest += step
        w, h = _edges(longest, ratio, step)
    while (w * h > rule["maxPixels"] or max(w, h) > rule["maxEdge"]) and longest > step:
        longest -= step
        w, h = _edges(longest, ratio, step)
    return (w, h) if w > 0 and h > 0 else None


def apply(model: dict, route: dict | None, final: dict, body: dict, put) -> None:
    by_key = {o["key"]: o for o in model["options"]}
    tier_opt, ratio_opt = by_key.get("resolution"), by_key.get("aspectRatio")
    if not tier_opt or tier_opt["field"] is not None or not ratio_opt or ratio_opt["field"] is None:
        return
    if "resolution" not in final or "aspectRatio" not in final or not opts_mod.applies(ratio_opt, route):
        return
    ratio = opts_mod.ratio(final["aspectRatio"])
    if ratio is None:
        return
    size = dimensions(final["resolution"], ratio, {**RULE, **model.get("sizeRule", {})})
    if size is not None:
        put(body, ratio_opt["field"], {"width": size[0], "height": size[1]})
