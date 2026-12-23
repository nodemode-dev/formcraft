from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from pathlib import Path

from app.core import config, db
from app.core.errors import ApiError
from app.services import body_packs, garments, media, settings

try:
    import fcb_engine
except ImportError:
    fcb_engine = None

log = logging.getLogger("formcraft.bodies")

SCHEMA = 2


def _row(base: str, name: str, description: str, pack: str, hair: str, *, sliders: bool = False, heads: tuple = ("body",), shapes: bool = False, made: bool = True) -> dict:
    return {"id": base, "name": name, "description": description, "pack": pack, "sliders": sliders, "heads": list(heads), "shapes": shapes, "made": made, "hair": hair}


BASES = (
    _row("blender-female", "Blender realistic female", "A sculpted adult woman, 1.64 m tall.", "meshes", "long_layers"),
    _row("blender-male", "Blender realistic male", "A sculpted adult man, 1.69 m tall.", "meshes", "side_part_taper"),
    _row("stylized-female", "Blender stylized female", "A stylized adult woman in a plain base layer, 1.62 m tall.", "meshes", "shoulder_straight"),
    _row("stylized-male", "Blender stylized male", "A stylized adult man, 1.80 m tall.", "meshes", "textured_crop"),
    _row("mhr", "Momentum Human Rig", "A detailed adjustable adult body with 72 face shapes.", "bodies", "crew", sliders=True, heads=("body", "gnm"), shapes=True),
    _row("mpfb2", "MakeHuman", "An adjustable adult body from MakeHuman.", "bodies", "shoulder_straight", sliders=True, heads=("body", "gnm")),
    _row("ellie", "Ellie", "The character from Sprite Fright with her own clothes, 39 clips and face shapes.", "ellie", "", shapes=True, made=False),
)
DEFAULT_BASE = "blender-female"
MAX_SLIDERS = 80
KEEP_DAYS = 1
STYLES = {"style": "hair", "brows": "brow", "lashes": "lash"}
TONES = ("depth", "red", "grey")
OWN_HAIR = "default"
ELLIES = {"ponytail": "characters/ellie.glb", "short": "characters/ellie_short_hair.glb"}

_lock = threading.Lock()
_engine = None
_tables: dict[str, dict] = {}
_motions: dict[str, list] = {}
_looks: dict = {}
_grooms: dict[str, list] = {}
_ellies: dict[str, dict] = {}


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
        "bases": [{**base, "outfit": garments.outfit(base["id"]), "needs": next((name for name in _packs_of(base) if name not in ready), None), "installed": all(name in ready for name in _packs_of(base))} for base in BASES],
        "defaultBase": DEFAULT_BASE,
        "correctives": {"on": correctives(), "warning": fcb_engine.correctives_warning()} if why is None else None,
        "garments": garments.items() if why is None else [],
        "samples": [{"id": key, "name": label} for key, label in garments.SAMPLES.items()],
    }


def _packs_of(base: dict) -> tuple:
    return (base["pack"], "groom") if base["made"] else (base["pack"],)


def correctives() -> bool:
    held = settings.section("characters")
    return isinstance(held, dict) and held.get("mhrCorrectives") is True


def set_correctives(on: bool) -> dict:
    settings.set_section("characters", {"mhrCorrectives": on})
    return {"on": on, "warning": fcb_engine.correctives_warning() if fcb_engine is not None else ""}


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
    if not _looks:
        _looks.update(json.loads(fcb_engine.looks()))
    where = body_packs.folder("bodies")
    held = _tables.get(str(where))
    if held is None:
        held = json.loads(_call(run.sliders, str(where))) if where else {"groups": [], "sliders": []}
        _tables[str(where)] = held
    return {**held, "looks": _looks, "styles": styles()}


def styles() -> list[dict]:
    where = body_packs.folder("groom")
    if where is None:
        return []
    held = _grooms.get(str(where))
    if held is None:
        rows = json.loads((where / "library.json").read_text(encoding="utf-8"))["styles"]
        held = [{key: row.get(key, "") for key in ("kind", "id", "name", "description", "length_class")} for row in rows]
        _grooms[str(where)] = held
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


