from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from app.core import config
from app.core.errors import ApiError
from app.services import projects

STUDIOS = ("scene", "canvas", "board", "edit")
ID_PATTERN = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
COVER_TYPES = {".webp": "image/webp", ".png": "image/png"}
MAX_INDEX_BYTES = 1 << 20


def _candidates() -> list[Path]:
    found: list[Path] = []
    raw = os.environ.get("FORMCRAFT_DEMOS_DIR", "").strip()
    if raw:
        found.append(Path(raw).expanduser())
    if getattr(sys, "frozen", False):
        bundled = getattr(sys, "_MEIPASS", "")
        if bundled:
            found.append(Path(bundled) / "demos")
        exe = Path(sys.executable).resolve().parent
        found += [exe.parent / "demos", exe.parent / "Resources" / "demos", exe / "demos", exe.parent / "lib" / "FormCraft" / "demos", exe.parent / "lib" / "formcraft" / "demos"]
    found.append(config.REPO_DIR / "assets" / "demos")
    return found


def root() -> Path | None:
    for path in _candidates():
        if (path / "demos.json").is_file():
            return path
    return None


def _inside(base: Path, rel) -> Path | None:
    if not isinstance(rel, str) or not rel or rel.startswith(("/", "\\")) or "\\" in rel:
        return None
    try:
        target = (base / rel).resolve()
        target.relative_to(base.resolve())
    except (ValueError, OSError):
        return None
    return target if target.is_file() else None


def _entries() -> list[tuple[dict, Path, Path | None]]:
    base = root()
    if base is None:
        return []
    index = base / "demos.json"
    try:
        if index.stat().st_size > MAX_INDEX_BYTES:
            return []
        raw = json.loads(index.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    out: list[tuple[dict, Path, Path | None]] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not ID_PATTERN.fullmatch(item["id"]) or item.get("studio") not in STUDIOS:
            continue
        file = _inside(base, item.get("file"))
        if file is None or file.suffix.lower() != projects.EXTENSION:
            continue
        cover = _inside(base, item.get("cover"))
        if cover is not None and cover.suffix.lower() not in COVER_TYPES:
            cover = None
        shows = [s for s in item.get("shows", []) if isinstance(s, str)] if isinstance(item.get("shows"), list) else []
        minutes = item.get("minutes") if isinstance(item.get("minutes"), int) and item["minutes"] > 0 else 2
        view = {
            "id": item["id"],
            "title": str(item.get("title") or item["id"])[:120],
            "blurb": str(item.get("blurb") or "")[:300],
            "studio": item["studio"],
            "minutes": minutes,
            "shows": shows[:12],
            "cover": f"/api/demos/{item['id']}/cover" if cover is not None else None,
        }
        out.append((view, file, cover))
    return out


def _find(demo_id: str) -> tuple[dict, Path, Path | None]:
    for entry in _entries():
        if entry[0]["id"] == demo_id:
            return entry
    raise ApiError(404, "demo_not_found", "No demo with that id.")


def catalogue() -> dict:
    return {"demos": [view for view, _, _ in _entries()]}


def cover(demo_id: str) -> tuple[Path, str]:
    _, _, path = _find(demo_id)
    if path is None:
        raise ApiError(404, "cover_not_found", "This demo has no cover.")
    return path, COVER_TYPES[path.suffix.lower()]


def open_copy(demo_id: str) -> dict:
    view, file, _ = _find(demo_id)
    try:
        stream = open(file, "rb")
    except OSError:
        raise ApiError(500, "demo_unreadable", f"formcraft cannot read the {view['title']} demo.") from None
    with stream:
        made = projects.import_stream(stream, origin=None, fallback=view["title"])
    return {**made, "demo": view["id"]}
