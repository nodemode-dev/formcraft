from __future__ import annotations

import hashlib
import json
import logging
import mimetypes
import os
import sys
import threading
import uuid
from pathlib import Path

from app.core import config
from app.core.errors import ApiError
from app.services import media, thumbs

log = logging.getLogger("formcraft.starter")

SECTIONS = ("3d", "2d", "video", "audio")
KINDS = ("3d", "texture", "hdri", "image", "sprite", "video", "audio")
LICENCE = "CC0-1.0"
LICENCES = (LICENCE, "CC-PD-Dedication-1.0-legacy", "public-domain", "public-domain-us")
KIND_ALIAS = {"model": "3d", "models": "3d"}
MEDIA_KIND = {"3d": "model", "texture": "image", "hdri": "image", "image": "image", "sprite": "image", "video": "video", "audio": "audio"}
PACK_TEXT = ("id", "name", "kind", "licence", "author", "source_url", "source_commit_or_version", "retrieved", "licence_evidence")
ITEM_TEXT = ("id", "name", "file", "category")
MAX_LIMIT = 500
MAX_PACK_BYTES = 4 << 20
MAX_RENDER_BYTES = 4 << 20
RENDER_EDGE = 512
PREVIEW_EXT = (".webp", ".png", ".jpg", ".jpeg")
STILL_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".tga"}
TYPES = {
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".obj": "model/obj", ".stl": "model/stl", ".fbx": "application/octet-stream",
    ".hdr": "image/vnd.radiance", ".exr": "image/x-exr", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".flac": "audio/flac", ".m4a": "audio/mp4",
    ".bin": "application/octet-stream", ".ktx2": "image/ktx2",
}

_lock = threading.Lock()
_cache: dict = {"key": None, "data": None}


def _candidates() -> list[Path]:
    found: list[Path] = []
    raw = os.environ.get("FORMCRAFT_STARTER_DIR", "").strip()
    if raw:
        found.append(Path(raw).expanduser())
    if getattr(sys, "frozen", False):
        bundled = getattr(sys, "_MEIPASS", "")
        if bundled:
            found.append(Path(bundled) / "starter")
        exe = Path(sys.executable).resolve().parent
        found += [exe.parent / "starter", exe.parent / "Resources" / "starter", exe / "starter", exe.parent / "lib" / "FormCraft" / "starter", exe.parent / "lib" / "formcraft" / "starter"]
    found.append(config.REPO_DIR / "assets" / "starter")
    return found


def root() -> Path | None:
    for path in _candidates():
        if path.is_dir():
            return path
    return None


def _text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _evidence(value) -> list[str]:
    if isinstance(value, list):
        return [v.strip() for v in value if _text(v)]
    return [value.strip()] if _text(value) else []


def _inside(base: Path, rel: str) -> Path | None:
    if not _text(rel) or rel.startswith(("/", "\\")) or "\\" in rel:
        return None
    try:
        target = (base / rel).resolve()
        target.relative_to(base.resolve())
    except (ValueError, OSError):
        return None
    return target if target.is_file() else None


def _kind_of(name: str) -> str:
    ext = Path(name).suffix.lower()
    return TYPES.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def _preview(file: Path) -> Path | None:
    for ext in PREVIEW_EXT:
        side = file.with_suffix(ext)
        if side != file and side.is_file():
            return side
    return None


MAP_ROLES = ("color", "normal", "roughness", "metalness", "ao", "displacement", "height", "opacity", "emission")
COLOR_ALIASES = {"color", "colour", "albedo", "basecolor", "diffuse"}
HDR_EXT = {".hdr", ".exr"}


def _role(item: dict) -> str:
    if item.get("map"):
        named = item["map"]
        return "color" if named in COLOR_ALIASES else {"metallic": "metalness", "rough": "roughness", "disp": "displacement", "occlusion": "ao"}.get(named, named)
    stem = item["path"].stem.lower().rsplit("_", 1)[-1].rsplit("-", 1)[-1]
    if stem in COLOR_ALIASES or "color" in item["tags"]:
        return "color"
    for role in MAP_ROLES:
        if role == stem or role in item["tags"]:
            return role
    return stem


