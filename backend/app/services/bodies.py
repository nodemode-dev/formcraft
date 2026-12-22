from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from pathlib import Path

from app.core import config, db
from app.core.errors import ApiError
from app.services import body_packs, garments, media

try:
    import fcb_engine
except ImportError:
    fcb_engine = None

log = logging.getLogger("formcraft.bodies")

SCHEMA = 1
BASES = (
    {"id": "mhr", "name": "Momentum Human Rig", "description": "A detailed adjustable adult body with 72 face shapes.", "pack": "bodies", "sliders": True},
    {"id": "mpfb2", "name": "MakeHuman", "description": "An adjustable adult body from MakeHuman.", "pack": "bodies", "sliders": True},
)
DEFAULT_BASE = "mhr"
MAX_SLIDERS = 80
KEEP_DAYS = 1

_lock = threading.Lock()
_engine = None
_tables: dict[str, dict] = {}
_motions: dict[str, list] = {}


def reason() -> str | None:
    if config.is_android():
        return "Making and shaping characters needs formcraft on a computer. Characters made there open, pose and animate here."
    if fcb_engine is None:
        return "This build of formcraft has no character engine. From the source folder, run ./formcraft characters to build it."
    return None


def engine():
    global _engine
    why = reason()
    if why:
        raise ApiError(501, "characters_unavailable", why)
    with _lock:
        if _engine is None:
            _engine = fcb_engine.Engine()
        return _engine


def status() -> dict:
    why = reason()
    packs = body_packs.status() if why is None else []
    ready = {row["id"] for row in packs if row["installed"]}
    return {
        "available": why is None, "reason": why,
        "engine": {"version": fcb_engine.version(), "form3d": fcb_engine.form3d()} if fcb_engine is not None else None,
        "packs": packs,
        "bases": [{**base, "installed": base["pack"] in ready} for base in BASES],
        "defaultBase": DEFAULT_BASE,
        "garments": garments.items() if why is None else [],
        "outfit": garments.outfit() if why is None else [],
        "samples": [{"id": key, "name": label} for key, label in garments.SAMPLES.items()],
    }


def _base(name: str) -> dict:
    found = next((base for base in BASES if base["id"] == name), None)
    if found is None:
        raise ApiError(400, "body_base_not_found", f"There is no character base called {name[:40]}. The bases are {', '.join(base['id'] for base in BASES)}.")
    return found


def _call(work, *args):
    try:
        return work(*args)
    except ValueError as err:
        raise ApiError(422, "character_refused", str(err)[:400]) from None


def sliders() -> dict:
    run = engine()
    where = body_packs.need("bodies")
    held = _tables.get(str(where))
    if held is None:
        held = {**json.loads(_call(run.sliders, str(where))), "looks": json.loads(fcb_engine.looks())}
        _tables[str(where)] = held
    return held


def _clean(base: dict, values: dict) -> dict:
    if not base["sliders"]:
        return {}
    known = {row["id"]: row for row in sliders()["sliders"]}
    out = {}
    for key in sorted(values):
        name, _, side = key.partition(".")
        row = known.get(name)
        if row is None or (side and (side not in ("left", "right") or not row["sides"])):
            raise ApiError(400, "body_slider_not_found", f"There is no body slider called {key[:60]}.")
        out[key] = min(row["max"], max(row["min"], float(values[key])))
    return out


def _clean_look(look: dict) -> dict:
    known = {row["id"]: row for row in sliders()["looks"]["sliders"]}
    strange = next((key for key in look if key not in known), None)
    if strange is not None:
        raise ApiError(400, "skin_slider_not_found", f"There is no skin slider called {strange[:60]}. The sliders are {', '.join(known)}.")
    return {key: min(known[key]["max"], max(known[key]["min"], float(look[key]))) for key in sorted(look)}


def spec_of(base: str, values: dict, wear: list[str], look: dict | None = None) -> dict:
    engine()
    chosen = _base(base)
    where = body_packs.need(chosen["pack"])
    return {"bodies": str(where), "base": base, "sliders": _clean(chosen, values), "look": _clean_look(look or {}), "expressions": True, "correctives": False, "wear": garments.worn(wear, base)}


def bare(spec: dict) -> bytes:
    return _call(engine().bake, json.dumps({**spec, "expressions": False, "wear": []}))[0]


