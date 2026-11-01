from fastapi import APIRouter
from pydantic import BaseModel, Field, StrictBool

from app.core.errors import ApiError
from app.services import library

router = APIRouter()


class FolderCreate(BaseModel):
    name: str = Field(max_length=1000)
    parentId: str | None = None
    color: str | None = Field(default=None, max_length=64)


class FolderPatch(BaseModel):
    name: str | None = Field(default=None, max_length=1000)
    parentId: str | None = None
    color: str | None = Field(default=None, max_length=64)
    starred: StrictBool | None = None
    coverId: str | None = None


class FolderItems(BaseModel):
    add: list[str] = Field(default_factory=list, max_length=library.MAX_IDS)
    remove: list[str] = Field(default_factory=list, max_length=library.MAX_IDS)
    moveFrom: str | None = None


@router.get("/folders")
def list_folders():
    return {"folders": library.list_folders()}


@router.post("/folders")
def create_folder(body: FolderCreate):
    return library.create_folder(body.name, body.parentId, body.color)


@router.get("/folders/{folder_id}")
def read_folder(folder_id: str):
    return library.get_folder(folder_id)


@router.patch("/folders/{folder_id}")
def patch_folder(folder_id: str, body: FolderPatch):
    fields = {key: getattr(body, key) for key in body.model_fields_set}
    if not fields:
        raise ApiError(400, "invalid_request", "Send at least one of name, parentId, color, starred and coverId.")
    if fields.get("name", "") is None or fields.get("starred", False) is None:
        raise ApiError(400, "invalid_request", "name and starred need a value.")
    return library.update_folder(folder_id, fields)


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: str):
    library.delete_folder(folder_id)
    return {"deleted": True}


@router.post("/folders/{folder_id}/items")
def change_items(folder_id: str, body: FolderItems):
    return library.change_folder_items(folder_id, body.add, body.remove, body.moveFrom or None)