def _group(items: list[dict]) -> None:
    materials: dict[str, list[dict]] = {}
    for item in items:
        key = item.get("material") or next((tag[9:] for tag in item["tags"] if tag.startswith("material:")), "")
        if key and item["kind"] == "texture":
            materials.setdefault(key, []).append(item)
    for parts in materials.values():
        if len(parts) < 2:
            continue
        roles = {_role(p): p for p in parts}
        lead = roles.get("color") or parts[0]
        lead["maps"] = {role: p["uid"] for role, p in roles.items()}
        for p in parts:
            if p is not lead:
                p["hidden"] = True
        for suffix in (" Color", " Colour", " color", " colour", " Albedo", " Basecolor"):
            if lead["name"].endswith(suffix):
                lead["name"] = lead["name"][: -len(suffix)]
        lead["tags"] = [t for t in lead["tags"] if t not in MAP_ROLES and t not in COLOR_ALIASES and not t.startswith("material:")] + ["material"]
        lead["bytes"] = sum(p["bytes"] for p in parts)
    radiance = {(i["path"].parent, i["path"].stem) for i in items if i["path"].suffix.lower() in HDR_EXT}
    for item in items:
        if item["path"].suffix.lower() not in HDR_EXT and (item["path"].parent, item["path"].stem) in radiance:
            item["hidden"] = True


def _load_pack(section: str, folder: Path, manifest: Path) -> tuple[dict | None, list[str]]:
    where = f"{section}/{folder.name}"
    try:
        if manifest.stat().st_size > MAX_PACK_BYTES:
            return None, [f"{where}: pack.json is larger than 4 MB"]
        raw = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return None, [f"{where}: pack.json could not be read ({exc.__class__.__name__})"]
    if not isinstance(raw, dict):
        return None, [f"{where}: pack.json is not an object"]
    if raw.get("kind") in KIND_ALIAS:
        raw["kind"] = KIND_ALIAS[raw["kind"]]
    evidence = _evidence(raw.get("licence_evidence"))
    problems = [f"{where}: {key} is missing" for key in PACK_TEXT if key != "licence_evidence" and not _text(raw.get(key))]
    if not evidence:
        problems.append(f"{where}: licence_evidence is missing")
    if raw.get("kind") not in KINDS:
        problems.append(f"{where}: kind must be one of {', '.join(KINDS)}")
    if raw.get("licence") not in LICENCES:
        problems.append(f"{where}: licence must be one of {', '.join(LICENCES)}")
    if not isinstance(raw.get("items"), list):
        problems.append(f"{where}: items must be a list")
    if problems:
        return None, problems
    pack_id = str(raw["id"]).strip()
    items: list[dict] = []
    seen: set[str] = set()
    for index, entry in enumerate(raw["items"]):
        label = f"{where} item {index + 1}"
        if not isinstance(entry, dict) or not all(_text(entry.get(key)) for key in ITEM_TEXT):
            problems.append(f"{label}: id, name, file and category are required")
            continue
        item_id = str(entry["id"]).strip()
        if item_id in seen or "/" in item_id:
            problems.append(f"{label}: id {item_id} is repeated or holds a slash")
            continue
        file = _inside(folder, entry["file"])
        if file is None:
            problems.append(f"{label}: {entry['file']} is not in the pack folder")
            continue
        kind = entry.get("kind") if entry.get("kind") in KINDS else raw["kind"]
        mime = _kind_of(file.name)
        shown = MEDIA_KIND[kind] if mime.startswith(("image/", "video/", "audio/", "model/")) or kind == "3d" else "other"
        tags = [str(tag).strip() for tag in entry.get("tags") or [] if _text(tag)] if isinstance(entry.get("tags"), list) else []
        seconds = entry.get("seconds")
        seen.add(item_id)
        items.append({
            "uid": f"{pack_id}/{item_id}",
            "id": item_id,
            "pack": pack_id,
            "name": str(entry["name"]).strip(),
            "file": entry["file"],
            "path": file,
            "kind": kind,
            "mediaKind": shown,
            "mime": mime,
            "category": str(entry["category"]).strip(),
            "tags": tags,
            "bytes": entry["bytes"] if isinstance(entry.get("bytes"), int) and entry["bytes"] >= 0 else file.stat().st_size,
            "seconds": seconds if isinstance(seconds, (int, float)) and seconds >= 0 else None,
            "preview": (_inside(folder, entry["preview"]) if _text(entry.get("preview")) else None) or _preview(file),
            "maps": {},
            "hidden": False,
            "material": str(entry["material"]).strip() if _text(entry.get("material")) else "",
            "map": str(entry["map"]).strip().lower() if _text(entry.get("map")) else "",
            "rigged": entry.get("rigged") is True,
            "animations": [str(a).strip() for a in entry["animations"] if _text(a)] if isinstance(entry.get("animations"), list) else [],
            "sourcePage": str(entry["source_page"]).strip() if _text(entry.get("source_page")) and str(entry["source_page"]).strip().startswith(("https://", "http://")) else "",
        })
    _group(items)
    licence_file = folder / "LICENSE.txt"
    if not licence_file.is_file():
        problems.append(f"{where}: LICENSE.txt is missing")
    pack = {
        "id": pack_id,
        "name": str(raw["name"]).strip(),
        "kind": raw["kind"],
        "section": section,
        "licence": raw["licence"],
        "author": str(raw["author"]).strip(),
        "sourceUrl": str(raw["source_url"]).strip(),
        "version": str(raw["source_commit_or_version"]).strip(),
        "retrieved": str(raw["retrieved"]).strip(),
        "licenceEvidence": ", ".join(evidence),
        "folder": folder,
        "items": items,
    }
    return pack, problems


