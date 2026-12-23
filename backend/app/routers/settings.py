from fastapi import APIRouter, Body, Depends

from app.core import window_key
from app.core.errors import ApiError
from app.services import bodies, settings

router = APIRouter()


@router.get("/settings")
def read_settings():
    return settings.get()


@router.put("/settings", dependencies=[Depends(window_key.require)])
def write_settings(body: dict = Body(...)):
    return settings.update(body)


def _window() -> dict:
    raw = settings.section("window")
    return {"desktopTitleBar": raw.get("desktopTitleBar") is True if isinstance(raw, dict) else False}


@router.get("/settings/window")
def read_window():
    return _window()


@router.put("/settings/window", dependencies=[Depends(window_key.require)])
def write_window(body: dict = Body(...)):
    if not isinstance(body.get("desktopTitleBar"), bool):
        raise ApiError(400, "invalid_setting", "desktopTitleBar must be true or false.")
    settings.set_section("window", {**_window(), "desktopTitleBar": body["desktopTitleBar"]})
    return _window()


@router.put("/settings/characters", dependencies=[Depends(window_key.require)])
def write_characters(body: dict = Body(...)):
    if not isinstance(body.get("mhrCorrectives"), bool):
        raise ApiError(400, "invalid_setting", "mhrCorrectives must be true or false.")
    return bodies.set_correctives(body["mhrCorrectives"])


@router.get("/settings/dock")
def read_dock():
    raw = settings.section("dock")
    return {"tourSeen": raw.get("tourSeen") is True if isinstance(raw, dict) else False}


@router.put("/settings/dock", dependencies=[Depends(window_key.require)])
def write_dock(body: dict = Body(...)):
    if not isinstance(body.get("tourSeen"), bool):
        raise ApiError(400, "invalid_setting", "tourSeen must be true or false.")
    settings.set_section("dock", {"tourSeen": body["tourSeen"]})
    return read_dock()
