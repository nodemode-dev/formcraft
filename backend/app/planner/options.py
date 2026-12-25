from __future__ import annotations

import copy
import math
import re
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal, InvalidOperation

from . import words
from .ctx import Ctx

MISSING = object()
QUALITY = ("low", "medium", "high", "xhigh", "max")
RATIO_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$")
PIXELS_RE = re.compile(r"^(\d+)p$")
KILO_RE = re.compile(r"^(\d+(?:\.\d+)?)k$")


def blank(value) -> bool:
    return value is None or (isinstance(value, str) and not value.strip()) or (isinstance(value, (list, dict)) and not value)


def same(a, b) -> bool:
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return str(a).strip().lower() == str(b).strip().lower()


def neutral(key: str, value) -> bool:
    if value is False:
        return True
    if key == "count" and same(value, 1):
        return True
    return isinstance(value, str) and value.strip().lower() == "auto"


def differs(opt: dict, value) -> bool:
    if opt.get("default") is not None:
        return not same(value, opt["default"])
    return not neutral(opt["key"], value)


def applies(opt: dict, route: dict | None) -> bool:
    if route is None:
        return True
    if "options" in route and opt["key"] not in route["options"]:
        return False
    if "routes" in opt and route["endpoint"] not in opt["routes"]:
        return False
    return True


def ratio(value) -> float | None:
    found = RATIO_RE.match(str(value))
    if not found:
        return None
    w, h = float(found.group(1)), float(found.group(2))
    return w / h if w > 0 and h > 0 else None


def rank(key: str, value) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().lower()
    if key == "quality":
        return float(QUALITY.index(text)) if text in QUALITY else None
    found = PIXELS_RE.match(text)
    if found:
        return float(found.group(1))
    found = KILO_RE.match(text)
    if found:
        return float(found.group(1)) * 1000
    try:
        return float(text)
    except ValueError:
        return None


def nearest(key: str, values: list, raw, strategy: str):
    if key == "aspectRatio":
        want = ratio(raw)
        pool = [(ratio(v), v) for v in values]
        pool = [(r, v) for r, v in pool if r is not None]
        if want is None or not pool:
            return MISSING
        return min(pool, key=lambda item: abs(math.log(item[0]) - math.log(want)))[1]
    target = rank(key, raw)
    pool = [(rank(key, v), v) for v in values]
    pool = sorted([(r, v) for r, v in pool if r is not None], key=lambda item: item[0])
    if target is None or not pool:
        return MISSING
    if strategy == "upgrade":
        above = [v for r, v in pool if r >= target]
        return above[0] if above else pool[-1][1]
    below = [v for r, v in pool if r <= target]
    return below[-1] if below else pool[0][1]


def _enum(opt: dict, raw, ctx: Ctx):
    key = opt["key"]
    for value in opt["values"]:
        if same(value, raw):
            return value
    default = opt.get("default", MISSING)
    if key in ("aspectRatio", "quality") and str(raw).strip().lower() == "auto":
        return default
    label = words.option_label(opt)
    shown = words.show(key, raw)
    gone = (opt.get("retired") or {}).get(str(raw).strip().lower())
    if gone:
        ctx.error(key, "no_longer_offered", f"{words.cap(label)} {gone} is no longer offered by this model. Set up the request again to use what it offers now.")
        return MISSING
    if ctx.strict:
        taken = f" It takes {words.join_or([words.show(key, v) for v in opt['values']])}." if len(opt["values"]) <= 8 else ""
        ctx.error(key, "unsupported_value", f"This model does not support {label} {shown}.{taken}")
        return MISSING
    alt = nearest(key, opt["values"], raw, ctx.strategy)
    if alt is not MISSING:
        ctx.warn(f"{words.cap(label)} {shown} is not offered by this model; {words.show(key, alt)} was used.")
        return alt
    if default is not MISSING and default is not None:
        ctx.warn(f"{words.cap(label)} {shown} is not offered by this model; {words.show(key, default)} was used.")
        return default
    ctx.warn(f"{words.cap(label)} {shown} is not offered by this model; it was ignored.")
    return MISSING


def _dec(value) -> Decimal | None:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        out = Decimal(str(value).strip())
    except InvalidOperation:
        return None
    return out if out.is_finite() else None


