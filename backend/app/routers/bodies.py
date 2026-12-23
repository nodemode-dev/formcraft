from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, FiniteFloat

from app.services import bodies, body_packs, garments

router = APIRouter()


class FaceBody(BaseModel):
    seed: int = Field(default=0, ge=0, le=99_999)
    kind: str = Field(default="feminine", max_length=20)


class StrikeBody(BaseModel):
    id: str = Field(min_length=1, max_length=60)
    amount: FiniteFloat = Field(default=1, ge=0, le=1)
    mirrored: bool = False
    hands: str = Field(default="both", max_length=5)


class BakeBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    name: str | None = Field(default=None, max_length=200)
    wear: list[str] = Field(default_factory=list, max_length=garments.MAX_WORN)
    look: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=20)
    head: str = Field(default="body", max_length=20)
    eyes: str = Field(default="", max_length=40)
    hair: dict[str, str | FiniteFloat] = Field(default_factory=dict, max_length=12)
    face: FaceBody = Field(default_factory=FaceBody)
    strike: StrikeBody | None = None


class PoseBody(BaseModel):
    base: str = Field(min_length=1, max_length=80)
    sliders: dict[str, FiniteFloat] = Field(default_factory=dict, max_length=bodies.MAX_SLIDERS)
    strike: StrikeBody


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
    features = {"head": body.head, "eyes": body.eyes, "hair": body.hair, "face": body.face.model_dump()}
    return bodies.bake(body.base, body.sliders, body.name, body.wear, body.look, features, body.strike and body.strike.model_dump())


@router.get("/bodies/poses")
def read_poses():
    return bodies.poses()


@router.post("/bodies/pose")
def make_pose(body: PoseBody):
    return bodies.pose(body.base, body.sliders, body.strike.model_dump())


@router.get("/bodies/meshes")
def read_meshes():
    return {"meshes": bodies.meshes()}


@router.post("/bodies/meshes/{mesh}")
def make_mesh(mesh: str):
    return bodies.mesh(mesh)


@router.get("/bodies/meshes/{mesh}/picture")
def read_mesh_picture(mesh: str):
    return FileResponse(bodies.mesh_picture(mesh))


@router.get("/bodies/ellie")
def read_ellie():
    return bodies.ellie()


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
