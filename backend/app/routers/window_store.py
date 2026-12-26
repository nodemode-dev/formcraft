from fastapi import APIRouter, Body, Depends

from app.core import config, window_key
from app.core.errors import ApiError
from app.services import window_store

router = APIRouter()


@router.put("/window/store", dependencies=[Depends(window_key.require)])
def keep(body: dict = Body(...)):
    entries, page, n = body.get("entries"), body.get("page"), body.get("n")
    if not isinstance(entries, dict) or not isinstance(page, str) or not 0 < len(page) <= 64 or type(n) is not int or n < 1:
        raise ApiError(400, "invalid_request", "The window's settings are not in the expected form.")
    try:
        return {"kept": window_store.write(config.data_dir(), entries, page, n)}
    except window_store.TooLarge as err:
        raise ApiError(413, "payload_too_large", str(err)) from err
