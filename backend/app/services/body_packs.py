from __future__ import annotations

import asyncio
import json
import os
import shutil
import tarfile
import tempfile
import threading
from pathlib import Path

from app.core import config, db
from app.core.errors import ApiError
from app.services import jobs, pack

KIND = "body-pack-install"
RECORDS = Path(__file__).resolve().parents[1] / "bodypacks"
PACKS = {
    "meshes": {
        "library": "form3d-basemeshes",
        "name": "Blender base meshes",
        "description": "Realistic and stylized adult bodies, heads, hands, feet, a skull and a skeleton.",
        "credit": "Human Base Meshes by Blender Studio, CC0 1.0: Dan Ulrich, Julien Kaspar, Paul Kotelevets and Tonatiuh de San Julián",
    },
    "groom": {
        "library": "form3d-groom",
        "name": "Hair library",
        "description": "24 hairstyles, 12 brow and 8 lash styles, grown on each head.",
        "credit": "Hairstyles, brows and lashes by NodeAgentc, Inc. (Apache-2.0)",
    },
    "bodies": {
        "library": "form3d-bodies",
        "name": "Adjustable bodies",
        "description": "The Momentum Human Rig and MakeHuman bodies, with 30 body sliders and face shapes.",
        "credit": "Momentum Human Rig by Meta (Apache-2.0) and MakeHuman base mesh, rig and targets from MPFB2 (CC0)",
    },
    "gnm": {
        "library": "form3d-gnm",
        "name": "GNM head",
        "description": "Google's head model, with 66 face shapes, its own eyes, teeth and tongue, for the adjustable bodies.",
        "credit": "GNM Head, Copyright 2026 Google LLC, Apache-2.0; tongue adapted from meshes Copyright (c) 2022 Salvador Medina, MIT",
    },
    "poses": {
        "library": "form3d-poses",
        "name": "Pose library",
        "description": "37 full body, hand, face, eye and mouth poses.",
        "credit": "Poses: Ellie Pose Library v2.0.0 by Blender Studio (https://studio.blender.org/projects/sprite-fright/ellie/), copyright Blender Foundation, CC-BY (the source names no version; licence: https://creativecommons.org/licenses/by/4.0/); retargeted onto our bodies by NodeAgentc, Inc.",
        "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
    },
    "ellie": {
        "library": "form3d-ellie",
        "name": "Ellie",
        "description": "The character from Sprite Fright, clothed, with 39 clips and two hairstyles.",
        "credit": "Ellie from Sprite Fright, (c) Blender Foundation / Blender Studio, CC-BY; converted to glTF and given a bodysuit by NodeAgentc, Inc.",
        "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
    },
    "motion": {
        "library": "form3d-motion",
        "name": "Motion library",
        "description": "471 motions to walk, sit, talk, reach and react, made to fit each character.",
        "credit": "Motion from the Microsoft Rocketbox Avatar library, copyright 2020 Microsoft (MIT)",
    },
}
WITH = {"meshes": ("groom",), "bodies": ("groom",)}
LOCAL = "FORM3D_PACKS"
STAMP = ".pack-sha256"
CHUNK = 1 << 20

_records: dict[str, dict] = {}


def record(name: str) -> dict:
    found = PACKS.get(name)
    if found is None:
        raise ApiError(404, "body_pack_not_found", f"There is no character pack called {name[:40]}. The packs are {', '.join(PACKS)}.")
    held = _records.get(name)
    if held is None:
        rows = sorted(RECORDS.glob(f"{found['library']}-*.json"))
        try:
            held = json.loads(rows[-1].read_text(encoding="utf-8"))
            if not pack.host_ok(held["url"]) or not pack.SHA_RE.match(held["sha256"]) or not held["asset"].endswith(".tar") or not isinstance(held["bytes"], int):
                raise ValueError("record")
        except (IndexError, KeyError, TypeError, OSError, ValueError):
            raise ApiError(500, "body_pack_record", f"The record of the {found['name'].lower()} pack that ships with formcraft could not be read.") from None
        _records[name] = held
    return held


def _root() -> Path:
    return config.subdir("bodies")


def _top(held: dict) -> str:
    return held["asset"][: -len(".tar")]


def folder(name: str) -> Path | None:
    held = record(name)
    where = _root() / _top(held)
    try:
        return where if (where / STAMP).read_text(encoding="utf-8").strip() == held["sha256"] else None
    except OSError:
        return None


def need(name: str) -> Path:
    where = folder(name)
    if where is None:
        raise ApiError(409, "body_pack_missing", f"The {PACKS[name]['name'].lower()} pack is not installed. It is one download of about {record(name)['bytes'] >> 20} MB.")
    return where


def _active(name: str) -> dict | None:
    rows = db.many("SELECT id FROM jobs WHERE kind = ? AND status IN ('queued', 'running') ORDER BY seq DESC", (KIND,))
    found = (jobs.get(row["id"]) for row in rows)
    return next((job for job in found if job and job["payload"].get("packId") == name), None)


def status() -> list[dict]:
    out = []
    for name, about in PACKS.items():
        held = record(name)
        job = _active(name)
        out.append({
            "id": name, "name": about["name"], "description": about["description"], "credit": about["credit"], "licenceUrl": about.get("licenceUrl"),
            "version": held["version"], "bytes": held["bytes"], "installed": folder(name) is not None, "job": job,
        })
    return out


