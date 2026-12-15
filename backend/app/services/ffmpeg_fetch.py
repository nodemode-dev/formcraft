from __future__ import annotations

import contextlib
import hashlib
import logging
import os
import platform
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.request
from pathlib import Path
from typing import Callable, NamedTuple

from app.services import events
from app.services.ffmpeg_record import FILES, RELEASE

SOURCE = "https://github.com/nodemode-dev/formcut-binaries/releases/download"
DOCUMENTS = ("LGPL-2.1.txt", "THIRD-PARTY-NOTICES.txt", "ffmpeg-licence.json")
FAMILY_FOLDER = "formcut-binaries"
SIBLINGS = ("formcut", "formencoder")
MAX_ARCHIVE = 300 << 20
NO_WINDOW = 0x08000000 if os.name == "nt" else 0

log = logging.getLogger("formcraft.ffmpeg")

_downloading = threading.Event()
_guard = threading.Lock()
_checked: dict[tuple, str | None] = {}


class Found(NamedTuple):
    ffmpeg: Path
    ffprobe: Path | None
    source: str
    version: str
    libs: tuple[Path, ...]


def on_android() -> bool:
    return os.environ.get("FORMCRAFT_PLATFORM") == "android" or sys.platform == "android"


def host_triple() -> str:
    arch = "aarch64" if platform.machine().lower() in ("arm64", "aarch64") else "x86_64"
    if on_android():
        return f"{arch}-linux-android"
    if sys.platform == "darwin":
        return f"{arch}-apple-darwin"
    if os.name == "nt":
        return f"{arch}-pc-windows-msvc"
    return f"{arch}-unknown-linux-gnu"


def base_dir() -> Path:
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support"
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local")
    xdg = os.environ.get("XDG_DATA_HOME", "")
    return Path(xdg) if os.path.isabs(xdg) else home / ".local" / "share"


def shared_folder() -> Path:
    return base_dir() / FAMILY_FOLDER / f"ffmpeg-{RELEASE}"


def source() -> str:
    base = os.environ.get("FORMCRAFT_FFMPEG_RELEASE") or f"{SOURCE}/ffmpeg-{RELEASE}"
    return f"{base.rstrip('/')}/ffmpeg-lgpl-{RELEASE}-{host_triple()}.tar.gz"


def _names(program: str) -> tuple[str, ...]:
    if on_android():
        return (f"lib{program}.so",)
    suffix = ".exe" if os.name == "nt" else ""
    return f"{program}{suffix}", f"{program}-{host_triple()}{suffix}"


def _program(folder: Path, program: str) -> Path | None:
    for name in _names(program):
        path = folder / name
        if path.is_file():
            return path
    return None


def _libs(folder: Path) -> tuple[Path, ...]:
    if os.name != "nt":
        return ()
    return tuple(sorted(d for d in folder.glob("lib-*") if d.is_dir()))


def run_env(libs: tuple[Path, ...]) -> dict[str, str] | None:
    if not libs:
        return None
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join([*map(str, libs), env.get("PATH", "")])
    return env


def _version(path: Path, libs: tuple[Path, ...]) -> str | None:
    try:
        info = path.stat()
    except OSError:
        return None
    key = (str(path), info.st_mtime_ns, info.st_size)
    with _guard:
        if key in _checked:
            return _checked[key]
    version = None
    try:
        done = subprocess.run(
            [str(path), "-version"], capture_output=True, text=True, timeout=15, stdin=subprocess.DEVNULL, env=run_env(libs), creationflags=NO_WINDOW, check=False
        )
        match = re.match(r"ffmpeg version (\S+)", done.stdout) if done.returncode == 0 else None
        version = match.group(1) if match else None
    except (OSError, subprocess.SubprocessError):
        version = None
    with _guard:
        _checked[key] = version
    return version


def _in_folder(folder: Path) -> Found | None:
    ffmpeg = _program(folder, "ffmpeg")
    if ffmpeg is None:
        return None
    libs = _libs(folder)
    version = _version(ffmpeg, libs)
    if version is None:
        return None
    return Found(ffmpeg, _program(folder, "ffprobe"), "shared", version, libs)


def _on_path() -> Found | None:
    exe = shutil.which("ffmpeg")
    if not exe:
        return None
    ffmpeg = Path(exe)
    version = _version(ffmpeg, ())
    if version is None:
        return None
    beside = ffmpeg.with_name(_names("ffprobe")[0])
    probe = beside if beside.is_file() else shutil.which("ffprobe")
    return Found(ffmpeg, Path(probe) if probe else None, "path", version, ())


def _family_folders() -> list[Path]:
    root = base_dir() / FAMILY_FOLDER
    pinned = root / f"ffmpeg-{RELEASE}"
    try:
        others = [d for d in root.glob("ffmpeg-*") if d.is_dir() and d != pinned]
    except OSError:
        others = []
    others.sort(key=lambda d: [int(n) for n in re.findall(r"\d+", d.name)], reverse=True)
    return [pinned, *others]


