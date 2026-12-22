from __future__ import annotations

import time

from app.core import config
from app.core.errors import ApiError
from app.services import form_link

PROTOCOL = 2
MAX_PARTS = 500


def state() -> dict:
    health = form_link.FormApp("formshot").health()
    return {"open": health is not None, "version": (health or {}).get("version")}


def send(source: str, label: str, parts: list[dict], camera: dict | None, complete: bool) -> dict:
    app = form_link.FormApp("formshot")
    link = {"source": f"formcraft:{source}"}

    def run(name: str, args: dict) -> dict:
        return app.call(health, "formshot_run", {"name": name, "args": {**link, **args}})

    try:
        health = app.ready()
        run("link.hello", {"client": f"{config.APP_NAME} {config.VERSION}", "protocol": PROTOCOL, "material_policy": "client"})
        done = run("link.sync", {"txn": int(time.time() * 1000), "label": label, "complete": complete, "upserts": parts})
        if camera is not None:
            run("link.camera", camera)
    except form_link.LinkError as err:
        raise ApiError(409, "formshot_unavailable", str(err)[:400]) from None
    counts = {key: int(done.get(key) or 0) for key in ("added", "moved", "reshaped", "hidden", "unchanged")}
    return {"parts": len(parts), **counts, "warnings": [str(note)[:300] for note in done.get("warnings") or []][:20]}
