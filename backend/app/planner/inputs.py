from __future__ import annotations

from app.catalogue import vocab

from . import words
from .ctx import Ctx


def ids_of(value) -> list[str] | None:
    if value is None:
        return []
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    if isinstance(value, list) and all(isinstance(v, str) for v in value):
        return [v.strip() for v in value if v.strip()]
    return None


def _mime_ok(mime: str, types: list[str]) -> bool:
    base = (mime or "").split(";")[0].strip().lower()
    for item in types:
        item = item.strip().lower()
        if item == base or (item.endswith("/*") and base.startswith(item[:-1])):
            return True
    return False


MODEL_EXT = {
    "model/gltf-binary": "glb",
    "model/gltf+json": "gltf",
    "model/obj": "obj",
    "model/stl": "stl",
    "application/vnd.autodesk.fbx": "fbx",
    "model/vnd.usdz+zip": "usdz",
}


def _model_ext(row: dict) -> str:
    from app.services import media as library

    stored = library.live_row(row["id"]) if row.get("id") else None
    if stored is not None and stored["ext"] and stored["ext"] != "bin":
        return stored["ext"].lower()
    return (row.get("name") or "").rsplit(".", 1)[-1].lower()


def _model_ok(row: dict, types: list[str]) -> bool:
    exts = {MODEL_EXT.get(t.strip().lower()) for t in types}
    if None in exts:
        return True
    return _model_ext(row) in exts


def _type_ok(row: dict, types: list[str]) -> bool:
    return _mime_ok(row.get("mime") or "", types) or (row["kind"] == "model" and _model_ok(row, types))


def _original(row: dict) -> dict | None:
    from app.services import media as library

    source = (row.get("meta") or {}).get("sourceId")
    if isinstance(source, str) and source != row.get("id"):
        found = library.get(source)
        if found is not None and found["kind"] == "model":
            return found
    return library.linked_original(row.get("id"))


def _mesh_source(name: str, spec: dict, row: dict) -> dict:
    types = spec.get("types")
    if vocab.INPUTS[name]["media"] != "model" or row["kind"] != "model" or not types or _type_ok(row, types):
        return row
    original = _original(row)
    return original if original is not None and _type_ok(original, types) else row


def _row_ok(name: str, spec: dict, row: dict, ctx: Ctx) -> bool:
    want = vocab.INPUTS[name]["media"]
    label = words.quote(row.get("name") or "That file")
    if row["kind"] != want:
        got = vocab.MEDIA_WORDS.get(row["kind"], vocab.MEDIA_WORDS["other"])
        ctx.error(name, "media_kind", f"The {words.one(name)} must be {vocab.MEDIA_WORDS[want]}; {label} is {got}.")
        return False
    types = spec.get("types")
    if types and not _type_ok(row, types):
        taken = words.join_or([words.mime_name(t) for t in types])
        have = _model_ext(row).upper() if row["kind"] == "model" else words.mime_name(row.get("mime") or "")
        lost = row["kind"] == "model" and (row.get("meta") or {}).get("sourceId") and _original(row) is None
        note = " The file it was converted from is no longer in the library." if lost else ""
        ctx.error(name, "media_type", f"{label} is {have}, but this model takes {taken} for the {words.one(name)}.{note}")
        return False
    limit = spec.get("maxMB")
    if limit and (row.get("bytes") or 0) > limit * 1024 * 1024:
        size = (row["bytes"] or 0) / 1048576
        ctx.error(name, "media_too_large", f"{label} is {words.number(float(round(size) if size >= 10 else round(size, 1)))} MB; this model takes files up to {words.number(limit)} MB for the {words.one(name)}.")
        return False
    limit = spec.get("maxSec")
    if limit and (row.get("durationSec") or 0) > limit:
        ctx.error(name, "media_too_long", f"{label} is {round(row['durationSec'])} s long; this model takes clips up to {words.number(limit)} s for the {words.one(name)}.")
        return False
    return True


