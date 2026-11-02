from __future__ import annotations

import logging
import math
import os
import struct
import threading
import wave
import zlib
from pathlib import Path
from typing import Callable

from app.core import config
from app.core.errors import ApiError
from app.services import media

log = logging.getLogger("formcraft.sounds")

SR = 44100
VERSION = "v1"
MAX_LIMIT = 100
TWO_PI = 2.0 * math.pi
CATEGORIES = (("hits", "Hits"), ("whooshes", "Whooshes"), ("risers", "Risers"), ("clicks", "Clicks"), ("tones", "Tones"), ("ambience", "Ambience"))
_write = threading.Lock()


class Noise:
    def __init__(self, seed: int) -> None:
        self.state = (seed & 0xFFFFFFFF) or 1

    def next(self) -> float:
        s = self.state
        s ^= (s << 13) & 0xFFFFFFFF
        s ^= s >> 17
        s ^= (s << 5) & 0xFFFFFFFF
        self.state = s
        return s / 2147483648.0 - 1.0


def _alpha(cutoff: float) -> float:
    return 1.0 - math.exp(-TWO_PI * max(10.0, cutoff) / SR)


def _filtered(n: int, rng: Noise, cutoff: Callable[[float], float], gain: Callable[[float], float], band: bool = True) -> list[float]:
    a1 = a2 = 0.0
    out = []
    for i in range(n):
        t = i / SR
        k = _alpha(cutoff(t))
        x = rng.next()
        a1 += k * (x - a1)
        a2 += k * (a1 - a2)
        out.append(((a1 - a2) * 6.0 if band else a2 * 1.5) * gain(t))
    return out


def _thud(n: int, rng: Noise) -> list[float]:
    ph, out = 0.0, []
    for i in range(n):
        t = i / SR
        ph += TWO_PI * (45 + 90 * math.exp(-t * 22)) / SR
        out.append(math.sin(ph) * math.exp(-t * 6))
    return out


def _impact(n: int, rng: Noise) -> list[float]:
    ph, low, out = 0.0, 0.0, []
    for i in range(n):
        t = i / SR
        ph += TWO_PI * (28 + 42 * math.exp(-t * 9)) / SR
        low += 0.08 * (rng.next() - low)
        out.append(math.sin(ph) * math.exp(-t * 3.2) * 0.9 + low * math.exp(-t * 14) * 2.2)
    return out


def _clang(n: int, rng: Noise) -> list[float]:
    ratios = (1.0, 2.76, 5.4, 8.93, 13.3)
    out = []
    for i in range(n):
        t = i / SR
        out.append(sum(math.sin(TWO_PI * 620 * r * t) * math.exp(-t * (3 + k * 1.5)) / (k + 1) for k, r in enumerate(ratios)))
    return out


def _pop(n: int, rng: Noise) -> list[float]:
    ph, prev, out = 0.0, 0.0, []
    for i in range(n):
        t = i / SR
        x = rng.next()
        hi, prev = x - prev, x
        ph += TWO_PI * (200 + 700 * math.exp(-t * 60)) / SR
        out.append(hi * 0.5 * math.exp(-t * 70) + math.sin(ph) * math.exp(-t * 35))
    return out


def _sweep(span: float, low: float, high: float, shape: float) -> Callable[[int, Noise], list[float]]:
    def make(n: int, rng: Noise) -> list[float]:
        return _filtered(
            n, rng, lambda t: low + (high - low) * math.sin(math.pi * min(1.0, t / span)) ** 2,
            lambda t: math.sin(math.pi * min(1.0, t / span)) ** shape,
        )

    return make


def _swell(n: int, rng: Noise) -> list[float]:
    span = n / SR
    return _filtered(n, rng, lambda t: 250 + 2400 * (t / span) ** 2, lambda t: (t / span) ** 2 * (1.0 if t < span * 0.85 else (span - t) / (span * 0.15)))


def _down(n: int, rng: Noise) -> list[float]:
    return _filtered(n, rng, lambda t: 200 + 5800 * math.exp(-t * 2.2), lambda t: math.exp(-t * 1.1) * min(1.0, t / 0.02))


