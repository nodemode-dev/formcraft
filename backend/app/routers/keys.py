from fastapi import APIRouter
from pydantic import BaseModel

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


@router.put("/keys/{provider}")
def put_key(provider: str, body: KeyBody):
    name = _provider(provider)
    key = body.key.strip()
    if not secrets.MIN_LENGTH <= len(key) <= secrets.MAX_LENGTH or any(ch.isspace() or ord(ch) < 32 for ch in key):
        raise ApiError(400, "invalid_key", "That does not look like an API key. Paste it again without spaces or line breaks.")
    secrets.put(name, key)
    return secrets.status()


@router.delete("/keys/{provider}")
def delete_key(provider: str):
    secrets.delete(_provider(provider))
    return secrets.status()
