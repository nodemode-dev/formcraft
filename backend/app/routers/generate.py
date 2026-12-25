from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app import planner, providers
from app.core import window_key
from app.core.errors import ApiError
from app.services import generation, settings

router = APIRouter()


class GenerateBody(BaseModel):
    model: str = Field(min_length=1, max_length=200)
    page: str = Field(min_length=1, max_length=64)
    prompt: str = Field(default="", max_length=100000)
    options: dict = Field(default_factory=dict)
    media: dict[str, str | list[str] | None] = Field(default_factory=dict)
    strategy: Literal["upgrade", "downgrade", "strict"] | None = None
    subscriberId: str | None = Field(default=None, max_length=200)
    clientRequestId: str | None = Field(default=None, min_length=1, max_length=100)


@router.post("/generate", dependencies=[Depends(window_key.require)])
async def generate(body: GenerateBody):
    request = body.model_dump()
    request["media"] = {key: value for key, value in request["media"].items() if value}
    if body.clientRequestId:
        again = generation.replay(body.clientRequestId)
        if again is not None:
            return again
    result = planner.plan(request, body.strategy or settings.strategy())
    public = result.public
    errors = public.get("errors") or []
    if not public.get("ok") or errors:
        message = errors[0].get("message") if errors else None
        raise ApiError(400, "plan_invalid", message or "That request cannot be run. Check the model, prompt and options.")
    provider_id = public.get("provider") or ""
    if not providers.configured(provider_id):
        name = generation.provider_name(provider_id)
        raise ApiError(409, "provider_not_configured", f"Add your {name} key in Preferences, Connections to use this model.")
    request["model"] = public.get("model") or request["model"]
    created = generation.create_jobs(request, public, [dict(call) for call in result.calls], body.clientRequestId)
    return {"jobs": created, "cost": public.get("cost"), "warnings": public.get("warnings") or []}
