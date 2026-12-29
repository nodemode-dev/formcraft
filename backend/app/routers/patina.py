from typing import Annotated

from fastapi import Body, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from app.core import window_key
from app.services import events, form_patina, form_patina_routes, patina


def _guard(request: Request) -> None:
    if request.url.path.endswith(("/install", "/remove")):
        window_key.require(request)


router = form_patina_routes.make_router(_guard, patina.unavailable, lambda job: events.publish("patina.job", job))


async def _added(make, add, *args) -> dict:
    try:
        made = await run_in_threadpool(make, *args)
    except form_patina.PatinaError as error:
        raise HTTPException(error.code, str(error)) from None
    return await run_in_threadpool(add, made)


@router.post("/library")
async def to_library(id: Annotated[str, Body(max_length=120)], size: Annotated[int, Body()]) -> dict:
    return await _added(form_patina.render, patina.add_material, id, None, size)


@router.post("/model")
async def to_models(id: Annotated[str, Body(max_length=60)], wear: Annotated[float, Body(ge=0, le=1)] = 0.0) -> dict:
    return await _added(form_patina.build_shape, patina.add_shape, id, wear)