def _tension(n: int, rng: Noise) -> list[float]:
    span, ph, ph2, low, out = n / SR, 0.0, 0.0, 0.0, []
    for i in range(n):
        t = i / SR
        f = 200 * (8.0 ** (t / span))
        ph += TWO_PI * f / SR
        ph2 += TWO_PI * f * 1.498 / SR
        low += _alpha(300 + 3500 * (t / span)) * (rng.next() - low)
        out.append((math.sin(ph) * 0.6 + math.sin(ph2) * 0.3 + low * 0.8) * (t / span) ** 1.5)
    return out


def _build(n: int, rng: Noise) -> list[float]:
    span = n / SR
    return _filtered(n, rng, lambda t: 200 * (40.0 ** (t / span)), lambda t: (t / span) ** 2, band=False)


def _climb(n: int, rng: Noise) -> list[float]:
    span, ph, out = n / SR, 0.0, []
    for i in range(n):
        t = i / SR
        ph += TWO_PI * (110 + 770 * t / span) / SR
        out.append((math.sin(ph) + 0.5 * math.sin(2 * ph) + 0.25 * math.sin(3 * ph)) * (0.15 + 0.85 * t / span))
    return out


def _pulses(n: int, rng: Noise) -> list[float]:
    span, beat, ph, out = n / SR, 0.0, 0.0, []
    for i in range(n):
        t = i / SR
        beat += (2 + 14 * (t / span) ** 2) / SR
        frac = beat - math.floor(beat)
        ph += TWO_PI * 220 / SR
        out.append((math.sin(ph) + 0.4 * math.sin(2 * ph)) * math.exp(-frac * 9) * (0.3 + 0.7 * t / span))
    return out


def _click(rng: Noise, n: int, at: float, tone: float, hard: float, level: float = 1.0) -> list[float]:
    out = [0.0] * n
    start = int(at * SR)
    prev = 0.0
    for j in range(min(n - start, 2000)):
        t = j / SR
        x = rng.next()
        hi, prev = x - prev, x
        out[start + j] = (hi * 0.5 * math.exp(-t * hard) + math.sin(TWO_PI * tone * t) * math.exp(-t * hard * 0.6)) * level
    return out


def _mix(parts: list[list[float]]) -> list[float]:
    return [sum(values) for values in zip(*parts)]


def _tap(n: int, rng: Noise) -> list[float]:
    return _click(rng, n, 0.04, 380, 220)


def _switch(n: int, rng: Noise) -> list[float]:
    return _mix([_click(rng, n, 0.02, 1500, 380), _click(rng, n, 0.14, 950, 300, 0.8)])


def _ticktock(n: int, rng: Noise) -> list[float]:
    return _mix([_click(rng, n, 0.03 + 0.5 * k, 1800 if k % 2 == 0 else 1200, 420, 1.0 if k % 2 == 0 else 0.8) for k in range(4)])


def _key(n: int, rng: Noise) -> list[float]:
    return _mix([_click(rng, n, 0.02, 700, 260), _click(rng, n, 0.11, 520, 320, 0.45)])


def _bell(base: float, ratios: tuple, decay: float, at: float = 0.0) -> Callable[[int, Noise], list[float]]:
    def make(n: int, rng: Noise) -> list[float]:
        start = int(at * SR)
        out = [0.0] * n
        for i in range(start, n):
            t = (i - start) / SR
            out[i] = sum(math.sin(TWO_PI * base * r * t) * math.exp(-t * decay * (1 + k * 0.7)) / (1 + k) for k, r in enumerate(ratios))
        return out

    return make


def _chime(n: int, rng: Noise) -> list[float]:
    return _bell(880, (1.0, 2.0, 3.01, 4.2), 1.3)(n, rng)


def _ding(n: int, rng: Noise) -> list[float]:
    return _mix([_bell(659.25, (1.0, 2.0, 3.0), 2.4)(n, rng), _bell(987.77, (1.0, 2.0, 3.0), 2.2, 0.12)(n, rng)])


def _beeps(n: int, rng: Noise) -> list[float]:
    out = []
    for i in range(n):
        t = i / SR
        phase = t % 0.25
        gate = 1.0 if t < 0.65 and phase < 0.15 else 0.0
        env = gate * min(1.0, phase / 0.005, (0.15 - phase) / 0.005) if gate else 0.0
        out.append(math.sin(TWO_PI * 1000 * t) * max(0.0, env))
    return out


