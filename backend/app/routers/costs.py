from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import costs

router = APIRouter()


class EstimateBody(BaseModel):
    provider: str = Field(min_length=1, max_length=100)
    model: str = Field(min_length=1, max_length=200)
    kind: str = Field(min_length=1, max_length=64)
    options: dict = Field(default_factory=dict)


@router.post("/costs/estimate")
def estimate_cost(body: EstimateBody):
    return costs.estimate(body.provider, body.model, body.kind, body.options)
