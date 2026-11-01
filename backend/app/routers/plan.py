from fastapi import APIRouter, Body

from app import planner
from app.catalogue import vocab
from app.services import settings

router = APIRouter()


def _setting() -> str | None:
    value = settings.get().get("strategy")
    return value if value in vocab.STRATEGIES else None


@router.post("/plan")
def plan_request(body: dict = Body(...)):
    return planner.plan(body, _setting()).public
