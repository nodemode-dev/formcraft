from __future__ import annotations

import re

from . import vocab

ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_RE = re.compile(r"^\d{4}-(?:0[1-9]|1[0-2])$")
PATH_RE = re.compile(r"^[A-Za-z0-9_\-]+(?:\[\])?(?:\.[A-Za-z0-9_\-]+(?:\[\])?)*$")
FIELD_RE = re.compile(r"^[A-Za-z0-9_\-]+(?:\.[A-Za-z0-9_\-]+)*$")


class Findings:
    def __init__(self) -> None:
        self.problems: list[str] = []
        self.notes: list[str] = []

    def bad(self, where: str, text: str) -> None:
        self.problems.append(f"{where}: {text}")

    def note(self, where: str, text: str) -> None:
        self.notes.append(f"{where}: {text}")


def num(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def whole(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def check_file(doc, expected_group: str | None) -> Findings:
    f = Findings()
    if not isinstance(doc, dict):
        f.bad("file", "the top level is not an object")
        return f
    if doc.get("schema") != vocab.SCHEMA:
        f.bad("schema", f"must be {vocab.SCHEMA}, found {doc.get('schema')!r}")
    group = doc.get("group")
    if group not in vocab.GROUPS:
        f.bad("group", f"must be one of {', '.join(vocab.GROUPS)}, found {group!r}")
    elif expected_group and group != expected_group:
        f.note("group", f"is {group!r} but the file is named {expected_group}.json")
    if not (isinstance(doc.get("checked"), str) and DATE_RE.match(doc["checked"])):
        f.bad("checked", "must be a YYYY-MM-DD date")
    defaults = doc.get("defaults")
    if not isinstance(defaults, dict):
        f.bad("defaults", "must be an object")
    else:
        for page, ident in defaults.items():
            if page not in vocab.PAGES:
                f.bad("defaults", f"unknown page key {page!r}")
            if not text(ident):
                f.bad("defaults", f"the default for {page!r} must be a model id")
    if not isinstance(doc.get("models"), list):
        f.bad("models", "must be a list")
    return f


def check_model(m) -> Findings:
    f = Findings()
    if not isinstance(m, dict):
        f.bad("entry", "is not an object")
        return f
    ident = m.get("id")
    if not (text(ident) and ID_RE.match(ident)):
        f.bad("id", "must be lower-case kebab text")
    for key in ("label", "family", "maker", "blurb", "docs"):
        if not text(m.get(key)):
            f.bad(key, "is missing or not text")
    if text(m.get("blurb")) and len(m["blurb"]) > 90:
        f.note("blurb", f"is {len(m['blurb'])} characters, the schema allows 90")
    if text(m.get("docs")) and not m["docs"].startswith("http"):
        f.note("docs", "does not look like a web address")
    if m.get("kind") not in vocab.KINDS:
        f.bad("kind", f"must be one of {', '.join(vocab.KINDS)}, found {m.get('kind')!r}")
    pages = m.get("pages")
    if not (isinstance(pages, list) and pages and all(text(p) for p in pages)):
        f.bad("pages", "must be a non-empty list of page keys")
    else:
        for p in pages:
            if p not in vocab.PAGES:
                f.bad("pages", f"unknown page key {p!r}")
    if m.get("provider") not in vocab.PROVIDERS:
        f.bad("provider", f"must be fal or worldlabs, found {m.get('provider')!r}")
    if m.get("tier") not in vocab.TIERS:
        f.bad("tier", f"must be current or older, found {m.get('tier')!r}")
    if "released" in m and not (isinstance(m["released"], str) and MONTH_RE.match(m["released"])):
        f.note("released", f"{m['released']!r} is not YYYY-MM and was dropped")
    if not (num(m.get("expectedSec")) and m["expectedSec"] > 0):
        f.bad("expectedSec", "must be a number above zero")
    if "note" in m and not isinstance(m["note"], str):
        f.bad("note", "must be text")
    if "fixed" in m and not _fixed(m["fixed"]):
        f.bad("fixed", "must be an object with plain field names")
    if "sizeRule" in m and not (isinstance(m["sizeRule"], dict) and all(k in ("multiple", "maxEdge", "minPixels", "maxPixels", "maxRatio") and num(v) and v > 0 for k, v in m["sizeRule"].items())):
        f.bad("sizeRule", "must be an object of positive numbers (multiple, maxEdge, minPixels, maxPixels, maxRatio)")

    inputs = _inputs(m.get("inputs"), f)
    options = _options(m.get("options"), f)
    keys = {o["key"] for o in options if isinstance(o, dict) and text(o.get("key"))}
    routes = _routes(m.get("routes"), inputs, keys, f)
    endpoints = {r["endpoint"] for r in routes}
    for o in options:
        if isinstance(o, dict) and isinstance(o.get("routes"), list):
            for e in o["routes"]:
                if e not in endpoints:
                    f.bad(f"options[{o.get('key')}].routes", f"names {e!r}, which is not one of the model's routes")
    _prompt(m.get("prompt"), f)
    _outputs(m.get("outputs"), m.get("kind"), f)
    _price(m.get("price"), keys, inputs, f)
    if isinstance(m.get("prompt"), dict) and m["prompt"].get("field") is None and not inputs:
        f.note("prompt", "the model takes no prompt and no media")
    return f


def _media_spec(spec) -> bool:
    if not isinstance(spec, dict):
        return False
    if "fields" in spec:
        names = spec["fields"]
        return isinstance(names, list) and bool(names) and all(text(n) and FIELD_RE.match(n) for n in names) and len(set(names)) == len(names)
    return text(spec.get("field")) and bool(FIELD_RE.match(spec["field"])) and isinstance(spec.get("list"), bool)


def _fixed(value) -> bool:
    return isinstance(value, dict) and all(isinstance(k, str) and FIELD_RE.match(k) for k in value)


def _prompt(p, f: Findings) -> None:
    if not isinstance(p, dict):
        f.bad("prompt", "must be an object")
        return
    if "field" not in p or not (p["field"] is None or (text(p["field"]) and FIELD_RE.match(p["field"]))):
        f.bad("prompt.field", "must be a field name or null")
    if not isinstance(p.get("required"), bool):
        f.bad("prompt.required", "must be true or false")
    elif p["required"] and p.get("field") is None:
        f.bad("prompt", "is required but the model has no prompt field")
    if "maxChars" not in p:
        f.note("prompt.maxChars", "is missing, so no limit applies")
    elif not (p["maxChars"] is None or (whole(p["maxChars"]) and p["maxChars"] > 0)):
        f.bad("prompt.maxChars", "must be a whole number above zero or null")


def _inputs(inputs, f: Findings) -> dict:
    if not isinstance(inputs, dict):
        f.bad("inputs", "must be an object")
        return {}
    clean = {}
    for name, spec in inputs.items():
        where = f"inputs.{name}"
        if name not in vocab.INPUTS:
            f.bad(where, "is not a generic input name")
            continue
        if not isinstance(spec, dict):
            f.bad(where, "must be an object")
            continue
        clean[name] = spec
        if "max" not in spec:
            f.note(where + ".max", "is missing, so the number of files is not limited")
        elif not (whole(spec["max"]) and spec["max"] >= 1):
            f.bad(where + ".max", "must be a whole number of at least 1")
        if "min" not in spec:
            f.note(where + ".min", "is missing and reads as 0")
        elif not (whole(spec["min"]) and spec["min"] >= 0):
            f.bad(where + ".min", "must be a whole number of at least 0")
        elif whole(spec.get("max")) and spec["min"] > spec["max"]:
            f.bad(where, "min is larger than max")
        for key in ("minSec", "maxSec", "totalSec", "maxMB", "minSidePx"):
            if key in spec and not (num(spec[key]) and spec[key] > 0):
                f.bad(f"{where}.{key}", "must be a number above zero")
        if "types" in spec and not (isinstance(spec["types"], list) and spec["types"] and all(isinstance(t, str) and "/" in t for t in spec["types"])):
            f.bad(where + ".types", "must be a list of MIME types")
        if "requiredWithout" in spec and spec["requiredWithout"] not in inputs and spec["requiredWithout"] != "prompt":
            f.bad(where + ".requiredWithout", f"names {spec['requiredWithout']!r}, which the model does not accept")
        if "edit" in spec and not (name in ("mask", "maskVideo") and spec["edit"] in vocab.MASK_EDITS):
            f.bad(where + ".edit", f"belongs on the mask and mask video inputs only and must be {' or '.join(vocab.MASK_EDITS)}")
        elif name in ("mask", "maskVideo") and "edit" not in spec:
            f.note(where + ".edit", "is missing, so the colour that marks the edit area is not stated")
    return clean


def _options(options, f: Findings) -> list:
    if not isinstance(options, list):
        f.bad("options", "must be a list")
        return []
    seen = set()
    for index, o in enumerate(options):
        where = f"options[{index}]"
        if not isinstance(o, dict):
            f.bad(where, "must be an object")
            continue
        key = o.get("key")
        if not text(key):
            f.bad(where + ".key", "is missing")
            continue
        where = f"options[{key}]"
        if key in seen:
            f.bad(where, "appears twice")
        seen.add(key)
        if key not in vocab.OPTIONS and o.get("custom") is not True:
            f.bad(where, "is not a generic key and is not marked custom")
        if o.get("custom") is True and not text(o.get("label")):
            f.bad(where + ".label", "a custom option needs a label")
        if "field" not in o:
            f.bad(where + ".field", "is missing (use null only for count)")
        elif o["field"] is None:
            if key not in ("count", "resolution"):
                f.note(where + ".field", "is null, so the option is never sent")
        elif not (text(o["field"]) and FIELD_RE.match(o["field"])):
            f.bad(where + ".field", "must be a field name")
        kind = o.get("type")
        if kind not in vocab.OPTION_TYPES:
            f.bad(where + ".type", f"must be one of {', '.join(vocab.OPTION_TYPES)}")
            continue
        _option_values(o, kind, where, f)
        for flag in ("advanced", "custom", "required"):
            if flag in o and not isinstance(o[flag], bool):
                f.bad(f"{where}.{flag}", "must be true or false")
        if "routes" in o and not (isinstance(o["routes"], list) and all(text(e) for e in o["routes"])):
            f.bad(where + ".routes", "must be a list of endpoints")
        if "requires" in o and not (isinstance(o["requires"], dict) and all(isinstance(v, list) and v for v in o["requires"].values())):
            f.bad(where + ".requires", "must map option keys to lists of values")
        if "labels" in o and not isinstance(o["labels"], dict):
            f.bad(where + ".labels", "must be an object")
        if "retired" in o and not (kind == "enum" and isinstance(o["retired"], dict) and all(text(v) for v in o["retired"].values())):
            f.bad(where + ".retired", "must map values an enum no longer takes to their names")
    for o in options:
        if isinstance(o, dict) and isinstance(o.get("requires"), dict):
            for other in o["requires"]:
                if other not in seen:
                    f.bad(f"options[{o.get('key')}].requires", f"names {other!r}, which is not an option of the model")
    return [o for o in options if isinstance(o, dict) and text(o.get("key"))]


def _option_values(o: dict, kind: str, where: str, f: Findings) -> None:
    has_default = "default" in o and o["default"] is not None
    default = o.get("default")
    if kind == "enum":
        values = o.get("values")
        if not (isinstance(values, list) and values):
            f.bad(where + ".values", "an enum needs a non-empty list")
            return
        if len({repr(v) for v in values}) != len(values):
            f.bad(where + ".values", "has a repeated value")
        if has_default and not any(default == v and type(default) is type(v) for v in values):
            f.bad(where + ".default", f"{default!r} is not one of the values")
        wire = o.get("wire")
        if wire is not None:
            if not isinstance(wire, dict):
                f.bad(where + ".wire", "must be an object")
            else:
                known = {_wire_key(v) for v in values}
                for k in wire:
                    if k not in known:
                        f.note(where + ".wire", f"has the key {k!r}, which is not a value")
        if isinstance(o.get("labels"), dict):
            known = {_wire_key(v) for v in values}
            for k in o["labels"]:
                if k not in known:
                    f.note(where + ".labels", f"has the key {k!r}, which is not a value")
    elif kind in ("int", "number"):
        lo, hi, step = o.get("min"), o.get("max"), o.get("step")
        for name, v in (("min", lo), ("max", hi), ("step", step)):
            if v is not None and not num(v):
                f.bad(f"{where}.{name}", "must be a number")
        if kind == "int":
            for name, v in (("min", lo), ("max", hi), ("step", step)):
                if num(v) and v != int(v):
                    f.bad(f"{where}.{name}", "must be a whole number for an int option")
        if num(lo) and num(hi) and lo > hi:
            f.bad(where, "min is larger than max")
        if num(step) and step <= 0:
            f.bad(where + ".step", "must be above zero")
        if key_is_count(o):
            if not (whole(lo) and lo >= 1):
                f.bad(where + ".min", "count needs a whole minimum of at least 1")
            if not whole(hi):
                f.bad(where + ".max", "count needs a whole maximum")
        if has_default:
            if not num(default):
                f.bad(where + ".default", "must be a number")
            else:
                if num(lo) and default < lo or num(hi) and default > hi:
                    f.bad(where + ".default", f"{default!r} is outside min..max")
                if kind == "int" and default != int(default):
                    f.bad(where + ".default", "must be whole")
        if not (num(lo) and num(hi)):
            f.note(where, "has no min and max, so any number is passed on")
    elif kind == "bool":
        if has_default and not isinstance(default, bool):
            f.bad(where + ".default", "must be true or false")
    elif kind == "string":
        if has_default and not isinstance(default, str):
            f.bad(where + ".default", "must be text")


def key_is_count(o: dict) -> bool:
    return o.get("key") == "count"


def _wire_key(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value == int(value):
        return str(int(value))
    return str(value)


def _routes(routes, inputs: dict, option_keys: set, f: Findings) -> list:
    if not (isinstance(routes, list) and routes):
        f.bad("routes", "must be a non-empty list")
        return []
    clean = []
    mapped = set()
    for index, r in enumerate(routes):
        where = f"routes[{index}]"
        if not isinstance(r, dict):
            f.bad(where, "must be an object")
            continue
        if not text(r.get("endpoint")):
            f.bad(where + ".endpoint", "is missing")
            continue
        where = f"routes[{index}] ({r['endpoint']})"
        ok = True
        when = r.get("when")
        if not isinstance(when, dict):
            f.bad(where + ".when", "must be an object")
            ok = False
            when = {}
        media = r.get("media")
        if not isinstance(media, dict):
            f.bad(where + ".media", "must be an object")
            ok = False
            media = {}
        for name, cond in when.items():
            if name not in vocab.INPUTS:
                f.bad(where + ".when", f"{name!r} is not a generic input name")
                ok = False
            elif name not in inputs:
                f.note(where + ".when", f"names {name!r}, which the model does not accept, so the route can never match" if cond is not False else f"names {name!r}, which the model does not accept")
            if not (isinstance(cond, bool) or (isinstance(cond, dict) and whole(cond.get("min")) and cond["min"] >= 1)):
                f.bad(where + ".when", f"{name!r} must be true, false or {{\"min\": n}}")
                ok = False
            if cond is not False and cond != {} and name not in media:
                f.bad(where, f"requires {name!r} but does not map it in media")
                ok = False
        for name, spec in media.items():
            if name not in inputs:
                f.bad(where + ".media", f"maps {name!r}, which the model does not accept")
                ok = False
            elif not _media_spec(spec):
                f.bad(where + ".media", f"{name!r} needs a field name and a list flag, or a list of field names in fields")
                ok = False
            mapped.add(name)
        if "options" in r:
            if not (isinstance(r["options"], list) and all(isinstance(k, str) for k in r["options"])):
                f.bad(where + ".options", "must be a list of option keys")
                ok = False
            else:
                for k in r["options"]:
                    if k not in option_keys:
                        f.bad(where + ".options", f"names {k!r}, which is not an option of the model")
                        ok = False
        if "fixed" in r and not _fixed(r["fixed"]):
            f.bad(where + ".fixed", "must be an object with plain field names")
            ok = False
        if "body" in r and not (text(r["body"]) and FIELD_RE.match(r["body"])):
            f.bad(where + ".body", "must be a field name")
            ok = False
        if "prompt" in r and not isinstance(r["prompt"], bool):
            f.bad(where + ".prompt", "must be true or false")
            ok = False
        if ok:
            clean.append(r)
    for name in inputs:
        if name not in mapped:
            f.note("routes", f"no route maps the accepted input {name!r}")
    return clean


def _outputs(o, kind, f: Findings) -> None:
    if not isinstance(o, dict):
        f.bad("outputs", "must be an object")
        return
    if o.get("kind") not in vocab.KINDS:
        f.bad("outputs.kind", "must be an output kind")
    elif kind in vocab.KINDS and o["kind"] != kind:
        f.bad("outputs.kind", f"is {o['kind']!r} but the model kind is {kind!r}")
    paths = o.get("paths")
    if not (isinstance(paths, list) and paths and all(isinstance(p, str) and PATH_RE.match(p) for p in paths)):
        f.bad("outputs.paths", "must be a non-empty list of dotted paths")
    if "thumbnail" in o and not (isinstance(o["thumbnail"], str) and PATH_RE.match(o["thumbnail"])):
        f.bad("outputs.thumbnail", "must be a dotted path")
    if "extra" in o and not (isinstance(o["extra"], list) and all(isinstance(p, str) and PATH_RE.match(p) for p in o["extra"])):
        f.bad("outputs.extra", "must be a list of dotted paths")
    if "fallback" in o and not (
        isinstance(o["fallback"], list) and o["fallback"] and all(isinstance(p, str) and p in (o.get("extra") or []) for p in o["fallback"])
    ):
        f.bad("outputs.fallback", "must be a non-empty list of paths that are also listed in extra")


def _when(cond, keys: set, inputs: dict, where: str, f: Findings) -> None:
    if not isinstance(cond, dict):
        f.bad(where, "when must be an object")
        return
    for k, v in cond.items():
        if k == "inputs":
            if not isinstance(v, dict):
                f.bad(where, "inputs must be an object")
                continue
            for name, c in v.items():
                if name not in vocab.INPUTS:
                    f.bad(where, f"inputs names {name!r}, which is not a generic input")
                elif name not in inputs:
                    f.note(where, f"inputs names {name!r}, which the model does not accept")
                if not (isinstance(c, bool) or (isinstance(c, dict) and whole(c.get("min")))):
                    f.bad(where, f"inputs.{name} must be true, false or {{\"min\": n}}")
        elif k not in keys:
            f.note(where, f"tests {k!r}, which is not an option of the model, so the rule never applies")
        elif isinstance(v, (dict,)):
            f.bad(where, f"{k} must be a value or a list of values")


def _price(p, keys: set, inputs: dict, f: Findings) -> None:
    if not isinstance(p, dict):
        f.bad("price", "must be an object")
        return
    unit = p.get("unit")
    if unit not in vocab.PRICE_UNITS:
        f.bad("price.unit", f"must be one of {', '.join(vocab.PRICE_UNITS)}")
    if "usd" not in p or not (p["usd"] is None or (num(p["usd"]) and p["usd"] >= 0)):
        f.bad("price.usd", "must be a number or null")
    elif p["usd"] is None and not (text(p.get("note")) or p.get("by")):
        f.note("price", "has no price and no note saying why")
    for part in ("by", "add"):
        rules = p.get(part)
        if rules is None:
            continue
        if not isinstance(rules, list):
            f.bad(f"price.{part}", "must be a list")
            continue
        for index, rule in enumerate(rules):
            where = f"price.{part}[{index}]"
            if not isinstance(rule, dict):
                f.bad(where, "must be an object")
                continue
            _when(rule.get("when"), keys, inputs, where, f)
            if not (num(rule.get("usd")) and rule["usd"] >= 0) and not (part == "by" and rule.get("usd") is None and "usd" in rule):
                f.bad(where + ".usd", "must be a number")
            if part == "add" and rule.get("per") not in ("unit", "request"):
                f.bad(where + ".per", "must be unit or request")
    if "multiply" in p:
        m = p["multiply"]
        if not (isinstance(m, list) and all(isinstance(k, str) for k in m)):
            f.bad("price.multiply", "must be a list of option keys")
        else:
            for k in m:
                if k not in keys and k != "count":
                    f.note("price.multiply", f"names {k!r}, which is not an option of the model")
            if unit in ("second", "minute") and "durationSec" not in m:
                f.note("price", f"is per {unit} without durationSec, so the estimate quotes one {unit}")
    elif unit in ("second", "minute"):
        f.note("price", f"is per {unit} without durationSec, so the estimate quotes one {unit}")
    if unit == "megapixel":
        table = p.get("megapixels")
        if not (isinstance(table, dict) and table and all(num(v) and v > 0 for v in table.values())):
            f.note("price.megapixels", "is missing or not a table of numbers, so no estimate can be made")
    if "minimum" in p and not (num(p["minimum"]) and p["minimum"] >= 0):
        f.bad("price.minimum", "must be a number")
    tiers = p.get("lengthTiers")
    if tiers is not None:
        if not (isinstance(tiers, list) and all(isinstance(t, dict) and num(t.get("overSec")) and t["overSec"] >= 0 and num(t.get("factor")) and t["factor"] > 0 for t in tiers)):
            f.bad("price.lengthTiers", "must be a list of {overSec, factor} with a source length of 0 or more and a factor above zero")
        elif unit not in ("video", "second"):
            f.note("price.lengthTiers", "only applies to prices per video or per second")
    billed = p.get("inputSeconds")
    if billed is not None:
        if not (isinstance(billed, dict) and billed.get("input") in inputs and num(billed.get("minTimes", 1)) and billed.get("minTimes", 1) >= 1):
            f.bad("price.inputSeconds", "must be {input, minTimes} with an input of the model and a minimum of 1 or more times the output")
        elif unit != "second" or "durationSec" not in (p.get("multiply") or []):
            f.note("price.inputSeconds", "only applies to prices per second of output")
    for key in ("note", "source", "checked"):
        if key in p and not isinstance(p[key], str):
            f.bad(f"price.{key}", "must be text")
