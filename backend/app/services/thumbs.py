from __future__ import annotations

import io
import logging
import time
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

from app.services import ffmpeg_run

log = logging.getLogger("formcraft.thumbs")

BUCKETS = (64, 96, 128, 192, 256, 384, 512, 768, 1024)
MIN_WIDTH = 64
MAX_WIDTH = 1024
DEFAULT_WIDTH = 256
QUALITY = 80
BACKGROUND = (58, 61, 68)
GLYPH = (170, 175, 184)
SCALE = 4


def bucket_for(width: int) -> int:
    width = min(MAX_WIDTH, max(MIN_WIDTH, width))
    for size in BUCKETS:
        if size >= width:
            return size
    return MAX_WIDTH


def _flatten(image: Image.Image) -> Image.Image:
    if image.mode in ("I;16", "I;16L", "I;16B", "I"):
        return image.point(lambda value: value * (1 / 256)).convert("L").convert("RGB")
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        return image.convert("RGBA")
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def make(path: Path, width: int) -> bytes:
    Image.MAX_IMAGE_PIXELS = 400_000_000
    with Image.open(path) as image:
        if image.format == "JPEG":
            image.draft("RGB", (width * 2, width * 4))
        orientation = image.getexif().get(0x0112)
        if orientation and orientation != 1:
            image = ImageOps.exif_transpose(image)
        image.thumbnail((width, width * 2), Image.Resampling.LANCZOS)
        flat = _flatten(image)
        out = io.BytesIO()
        flat.save(out, "WEBP", quality=QUALITY, method=4)
        return out.getvalue()


POSTER_FRACTION = 0.1
POSTER_CAP = 3.0
UNREADABLE_RETRY = 600.0
UNREADABLE_LIMIT = 4096
_unreadable: dict[str, float] = {}


def poster_time(duration: float | None) -> float:
    if not duration or duration <= 0:
        return 0.0
    return min(duration * POSTER_FRACTION, POSTER_CAP)


def poster(path: Path, duration: float | None, width: int) -> bytes | None:
    key = str(path)
    if not ffmpeg_run.available() or time.monotonic() < _unreadable.get(key, 0.0):
        return None
    raw = ffmpeg_run.frame(path, poster_time(duration), width)
    if raw is None:
        if len(_unreadable) >= UNREADABLE_LIMIT:
            _unreadable.clear()
        _unreadable[key] = time.monotonic() + UNREADABLE_RETRY
        log.warning("no frame could be read from %s; a placeholder is shown", path.name)
        return None
    with Image.open(io.BytesIO(raw)) as image:
        image.load()
        image.thumbnail((width, width * 2), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        _flatten(image).save(out, "WEBP", quality=QUALITY, method=4)
        return out.getvalue()


def _glyph(draw: ImageDraw.ImageDraw, kind: str, size: int) -> None:
    u = size / 100
    line = max(2, int(3 * u))

    def box(x0, y0, x1, y1):
        return [x0 * u, y0 * u, x1 * u, y1 * u]

    if kind == "video":
        draw.rounded_rectangle(box(22, 28, 78, 72), radius=6 * u, outline=GLYPH, width=line)
        draw.polygon([(43 * u, 40 * u), (43 * u, 60 * u), (60 * u, 50 * u)], fill=GLYPH)
    elif kind == "audio":
        for index, top in enumerate((44, 32, 22, 36, 46)):
            x = (28 + index * 11) * u
            draw.rounded_rectangle([x, top * u, x + 6 * u, (100 - top) * u], radius=3 * u, fill=GLYPH)
    elif kind == "model":
        cx, cy = 50 * u, 50 * u
        ring = [(cx, cy - 26 * u), (cx + 23 * u, cy - 13 * u), (cx + 23 * u, cy + 13 * u), (cx, cy + 26 * u), (cx - 23 * u, cy + 13 * u), (cx - 23 * u, cy - 13 * u)]
        draw.polygon(ring, outline=GLYPH, width=line)
        draw.line([ring[5], (cx, cy), ring[1]], fill=GLYPH, width=line)
        draw.line([(cx, cy), ring[3]], fill=GLYPH, width=line)
    elif kind == "splat":
        for x, y, r in ((36, 40, 9), (58, 34, 6), (64, 56, 10), (42, 62, 7), (50, 48, 4), (30, 56, 4)):
            draw.ellipse(box(x - r, y - r, x + r, y + r), outline=GLYPH, width=line)
    elif kind == "image":
        draw.rounded_rectangle(box(24, 28, 76, 72), radius=5 * u, outline=GLYPH, width=line)
        draw.ellipse(box(56, 36, 66, 46), fill=GLYPH)
        draw.line([(26 * u, 68 * u), (44 * u, 50 * u), (54 * u, 60 * u), (62 * u, 54 * u), (74 * u, 66 * u)], fill=GLYPH, width=line)
    else:
        draw.polygon([(30 * u, 24 * u), (58 * u, 24 * u), (72 * u, 38 * u), (72 * u, 76 * u), (30 * u, 76 * u)], outline=GLYPH, width=line)
        draw.line([(58 * u, 24 * u), (58 * u, 38 * u), (72 * u, 38 * u)], fill=GLYPH, width=line)
        for y in (50, 60, 68):
            draw.line([(38 * u, y * u), (64 * u, y * u)], fill=GLYPH, width=line)


@lru_cache(maxsize=64)
def placeholder(kind: str, width: int) -> bytes:
    big = width * SCALE
    canvas = Image.new("RGB", (big, big), BACKGROUND)
    _glyph(ImageDraw.Draw(canvas), kind, big)
    out = io.BytesIO()
    canvas.resize((width, width), Image.Resampling.LANCZOS).save(out, "WEBP", quality=QUALITY, method=4)
    return out.getvalue()
