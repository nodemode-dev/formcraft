from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core import window_key
from app.core.errors import ApiError
from app.services import jobs

router = APIRouter()


class JobCreate(BaseModel):
    kind: str = Field(min_length=1, max_length=64)
    title: str = ""
    provider: str | None = None
    model: str | None = None
    subscriberId: str | None = None
    payload: dict = Field(default_factory=dict)
    timeoutSec: int | None = None


def _found(job: dict | None) -> dict:
    if job is None:
        raise ApiError(404, "job_not_found", "No job with that id.")
    return job


@router.get("/jobs")
def list_jobs(includeDismissed: bool = False):
    return {"jobs": jobs.list_jobs(include_dismissed=includeDismissed)}


@router.post("/jobs", dependencies=[Depends(window_key.require)])
async def create_job(body: JobCreate):
    return jobs.create(
        kind=body.kind,
        title=body.title,
        provider=body.provider,
        model=body.model,
        subscriber_id=body.subscriberId,
        payload=body.payload,
        timeout_sec=body.timeoutSec,
    )


@router.post("/jobs/dismiss-finished")
def dismiss_finished():
    return {"dismissed": jobs.dismiss_finished()}


@router.get("/jobs/{job_id}")
def read_job(job_id: str):
    return _found(jobs.get(job_id))


@router.post("/jobs/{job_id}/cancel")
async def cancel_job(job_id: str):
    return _found(await jobs.manager.cancel(job_id))


@router.post("/jobs/{job_id}/resume", dependencies=[Depends(window_key.require)])
async def resume_job(job_id: str):
    return _found(jobs.resume(job_id))


@router.post("/jobs/{job_id}/dismiss")
def dismiss_job(job_id: str):
    return _found(jobs.dismiss(job_id))
