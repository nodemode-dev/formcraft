from fastapi import APIRouter, Body

from app.services import settings

router = APIRouter()


@router.get("/settings")
def read_settings():
    return settings.get()


@router.put("/settings")
def write_settings(body: dict = Body(...)):
    return settings.update(body)
