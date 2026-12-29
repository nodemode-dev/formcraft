from __future__ import annotations

from pathlib import Path

from PIL import Image

from app.core import config
from app.services import form_patina, media

ROLES = {"albedo": "color", "normal": "normal", "roughness": "roughness", "metallic": "metalness"}


def unavailable() -> str:
    return "FormMaterials cannot be downloaded on Android." if config.is_android() else ""


def _credit(made: dict) -> dict:
    return {"from": "patina", "author": "Made with FormMaterials", "version": form_patina.VERSION, "sourceUrl": form_patina.HOMEPAGE, "recipe": made.get("recipe")}


def _keep(path: Path, name: str, credit: dict) -> dict:
    added, _ = media.import_path(path)
    current = (media.get(added["id"]) or added).get("meta") or {}
    return media.update(added["id"], name=name, meta={**current, "credit": credit})


def _black(path: Path) -> bool:
    with Image.open(path) as picture:
        return picture.convert("L").getextrema()[1] < 4


def add_material(made: dict) -> dict:
    """Adds a material's maps to the library as one material: the colour picture, which knows the other maps' ids."""
    wide = made["size_m"][0] if isinstance(made["size_m"], (list, tuple)) else made["size_m"]
    credit = _credit(made) | {"material": made["title"], **({"sizeM": wide} if wide else {})}
    maps = {}
    for channel, role in ROLES.items():
        if channel == "albedo" or channel not in made["maps"]:
            continue
        path = Path(made["folder"]) / made["maps"][channel]
        if role == "metalness" and _black(path):
            continue
        maps[role] = _keep(path, f"{made['title']} {role}.png", credit | {"map": role})["id"]
    return _keep(Path(made["folder"]) / made["maps"]["albedo"], f"{made['title']}.png", credit | {"map": "color", "maps": maps})


def add_shape(made: dict) -> dict:
    worn = f" {round(made['wear'] * 100)}% worn" if made["wear"] else ""
    return _keep(Path(made["path"]), f"{made['title']}{worn}.glb", _credit(made) | {"model": made["title"], "sizeM": made["size_m"]})
