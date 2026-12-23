from __future__ import annotations

import asyncio
import json
import re
import secrets
import shutil
from pathlib import Path

from app.core import config, db, durable
from app.core.errors import ApiError
from app.services import form_link, jobs

KIND = "garment-fit"
BUNDLED = Path(__file__).resolve().parents[1] / "garments"
SAMPLES = {"tshirt": "T-shirt", "shorts": "Shorts", "trousers": "Trousers", "skirt": "Skirt", "dress": "Dress"}
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
MAX_PATTERN = 64 << 20
MAX_WORN = 12
SETTLE_SECONDS = 6
BUSY = "formfabric_has_project"


def _told(key: str) -> list:
    try:
        rows = json.loads((BUNDLED / "passed.json").read_text(encoding="utf-8")).get(key)
    except (OSError, ValueError, AttributeError):
        return []
    return rows if isinstance(rows, list) else []


def pairs() -> list[dict]:
    return [row for row in _told("pairs") if isinstance(row, dict) and row.get("crossings") == 0 and isinstance(row.get("wear"), list)]


def passed() -> list[dict]:
    rows = _told("passed")
    whole = [row for row in rows if isinstance(row, dict) and all(isinstance(row.get(key), str) for key in ("garment", "base", "name", "part"))]
    return [row for row in whole if row.get("crossings") == 0 and (BUNDLED / f"{row['garment']}-{row['base']}.fcg").is_file()]


def _bundled() -> list[dict]:
    out: dict[str, dict] = {}
    for row in passed():
        kept = out.setdefault(row["garment"], {"id": row["garment"], "name": row["name"], "part": row["part"], "color": row.get("color"), "bases": [], "from": row.get("from")})
        kept["bases"].append(row["base"])
    return list(out.values())


def _own() -> list[dict]:
    rows = []
    for path in sorted(config.subdir("garments").glob("*.json")):
        row = durable.read_json(path, {})
        if isinstance(row, dict) and row.get("id") == path.stem and path.with_suffix(".fcg").is_file():
            rows.append(row)
    return sorted(rows, key=lambda row: str(row.get("createdAt") or ""))


def items() -> list[dict]:
    out = [{"id": row["id"], "name": row["name"], "bases": row["bases"], "own": False, "from": row.get("from"), "color": row["color"]} for row in _bundled()]
    return out + [{"id": row["id"], "name": row["name"], "bases": [row["base"]], "own": True, "from": "FormFabric"} for row in _own()]


def outfit(base: str) -> list[str]:
    fits = [row for row in _bundled() if base in row["bases"]]
    here = {row["id"] for row in fits}
    pair = next((list(row["wear"]) for row in pairs() if row.get("base") == base and here.issuperset(row["wear"])), None)
    return pair or [row["id"] for row in fits if row["part"] == "full"][:1]


def clean(wear: list[str]) -> list[str]:
    known = {row["id"] for row in items()}
    out = [garment for garment in dict.fromkeys(wear) if garment in known or garment not in SAMPLES]
    missing = next((garment for garment in out if garment not in known), None)
    if missing is not None:
        raise ApiError(404, "garment_not_found", "That garment is not on this computer. Fit it again, or take it off.")
    if len(out) > MAX_WORN:
        raise ApiError(400, "too_many_garments", f"A character can wear up to {MAX_WORN} garments.")
    return out


def worn(wear: list[str], base: str) -> list[dict]:
    rows = {row["id"]: row for row in items()}
    out = []
    for garment in wear:
        row = rows[garment]
        if base not in row["bases"]:
            continue
        if row["own"]:
            path = str(config.subdir("garments") / f"{garment}.fcg")
        else:
            path = str(BUNDLED / f"{garment}-{base}.fcg")
        out.append({"path": path, "name": row["name"], "color": row.get("color")})
    return out


def remove(garment: str) -> list[dict]:
    if not ID_RE.match(garment) or garment not in {row["id"] for row in _own()}:
        raise ApiError(404, "garment_not_found", "There is no garment of yours with that id.")
    folder = config.subdir("garments")
    (folder / f"{garment}.json").unlink(missing_ok=True)
    (folder / f"{garment}.fcg").unlink(missing_ok=True)
    return items()


def app_state() -> dict:
    app = form_link.FormApp("formfabric")
    health = app.health()
    return {"open": health is not None, "version": (health or {}).get("version")}


def keep_pattern(data: bytes, name: str) -> str:
    if not data or len(data) > MAX_PATTERN:
        raise ApiError(400, "bad_pattern", "Choose a FormFabric project (.ffbrc) of up to 64 MB.")
    if not name.lower().endswith(".ffbrc"):
        raise ApiError(400, "bad_pattern", "That is not a FormFabric project (.ffbrc).")
    token = secrets.token_hex(8)
    folder = config.subdir("garments") / ".patterns"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{token}.ffbrc").write_bytes(data)
    return token