def fit(spec: dict, cloth: bytes, name: str) -> bytes:
    return _call(engine().fit, json.dumps(spec), cloth, name)


def _made(told: list, work, name: str, role: str, meta: dict) -> dict:
    stable = json.dumps([SCHEMA, fcb_engine.version(), *told], sort_keys=True, separators=(",", ":"))
    key = hashlib.sha256(stable.encode("utf-8")).hexdigest()
    row = db.one("SELECT * FROM media WHERE deleted_at IS NULL AND hidden = 1 AND json_extract(meta, '$.bake') = ?", (key,))
    if row is not None and media.file_path(row).is_file():
        found = media.item(row)
        return {"media": found, "info": found["meta"].get("info") or {}, "cached": True}
    glb, info = work()
    details = json.loads(info)
    item, _ = media.add_generated(glb, f"{name}.glb", hidden=True)
    kept = media.update(item["id"], role=role, meta={"bake": key, **meta, "info": details})
    return {"media": kept, "info": details, "cached": False}


def bake(base: str, values: dict, name: str | None = None, wear: list[str] | None = None, look: dict | None = None) -> dict:
    run = engine()
    dressed = garments.clean(wear or [])
    spec = spec_of(base, values, dressed, look)
    held = body_packs.record(_base(base)["pack"])
    told = {**spec, "bodies": "", "wear": [[Path(row["path"]).name, row["name"]] for row in spec["wear"]]}
    character = {"schema": SCHEMA, "base": base, "sliders": spec["sliders"], "head": "body", "wear": dressed, "look": spec["look"]}
    label = (name or "Character").strip()[:80] or "Character"
    return _made([held["sha256"], told, dressed], lambda: _call(run.bake, json.dumps(spec)), label, "character", {"character": character})


def _motion_label(raw: str) -> str:
    words = re.sub(r"^[fm]_", "", raw).replace("_", " ").split()
    text = " ".join(str(int(word)) if word.isdigit() else word for word in words)
    return text[:1].upper() + text[1:]


def motions() -> dict:
    engine()
    where = body_packs.folder("motion")
    held = _motions.get(str(where))
    if held is None:
        rows = json.loads(_call(fcb_engine.motions, str(where) if where else ""))
        held = [{**row, "name": row["name"] if row["made"] else _motion_label(row["name"])} for row in rows]
        _motions[str(where)] = held
    return {"installed": where is not None, "motions": held}


def motion(base: str, values: dict, motion_id: str, in_place: bool = False) -> dict:
    run = engine()
    row = next((found for found in motions()["motions"] if found["id"] == motion_id), None)
    if row is None:
        body_packs.need("motion")
        raise ApiError(404, "motion_not_found", "There is no motion with that id.")
    spec = {**spec_of(base, values, []), "expressions": False}
    play = {"pack": "" if row["made"] else str(body_packs.need("motion")), "clip": motion_id, "name": row["name"], "in_place": in_place and row["travels"]}
    held = body_packs.record(_base(base)["pack"])
    told = ["motion", held["sha256"], "" if row["made"] else body_packs.record("motion")["sha256"], {**spec, "bodies": ""}, {**play, "pack": ""}]
    made = _made(told, lambda: _call(run.motion, json.dumps(spec), json.dumps(play)), re.sub(r"[^\w ,()-]", "", row["name"]) or "Motion", "animation", {"motion": motion_id})
    return {**made, "name": row["name"]}


def sweep() -> int:
    rows = db.many(
        "SELECT id FROM media WHERE deleted_at IS NULL AND hidden = 1 AND created_at < ? AND json_extract(meta, '$.bake') IS NOT NULL",
        (db.iso_after(-KEEP_DAYS * 86400),),
    )
    if not rows:
        return 0
    saved = []
    for path in config.subdir("autosave").glob("*.json"):
        try:
            saved.append(path.read_text(encoding="utf-8"))
        except OSError:
            return 0
    gone = 0
    for row in rows:
        used = db.one("SELECT id FROM projects WHERE instr(doc, ?) > 0 LIMIT 1", (row["id"],)) is not None or any(row["id"] in text for text in saved)
        if not used:
            media.discard(row["id"])
            gone += 1
    if gone:
        log.info("removed %d unused character bodies", gone)
    return gone
