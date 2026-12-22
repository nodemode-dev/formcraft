from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, FiniteFloat

from app.services import bodies, body_packs, garments

router = APIRouter()


class BakeBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    name: str | None = Field(default=None, max_length=200)
    wear: list[str] = Field(default_factory=list, max_length=garments.MAX_WORN)
    look: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=20)


class MotionBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    motion: str = Field(min_length=1, max_length=200)
    inPlace: bool = False


class FitBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    name: str = Field(default="", max_length=60)
    sample: str | None = Field(default=None, max_length=40)
    pattern: str | None = Field(default=None, max_length=40)
    replace: bool = False


@router.get("/bodies")
def read_bodies():
    return bodies.status()


@router.get("/bodies/sliders")
def read_sliders():
    return bodies.sliders()


@router.post("/bodies/bake")
def bake_body(body: BakeBody):
    return bodies.bake(body.base, body.sliders, body.name, body.wear, body.look)


@router.get("/bodies/motions")
def read_motions():
    return bodies.motions()


@router.post("/bodies/motion")
def make_motion(body: MotionBody):
    return bodies.motion(body.base, body.sliders, body.motion, body.inPlace)


@router.get("/garments")
def read_garments():
    return {"garments": garments.items(), "formfabric": garments.app_state()}


@router.post("/garments/fit")
def fit_garment(body: FitBody):
    return garments.start(body.base, body.sliders, body.name, body.sample, body.pattern, body.replace)


@router.post("/garments/pattern")
async def put_pattern(request: Request, name: str = Query(max_length=300)):
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > garments.MAX_PATTERN:
            break
    return {"pattern": await run_in_threadpool(garments.keep_pattern, bytes(data), name)}


@router.delete("/garments/{garment}")
def delete_garment(garment: str):
    return {"garments": garments.remove(garment)}


@router.post("/bodies/packs/{name}/install")
def install_pack(name: str):
    bodies.engine()
    return body_packs.start_install(name)


@router.delete("/bodies/packs/{name}")
def delete_pack(name: str):
    return {"packs": body_packs.remove(name)}
