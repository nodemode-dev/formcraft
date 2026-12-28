from __future__ import annotations

import copy
import json
import logging
import threading
from pathlib import Path

from . import validate, vocab

log = logging.getLogger("formcraft.catalogue")

DATA_DIR = Path(__file__).resolve().parent / "data"
WINDOW_KEYS = ("id", "label", "family", "maker", "blurb", "kind", "pages", "provider", "tier", "released", "docs", "prompt", "inputs", "price", "expectedSec", "note")
HIDDEN_OPTION_KEYS = ("field", "wire", "routes", "retired")

_lock = threading.RLock()
_state: "_State | None" = None


class _State:
    def __init__(self) -> None:
        self.models: list[dict] = []
        self.index: dict[str, dict] = {}
        self.origin: dict[str, str] = {}
        self.window: dict[str, dict] = {}
        self.defaults: dict[str, str] = {}
        self.checked = ""
        self.rejected: list[dict] = []
        self.notes: list[dict] = []
        self.files: list[dict] = []


def _order(path: Path) -> tuple[int, str]:
    stem = path.stem
    return (vocab.GROUPS.index(stem) if stem in vocab.GROUPS else len(vocab.GROUPS), stem)


def _window_model(m: dict) -> dict:
    out = {k: copy.deepcopy(m[k]) for k in WINDOW_KEYS if k in m}
    out["routes"] = [{"when": copy.deepcopy(r["when"]), **({"prompt": False} if r.get("prompt") is False else {})} for r in m["routes"]]
    retired = {o["key"]: {value: f"{o.get('label') or o['key']} {shown}" for value, shown in o["retired"].items()} for o in m["options"] if o.get("retired")}
    if retired:
        out["retired"] = retired
    offered = [o for o in m["options"] if not (o.get("retired") and len(o["values"]) == 1)]
    out["options"] = [{k: copy.deepcopy(v) for k, v in o.items() if k not in HIDDEN_OPTION_KEYS} for o in offered]
    out["outputs"] = {"kind": m["outputs"]["kind"]}
    return out


def _read(path: Path, state: _State) -> None:
    info = {"file": path.name, "models": 0, "rejected": 0, "error": None}
    state.files.append(info)
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        info["error"] = f"could not be read: {err}"
        log.error("catalogue file %s could not be read: %s", path.name, err)
        return
    found = validate.check_file(doc, path.stem)
    for note in found.notes:
        state.notes.append({"file": path.name, "id": None, "note": note})
    if found.problems:
        info["error"] = "; ".join(found.problems)
        log.error("catalogue file %s skipped: %s", path.name, info["error"])
        return
    for entry in doc["models"]:
        ident = entry.get("id") if isinstance(entry, dict) else None
        findings = validate.check_model(entry)
        key = vocab.normal_id(ident) if isinstance(ident, str) else None
        if not findings.problems and key in state.index:
            findings.bad("id", f"is already used by an entry from {state.origin[key]}")
        for note in findings.notes:
            state.notes.append({"file": path.name, "id": ident, "note": note})
        if findings.problems:
            info["rejected"] += 1
            state.rejected.append({"file": path.name, "id": ident, "problems": findings.problems})
            log.warning("catalogue entry %s in %s skipped: %s", ident, path.name, "; ".join(findings.problems))
            continue
        model = copy.deepcopy(entry)
        if "released" in model and not validate.MONTH_RE.match(model["released"]):
            del model["released"]
        state.models.append(model)
        state.index[key] = model
        state.origin[key] = path.name
        info["models"] += 1
    for page, ident in doc["defaults"].items():
        state.defaults.setdefault(page, ident)
    if doc["checked"] > state.checked:
        state.checked = doc["checked"]


def _settle_defaults(state: _State) -> None:
    for page, ident in list(state.defaults.items()):
        model = state.index.get(vocab.normal_id(ident))
        if model is None or page not in model["pages"]:
            fallback = next((m for m in state.models if page in m["pages"] and m["tier"] == "current"), None)
            reason = "is not a loaded model" if model is None else f"is not offered on the {page} page"
            state.notes.append({"file": None, "id": ident, "note": f"default for {page} {reason}"})
            log.warning("default model %s for page %s %s", ident, page, reason)
            if fallback is None:
                del state.defaults[page]
            else:
                state.defaults[page] = fallback["id"]
        else:
            state.defaults[page] = model["id"]
    for page in vocab.PAGES:
        if page not in state.defaults:
            first = next((m for m in state.models if page in m["pages"] and m["tier"] == "current"), None)
            if first is not None:
                state.defaults[page] = first["id"]
                state.notes.append({"file": None, "id": first["id"], "note": f"no default was set for {page}; the first current model was used"})


def load() -> dict:
    global _state
    state = _State()
    if DATA_DIR.is_dir():
        for path in sorted(DATA_DIR.glob("*.json"), key=_order):
            _read(path, state)
    else:
        log.error("catalogue folder %s is missing", DATA_DIR)
    _settle_defaults(state)
    state.window = {m["id"]: _window_model(m) for m in state.models}
    with _lock:
        _state = state
    log.info("catalogue loaded: %d models, %d entries skipped", len(state.models), len(state.rejected))
    return report()


def _get() -> _State:
    global _state
    state = _state
    if state is None:
        with _lock:
            if _state is None:
                load()
            state = _state
    return state


def report() -> dict:
    state = _get()
    return {"models": len(state.models), "checked": state.checked, "files": copy.deepcopy(state.files), "rejected": copy.deepcopy(state.rejected), "notes": copy.deepcopy(state.notes)}


def models(page: str | None = None) -> list[dict]:
    state = _get()
    if page is None:
        return list(state.models)
    return [m for m in state.models if page in m["pages"]]


def model(model_id) -> dict | None:
    if not isinstance(model_id, str) or not model_id.strip():
        return None
    return _get().index.get(vocab.normal_id(model_id))


def defaults() -> dict:
    return dict(_get().defaults)


def pages() -> list[str]:
    seen = set(vocab.PAGES)
    for m in _get().models:
        seen.update(m["pages"])
    return sorted(seen)


def configured(provider: str) -> bool:
    from app.services import secrets

    if provider not in secrets.PROVIDERS:
        return False
    try:
        return bool(secrets.status()[provider]["set"])
    except Exception:
        return False


def window_models(page: str | None = None) -> dict:
    state = _get()
    available = {name: configured(name) for name in vocab.PROVIDERS}
    listed = []
    for m in state.models:
        if page is not None and page not in m["pages"]:
            continue
        listed.append({**state.window[m["id"]], "available": available.get(m["provider"], False)})
    return {
        "schema": vocab.SCHEMA,
        "checked": state.checked,
        "providers": {name: {"configured": available[name]} for name in vocab.PROVIDERS},
        "defaults": dict(state.defaults),
        "models": listed,
    }
