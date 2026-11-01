from __future__ import annotations

NO_TABLE = "no price table yet"


def estimate(provider: str, model: str, kind: str, options: dict) -> dict:
    return {"usd": None, "exact": False, "basis": NO_TABLE}
