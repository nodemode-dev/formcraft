from __future__ import annotations

from app import planner


def estimate(provider: str, model: str, kind: str, options: dict, media: dict | None = None, chars: int | None = None) -> dict:
    return planner.estimate(model, options, media or {}, chars=chars)