def _number(opt: dict, raw, ctx: Ctx):
    key = opt["key"]
    label = words.option_label(opt)
    x = _dec(raw)
    if x is None:
        ctx.error(key, "invalid_value", f"{words.cap(label)} must be a number.")
        return MISSING
    if key == "count" and x < 1:
        ctx.error(key, "invalid_count", "Choose at least one result.")
        return MISSING
    lo = _dec(opt.get("min")) if "min" in opt else None
    hi = _dec(opt.get("max")) if "max" in opt else None
    step = _dec(opt.get("step")) if opt.get("step") else None
    whole = opt["type"] == "int"
    unit = step if step else (Decimal(1) if whole else None)
    base = lo if (step and lo is not None) else Decimal(0)
    target = x
    if unit is not None:
        k = (x - base) / unit
        if k != k.to_integral_value():
            rounding = ROUND_CEILING if ctx.strategy == "upgrade" else ROUND_FLOOR
            target = base + k.to_integral_value(rounding=rounding) * unit
    if lo is not None and target < lo:
        target = lo
    if hi is not None and target > hi:
        target = hi
        if unit is not None:
            k = (target - base) / unit
            if k != k.to_integral_value():
                target = base + k.to_integral_value(rounding=ROUND_FLOOR) * unit
    out = int(target) if whole else float(target)
    if target == x:
        return int(x) if whole else (float(x) if x != x.to_integral_value() else float(x))
    if ctx.strict:
        if key == "count":
            ctx.error(key, "unsupported_value", f"This model makes at most {words.number(float(hi))} at a time; {words.number(raw)} is too many.")
        elif lo is not None and hi is not None and not (lo <= x <= hi):
            ctx.error(key, "unsupported_value", f"This model does not support {label} {words.show(key, raw)}. It takes {words.show(key, float(lo))} to {words.show(key, float(hi))}.")
        else:
            ctx.error(key, "unsupported_value", f"This model does not support {label} {words.show(key, raw)}.")
        return MISSING
    ctx.warn(f"{words.cap(label)} {words.show(key, raw)} is outside what this model supports; {words.show(key, out)} was used.")
    return out


def _bool(opt: dict, raw, ctx: Ctx):
    if isinstance(raw, bool):
        return raw
    ctx.error(opt["key"], "invalid_value", f"{words.cap(words.option_label(opt))} must be on or off.")
    return MISSING


def _string(opt: dict, raw, ctx: Ctx):
    if isinstance(raw, str):
        return raw.strip()
    ctx.error(opt["key"], "invalid_value", f"{words.cap(words.option_label(opt))} must be text.")
    return MISSING


COERCE = {"enum": _enum, "int": _number, "number": _number, "bool": _bool, "string": _string}


def resolve(model: dict, route: dict | None, raw: dict, ctx: Ctx) -> dict:
    opts = model["options"]
    known = {o["key"] for o in opts}
    given = {}
    for key, value in raw.items():
        if blank(value):
            continue
        given[key] = value
        if key not in known and not neutral(key, value):
            label = words.option_label(key)
            if ctx.strict:
                ctx.error(key, "unsupported", f"This model has no {label} setting.")
            else:
                ctx.warn(f"This model has no {label} setting; it was ignored.")
    final: dict = {}
    for opt in opts:
        key = opt["key"]
        label = words.cap(words.option_label(opt))
        if not applies(opt, route):
            if key in given and differs(opt, given[key]):
                if ctx.strict:
                    ctx.error(key, "unsupported", f"{label} cannot be used for this kind of request.")
                else:
                    ctx.warn(f"{label} is not used for this kind of request; it was ignored.")
            continue
        if key in given:
            value = COERCE[opt["type"]](opt, given[key], ctx)
            if value is not MISSING and value is not None:
                final[key] = value
        elif opt.get("default") is not None:
            final[key] = opt["default"]
    for opt in opts:
        key = opt["key"]
        need = opt.get("requires")
        if key in final and need and not all(any(same(final.get(other), a) for a in allowed) for other, allowed in need.items()):
            if key in given and differs(opt, given[key]):
                if ctx.strict:
                    ctx.error(key, "unsupported", f"{words.cap(words.option_label(opt))} cannot be used with the other choices.")
                else:
                    ctx.warn(f"{words.cap(words.option_label(opt))} is not used with the other choices; it was ignored.")
            del final[key]
    for opt in opts:
        if opt.get("required") and opt["key"] not in final and applies(opt, route):
            ctx.error(opt["key"], "required", f"This model needs a value for {words.option_label(opt)}.")
    return final


def split(model: dict, route: dict | None, final: dict) -> tuple[int, int]:
    count = final.get("count", 1)
    count = int(count) if isinstance(count, (int, float)) and count >= 1 else 1
    opt = next((o for o in model["options"] if o["key"] == "count"), None)
    batch = opt is not None and opt["field"] is not None and applies(opt, route)
    return (1, count) if batch else (count, 1)


def wire_key(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value == int(value):
        return str(int(value))
    return str(value)


def wire(opt: dict, value):
    table = opt.get("wire")
    if table:
        key = wire_key(value)
        if key in table:
            return copy.deepcopy(table[key])
    return value
