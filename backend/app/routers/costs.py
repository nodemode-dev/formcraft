from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import costs

router = APIRouter()


class EstimateBody(BaseModel):
    provider: str = Field(min_length=1, max_length=100)
    model: str = Field(min_length=1, max_length=200)
    kind: str = Field(min_length=1, max_length=64)
    options: dict = Field(default_factory=dict)
    media: dict[str, int] = Field(default_factory=dict)
    promptChars: int | None = Field(default=None, ge=0, le=10_000_000)


@router.post("/costs/estimate")
def estimate_cost(body: EstimateBody):
    return costs.estimate(body.provider, body.model, body.kind, body.options, body.media, body.promptChars)