def start_install(name: str) -> dict:
    held = record(name)
    if folder(name) is not None:
        raise ApiError(409, "body_pack_installed", f"The {PACKS[name]['name'].lower()} pack is already installed.")
    active = _active(name)
    if active is not None:
        return {"job": active, "jobId": active["id"], "existing": True}
    want = held["bytes"] * 2 + pack.SPACE_MARGIN
    free = shutil.disk_usage(config.data_dir()).free
    if want > free:
        raise ApiError(409, "disk_full", f"The pack needs about {want >> 20} MB of free space while it installs and this drive has {free >> 20} MB.")
    job = jobs.create(
        kind=KIND, title=f"Install {PACKS[name]['name'].lower()}", provider=None, model=None, subscriber_id=None,
        payload={"packId": name, "bytesTotal": held["bytes"]}, timeout_sec=pack.JOB_TIMEOUT_SEC,
    )
    for other in WITH.get(name, ()):
        if folder(other) is None and _active(other) is None:
            start_install(other)
    return {"job": job, "jobId": job["id"], "existing": False}


def remove(name: str) -> list[dict]:
    held = record(name)
    if _active(name) is not None:
        raise ApiError(409, "body_pack_busy", "That pack is being installed. Cancel the install first.")
    where = _root() / _top(held)
    if where.is_dir():
        (where / STAMP).unlink(missing_ok=True)
        shutil.rmtree(where, ignore_errors=True)
    return status()


def _local(held: dict) -> Path | None:
    raw = os.environ.get(LOCAL, "").strip()
    found = Path(raw).expanduser() / held["asset"] if raw else None
    return found if found is not None and found.is_file() else None


def _copy(source: Path, target: Path, cancel: threading.Event) -> None:
    with source.open("rb") as src, target.open("wb") as out:
        for block in iter(lambda: src.read(CHUNK), b""):
            if cancel.is_set():
                raise asyncio.CancelledError()
            out.write(block)


def _unpack(archive: Path, held: dict) -> None:
    top = _top(held)
    root = _root()
    staging = Path(tempfile.mkdtemp(prefix=".unpack-", dir=root))
    try:
        with tarfile.open(archive, "r:") as tar:
            members = tar.getmembers()
            for member in members:
                parts = member.name.split("/")
                if parts[0] != top or ".." in parts or not (member.isfile() or member.isdir()):
                    raise jobs.JobError("invalid_archive", f"The pack holds {member.name[:80]}, which is outside its own folder, so nothing was installed.")
            tar.extractall(staging, members=members, filter="data")
        (staging / top / STAMP).write_text(held["sha256"] + "\n", encoding="utf-8")
        where = root / top
        if where.exists():
            shutil.rmtree(where)
        os.replace(staging / top, where)
    except (tarfile.TarError, OSError) as err:
        raise jobs.JobError("disk", f"The pack could not be unpacked: {getattr(err, 'strerror', None) or err.__class__.__name__}.") from None
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def _prune(name: str) -> None:
    keep = _top(record(name))
    for old in _root().glob(f"{PACKS[name]['library']}-*"):
        if old.is_dir() and old.name != keep:
            shutil.rmtree(old, ignore_errors=True)


class BodyPackRunner(jobs.Runner):
    kind = KIND
    lane = "remote"
    resumable = True
    max_attempts = 1
    auto_download = False

    def validate(self, payload: dict) -> None:
        if payload.get("packId") not in PACKS:
            raise jobs.JobError("invalid_input", f"payload.packId must be one of {', '.join(PACKS)}.")

    async def run(self, ctx: jobs.JobContext) -> None:
        name = ctx.payload["packId"]
        held = record(name)
        root = _root() / ".downloads"
        root.mkdir(parents=True, exist_ok=True)
        entry = {"id": held["asset"], "path": held["asset"], "url": held["url"], "sha256": held["sha256"], "bytes": held["bytes"], "bundled": False, "title": PACKS[name]["name"]}
        archive = root / held["asset"]
        meter = pack.Meter(ctx, held["bytes"], 1)
        partial = pack.part_path(archive)
        meter.done = partial.stat().st_size if partial.is_file() else 0
        meter.begin(entry, 1, meter.done)
        source = _local(held)
        if source is not None:
            await asyncio.to_thread(_copy, source, archive, ctx.cancel_flag)
        if not archive.is_file() or not await asyncio.to_thread(pack.verify, entry, root, ctx.cancel_flag):
            if source is not None:
                raise jobs.JobError("bad_hash", f"{held['asset']} in {LOCAL} does not match its checksum, so it was not installed.")
            try:
                await pack.download_file(entry, root, meter, ctx.cancel_flag, [])
            except pack.PackError as err:
                raise jobs.JobError(err.code, err.message.replace("starter pack", "character pack")) from None
        meter.stage = "verifying"
        meter.emit(True)
        await asyncio.to_thread(_unpack, archive, held)
        archive.unlink(missing_ok=True)
        await asyncio.to_thread(_prune, name)
        meter.stage = "done"
        meter.finish(entry)


def register() -> None:
    jobs.register(BodyPackRunner())