def _pad(n: int, rng: Noise) -> list[float]:
    span = n / SR
    out = []
    for i in range(n):
        t = i / SR
        env = min(1.0, t / 1.2, (span - t) / 1.5)
        v = sum(math.sin(TWO_PI * f * t) for f in (220.0, 220.0 * 1.004, 329.6)) + 0.3 * math.sin(TWO_PI * 440.4 * t) + 0.15 * math.sin(TWO_PI * 660 * t)
        out.append(v * env * (0.85 + 0.15 * math.sin(TWO_PI * 0.3 * t)))
    return out


def _room(n: int, rng: Noise) -> list[float]:
    brown, out = 0.0, []
    for i in range(n):
        t = i / SR
        brown = brown * 0.995 + rng.next() * 0.06
        out.append(brown * 2.0 + math.sin(TWO_PI * 60 * t) * 0.02)
    return out


def _wind(n: int, rng: Noise) -> list[float]:
    return _filtered(
        n, rng, lambda t: 450 + 350 * math.sin(TWO_PI * 0.13 * t) + 250 * math.sin(TWO_PI * 0.31 * t + 1.0),
        lambda t: 0.7 + 0.3 * math.sin(TWO_PI * 0.21 * t + 0.5), band=False,
    )


def _hum(n: int, rng: Noise) -> list[float]:
    out = []
    for i in range(n):
        t = i / SR
        tremolo = 0.8 + 0.2 * math.sin(TWO_PI * 0.25 * t)
        out.append((math.sin(TWO_PI * 55 * t) + 0.6 * math.sin(TWO_PI * 110.3 * t) + 0.3 * math.sin(TWO_PI * 165 * t)) * tremolo)
    return out


def _rain(n: int, rng: Noise) -> list[float]:
    prev, out = 0.0, []
    for i in range(n):
        x = rng.next()
        out.append((x - prev) * 0.1)
        prev = x
    span = 360
    for _ in range(int(n / SR * 26)):
        at = int((rng.next() + 1.0) / 2.0 * (n - span - 1))
        pitch = 2200 + (rng.next() + 1.0) * 1600
        level = 0.25 + (rng.next() + 1.0) * 0.3
        for j in range(span):
            t = j / SR
            out[at + j] += math.sin(TWO_PI * pitch * t) * math.exp(-t * 160) * level
    return out


SOUNDS = (
    ("hits", "soft-thud", "Soft Thud", 1.2, 0.85, ("kick", "low", "drum"), _thud),
    ("hits", "heavy-impact", "Heavy Impact", 2.0, 0.9, ("boom", "sub", "cinematic"), _impact),
    ("hits", "metal-clang", "Metal Clang", 3.0, 0.7, ("bell", "metal", "strike"), _clang),
    ("hits", "snap-pop", "Snap Pop", 1.0, 0.8, ("pop", "snap", "short"), _pop),
    ("whooshes", "air-sweep", "Air Sweep", 2.0, 0.7, ("pass", "air", "transition"), _sweep(2.0, 300, 4300, 1.5)),
    ("whooshes", "fast-pass", "Fast Pass", 1.0, 0.75, ("quick", "swish", "transition"), _sweep(1.0, 500, 6500, 1.2)),
    ("whooshes", "slow-swell", "Slow Swell", 3.5, 0.65, ("swell", "long", "transition"), _swell),
    ("whooshes", "down-sweep", "Down Sweep", 2.5, 0.7, ("falling", "air", "transition"), _down),
    ("risers", "tension-rise", "Tension Rise", 4.0, 0.7, ("build", "tension", "cinematic"), _tension),
    ("risers", "noise-build", "Noise Build", 6.0, 0.7, ("build", "noise", "transition"), _build),
    ("risers", "pitch-climb", "Pitch Climb", 3.0, 0.6, ("climb", "synth", "build"), _climb),
    ("risers", "pulse-build", "Pulse Build", 5.0, 0.65, ("pulse", "accelerating", "build"), _pulses),
    ("clicks", "tap", "Tap", 1.0, 0.7, ("ui", "soft"), _tap),
    ("clicks", "switch", "Switch", 1.0, 0.7, ("ui", "toggle"), _switch),
    ("clicks", "tick-tock", "Tick Tock", 2.0, 0.65, ("clock", "tick"), _ticktock),
    ("clicks", "key-press", "Key Press", 1.0, 0.7, ("keyboard", "ui"), _key),
    ("tones", "soft-chime", "Soft Chime", 3.5, 0.6, ("bell", "gentle", "notify"), _chime),
    ("tones", "alert-beeps", "Alert Beeps", 1.0, 0.55, ("beep", "warning", "notify"), _beeps),
    ("tones", "success-ding", "Success Ding", 2.0, 0.6, ("ding", "positive", "notify"), _ding),
    ("tones", "warm-pad", "Warm Pad", 5.0, 0.5, ("pad", "soft", "sustained"), _pad),
    ("ambience", "room-tone", "Room Tone", 8.0, 0.35, ("room", "quiet", "bed"), _room),
    ("ambience", "soft-wind", "Soft Wind", 8.0, 0.4, ("wind", "outdoor", "bed"), _wind),
    ("ambience", "deep-hum", "Deep Hum", 8.0, 0.4, ("drone", "low", "bed"), _hum),
    ("ambience", "soft-rain", "Soft Rain", 8.0, 0.4, ("rain", "weather", "bed"), _rain),
)

