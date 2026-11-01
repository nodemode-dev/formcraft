from __future__ import annotations

import asyncio
import json
import threading
from dataclasses import dataclass, field
from pathlib import Path

from app.services import secrets as keystore

CATEGORIES = (
    "auth",
    "billing",
    "invalid_input",
    "content_policy",
    "rate_limited",
    "unavailable",
    "network",
    "not_found",
    "timeout",
    "provider",
)
MAX_DETAIL_CHARS = 8192


def json_safe(value):
    try:
        text = json.dumps(value, default=str, ensure_ascii=False)
    except (TypeError, ValueError):
        return None
    if len(text) > MAX_DETAIL_CHARS:
        return None
    return json.loads(text)


class ProviderError(Exception):
    def __init__(
        self,
        category: str,
        message: str,
        *,
        status: int | None = None,
        retry_after: float | None = None,
        detail: object | None = None,
    ) -> None:
        super().__init__(message)
        self.category = category if category in CATEGORIES else "provider"
        self.message = message
        self.status = status
        self.retry_after = retry_after
        self.detail = json_safe(detail)

    def __str__(self) -> str:
        return self.message

    def reached(self) -> bool | None:
        if isinstance(self.detail, dict) and isinstance(self.detail.get("sent"), bool):
            return self.detail["sent"]
        return None


@dataclass
class Submission:
    request_id: str
    handles: dict = field(default_factory=dict)


@dataclass
class Status:
    state: str
    queue_position: int | None = None
    progress: float | None = None
    error: ProviderError | None = None


class Provider:
    id: str = ""
    name: str = ""

    def configured(self) -> bool:
        try:
            return bool(keystore.configured(self.id))
        except Exception:
            return False

    async def key(self) -> str:
        value = await asyncio.to_thread(keystore.get, self.id)
        value = (value or "").strip()
        if not value:
            raise ProviderError("auth", f"No {self.name} key is saved. Add it in Preferences, Connections.")
        return value

    def dev_origins(self) -> list[str]:
        return []

    async def check_key(self) -> tuple[bool, str]:
        raise NotImplementedError

    async def upload(self, path: Path, mime: str, name: str) -> str:
        raise NotImplementedError

    async def submit(self, route: str, body: dict) -> Submission:
        raise NotImplementedError

    async def status(self, sub: Submission) -> Status:
        raise NotImplementedError

    async def result(self, sub: Submission) -> dict:
        raise NotImplementedError

    async def cancel(self, sub: Submission) -> bool:
        raise NotImplementedError

    async def download(self, url: str, dest: Path, cancel: threading.Event) -> None:
        from app.providers import http

        await http.download(url, dest, cancel, who=self.name, dev_origins=self.dev_origins())
