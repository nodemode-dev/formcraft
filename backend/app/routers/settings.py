from fastapi import APIRouter, Body, Depends

from app.core import window_key
from app.services import settings

router = APIRouter()


@router.get("/settings")
def read_settings():
    return settings.get()


@router.put("/settings", dependencies=[Depends(window_key.require)])
def write_settings(body: dict = Body(...)):
    return settings.update(body)
