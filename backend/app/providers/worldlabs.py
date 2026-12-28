from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import secrets as randomness
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

from app.providers import http
from app.providers.base import Provider, ProviderError, Status, Submission

ORIGIN = "https://api.worldlabs.ai"
PREFIX = "/marble/v1"
ROUTE = "marble/v1/worlds:generate"
ASSET_PREFIX = "worldlabs://media-asset/"
CREDITS_PER_USD = 1250
ADOPT_AGAIN_SEC = 5.0
IDENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.\-]{0,127}$")
HEADER_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,63}$")
FORBIDDEN_HEADERS = frozenset({"authorization", "wlt-api-key", "host", "content-length", "transfer-encoding", "cookie", "proxy-authorization"})
IMAGES = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}
VIDEOS = {"video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm"}
MAX_IMAGE = 20 << 20
MAX_VIDEO = 100 << 20
MAX_NAME = 64
MAX_STARTS_PER_MINUTE = 3
MAX_STARTS_PER_HOUR = 60
LONGEST_PAUSE = 45.0
AUTH_WORDS = ("invalid api key", "invalid key", "unknown key", "api key")
BILLING_WORDS = ("credit", "balance", "insufficient", "billing", "payment")
POLICY_WORDS = ("content policy", "content-policy", "moderat", "safety", "nsfw", "violat", "flagged", "inappropriate", "prohibited", "unsafe", "not allowed")
ASSET_WORDS = ("asset", "media", "ready", "upload")

log = logging.getLogger("formcraft.worldlabs")


class Starts:
    def __init__(self) -> None:
        self.times: deque[float] = deque()

    async def take(self, name: str) -> None:
        while True:
            now = time.monotonic()
            while self.times and now - self.times[0] >= 3600:
                self.times.popleft()
            recent = [t for t in self.times if now - t < 60]
            wait = 0.0
            if len(recent) >= MAX_STARTS_PER_MINUTE:
                wait = 60 - (now - recent[0]) + 0.1
            elif len(self.times) >= MAX_STARTS_PER_HOUR:
                wait = 3600 - (now - self.times[0]) + 0.1
            if wait <= 0:
                self.times.append(now)
                return
            if wait > LONGEST_PAUSE:
                raise ProviderError(
                    "rate_limited",
                    f"{name} allows about {MAX_STARTS_PER_MINUTE} new worlds a minute and {MAX_STARTS_PER_HOUR} an hour. Wait about {math.ceil(wait)} seconds, then try again.",
                    retry_after=wait,
                )
            await asyncio.sleep(wait)


starts = Starts()


def ident(value: object) -> str:
    if not isinstance(value, str) or not IDENT_RE.match(value):
        raise ProviderError("provider", "World Labs sent an identifier formcraft cannot use.")
    return value


def _text(body, secrets: tuple = ()) -> str:
    if not isinstance(body, dict):
        return ""
    detail = body.get("detail")
    if isinstance(detail, str):
        return http.clean_text(detail, 300, secrets)
    if isinstance(detail, list) and detail and isinstance(detail[0], dict):
        field = _field(detail[0].get("loc"))
        message = http.clean_text(detail[0].get("msg"), 240, secrets)
        return f"{field}: {message}" if field and message else message
    if isinstance(body.get("message"), str):
        return http.clean_text(body["message"], 300, secrets)
    if isinstance(body.get("error"), str):
        return http.clean_text(body["error"], 300, secrets)
    return ""


def _field(loc) -> str:
    if not isinstance(loc, list):
        return ""
    return " > ".join(str(part) for part in loc if part != "body")


def _brief(body, secrets: tuple = ()):
    if not isinstance(body, dict):
        return None
    brief: dict = {}
    detail = body.get("detail")
    if isinstance(detail, list):
        brief["items"] = [
            {"loc": row.get("loc") if isinstance(row.get("loc"), list) else [], "type": http.clean_text(row.get("type"), 80), "msg": http.clean_text(row.get("msg"), 240, secrets)}
            for row in detail[:10]
            if isinstance(row, dict)
        ]
    else:
        text = _text(body, secrets)
        if text:
            brief["detail"] = text
    if isinstance(body.get("request_id"), str):
        brief["request_id"] = http.clean_text(body["request_id"], 80)
    return brief or None


