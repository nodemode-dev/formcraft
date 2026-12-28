import asyncio

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app import providers
from app.core import window_key
from app.core.errors import ApiError
from app.services import secrets

router = APIRouter()


class KeyBody(BaseModel):
    key: str


def _provider(name: str) -> str:
    if name not in secrets.PROVIDERS:
        raise ApiError(404, "unknown_provider", f"formcraft has no provider called {name[:40]}.")
    return name


@router.get("/keys")
def list_keys():
    return secrets.status()


@router.put("/keys/{provider}", dependencies=[Depends(window_key.require)])
def put_key(provider: str, body: KeyBody):
    name = _provider(provider)
    key = body.key.strip()
    if not secrets.MIN_LENGTH <= len(key) <= secrets.MAX_LENGTH or any(ch.isspace() or ord(ch) < 32 for ch in key):
        raise ApiError(400, "invalid_key", "That does not look like an API key. Paste it again without spaces or line breaks.")
    secrets.put(name, key)
    return secrets.status()


@router.delete("/keys/{provider}", dependencies=[Depends(window_key.require)])
def delete_key(provider: str):
    secrets.delete(_provider(provider))
    return secrets.status()


@router.post("/keys/{provider}/check")
async def check_key(provider: str):
    client = providers.get(_provider(provider))
    if not await asyncio.to_thread(client.configured):
        return {"ok": False, "message": f"No {client.name} key is saved yet. Add it in Preferences, Connections."}
    try:
        ok, message = await asyncio.wait_for(client.check_key(), 30)
    except asyncio.TimeoutError:
        return {"ok": False, "message": f"{client.name} did not answer in time. Try again."}
    except Exception:
        return {"ok": False, "message": f"formcraft could not test the {client.name} key just now. Try again."}
    return {"ok": bool(ok), "message": str(message)}
