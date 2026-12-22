#!/usr/bin/env python3
"""Take finished garments from a folder into backend/app/garments: `python setup/garments.py FOLDER [garment ...]`.

FOLDER holds passed.json and one folder of .glb files for each base. A garment is taken when its row there has no
crossings and it has none here either; one that is listed there as not offered is taken out again. A new person wears a top over a bottom only after a line under
"pairs" ({"base", "wear": [bottom, top], "crossings": 0}) is written by hand, once the two were tried together; a
garment that is taken in again takes its pairs out. The character packs have to be in the data folder (FORMCRAFT_DATA_DIR).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.core import durable  # noqa: E402
from app.services import bodies, garments  # noqa: E402

BASES = {
    "body-female-realistic": "blender-female", "body-male-realistic": "blender-male",
    "body-female-stylized": "stylized-female", "body-male-stylized": "stylized-male",
    "mhr-female": "mhr", "mhr-male": "mhr", "mpfb2-female": "mpfb2", "mpfb2-male": "mpfb2",
}
NAMES = {
    "shorts": ("Shorts", "bottom", [0.035, 0.05, 0.085]), "trousers": ("Trousers", "bottom", [0.05, 0.055, 0.065]),
    "skirt": ("Skirt", "bottom", [0.12, 0.05, 0.08]), "tshirt": ("T-shirt", "top", [0.6, 0.57, 0.52]),
    "tank": ("Tank top", "top", [0.6, 0.57, 0.52]), "dress": ("Dress", "full", [0.3, 0.07, 0.08]),
}
CLEAR = ("drawn_crossings", "visible_skin")


def take(folder: Path, row: dict) -> dict | None:
    garment, base = str(row.get("garment")), BASES.get(str(row.get("folder")))
    if garment not in NAMES or base is None or any(row.get(key) != 0 for key in CLEAR):
        print(f"left out: {row.get('garment')} on {row.get('folder')}, its row does not say it passed")
        return None
    glb = (folder / row["folder"] / f"{garment}.glb").read_bytes()
    name, part, color = NAMES[garment]
    fitted, found = bodies.fit(bodies.spec_of(base, row.get("sliders") or {}, []), glb, name)
    if found["crossings"]:
        print(f"left out: {garment} on {base}, {found['crossings']} crossings in {found['posesCrossed']} of {found['poses']} poses")
        return None
    (garments.BUNDLED / f"{garment}-{base}.fcg").write_bytes(fitted)
    print(f"taken: {garment} on {base}, no crossings in {found['poses']} poses")
    return {"garment": garment, "base": base, "name": name, "part": part, "color": color, "crossings": 0, "poses": found["poses"], "from": "FormFabric", "gate": row}


def main(folder: Path, only: list[str]) -> int:
    told = json.loads((folder / "passed.json").read_text(encoding="utf-8"))
    given = told["passed"]
    kept = {(row["garment"], row["base"]): row for row in garments.passed()}
    for row in told.get("not_offered") or []:
        garment, base = row.get("garment"), BASES.get(str(row.get("folder")))
        if kept.pop((garment, base), None):
            (garments.BUNDLED / f"{garment}-{base}.fcg").unlink(missing_ok=True)
            print(f"taken out: {garment} on {base}, it is not offered any more")
    taken: set[tuple[str, str]] = set()
    for row in given:
        if (only and row.get("garment") not in only) or (row.get("garment"), BASES.get(str(row.get("folder")))) in taken:
            continue
        took = take(folder, row)
        if took:
            kept[took["garment"], took["base"]] = took
            taken.add((took["garment"], took["base"]))
    order = list(NAMES)
    rows = sorted(kept.values(), key=lambda row: (order.index(row["garment"]), row["base"]))
    here = {(row["garment"], row["base"]) for row in rows}
    pairs = [row for row in garments.pairs() if all((garment, row["base"]) in here for garment in row["wear"])]
    pairs = [row for row in pairs if not any((garment, row["base"]) in taken for garment in row["wear"])]
    durable.write_json(garments.BUNDLED / "passed.json", {"passed": rows, "pairs": pairs}, keep_backup=False)
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    raise SystemExit(main(Path(sys.argv[1]).resolve(), sys.argv[2:]))