def _reference(value):
    if isinstance(value, dict) and isinstance(value.get("source"), str):
        return value
    if isinstance(value, str):
        if value.startswith(ASSET_PREFIX):
            return {"source": "media_asset", "media_asset_id": ident(value[len(ASSET_PREFIX):])}
        if value.startswith("https://"):
            return {"source": "uri", "uri": value}
    raise ProviderError("invalid_input", "A reference could not be sent to World Labs. Add it again, then try again.")


def _multi(items):
    if not isinstance(items, list):
        raise ProviderError("invalid_input", "The images for this world were not sent in a form World Labs accepts.")
    rows = []
    for item in items:
        content, azimuth = (item.get("content"), item.get("azimuth")) if isinstance(item, dict) and "content" in item else (item, None)
        row = {"content": _reference(content)}
        if isinstance(azimuth, (int, float)) and not isinstance(azimuth, bool):
            row["azimuth"] = azimuth
        rows.append(row)
    return rows


def _has_assets(world) -> bool:
    assets = world.get("assets") if isinstance(world, dict) else None
    if not isinstance(assets, dict):
        return False
    splats = assets.get("splats")
    if isinstance(splats, dict) and any(isinstance(v, str) and v for v in (splats.get("spz_urls") or {}).values()):
        return True
    mesh = assets.get("mesh")
    if isinstance(mesh, dict) and any(isinstance(v, str) and v for v in mesh.values()):
        return True
    imagery = assets.get("imagery")
    return isinstance(imagery, dict) and any(isinstance(v, str) and v for v in imagery.values())


def _unwrap(body):
    if isinstance(body, dict) and isinstance(body.get("world"), dict):
        body = body["world"]
    if isinstance(body, dict) and "world_id" not in body and isinstance(body.get("id"), str):
        body = {**body, "world_id": body["id"]}
    return body


def _with_primary(world: dict) -> dict:
    assets = world.get("assets") if isinstance(world.get("assets"), dict) else None
    splats = assets.get("splats") if assets is not None and isinstance(assets.get("splats"), dict) else None
    urls = splats.get("spz_urls") if splats is not None and isinstance(splats.get("spz_urls"), dict) else None
    if urls is None or (isinstance(urls.get("full_res"), str) and urls["full_res"]):
        return world
    for size in ("500k", "100k"):
        if isinstance(urls.get(size), str) and urls[size]:
            filled = {**urls, "full_res": urls[size]}
            return {**world, "_primaryFrom": size, "assets": {**assets, "splats": {**splats, "spz_urls": filled}}}
    return world


def _credits(value) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or value < 0:
        return ""
    return f"{value:,.0f}" if float(value).is_integer() else f"{value:,.1f}"