def start(base: str, sliders: dict, name: str, sample: str | None, pattern: str | None, replace: bool) -> dict:
    from app.services import bodies

    bodies.engine()
    spec = bodies.spec_of(base, sliders, [])
    if (sample is None) == (pattern is None) or (sample is not None and sample not in SAMPLES):
        raise ApiError(400, "invalid_request", f"Choose one sample ({', '.join(SAMPLES)}) or one pattern.")
    if pattern is not None and not re.fullmatch(r"[0-9a-f]{16}", pattern):
        raise ApiError(400, "invalid_request", "That pattern is not known.")
    if db.one("SELECT id FROM jobs WHERE kind = ? AND status IN ('queued', 'running') LIMIT 1", (KIND,)) is not None:
        raise ApiError(409, "garment_busy", "Another garment is being fitted. Wait for it to finish.")
    app = form_link.FormApp("formfabric")
    try:
        health = app.ready()
        history = app.call(health, "history_list", {}, form_link.QUICK)
    except form_link.LinkError as err:
        raise ApiError(409, "formfabric_closed", str(err)) from None
    if int(history.get("steps") or 0) > 0 and not replace:
        raise ApiError(409, BUSY, "FormFabric has a project open, and fitting a garment replaces it. Save it in FormFabric first.")
    title = (name or SAMPLES.get(sample or "", "Garment")).strip()[:60] or "Garment"
    job = jobs.create(
        kind=KIND, title=f"Fit {title}", provider=None, model=None, subscriber_id=None,
        payload={"base": base, "sliders": spec["sliders"], "name": title, "sample": sample, "pattern": pattern}, timeout_sec=1800,
    )
    return {"job": job, "jobId": job["id"]}


def _drape(ctx: jobs.JobContext) -> str:
    from app.services import bodies

    payload = ctx.payload
    app = form_link.FormApp("formfabric")
    health = app.ready()
    folder = app.folder(health) / "Agent" / "FormCraft" / secrets.token_hex(6)
    folder.mkdir(parents=True, exist_ok=True)

    def step(share: float, stage: str) -> None:
        if ctx.cancel_flag.is_set():
            raise asyncio.CancelledError()
        ctx.record("stage", stage)
        ctx.progress(share)

    pattern = config.subdir("garments") / ".patterns" / f"{payload['pattern']}.ffbrc" if payload.get("pattern") else None
    try:
        step(0.05, "body")
        spec = bodies.spec_of(payload["base"], payload["sliders"], [])
        body = folder / "body.glb"
        body.write_bytes(bodies.bare(spec))
        step(0.1, "asking")
        if pattern is not None:
            project = folder / "garment.ffbrc"
            shutil.copyfile(pattern, project)
            app.call(health, "file_open", {"path": str(project)})
        else:
            app.call(health, "file_new")
        for held in app.call(health, "body_list", {}, form_link.QUICK).get("bodies") or []:
            if isinstance(held, dict) and isinstance(held.get("id"), int):
                app.call(health, "body_remove", {"id": held["id"]})
        app.call(health, "body_import", {"path": str(body), "name": "FormCraft character"})
        step(0.25, "draping")
        if pattern is None:
            app.call(health, "sample_load", {"name": payload["sample"], "force": True, "particle_distance": 14})
        app.call(health, "sim_reset")
        app.call(health, "sim_settle", {"max_seconds": SETTLE_SECONDS}, 900.0)
        step(0.85, "bringing")
        cloth = folder / "drape.glb"
        app.call(health, "export_run", {"format": "glb", "path": str(cloth)})
        if not cloth.is_file():
            raise jobs.JobError("formfabric", "FormFabric said it exported the garment, but the file is not there.")
        fitted, found = bodies.fit(spec, cloth.read_bytes(), payload["name"])
        ctx.record("check", found)
        if found["crossings"]:
            raise jobs.JobError("skin_shows", f"The body comes through this garment in {found['posesCrossed']} of {found['poses']} poses, first of all in {found['worst']}, so it was not kept. Make it wider there in FormFabric and fit it again.")
    except form_link.LinkError as err:
        raise jobs.JobError("formfabric", str(err)) from None
    except ApiError as err:
        raise jobs.JobError(err.code, err.message) from None
    except OSError as err:
        raise jobs.JobError("disk", f"The garment could not be written: {err.strerror or 'disk error'}.") from None
    finally:
        shutil.rmtree(folder, ignore_errors=True)
        if pattern is not None:
            pattern.unlink(missing_ok=True)
    garment = f"own-{secrets.token_hex(5)}"
    store = config.subdir("garments")
    (store / f"{garment}.fcg").write_bytes(fitted)
    durable.write_json(store / f"{garment}.json", {"id": garment, "name": payload["name"], "base": payload["base"], "createdAt": db.now_iso()}, indent=None, keep_backup=False)
    return garment


class FitRunner(jobs.Runner):
    kind = KIND
    lane = "remote"
    resumable = False
    max_attempts = 1
    auto_download = False

    def validate(self, payload: dict) -> None:
        if not isinstance(payload.get("base"), str) or not isinstance(payload.get("sliders"), dict):
            raise jobs.JobError("invalid_input", "payload needs a base and its sliders.")

    async def run(self, ctx: jobs.JobContext) -> None:
        ctx.record("garment", await asyncio.to_thread(_drape, ctx))


def register() -> None:
    jobs.register(FitRunner())