def _signature(base: Path) -> tuple:
    marks = []
    for manifest in sorted(base.glob("*/*/pack.json")):
        try:
            marks.append((str(manifest), manifest.stat().st_mtime_ns))
        except OSError:
            continue
    return (str(base), tuple(marks))


def load() -> dict:
    base = root()
    key = _signature(base) if base else None
    with _lock:
        if _cache["data"] is not None and _cache["key"] == key:
            return _cache["data"]
    packs: list[dict] = []
    problems: list[str] = []
    if base is not None:
        for section in SECTIONS:
            holder = base / section
            if not holder.is_dir():
                continue
            for folder in sorted(p for p in holder.iterdir() if p.is_dir()):
                manifest = folder / "pack.json"
                if not manifest.is_file():
                    continue
                pack, found = _load_pack(section, folder, manifest)
                problems += found
                if pack is None:
                    continue
                if any(p["id"] == pack["id"] for p in packs):
                    problems.append(f"{section}/{folder.name}: pack id {pack['id']} is used twice")
                    continue
                packs.append(pack)
    if problems:
        log.warning("starter library: %s", "; ".join(problems[:20]))
    data = {"root": base, "packs": packs, "items": {i["uid"]: i for p in packs for i in p["items"]}, "problems": problems}
    with _lock:
        _cache.update(key=key, data=data)
    return data


def pack_view(pack: dict) -> dict:
    return {key: pack[key] for key in ("id", "name", "kind", "section", "licence", "author", "sourceUrl", "version", "retrieved", "licenceEvidence")} | {
        "count": sum(1 for i in pack["items"] if not i["hidden"]),
        "files": len(pack["items"]),
        "bytes": sum(i["path"].stat().st_size for i in pack["items"] if i["path"].is_file()),
    }


def item_view(item: dict) -> dict:
    return {
        "uid": item["uid"], "id": item["id"], "pack": item["pack"], "name": item["name"], "file": Path(item["file"]).name,
        "kind": item["kind"], "mediaKind": item["mediaKind"], "mime": item["mime"], "category": item["category"],
        "tags": item["tags"], "bytes": item["bytes"], "seconds": item["seconds"], "maps": item["maps"],
        "material": item["material"], "map": item["map"], "rigged": item["rigged"], "animations": item["animations"], "sourcePage": item["sourcePage"],
        "thumb": item["mediaKind"] != "model" or item["preview"] is not None or _rendered(item).is_file(),
    }


def _counted(values) -> list[dict]:
    counts: dict[str, int] = {}
    for value in values:
        counts[value] = counts.get(value, 0) + 1
    return [{"name": name, "count": n} for name, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0].casefold()))]


def catalogue(kinds: list[str], category: str | None, pack: str | None, q: str | None, offset: int, limit: int) -> dict:
    data = load()
    wanted = [k for k in kinds if k]
    bad = [k for k in wanted if k not in KINDS]
    if bad:
        raise ApiError(400, "invalid_kind", f"kind must be one of {', '.join(KINDS)}.")
    every = [i for p in data["packs"] for i in p["items"] if not i["hidden"]]
    scoped = [i for i in every if (not wanted or i["kind"] in wanted) and (not pack or i["pack"] == pack)]
    words = [w for w in (q or "").casefold().split() if w]

    def hit(item: dict) -> bool:
        hay = " ".join([item["name"], item["category"], item["kind"], item["pack"], *item["tags"]]).casefold()
        return all(w in hay for w in words)

    searched = [i for i in scoped if hit(i)]
    shown = [i for i in searched if not category or i["category"].casefold() == category.casefold()]
    page = shown[offset : offset + min(max(limit, 1), MAX_LIMIT)]
    return {
        "available": data["root"] is not None,
        "packs": [pack_view(p) for p in data["packs"]],
        "kinds": _counted(i["kind"] for i in every),
        "categories": _counted(i["category"] for i in searched),
        "items": [item_view(i) for i in page],
        "total": len(shown),
        "problems": data["problems"],
    }