def _clean_hair(base: dict, hair: dict) -> dict:
    strange = next((key for key in hair if key not in STYLES and key not in TONES), None)
    if strange is not None:
        raise ApiError(400, "hair_not_understood", f"Hair has no {strange[:40]}. It takes {', '.join((*STYLES, *TONES))}.")
    out = {}
    for key, kind in STYLES.items():
        chosen = str(hair.get(key) or "")
        if key == "style" and chosen == OWN_HAIR:
            chosen = base["hair"]
        if chosen and chosen not in {row["id"] for row in styles() if row["kind"] == kind}:
            body_packs.need("groom")
            raise ApiError(400, "hair_not_found", f"There is no {kind} style called {chosen[:40]}. body_sliders lists them under styles.")
        out[key] = chosen
    for key in TONES:
        if hair.get(key) is not None:
            try:
                out[key] = min(100.0, max(0.0, float(hair[key])))
            except (TypeError, ValueError):
                raise ApiError(400, "hair_not_understood", f"hair.{key} must be a number from 0 to 100.") from None
    return out


def _clean_features(base: dict, features: dict) -> dict:
    head = str(features.get("head") or "body")
    if head not in base["heads"]:
        raise ApiError(400, "head_not_here", f"{base['name']} keeps its own head. GNM's head goes on {' and '.join(row['name'] for row in BASES if 'gnm' in row['heads'])}.")
    eyes = str(features.get("eyes") or "")
    known = [row["id"] for row in sliders()["looks"]["eyes"]]
    if eyes and eyes not in known:
        raise ApiError(400, "eyes_not_found", f"There is no eye colour called {eyes[:40]}. The colours are {', '.join(known)}.")
    face = features.get("face") or {}
    kind = "masculine" if face.get("kind") == "masculine" else "feminine"
    return {"head": head, "eyes": eyes, "hair": _clean_hair(base, features.get("hair") or {}), "face": {"seed": min(99_999, max(0, int(face.get("seed") or 0))), "kind": kind}}


def spec_of(base: str, values: dict, wear: list[str], look: dict | None = None, features: dict | None = None, strike: dict | None = None) -> dict:
    engine()
    chosen = _base(base)
    where = str(body_packs.need(chosen["pack"]))
    if not chosen["made"]:
        raise ApiError(400, "body_not_made", f"{chosen['name']} comes finished: there is no body to shape.")
    own = _clean_features(chosen, features or {})
    hair = own["hair"]
    groomed = any(hair[key] for key in STYLES)
    fixed = strike is not None and base == "mhr" and own["head"] == "body" and correctives()
    return {
        "bodies": where if chosen["pack"] == "bodies" else "", "meshes": where if chosen["pack"] == "meshes" else "",
        "groom": str(body_packs.need("groom")) if groomed else "", "gnm": str(body_packs.need("gnm")) if own["head"] == "gnm" else "",
        "base": base, "head": own["head"], "face": own["face"], "eyes": own["eyes"],
        "hair": hair["style"], "brows": hair["brows"], "lashes": hair["lashes"], "tone": {key: hair[key] for key in TONES if key in hair},
        "sliders": _clean(chosen, values), "look": _clean_look(look or {}), "expressions": True,
        "correctives": fixed, "strike": _strike(strike) if fixed else None, "wear": garments.worn(wear, base),
    }


def _strike(strike: dict) -> dict:
    hands = strike.get("hands") if strike.get("hands") in ("left", "right") else "both"
    return {"pack": str(body_packs.need("poses")), "id": str(strike.get("id") or "")[:60], "amount": min(1.0, max(0.0, float(strike.get("amount", 1)))), "mirrored": strike.get("mirrored") is True, "hands": hands}


def bare(spec: dict) -> bytes:
    return _call(engine().bare, json.dumps(spec))


def fit(spec: dict, cloth: bytes, name: str) -> tuple[bytes, dict]:
    poses = body_packs.folder("poses")
    fitted, found = _call(engine().fit, json.dumps(spec), cloth, name, str(poses) if poses else "")
    return fitted, json.loads(found)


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


def _told(spec: dict) -> dict:
    strike = spec["strike"] and {**spec["strike"], "pack": ""}
    return {**spec, "bodies": "", "meshes": "", "groom": "", "gnm": "", "strike": strike, "wear": [[Path(row["path"]).name, row["name"], row["color"]] for row in spec["wear"]]}