class WorldLabsProvider(Provider):
    id = "worldlabs"
    name = "World Labs"

    def origin(self) -> str:
        value = http.override("FORMCRAFT_WORLDLABS_URL") or ORIGIN
        return value[: -len(PREFIX)] if value.endswith(PREFIX) else value

    def url(self, path: str) -> str:
        return f"{self.origin()}{PREFIX}{path}"

    def dev_origins(self) -> list[str]:
        value = http.override("FORMCRAFT_WORLDLABS_URL")
        return [self.origin()] if value else []

    async def call(self, method: str, url: str, key: str | None, *, headers: dict | None = None, content=None, params=None, timeout=None) -> http.Reply:
        merged = {"Accept": "application/json"}
        if key:
            merged["WLT-Api-Key"] = key
        if headers:
            merged.update(headers)
        return await http.send(method, url, who=self.name, headers=merged, content=content, params=params, timeout=timeout)

    def fail(self, reply: http.Reply, where: str, *, key: str | None = None) -> ProviderError:
        name = self.name
        status = reply.status
        body = reply.json()
        secrets = (key,) if key else ()
        text = _text(body, secrets)
        low = text.lower()
        after = http.retry_after(reply.headers)
        detail = _brief(body, secrets)

        def make(category: str, message: str) -> ProviderError:
            return ProviderError(category, message, status=status, retry_after=after, detail=detail)

        if status == 401:
            return make("auth", f"{name} did not accept the key. Check it in Preferences, Connections.")
        if status == 402:
            return make("billing", f"Your {name} balance is too low for this run. Add credit on {name}, then try again.")
        if status == 400:
            if any(word in low for word in POLICY_WORDS):
                return make("content_policy", f"{name} declined this request because of its content rules. Change the prompt or the images, then try again.")
            if any(word in low for word in BILLING_WORDS):
                return make("billing", f"Your {name} balance is too low for this run. Add credit on {name}, then try again.")
            return make("invalid_input", f"{name} could not use that request{': ' + text if text and low != 'bad request' else '.'}")
        if status == 403:
            return make("provider", f"{name} did not allow this action.")
        if status == 404:
            return make("not_found", f"{name} no longer has this world or request. Try again.")
        if status == 422:
            return make("invalid_input", f"{name} could not use that request{': ' + text if text else '.'}")
        if status == 429:
            return make("rate_limited", f"{name} is limiting how fast formcraft can start worlds. Wait a minute, then try again.")
        if status >= 500:
            return make("unavailable", f"{name} had a problem with this request. Try again in a few minutes.")
        return make("provider", f"{name} answered with status {status}{': ' + text if text else '.'}")

    def operation_error(self, error) -> ProviderError:
        name = self.name
        message = http.clean_text(error.get("message"), 300) if isinstance(error, dict) else http.clean_text(error, 300)
        low = message.lower()
        if any(word in low for word in POLICY_WORDS):
            return ProviderError("content_policy", f"{name} declined this request because of its content rules. Change the prompt or the images, then try again.")
        if any(word in low for word in BILLING_WORDS):
            return ProviderError("billing", f"Your {name} balance is too low for this run. Add credit on {name}, then try again.")
        code = error.get("code") if isinstance(error, dict) else None
        return ProviderError("provider", f"{name} could not build this world{': ' + message if message else '.'}", detail={"code": code} if isinstance(code, int) else None)

    async def check_key(self) -> tuple[bool, str]:
        try:
            key = await self.key()
            reply = await self.call("GET", self.url("/credits"), key, timeout=httpx.Timeout(20.0, connect=8.0))
        except ProviderError as err:
            return False, err.message
        if reply.ok():
            body = reply.json()
            left = _credits(body.get("remaining_credits")) if isinstance(body, dict) else ""
            if left:
                dollars = float(body["remaining_credits"]) / CREDITS_PER_USD
                return True, f"World Labs accepted the key. {left} credits left (about ${dollars:,.2f})."
            return True, "World Labs accepted the key."
        if reply.status == 404:
            return False, (
                "World Labs knows this key but the account is not set up for the API. Create the key at platform.worldlabs.ai/api-keys "
                "(Marble app credits do not work with the API)."
            )
        if reply.status == 503:
            return False, "World Labs billing is not available right now. Try again in a few minutes."
        return False, self.fail(reply, "check", key=key).message

    async def upload(self, path: Path, mime: str, name: str) -> str:
        key = await self.key()
        kind, extension, cap = ("image", IMAGES.get(mime), MAX_IMAGE) if mime in IMAGES else ("video", VIDEOS.get(mime), MAX_VIDEO)
        if extension is None:
            raise ProviderError("invalid_input", "World Labs takes PNG, JPEG or WebP images and MP4, MOV or WebM video.")
        try:
            size = (await asyncio.to_thread(path.stat)).st_size
        except OSError:
            raise ProviderError("invalid_input", "A reference file could not be read from the library.") from None
        if size <= 0:
            raise ProviderError("invalid_input", "A reference file is empty.")
        if size > cap:
            raise ProviderError("invalid_input", f"World Labs takes {kind}s up to {cap >> 20} MB. This file is {size >> 20} MB.")
        stem = re.sub(r"[^\w\- ]+", "_", Path(str(name or "")).stem).strip(" _.")[: MAX_NAME - len(extension) - 1] or kind
        start = json.dumps({"file_name": f"{stem}.{extension}", "kind": kind, "extension": extension}).encode()
        reply = await self.call("POST", self.url("/media-assets:prepare_upload"), key, headers={"Content-Type": "application/json"}, content=start)
        if not reply.ok():
            raise self.fail(reply, "upload", key=key)
        data = reply.json()
        asset = data.get("media_asset") if isinstance(data, dict) else None
        info = data.get("upload_info") if isinstance(data, dict) else None
        asset_id = (asset.get("media_asset_id") or asset.get("id")) if isinstance(asset, dict) else None
        target = info.get("upload_url") if isinstance(info, dict) else None
        method = str(info.get("upload_method") or "PUT").upper() if isinstance(info, dict) else "PUT"
        if not isinstance(target, str) or method != "PUT":
            raise ProviderError("provider", f"{self.name} did not return an upload address formcraft can use.", status=reply.status)
        asset_id = ident(asset_id)
        http.public_target(target, self.name, self.dev_origins())
        headers: dict[str, str] = {}
        required = info.get("required_headers")
        if isinstance(required, dict):
            for header, value in required.items():
                if isinstance(header, str) and isinstance(value, str) and HEADER_RE.match(header) and header.lower() not in FORBIDDEN_HEADERS and len(value) <= 512 and not re.search(r"[\r\n]", value):
                    headers[header] = value
        if not any(header.lower() == "content-type" for header in headers):
            headers["Content-Type"] = mime
        headers["Content-Length"] = str(size)
        put = await http.send(
            "PUT", target, who=f"{self.name} storage", headers=headers, content=http.chunks(path, size),
            timeout=httpx.Timeout(connect=10.0, read=120.0, write=60.0, pool=10.0),
        )
        if not put.ok():
            raise http.storage_error(put.status, put.headers, self.name)
        return ASSET_PREFIX + asset_id

    def payload(self, body: dict) -> tuple[dict, str, bool]:
        prompt = body.get("world_prompt") if isinstance(body, dict) else None
        model = body.get("model") if isinstance(body, dict) else None
        if not isinstance(prompt, dict) or not isinstance(prompt.get("type"), str) or not isinstance(model, str) or not model:
            raise ProviderError("invalid_input", "formcraft built a World Labs request without its model or prompt type.")
        prompt = {key: value for key, value in prompt.items() if value is not None}
        if prompt["type"] == "text" and not str(prompt.get("text_prompt") or "").strip():
            raise ProviderError("invalid_input", "A text world needs a prompt.")
        assets = False
        for field in ("image_prompt", "video_prompt"):
            if field in prompt:
                prompt[field] = _reference(prompt[field])
                assets = assets or prompt[field].get("source") == "media_asset"
        if "multi_image_prompt" in prompt:
            prompt["multi_image_prompt"] = _multi(prompt["multi_image_prompt"])
            assets = assets or any(row["content"].get("source") == "media_asset" for row in prompt["multi_image_prompt"])
        nonce = "fc" + randomness.token_hex(6)
        payload = {key: value for key, value in body.items() if key not in ("permission", "world_prompt") and value is not None}
        payload["world_prompt"] = prompt
        title = payload.get("display_name")
        if not isinstance(title, str) or not title.strip():
            title = " ".join(str(prompt.get("text_prompt") or "").split())
        if title:
            payload["display_name"] = title[:MAX_NAME]
        else:
            payload.pop("display_name", None)
        tags = [t[:32] for t in payload.get("tags", []) if isinstance(t, str) and t.strip()] if isinstance(payload.get("tags"), list) else []
        payload["tags"] = [*[t for t in tags if t not in ("formcraft", nonce)][:7], "formcraft", nonce]
        return payload, nonce, assets

    async def submit(self, route: str, body: dict) -> Submission:
        key = await self.key()
        if route != ROUTE:
            raise ProviderError("provider", "formcraft has no World Labs address for this model.")
        payload, nonce, assets = self.payload(body)
        try:
            data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
        except (TypeError, ValueError):
            raise ProviderError("invalid_input", "The request holds a value that cannot be sent.") from None
        since = datetime.now(timezone.utc) - timedelta(seconds=10)
        await starts.take(self.name)
        url = self.url("/worlds:generate")
        headers = {"Content-Type": "application/json"}
        again = assets
        while True:
            try:
                reply = await http.retry_unsent(lambda: self.call("POST", url, key, headers=headers, content=data))
            except ProviderError as err:
                if err.reached() is True:
                    adopted = await self.adopt(key, nonce, since)
                    if adopted is not None:
                        return adopted
                    raise ProviderError(
                        err.category,
                        f"formcraft lost the connection while sending this to {self.name}, so it cannot tell whether {self.name} received it. "
                        f"It was not sent again, to avoid being charged twice. Check your {self.name} worlds, then try again.",
                        detail={"sent": True},
                    ) from None
                raise
            if reply.ok():
                break
            if reply.status == 400 and again and any(word in _text(reply.json()).lower() for word in ASSET_WORDS):
                again = False
                await asyncio.sleep(3.0)
                continue
            if reply.status >= 500:
                adopted = await self.adopt(key, nonce, since)
                if adopted is None:
                    await asyncio.sleep(ADOPT_AGAIN_SEC)
                    adopted = await self.adopt(key, nonce, since)
                if adopted is not None:
                    return adopted
                # a 5xx start may have been taken: never "unavailable" or "provider", those are sent again
                raise ProviderError(
                    "network",
                    f"{self.name} answered the start with an error, so formcraft cannot tell whether {self.name} received it. "
                    f"It was not sent again, to avoid being charged twice. Check your {self.name} worlds, then try again.",
                    detail={"sent": True},
                )
            raise self.fail(reply, "submit", key=key)
        answer = reply.json()
        operation = (answer.get("operation_id") or answer.get("id")) if isinstance(answer, dict) else None
        if not isinstance(operation, str) or not IDENT_RE.match(operation):
            adopted = await self.adopt(key, nonce, since)
            if adopted is not None:
                return adopted
            raise ProviderError(
                "provider",
                f"{self.name} answered in a way formcraft could not read, so it cannot tell whether the world started. "
                f"It was not sent again, to avoid being charged twice. Check your {self.name} worlds, then try again.",
                status=reply.status,
            )
        handles: dict = {"operation_id": operation, "nonce": nonce}
        self.remember(handles, answer)
        return Submission(request_id=operation, handles=handles)

    def remember(self, handles: dict, operation) -> None:
        meta = operation.get("metadata") if isinstance(operation, dict) else None
        world = meta.get("world_id") if isinstance(meta, dict) else None
        if isinstance(world, str) and IDENT_RE.match(world) and handles.get("world_id") != world:
            handles["world_id"] = world

    async def adopt(self, key: str, nonce: str, since: datetime) -> Submission | None:
        body = json.dumps({"page_size": 5, "tags": [nonce], "created_after": since.strftime("%Y-%m-%dT%H:%M:%SZ"), "sort_by": "created_at"}).encode()
        try:
            reply = await self.call("POST", self.url("/worlds:list"), key, headers={"Content-Type": "application/json"}, content=body, timeout=httpx.Timeout(20.0, connect=8.0))
        except ProviderError:
            return None
        data = reply.json() if reply.ok() else None
        worlds = data.get("worlds") if isinstance(data, dict) else None
        if not isinstance(worlds, list):
            return None
        for row in worlds:
            world = _unwrap(row)
            wid = world.get("world_id") if isinstance(world, dict) else None
            if isinstance(wid, str) and IDENT_RE.match(wid):
                log.info("a world start that looked lost was found by its tag")
                return Submission(request_id=wid, handles={"world_id": wid, "nonce": nonce, "adopted": True})
        return None

    async def world_state(self, key: str, world_id: str) -> Status:
        reply = await self.call("GET", self.url(f"/worlds/{ident(world_id)}"), key)
        if not reply.ok():
            raise self.fail(reply, "status", key=key)
        return Status("done") if _has_assets(_unwrap(reply.json())) else Status("running")

    async def status(self, sub: Submission) -> Status:
        key = await self.key()
        handles = sub.handles if isinstance(sub.handles, dict) else {}
        operation = handles.get("operation_id")
        if not operation:
            if handles.get("world_id"):
                return await self.world_state(key, handles["world_id"])
            raise ProviderError("provider", f"This {self.name} request has no saved identifier, so formcraft cannot follow it.")
        reply = await self.call("GET", self.url(f"/operations/{ident(operation)}"), key)
        if reply.status == 404 and handles.get("world_id"):
            return await self.world_state(key, handles["world_id"])
        if not reply.ok():
            raise self.fail(reply, "status", key=key)
        data = reply.json()
        if not isinstance(data, dict):
            raise ProviderError("provider", f"{self.name} sent a status formcraft could not read.", status=reply.status)
        self.remember(handles, data)
        if data.get("done") is not True:
            return Status("running")
        if data.get("error"):
            return Status("failed", error=self.operation_error(data["error"]))
        return Status("done")

    async def result(self, sub: Submission) -> dict:
        key = await self.key()
        handles = sub.handles if isinstance(sub.handles, dict) else {}
        operation = handles.get("operation_id")
        world = None
        cost = None
        if operation:
            reply = await self.call("GET", self.url(f"/operations/{ident(operation)}"), key)
            if reply.ok():
                data = reply.json()
                if not isinstance(data, dict):
                    raise ProviderError("provider", f"{self.name} sent a result formcraft could not read.", status=reply.status)
                self.remember(handles, data)
                if data.get("done") is not True:
                    raise ProviderError("unavailable", f"{self.name} is still building this world.", status=reply.status, retry_after=5.0)
                if data.get("error"):
                    raise self.operation_error(data["error"])
                world = _unwrap(data.get("response"))
                cost = data.get("cost")
            elif not (reply.status == 404 and handles.get("world_id")):
                raise self.fail(reply, "result", key=key)
        wid = None
        if isinstance(world, dict):
            wid = world.get("world_id")
        wid = wid or handles.get("world_id")
        if not _has_assets(world) and isinstance(wid, str):
            reply = await self.call("GET", self.url(f"/worlds/{ident(wid)}"), key)
            if not reply.ok():
                raise self.fail(reply, "result", key=key)
            full = _unwrap(reply.json())
            if isinstance(full, dict):
                world = {**world, **full} if isinstance(world, dict) else full
        if not isinstance(world, dict) or not _has_assets(world):
            raise ProviderError("provider", f"{self.name} finished but sent back no files. Try again.")
        if "world_id" not in world and isinstance(wid, str):
            world = {**world, "world_id": wid}
        world = _with_primary(world)
        world["_operation"] = {"operation_id": operation, "cost": cost}
        return world

    async def fetch_world(self, world_id: str) -> dict:
        key = await self.key()
        reply = await self.call("GET", self.url(f"/worlds/{ident(world_id)}"), key)
        if reply.status == 404:
            raise ProviderError(
                "not_found",
                f"{self.name} has no world with that id on this account. It may have been deleted, or it was made with a different {self.name} key.",
                status=404,
            )
        if not reply.ok():
            raise self.fail(reply, "world", key=key)
        world = _unwrap(reply.json())
        if not isinstance(world, dict):
            raise ProviderError("provider", f"{self.name} sent a world formcraft could not read.", status=reply.status)
        return world

    async def cancel(self, sub: Submission) -> bool:
        return False