def source_seconds(ids: dict[str, list[str]]) -> float | None:
    from app.services import media as library

    row = library.get(ids["sourceVideo"][0]) if ids.get("sourceVideo") else None
    return (row or {}).get("durationSec")


def billed_input_seconds(model: dict, ids: dict[str, list[str]]) -> float | None:
    from app.services import media as library

    name = ((model.get("price") or {}).get("inputSeconds") or {}).get("input")
    lengths = [(library.get(ident) or {}).get("durationSec") for ident in ids.get(name, ())]
    return sum(lengths) if lengths and all(lengths) else None


def read(model: dict, raw: dict, ctx: Ctx) -> tuple[dict[str, list[str]], set[str]]:
    from app.services import media as library

    accepted = model["inputs"]
    out: dict[str, list[str]] = {}
    failed: set[str] = set()
    for name, value in raw.items():
        ids = ids_of(value)
        if ids is None:
            ctx.error(name, "invalid_request", f"The files for {words.many(name)} must be a list of library ids.")
            failed.add(name)
            continue
        if not ids:
            continue
        if name not in accepted:
            label = words.many(name)
            if ctx.strict:
                ctx.error(name, "unsupported", f"This model does not take {label}.")
            else:
                ctx.warn(f"This model does not take {label}; they were left out.")
            continue
        spec = accepted[name]
        rows = []
        for ident in ids:
            row = library.get(ident)
            if row is None:
                ctx.error(name, "media_missing", f"A file in {words.many(name)} is no longer in the library.")
                failed.add(name)
            elif _row_ok(name, spec, row := _mesh_source(name, spec, row), ctx):
                rows.append(row)
            else:
                failed.add(name)
        limit = spec.get("max")
        if limit is not None and len(rows) > limit:
            if limit == 1:
                taken, kept_text = f"only one {words.one(name)}", "the first was used"
            else:
                taken, kept_text = f"at most {limit} {words.many(name)}", f"the first {limit} were used"
            if ctx.strict:
                ctx.error(name, "too_many", f"This model takes {taken}; {len(rows)} were added.")
                failed.add(name)
            else:
                ctx.warn(f"This model takes {taken}; {kept_text}.")
                rows = rows[:limit]
        total = spec.get("totalSec")
        if total and name not in failed:
            kept, used = [], 0.0
            for row in rows:
                used += row.get("durationSec") or 0
                if used > total:
                    break
                kept.append(row)
            if len(kept) < len(rows):
                if ctx.strict or not kept:
                    ctx.error(name, "media_too_long", f"The {words.many(name)} add up to {round(sum(r.get('durationSec') or 0 for r in rows))} s; this model takes {words.number(total)} s in total.")
                    failed.add(name)
                else:
                    ctx.warn(f"The {words.many(name)} are limited to {words.number(total)} s in total; the last {len(rows) - len(kept)} were left out.")
                    rows = kept
        if rows and name not in failed:
            out[name] = [r["id"] for r in rows]
    return out, failed


def check_required(model: dict, ids: dict[str, list[str]], failed: set[str], ctx: Ctx, prompt: str = "") -> None:
    for name, spec in model["inputs"].items():
        have = len(ids.get(name, ()))
        other = spec.get("requiredWithout")
        need = max(spec.get("min", 0), 1) if other else spec.get("min", 0)
        if name in failed or have >= need:
            continue
        if have == 0 and other and (bool(prompt) if other == "prompt" else bool(ids.get(other))):
            continue
        if have == 0 and need == 1:
            text = f"This model needs {words.a_an(words.one(name))}"
            if other == "prompt":
                text += " or a prompt"
            elif other:
                text += f" or {words.a_an(words.one(other))}"
            ctx.error(name, "required", text + ".")
        elif have == 0:
            ctx.error(name, "required", f"This model needs at least {need} {words.many(name)}.")
        else:
            ctx.error(name, "too_few", f"This model needs at least {need} {words.many(name)}; {have} were added.")