_by_id = {entry[1]: entry for entry in SOUNDS}


def _row(entry: tuple) -> dict:
    category, sound_id, name, seconds, _, tags, _ = entry
    return {"id": sound_id, "name": name, "category": category, "durationSec": seconds, "tags": list(tags)}


def categories() -> list[dict]:
    return [{"id": key, "name": label, "count": sum(1 for entry in SOUNDS if entry[0] == key)} for key, label in CATEGORIES]


def search(query: str | None, category: str | None, offset: int, limit: int) -> dict:
    if category and category not in dict(CATEGORIES):
        raise ApiError(400, "invalid_category", f"category must be one of {', '.join(key for key, _ in CATEGORIES)}.")
    words = (query or "").lower().split()
    found = []
    for entry in SOUNDS:
        if category and entry[0] != category:
            continue
        haystack = " ".join((entry[2], entry[0], *entry[5])).lower()
        if all(word in haystack for word in words):
            found.append(_row(entry))
    return {"items": found[offset : offset + min(limit, MAX_LIMIT)], "total": len(found), "categories": categories()}


def find(sound_id: str) -> tuple:
    entry = _by_id.get(sound_id)
    if entry is None:
        raise ApiError(404, "sound_not_found", "No sound with that id.")
    return entry


def _render(entry: tuple) -> bytes:
    _, sound_id, _, seconds, peak, _, make = entry
    n = int(seconds * SR)
    samples = make(n, Noise(zlib.crc32(sound_id.encode())))
    top = max((abs(v) for v in samples), default=0.0) or 1.0
    scale = peak / top
    fade_in, fade_out = int(0.003 * SR), int(0.03 * SR)
    ints = []
    for i, v in enumerate(samples):
        gain = scale * min(1.0, i / fade_in, (n - 1 - i) / fade_out)
        ints.append(max(-32767, min(32767, int(round(v * gain * 32767)))))
    return struct.pack(f"<{n}h", *ints)


def _folder() -> Path:
    return config.subdir("sounds") / VERSION


def file_for(sound_id: str) -> Path:
    entry = find(sound_id)
    path = _folder() / f"{sound_id}.wav"
    size = 44 + int(entry[3] * SR) * 2
    with _write:
        if path.is_file() and path.stat().st_size == size:
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".part")
        try:
            with wave.open(str(part), "wb") as out:
                out.setnchannels(1)
                out.setsampwidth(2)
                out.setframerate(SR)
                out.writeframes(_render(entry))
            os.replace(part, path)
        except OSError as exc:
            part.unlink(missing_ok=True)
            raise ApiError(500, "storage_failed", f"The sound could not be written: {exc.strerror or 'disk error'}.") from None
    log.info("sound %s written", sound_id)
    return path


def import_sound(sound_id: str) -> dict:
    entry = find(sound_id)
    path = file_for(sound_id)
    with open(path, "rb") as stream:
        item, _ = media.ingest(stream, f"{entry[2]}.wav")
    return media.fresh(item["id"])
