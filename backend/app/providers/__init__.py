from __future__ import annotations

from app.providers import http
from app.providers.base import Provider, ProviderError, Status, Submission
from app.providers.fal import FalProvider
from app.providers.worldlabs import WorldLabsProvider

__all__ = ["Provider", "ProviderError", "Status", "Submission", "get", "all", "configured", "close"]

_registry: dict[str, Provider] = {}


def _built() -> dict[str, Provider]:
    if not _registry:
        for provider in (FalProvider(), WorldLabsProvider()):
            _registry[provider.id] = provider
    return _registry


def get(provider_id: str) -> Provider:
    return _built()[provider_id]


def all() -> list[Provider]:
    return list(_built().values())


def configured(provider_id: str) -> bool:
    provider = _built().get(provider_id)
    return provider.configured() if provider is not None else False


async def close() -> None:
    await http.close()
