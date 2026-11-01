from __future__ import annotations

import os
import re
import struct
from dataclasses import dataclass
from pathlib import Path

KINDS = ("image", "video", "audio", "model", "splat", "other")
HEAD_BYTES = 65536

MIMES = {
    "png": "image/png", "jpg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "bmp": "image/bmp",
    "tiff": "image/tiff", "ico": "image/x-icon", "avif": "image/avif", "heic": "image/heic",
    "mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm", "mkv": "video/x-matroska",
    "avi": "video/x-msvideo", "mpg": "video/mpeg", "flv": "video/x-flv", "wmv": "video/x-ms-wmv",
    "3gp": "video/3gpp", "ogv": "video/ogg",
    "mp3": "audio/mpeg", "wav": "audio/wav", "flac": "audio/flac", "ogg": "audio/ogg", "m4a": "audio/mp4",
    "aac": "audio/aac", "aiff": "audio/aiff", "amr": "audio/amr",
    "glb": "model/gltf-binary", "gltf": "model/gltf+json", "obj": "model/obj", "stl": "model/stl",
    "usdz": "model/vnd.usdz+zip", "fbx": "application/octet-stream", "ply": "application/octet-stream",
    "dae": "model/vnd.collada+xml", "usd": "application/octet-stream", "usda": "application/octet-stream",
    "splat": "application/octet-stream", "spz": "application/octet-stream", "ksplat": "application/octet-stream", "sog": "application/octet-stream",
}
INLINE_KINDS = frozenset({"image", "video", "audio", "model"})
UNSAFE_EXTENSIONS = frozenset({
    "exe", "dll", "so", "dylib", "bat", "cmd", "com", "scr", "msi", "app", "sh", "command", "ps1", "vbs", "jar", "apk", "dmg", "pkg", "lnk", "reg", "pif", "cpl",
})
ISO_AUDIO = (b"M4A ", b"M4B ", b"M4P ", b"F4A ")
ISO_IMAGE = (b"avif", b"avis", b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1")


@dataclass(frozen=True)
class Detected:
    kind: str
    ext: str
    mime: str


def _make(kind: str, ext: str) -> Detected:
    return Detected(kind, ext, MIMES.get(ext, "application/octet-stream"))


def _extension(name: str) -> str:
    suffix = os.path.splitext(name)[1].lower().lstrip(".")
    return suffix if re.fullmatch(r"[a-z0-9]{1,8}", suffix) else ""


def _printable(sample: bytes) -> bool:
    if not sample:
        return False
    text = sum(1 for b in sample if b in (9, 10, 13) or 32 <= b < 127 or b >= 128)
    return text / len(sample) > 0.97 and b"\x00" not in sample


def _ply(head: bytes) -> Detected:
    end = head.find(b"end_header")
    header = head[: end if end > 0 else 8192].decode("latin-1", "replace")
    if "f_dc_0" in header or ("opacity" in header and "scale_0" in header and "rot_0" in header):
        return _make("splat", "ply")
    return _make("model", "ply")


def _iso_bmff(head: bytes) -> Detected:
    brand = head[8:12]
    if brand in ISO_AUDIO:
        return _make("audio", "m4a")
    if brand in ISO_IMAGE:
        return _make("image", "avif" if brand in (b"avif", b"avis") else "heic")
    if brand == b"qt  ":
        return _make("video", "mov")
    if brand.startswith(b"3g"):
        return _make("video", "3gp")
    return _make("video", "mp4")


def _ogg(head: bytes) -> Detected:
    probe = head[:512]
    if b"theora" in probe:
        return _make("video", "ogv")
    return _make("audio", "ogg")


def _mpeg_audio(head: bytes) -> Detected | None:
    if len(head) < 4 or head[0] != 0xFF or head[1] & 0xE0 != 0xE0:
        return None
    if head[1] & 0xF6 == 0xF0:
        return _make("audio", "aac")
    version, layer = (head[1] >> 3) & 3, (head[1] >> 1) & 3
    if version != 1 and layer != 0 and head[2] >> 4 != 0xF:
        return _make("audio", "mp3")
    return None


def _ascii_fbx(head: bytes) -> bool:
    lead = head.lstrip(b"\xef\xbb\xbf \t\r\n")
    if lead.startswith(b"; FBX ") and b"project file" in lead[:64]:
        return True
    return lead.startswith(b";") and b"\nFBXHeaderExtension:" in head[:8192] and _printable(head[:4096])


def detect(head: bytes, name: str, size: int) -> Detected:
    ext = _extension(name)
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return _make("image", "png")
    if head.startswith(b"\xff\xd8\xff"):
        return _make("image", "jpg")
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return _make("image", "gif")
    if head[:4] == b"RIFF" and len(head) >= 12:
        form = head[8:12]
        if form == b"WEBP":
            return _make("image", "webp")
        if form == b"WAVE":
            return _make("audio", "wav")
        if form == b"AVI ":
            return _make("video", "avi")
    if head[:2] == b"BM" and len(head) >= 18 and struct.unpack("<I", head[14:18])[0] in (12, 40, 52, 56, 64, 108, 124):
        return _make("image", "bmp")
    if head[:4] in (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+"):
        return _make("image", "tiff")
    if head[:4] == b"\x00\x00\x01\x00" and len(head) >= 6 and 1 <= struct.unpack("<H", head[4:6])[0] <= 256:
        return _make("image", "ico")
    if len(head) >= 12 and head[4:8] == b"ftyp":
        return _iso_bmff(head)
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return _make("video", "webm" if b"webm" in head[:64] else "mkv")
    if head[:4] == b"OggS":
        return _ogg(head)
    if head[:4] == b"fLaC":
        return _make("audio", "flac")
    if head[:3] == b"ID3":
        return _make("audio", "mp3")
    if head[:4] == b"FORM" and head[8:12] in (b"AIFF", b"AIFC"):
        return _make("audio", "aiff")
    if head[:5] == b"#!AMR":
        return _make("audio", "amr")
    if head[:3] == b"FLV" and head[3:4] == b"\x01":
        return _make("video", "flv")
    if head[:4] == b"\x30\x26\xb2\x75":
        return _make("video", "wmv")
    if head[:4] == b"\x00\x00\x01\xba":
        return _make("video", "mpg")
    if head[:4] == b"glTF":
        return _make("model", "glb")
    if head.startswith(b"Kaydara FBX Binary"):
        return _make("model", "fbx")
    if _ascii_fbx(head):
        return _make("model", "fbx")
    if head[:4] in (b"ply\n", b"ply\r"):
        return _ply(head)
    if head.startswith(b"PXR-USDC"):
        return _make("model", "usd")
    if head.startswith(b"#usda"):
        return _make("model", "usda")
    if head.lstrip()[:5].lower() == b"solid" and b"facet" in head[:2048].lower():
        return _make("model", "stl")
    if b"<COLLADA" in head[:2048]:
        return _make("model", "dae")
    if head.lstrip()[:1] == b"{" and b'"asset"' in head[:8192] and b'"version"' in head[:8192]:
        return _make("model", "gltf")
    if head[:2] == b"\x1f\x8b" and ext == "spz":
        return _make("splat", "spz")
    if head[:4] == b"PK\x03\x04" and ext == "usdz":
        return _make("model", "usdz")
    if head[:4] == b"PK\x03\x04" and ext == "sog":
        return _make("splat", "sog")
    mpeg = _mpeg_audio(head)
    if mpeg is not None:
        return mpeg
    if ext == "splat" and size > 0 and size % 32 == 0:
        return _make("splat", "splat")
    if ext == "ksplat":
        return _make("splat", "ksplat")
    if ext == "stl" and len(head) >= 84 and size == 84 + 50 * struct.unpack("<I", head[80:84])[0]:
        return _make("model", "stl")
    if ext == "obj" and _printable(head[:4096]) and re.search(rb"^(v|vn|vt|f|o|g|mtllib|usemtl)[ \t]", head[:8192], re.M):
        return _make("model", "obj")
    return Detected("other", ext or "bin", "application/octet-stream")


def library_extension(detected: Detected) -> str:
    return detected.ext if detected.kind != "other" else "bin"


def _box_header(f, limit: int):
    start = f.tell()
    raw = f.read(8)
    if len(raw) < 8:
        return None
    size, kind = struct.unpack(">I4s", raw)
    header = 8
    if size == 1:
        extra = f.read(8)
        if len(extra) < 8:
            return None
        size, header = struct.unpack(">Q", extra)[0], 16
    elif size == 0:
        size = limit - start
    if size < header or start + size > limit:
        return None
    return kind, start, size, header


def iso_info(path: Path) -> tuple[float | None, int | None, int | None]:
    duration = width = height = None
    try:
        with open(path, "rb") as f:
            total = os.fstat(f.fileno()).st_size
            moov = None
            f.seek(0)
            while True:
                box = _box_header(f, total)
                if box is None:
                    break
                kind, start, size, header = box
                if kind == b"moov":
                    moov = (start + header, start + size)
                    break
                f.seek(start + size)
            if moov is None:
                return None, None, None
            f.seek(moov[0])
            while f.tell() < moov[1]:
                box = _box_header(f, moov[1])
                if box is None:
                    break
                kind, start, size, header = box
                if kind == b"mvhd" and duration is None:
                    body = f.read(min(size - header, 40))
                    if body and body[0] == 1 and len(body) >= 32:
                        scale, length = struct.unpack(">IQ", body[20:32])
                    elif len(body) >= 20:
                        scale, length = struct.unpack(">II", body[12:20])
                    else:
                        scale = length = 0
                    if scale and length and length < (1 << 62):
                        duration = round(length / scale, 3)
                elif kind == b"trak" and width is None:
                    found = _track_size(f, start + header, start + size)
                    if found:
                        width, height = found
                f.seek(start + size)
    except (OSError, struct.error):
        return duration, width, height
    return duration, width, height


def _track_size(f, begin: int, end: int) -> tuple[int, int] | None:
    f.seek(begin)
    while f.tell() < end:
        box = _box_header(f, end)
        if box is None:
            return None
        kind, start, size, header = box
        if kind == b"tkhd":
            body = f.read(min(size - header, 96))
            offset = 88 if body and body[0] == 1 else 76
            if len(body) >= offset + 8:
                w, h = struct.unpack(">II", body[offset : offset + 8])
                if w >> 16 and h >> 16:
                    return w >> 16, h >> 16
            return None
        f.seek(start + size)
    return None


def wav_duration(path: Path) -> float | None:
    try:
        with open(path, "rb") as f:
            total = os.fstat(f.fileno()).st_size
            if f.read(4) != b"RIFF":
                return None
            f.seek(12)
            rate = 0
            while f.tell() + 8 <= total:
                chunk, size = struct.unpack("<4sI", f.read(8))
                if chunk == b"fmt " and size >= 12:
                    rate = struct.unpack("<I", f.read(12)[8:12])[0]
                    f.seek(size - 12, os.SEEK_CUR)
                elif chunk == b"data":
                    length = min(size, total - f.tell())
                    return round(length / rate, 3) if rate else None
                else:
                    f.seek(size, os.SEEK_CUR)
                if size % 2:
                    f.seek(1, os.SEEK_CUR)
    except (OSError, struct.error):
        return None
    return None


def flac_duration(path: Path) -> float | None:
    try:
        with open(path, "rb") as f:
            raw = f.read(42)
    except OSError:
        return None
    if len(raw) < 42 or raw[:4] != b"fLaC" or raw[4] & 0x7F != 0:
        return None
    data = raw[8:42]
    rate = (data[10] << 12) | (data[11] << 4) | (data[12] >> 4)
    samples = ((data[13] & 0x0F) << 32) | int.from_bytes(data[14:18], "big")
    return round(samples / rate, 3) if rate and samples else None


def media_info(path: Path, detected: Detected) -> tuple[int | None, int | None, float | None]:
    if detected.kind == "image":
        return (*image_size(path), None)
    if detected.ext in ("mp4", "mov", "3gp", "m4a"):
        duration, width, height = iso_info(path)
        return width, height, duration
    if detected.ext == "wav":
        return None, None, wav_duration(path)
    if detected.ext == "flac":
        return None, None, flac_duration(path)
    return None, None, None


def image_size(path: Path) -> tuple[int | None, int | None]:
    try:
        from PIL import Image

        Image.MAX_IMAGE_PIXELS = 400_000_000
        with Image.open(path) as image:
            width, height = image.size
            try:
                orientation = image.getexif().get(0x0112)
            except Exception:
                orientation = None
            if orientation in (5, 6, 7, 8):
                width, height = height, width
            return int(width), int(height)
    except Exception:
        return None, None