def locate() -> Found | None:
    from app.services import binaries

    return binaries.locate()


def _locate_family() -> Found | None:
    for folder in _family_folders():
        found = _in_folder(folder)
        if found:
            return found
    found = _on_path()
    if found:
        return found
    for name in SIBLINGS:
        found = _in_folder(base_dir() / name / "ffmpeg")
        if found:
            return found
    return None


def downloading() -> bool:
    return _downloading.is_set()


def status() -> dict:
    found = locate()
    return {
        "available": found is not None,
        "version": found.version if found else None,
        "source": found.source if found else "none",
        "downloading": downloading(),
    }


def _plain_names(where: Path) -> None:
    for program in ("ffmpeg", "ffprobe"):
        plain, tripled = (where / name for name in _names(program))
        if plain.exists() or plain.is_symlink() or not tripled.is_file():
            continue
        with contextlib.suppress(OSError):
            if os.name != "nt":
                plain.symlink_to(tripled.name)
            else:
                try:
                    os.link(tripled, plain)
                except OSError:
                    shutil.copy2(tripled, plain)


def _tls() -> ssl.SSLContext:
    cafile = os.environ.get("SSL_CERT_FILE", "")
    if cafile and os.path.isfile(cafile):
        return ssl.create_default_context(cafile=cafile)
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def _download(url: str, target: Path) -> None:
    if not url.lower().startswith(("https://", "http://")):
        raise ValueError("the ffmpeg download address must be http or https")
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=_tls()))
    total = 0
    with opener.open(url, timeout=60) as response, target.open("wb") as out:
        for chunk in iter(lambda: response.read(1 << 20), b""):
            total += len(chunk)
            if total > MAX_ARCHIVE:
                raise ValueError("the ffmpeg download is larger than expected")
            out.write(chunk)


def _digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _root(unpacked: Path, first: str) -> Path:
    for hit in unpacked.rglob(Path(first).name):
        candidate = hit
        for _ in Path(first).parts:
            candidate = candidate.parent
        if (candidate / first).is_file():
            return candidate
    raise ValueError(f"the archive has no {first}")


def _install(archive: Path, pins: tuple[tuple[str, str], ...], where: Path) -> None:
    if not hasattr(tarfile, "data_filter"):
        raise ValueError("this Python cannot unpack the download safely")
    where.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=where.parent) as scratch:
        unpacked = Path(scratch) / "archive"
        with tarfile.open(archive) as bundle:
            bundle.extractall(unpacked, filter="data")
        root = _root(unpacked, pins[0][0])
        for path, digest in pins:
            if not (root / path).is_file() or _digest(root / path) != digest:
                raise ValueError(f"{path} does not match the record, so nothing was installed")
        staged = Path(scratch) / "staged"
        for path, _ in pins:
            (staged / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(root / path, staged / path)
            if os.name != "nt" and "/" not in path:
                (staged / path).chmod(0o755)
        for name in DOCUMENTS:
            if (root / name).is_file():
                shutil.copy2(root / name, staged / name)
        if not where.exists():
            with contextlib.suppress(OSError):
                os.replace(staged, where)
    if not _program(where, "ffmpeg"):
        raise ValueError(f"ffmpeg could not be placed in {where}")


def fetch() -> Path:
    triple = host_triple()
    pins = FILES.get(triple)
    if not pins:
        raise ValueError(f"no ffmpeg build is recorded for {triple}")
    where = shared_folder()
    with tempfile.TemporaryDirectory() as scratch:
        archive = Path(scratch) / "ffmpeg.tar.gz"
        _download(source(), archive)
        _install(archive, pins, where)
    _plain_names(where)
    return where


def auto_enabled() -> bool:
    if on_android():
        return False
    flag = os.environ.get("FORMCRAFT_FFMPEG_AUTO", "")
    if flag in ("0", "1"):
        return flag == "1"
    return bool(getattr(sys, "frozen", False))


def _tell(ready: Callable[[], None] | None) -> None:
    if ready is None:
        return
    try:
        ready()
    except Exception:
        log.warning("work waiting for ffmpeg could not finish", exc_info=True)


def _run(ready: Callable[[], None] | None) -> None:
    done = False
    try:
        from app.services import binaries

        where = binaries.fetch()
        log.info("ffmpeg %s ready in %s", RELEASE, where)
        done = True
    except Exception as error:
        log.warning("ffmpeg %s could not be fetched: %s", RELEASE, error, exc_info=not isinstance(error, ValueError))
        detail = str(error) if isinstance(error, ValueError) else "the download did not complete"
        events.warn(f"formcraft could not install ffmpeg, so video and audio previews stay basic ({detail}).")
    finally:
        _downloading.clear()
    if done:
        _tell(ready)


def start(ready: Callable[[], None] | None = None) -> None:
    if locate():
        _tell(ready)
        return
    if not auto_enabled():
        return
    with _guard:
        if _downloading.is_set():
            return
        _downloading.set()
    threading.Thread(target=_run, args=(ready,), name="ffmpeg-fetch", daemon=True).start()
