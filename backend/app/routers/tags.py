from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import library

router = APIRouter()


class TagRename(BaseModel):
    name: str = Field(max_length=1000)


class TagApply(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=library.MAX_IDS)
    add: list[str] = Field(default_factory=list, max_length=200)
    remove: list[str] = Field(default_factory=list, max_length=200)


@router.get("/tags")
def list_tags():
    return {"tags": library.list_tags()}


@router.post("/tags/apply")
def apply_tags(body: TagApply):
    return library.apply_tags(body.ids, body.add, body.remove)


@router.patch("/tags/{name:path}")
def rename_tag(name: str, body: TagRename):
    return library.rename_tag(name, body.name)


@router.delete("/tags/{name:path}")
def delete_tag(name: str):
    library.delete_tag(name)
    return {"deleted": True}
