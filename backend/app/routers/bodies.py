from fastapi import APIRouter
from pydantic import BaseModel, Field, FiniteFloat

from app.services import bodies, body_packs

router = APIRouter()


class BakeBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    name: str | None = Field(default=None, max_length=200)


@router.get("/bodies")
def read_bodies():
    return bodies.status()


@router.get("/bodies/sliders")
def read_sliders():
    return bodies.sliders()


@router.post("/bodies/bake")
def bake_body(body: BakeBody):
    return bodies.bake(body.base, body.sliders, body.name)


@router.post("/bodies/packs/{name}/install")
def install_pack(name: str):
    bodies.engine()
    return body_packs.start_install(name)


@router.delete("/bodies/packs/{name}")
def delete_pack(name: str):
    return {"packs": body_packs.remove(name)}