def bake(base: str, values: dict, name: str | None = None, wear: list[str] | None = None, look: dict | None = None, features: dict | None = None, strike: dict | None = None) -> dict:
    run = engine()
    dressed = garments.clean(wear or [])
    label = (name or "Character").strip()[:80] or "Character"
    chosen = _base(base)
    if not chosen["made"]:
        return _ellie(features or {}, dressed, label)
    spec = spec_of(base, values, dressed, look, features, strike)
    used = [chosen["pack"], *(["groom"] if spec["groom"] else []), *(["gnm"] if spec["gnm"] else [])]
    own = _clean_features(chosen, features or {})
    character = {"schema": SCHEMA, "base": base, "sliders": spec["sliders"], "wear": dressed, "look": spec["look"], **own}
    return _made([[body_packs.record(held)["sha256"] for held in used], _told(spec), dressed], lambda: _call(run.bake, json.dumps(spec)), label, "character", {"character": character})


def ellie() -> dict:
    where = body_packs.need("ellie")
    held = _ellies.get(str(where))
    if held is None:
        about = json.loads((where / "index.json").read_text(encoding="utf-8"))
        held = {"garments": [{key: row[key] for key in ("id", "name", "parts")} for row in about["garments"]]}
        _ellies[str(where)] = held
    return held


def _ellie(features: dict, dressed: list[str], label: str) -> dict:
    where = body_packs.need("ellie")
    style = str((features.get("hair") or {}).get("style") or OWN_HAIR)
    if style == OWN_HAIR:
        style = "ponytail"
    if style not in ELLIES:
        raise ApiError(400, "hair_not_found", f"Ellie's hairstyles are {' and '.join(ELLIES)}.")
    if dressed:
        raise ApiError(400, "garment_not_here", "Ellie wears her own clothes. Show or hide them one by one in Parts.")
    character = {"schema": SCHEMA, "base": "ellie", "sliders": {}, "wear": [], "look": {}, "head": "body", "eyes": "", "hair": {"style": style, "brows": "", "lashes": ""}, "face": {"seed": 0, "kind": "feminine"}}
    told = [body_packs.record("ellie")["sha256"], style]
    return _made(told, lambda: (where / ELLIES[style], json.dumps({"base": "ellie", "wear": 0})), label, "character", {"character": character})


def poses() -> dict:
    run = engine()
    where = body_packs.folder("poses")
    if where is None:
        return {"installed": False, "poses": [], "credit": "", "licenceUrl": ""}
    return {"installed": True, **json.loads(_call(run.poses, str(where)))}


def pose(base: str, values: dict, strike: dict) -> dict:
    chosen = _base(base)
    row = next((found for found in poses()["poses"] if found["id"] == strike.get("id")), None)
    if row is None:
        body_packs.need("poses")
        raise ApiError(404, "pose_not_found", "There is no pose with that id.")
    if not chosen["made"]:
        raise ApiError(400, "pose_not_here", "Ellie plays her own poses: they are among her clips.")
    spec = {**spec_of(base, values, []), "expressions": False}
    return json.loads(_call(engine().pose, json.dumps(spec), json.dumps(_strike(strike))))


def meshes() -> list[dict]:
    where = body_packs.need("meshes")
    rows = json.loads((where / "index.json").read_text(encoding="utf-8"))["entries"]
    return [
        {"id": row["id"], "name": row["name"], "category": row["category"], "style": row["style"], "heightM": round(row["height"], 3), "shapes": row["keys"], "children": sorted(row.get("key_depicts") or {})}
        for row in rows if row["category"] != "body"
    ]


def mesh(mesh_id: str) -> dict:
    row = next((found for found in meshes() if found["id"] == mesh_id), None)
    if row is None:
        raise ApiError(404, "mesh_not_found", "There is no base mesh with that id.")
    where = body_packs.need("meshes")
    told = ["mesh", body_packs.record("meshes")["sha256"], mesh_id]
    return {**_made(told, lambda: (where / "export" / f"{mesh_id}.glb", "{}"), row["name"], "object", {"baseMesh": mesh_id}), "mesh": row}


def mesh_picture(mesh_id: str) -> Path:
    where = body_packs.need("meshes")
    rows = json.loads((where / "index.json").read_text(encoding="utf-8"))["entries"]
    row = next((found for found in rows if found["id"] == mesh_id and found["category"] != "body"), None)
    path = where / row["thumbnail"] if row else None
    if path is None or not path.is_file():
        raise ApiError(404, "mesh_not_found", "There is no picture of that base mesh.")
    return path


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
    told = ["motion", held["sha256"], "" if row["made"] else body_packs.record("motion")["sha256"], _told(spec), {**play, "pack": ""}]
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
