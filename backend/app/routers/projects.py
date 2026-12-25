from typing import Literal

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, StrictBool

from app.core.errors import ApiError
from app.services import projects

router = APIRouter()

COVER_FORM_SLACK = 1 << 20


class ProjectCreate(BaseModel):
    kind: str
    name: str
    doc: dict


class ProjectReplace(BaseModel):
    name: str
    doc: dict


class ProjectPatch(BaseModel):
    name: str | None = None
    coverId: str | None = None
    opened: Literal[True] | None = None


class ExportBody(BaseModel):
    path: str | None = None
    overwrite: StrictBool = False
    remember: StrictBool = True


class AutosaveBody(BaseModel):
    name: str = ""
    projectId: str | None = None
    doc: dict


@router.get("/autosave")
def list_autosaves():
    return projects.autosave_list()


@router.post("/autosave/hold")
def hold_autosaves():
    return projects.autosave_hold()


@router.put("/autosave/{kind}")
def put_autosave(kind: str, body: AutosaveBody):
    return projects.autosave_put(kind, body.name, body.projectId, body.doc)


@router.delete("/autosave/{name}")
def drop_autosave(name: str):
    return projects.autosave_drop(name)


@router.get("/projects")
def list_projects(kind: str | None = None):
    return {"projects": projects.list_projects(kind or None)}


@router.post("/projects")
def create_project(body: ProjectCreate):
    return projects.create(body.kind, body.name, body.doc)


@router.post("/projects/import")
async def import_project(request: Request):
    content_type = request.headers.get("content-type", "").lower()
    if content_type.startswith("application/json"):
        try:
            body = await request.json()
        except ValueError:
            raise ApiError(400, "invalid_request", "The request body is not valid JSON.") from None
        path = body.get("path") if isinstance(body, dict) else None
        if not isinstance(path, str) or not path.strip():
            raise ApiError(400, "invalid_request", "path must be the full path of a .fcrft file.")
        return await run_in_threadpool(projects.import_path, path)
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        try:
            files = [part for part in form.getlist("file") if hasattr(part, "file") and hasattr(part, "filename")]
            if not files:
                raise ApiError(400, "no_files", "Send the project file in the file field.")
            if len(files) > 1:
                raise ApiError(400, "too_many_files", "Send one project file at a time.")
            return await run_in_threadpool(projects.import_upload, files[0].file, files[0].filename)
        finally:
            await form.close()
    raise ApiError(415, "unsupported_media_type", "Send multipart form data with a file field, or JSON with a path.")


@router.get("/projects/{project_id}")
def read_project(project_id: str):
    return projects.get(project_id)


@router.put("/projects/{project_id}")
def replace_project(project_id: str, body: ProjectReplace):
    return projects.replace(project_id, body.name, body.doc)


@router.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectPatch):
    changes = {key: getattr(body, key) for key in body.model_fields_set}
    if "name" in changes and changes["name"] is None:
        raise ApiError(400, "invalid_name", "Give the project a name.")
    if changes.get("opened") is None:
        changes.pop("opened", None)
    return projects.update(project_id, changes)


@router.put("/projects/{project_id}/cover")
async def put_project_cover(project_id: str, request: Request):
    await run_in_threadpool(projects.get_summary, project_id)
    content_type = request.headers.get("content-type", "").lower()
    if not content_type.startswith("multipart/form-data"):
        raise ApiError(415, "unsupported_media_type", "Send multipart form data with the cover image in the file field.")
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        declared = 0
    if declared > projects.MAX_COVER_BYTES + COVER_FORM_SLACK:
        raise ApiError(413, "file_too_large", f"A cover can be up to {projects.MAX_COVER_BYTES >> 20} MB.")
    form = await request.form()
    try:
        upload = form.get("file")
        if upload is None or not hasattr(upload, "file"):
            raise ApiError(400, "no_files", "Send the cover image in the file field.")
        return await run_in_threadpool(projects.set_cover_upload, project_id, upload.file)
    finally:
        await form.close()


@router.delete("/projects/{project_id}")
def delete_project(project_id: str):
    projects.remove(project_id)
    return {"deleted": True}


@router.post("/projects/{project_id}/export")
def export_project(project_id: str, body: ExportBody = ExportBody()):
    return projects.export(project_id, body.path, body.overwrite, body.remember)
