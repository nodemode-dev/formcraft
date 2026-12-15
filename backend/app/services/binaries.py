from __future__ import annotations

import hashlib
import logging
import os
import sys
import tempfile
import threading
from pathlib import Path
from typing import NamedTuple

from app.core import config
from app.services import ffmpeg_fetch
from app.services.ffmpeg_record import FILES, RELEASE

log = logging.getLogger("formcraft.binaries")

RELEASES = (
    "https://github.com/nodemode-dev/formai-binaries/releases/download",
    "https://github.com/nodemode-dev/formcut-binaries/releases/download",
)
MIRRORS = ("FORMCRAFT_FFMPEG_RELEASE", "FORMCUT_FFMPEG_RELEASE")
DIR_ENV = "FORMCRAFT_FFMPEG_DIR"
DOCUMENTS = ("LGPL-2.1.txt", "THIRD-PARTY-NOTICES.txt")

_guard = threading.Lock()
_digests: dict[tuple, str] = {}
_last_error: dict[str, str | None] = {"fetch": None}


class Resolved(NamedTuple):
    found: ffmpeg_fetch.Found
    folder: Path
    origin: str
    verified: bool | None
    documents: bool


def bundled_folders() -> list[Path]:
    places: list[Path] = []
    explicit = os.environ.get(DIR_ENV, "").strip()
    if explicit:
        places.append(Path(explicit))
    if getattr(sys, "frozen", False):
        here = Path(sys.executable).resolve().parent
        places += [here, here / "binaries", here / "ffmpeg", here.parent / "Resources" / "binaries", here.parent / "Resources" / "ffmpeg", here.parent / "lib" / "formcraft" / "ffmpeg"]
    places.append(config.REPO_DIR / "src-tauri" / "binaries")
    return places


def _candidates() -> list[tuple[str, Path | None]]:
    out: list[tuple[str, Path | None]] = [("bundled", f) for f in bundled_folders()]
    out += [("shared", f) for f in ffmpeg_fetch._family_folders()]
    out.append(("system", None))
    out += [("sibling", ffmpeg_fetch.base_dir() / name / "ffmpeg") for name in ffmpeg_fetch.SIBLINGS]
    return out


def _digest(path: Path) -> str | None:
    try:
        info = path.stat()
    except OSError:
        return None
    key = (str(path), info.st_mtime_ns, info.st_size)
    with _guard:
        if key in _digests:
            return _digests[key]
    h = hashlib.sha256()
    try:
        with path.open("rb") as handle:
            for block in iter(lambda: handle.read(1 << 20), b""):
                h.update(block)
    except OSError:
        return None
    value = h.hexdigest()
    with _guard:
        _digests[key] = value
    return value


def verify(folder: Path) -> bool | None:
    pins = FILES.get(ffmpeg_fetch.host_triple())
    if not pins:
        return None
    named = [(folder / path, digest) for path, digest in pins]
    if not named[0][0].is_file():
        return None
    return all(path.is_file() and _digest(path) == digest for path, digest in named)


def _in(folder: Path, origin: str) -> Resolved | None:
    found = ffmpeg_fetch._in_folder(folder)
    if found is None:
        return None
    found = found._replace(source=origin)
    return Resolved(found, folder, origin, verify(folder), all((folder / d).is_file() for d in DOCUMENTS))


def resolve() -> Resolved | None:
    for origin, folder in _candidates():
        if folder is None:
            found = ffmpeg_fetch._on_path()
            if found:
                return Resolved(found._replace(source="system"), found.ffmpeg.parent, "system", None, False)
            continue
        hit = _in(folder, origin)
        if hit:
            if hit.verified is False:
                log.info("ffmpeg in %s differs from the family record; it is used as the person placed it", folder)
            return hit
    return None


def locate() -> ffmpeg_fetch.Found | None:
    hit = resolve()
    if hit is None:
        return None
    return hit.found._replace(source="shared" if hit.verified else hit.origin)


def sources() -> list[str]:
    triple = ffmpeg_fetch.host_triple()
    mirror = next((os.environ[name] for name in MIRRORS if os.environ.get(name, "").strip()), "")
    bases = [mirror] if mirror else [f"{base}/ffmpeg-{RELEASE}" for base in RELEASES]
    return [f"{base.rstrip('/')}/ffmpeg-lgpl-{RELEASE}-{triple}.tar.gz" for base in bases]


def fetch() -> Path:
    if ffmpeg_fetch.on_android():
        raise ValueError("on Android FFmpeg comes inside the app and nothing is downloaded; this build of formcraft does not carry it")
    pins = FILES.get(ffmpeg_fetch.host_triple())
    if not pins:
        raise ValueError(f"no ffmpeg build is recorded for {ffmpeg_fetch.host_triple()}")
    where = ffmpeg_fetch.shared_folder()
    failures: list[str] = []
    for url in sources():
        try:
            with tempfile.TemporaryDirectory() as scratch:
                archive = Path(scratch) / "ffmpeg.tar.gz"
                ffmpeg_fetch._download(url, archive)
                ffmpeg_fetch._install(archive, pins, where)
        except (OSError, ValueError) as error:
            failures.append(f"{url} ({error})")
            continue
        ffmpeg_fetch._plain_names(where)
        return where
    raise ValueError("ffmpeg could not be installed from " + "; ".join(failures))


def _fetch_thread() -> None:
    try:
        fetch()
        _last_error["fetch"] = None
    except Exception as error:
        _last_error["fetch"] = str(error)[:400]
        log.warning("ffmpeg fetch failed: %s", error)
    finally:
        ffmpeg_fetch._downloading.clear()


def start_fetch() -> bool:
    if resolve() is not None:
        return False
    with ffmpeg_fetch._guard:
        if ffmpeg_fetch._downloading.is_set():
            return True
        ffmpeg_fetch._downloading.set()
    threading.Thread(target=_fetch_thread, name="binaries-fetch", daemon=True).start()
    return True


def recheck() -> None:
    with _guard:
        _digests.clear()
    with ffmpeg_fetch._guard:
        ffmpeg_fetch._checked.clear()


def status() -> dict:
    hit = resolve()
    base = {
        "release": RELEASE,
        "triple": ffmpeg_fetch.host_triple(),
        "downloading": ffmpeg_fetch.downloading(),
        "downloadFrom": sources(),
        "lastError": _last_error["fetch"],
    }
    if hit is None:
        return {**base, "available": False, "source": "none", "version": None, "ffmpeg": None, "ffprobe": None, "verified": None, "licenceTexts": False}
    return {
        **base,
        "available": True,
        "source": hit.origin,
        "version": hit.found.version,
        "ffmpeg": str(hit.found.ffmpeg),
        "ffprobe": str(hit.found.ffprobe) if hit.found.ffprobe else None,
        "folder": str(hit.folder),
        "verified": hit.verified,
        "licenceTexts": hit.documents,
    }
