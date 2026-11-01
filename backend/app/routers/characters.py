from fastapi import APIRouter
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from app.core.errors import ApiError
from app.services import characters

router = APIRouter()

IMMUTABLE = "private, max-age=31536000, immutable"
NOT_READY = "private, no-cache"


class CharacterCreate(BaseModel):
    name: str = Field(max_length=1000)
    description: str | None = Field(default=None, max_length=10000)
    mediaId: str = Field(min_length=1, max_length=200)


class CharacterPatch(BaseModel):
    name: str | None = Field(default=None, max_length=1000)
    description: str | None = Field(default=None, max_length=10000)


@router.get("/characters")
def list_characters():
    return {"characters": characters.list_characters()}


@router.post("/characters")
async def create_character(body: CharacterCreate):
    return characters.create(body.name, body.description, body.mediaId)


@router.get("/characters/{character_id}")
def read_character(character_id: str):
    return characters.get(character_id)


@router.patch("/characters/{character_id}")
def patch_character(character_id: str, body: CharacterPatch):
    fields = {key: getattr(body, key) for key in body.model_fields_set}
    if not fields:
        raise ApiError(400, "invalid_request", "Send at least one of name and description.")
    if fields.get("name", "") is None:
        raise ApiError(400, "invalid_request", "name needs a value.")
    return characters.update(character_id, fields)


@router.delete("/characters/{character_id}")
def delete_character(character_id: str):
    characters.delete(character_id)
    return {"deleted": True}


@router.get("/characters/{character_id}/image")
def read_image(character_id: str):
    path, mime = characters.full_image(character_id)
    return FileResponse(path, media_type=mime, headers={"Cache-Control": IMMUTABLE, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox"})


@router.get("/characters/{character_id}/avatar")
def read_avatar(character_id: str):
    result, ready = characters.avatar(character_id)
    headers = {"Cache-Control": IMMUTABLE if ready else NOT_READY, "X-Content-Type-Options": "nosniff"}
    if isinstance(result, bytes):
        return Response(result, media_type="image/webp", headers=headers)
    return FileResponse(result, media_type="image/webp", headers=headers)