def credits() -> dict:
    data = load()
    return {"packs": [pack_view(p) for p in data["packs"]], "problems": data["problems"]}


def find(pack_id: str, item_id: str) -> dict:
    item = load()["items"].get(f"{pack_id}/{item_id}")
    if item is None or not item["path"].is_file():
        raise ApiError(404, "starter_item_not_found", "That starter item is not in this build.")
    return item


def _pack(pack_id: str) -> dict:
    for pack in load()["packs"]:
        if pack["id"] == pack_id:
            return pack
    raise ApiError(404, "starter_pack_not_found", "That starter pack is not in this build.")


def licence_text(pack_id: str) -> Path:
    path = _pack(pack_id)["folder"] / "LICENSE.txt"
    if not path.is_file():
        raise ApiError(404, "licence_missing", "This pack has no LICENSE.txt.")
    return path


def _thumb_dir() -> Path:
    path = media.thumbs_dir() / "starter"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _stem(item: dict) -> str:
    stamp = item["path"].stat().st_mtime_ns
    return hashlib.sha256(f"{item['uid']}|{stamp}".encode()).hexdigest()[:24]


def _rendered(item: dict) -> Path:
    return _thumb_dir() / f"{_stem(item)}_model.webp"


def store_render(pack_id: str, item_id: str, data: bytes) -> dict:
    item = find(pack_id, item_id)
    if item["mediaKind"] != "model":
        raise ApiError(400, "not_a_model", "Only 3D starter items take a rendered thumbnail.")
    if not data or len(data) > MAX_RENDER_BYTES:
        raise ApiError(413, "render_too_large", "A rendered thumbnail can be up to 4 MB.")
    target = _rendered(item)
    temporary = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_bytes(data)
        try:
            clean = thumbs.make(temporary, RENDER_EDGE)
        except Exception:
            raise ApiError(400, "invalid_image", "The rendered thumbnail is not a readable image.") from None
        temporary.write_bytes(clean)
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
    return {"thumb": True}


def thumbnail(pack_id: str, item_id: str, width: int) -> tuple[Path | bytes, str]:
    item = find(pack_id, item_id)
    bucket = thumbs.bucket_for(width)
    source = item["preview"]
    if source is None and item["mediaKind"] == "model" and _rendered(item).is_file():
        source = _rendered(item)
    still = source is not None or (item["mediaKind"] == "image" and item["path"].suffix.lower() in STILL_EXT)
    if source is None and still:
        source = item["path"]
    if not still and item["mediaKind"] != "video":
        return thumbs.placeholder(item["mediaKind"], bucket), media.BRIEF
    cached = _thumb_dir() / f"{_stem(item)}_{bucket}.webp"
    if cached.is_file() and cached.stat().st_size > 0:
        return cached, media.FOREVER
    try:
        data = thumbs.make(source, bucket) if still else thumbs.poster(item["path"], item["seconds"], bucket)
    except Exception as exc:
        log.warning("starter thumbnail for %s could not be made (%s)", item["uid"], exc)
        data = None
    if data is None:
        return thumbs.placeholder(item["mediaKind"], bucket), media.BRIEF
    temporary = cached.with_name(f".{cached.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_bytes(data)
        os.replace(temporary, cached)
    except OSError:
        return data, media.BRIEF
    finally:
        temporary.unlink(missing_ok=True)
    return cached, media.FOREVER


def credit_for(item: dict) -> dict:
    pack = _pack(item["pack"])
    return {
        "licence": pack["licence"], "author": pack["author"], "sourceUrl": pack["sourceUrl"], "version": pack["version"],
        "retrieved": pack["retrieved"], "licenceEvidence": pack["licenceEvidence"], "pack": pack["id"], "packName": pack["name"],
        "item": item["id"], "itemName": item["name"], "from": "formcraft starter library",
        **({"sourcePage": item["sourcePage"]} if item["sourcePage"] else {}),
    }


def _import_credited(item: dict, extra: dict | None = None) -> dict:
    added, _ = media.import_path(item["path"])
    current = (media.get(added["id"]) or added).get("meta") or {}
    credit = credit_for(item) | (extra or {})
    return media.update(added["id"], meta={**current, "credit": credit})


def add_to_library(pack_id: str, item_id: str) -> dict:
    item = find(pack_id, item_id)
    maps: dict[str, str] = {}
    for role, uid in item["maps"].items():
        part = load()["items"].get(uid)
        if part is not None and part is not item and part["path"].is_file():
            maps[role] = _import_credited(part, {"material": item["name"], "map": role})["id"]
    return _import_credited(item, {"material": item["name"], "map": "color", "maps": maps} if maps else None)
