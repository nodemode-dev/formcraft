from __future__ import annotations

from app.catalogue import vocab

MIME_NAMES = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/webp": "WebP",
    "image/gif": "GIF",
    "image/avif": "AVIF",
    "image/heic": "HEIC",
    "video/mp4": "MP4",
    "video/quicktime": "MOV",
    "video/webm": "WebM",
    "audio/mpeg": "MP3",
    "audio/wav": "WAV",
    "audio/x-wav": "WAV",
    "audio/flac": "FLAC",
    "audio/ogg": "Ogg",
    "audio/mp4": "M4A",
    "audio/aac": "AAC",
    "model/gltf-binary": "GLB",
    "model/gltf+json": "glTF",
    "model/obj": "OBJ",
    "model/stl": "STL",
    "application/vnd.autodesk.fbx": "FBX",
    "model/vnd.usdz+zip": "USDZ",
}


def cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def a_an(noun: str) -> str:
    return ("an " if noun[:1].lower() in "aeiou" else "a ") + noun


def one(name: str) -> str:
    return vocab.INPUTS.get(name, {}).get("one", name)


def many(name: str) -> str:
    return vocab.INPUTS.get(name, {}).get("many", name)


def option_label(opt_or_key) -> str:
    if isinstance(opt_or_key, dict):
        if opt_or_key.get("custom") and isinstance(opt_or_key.get("label"), str):
            return opt_or_key["label"]
        return vocab.OPTIONS.get(opt_or_key.get("key"), str(opt_or_key.get("key")))
    return vocab.OPTIONS.get(opt_or_key, str(opt_or_key))


def number(value) -> str:
    if isinstance(value, float) and value == int(value):
        return str(int(value))
    return str(value)


def show(key: str, value) -> str:
    if isinstance(value, bool):
        return "on" if value else "off"
    text = number(value)
    if key == "durationSec":
        return f"{text} s"
    return text


def quote(name: str) -> str:
    text = name if len(name) <= 40 else name[:37] + "..."
    return f"'{text}'"


def mime_name(mime: str) -> str:
    base = (mime or "").split(";")[0].strip().lower()
    if base in MIME_NAMES:
        return MIME_NAMES[base]
    sub = base.split("/", 1)[-1]
    return (sub[2:] if sub.startswith("x-") else sub).upper() or "unknown"


def join_or(items: list[str]) -> str:
    unique = list(dict.fromkeys(items))
    if len(unique) <= 1:
        return "".join(unique)
    return ", ".join(unique[:-1]) + " or " + unique[-1]
