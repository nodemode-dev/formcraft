from __future__ import annotations

import asyncio
import json
import logging
import mimetypes
import re
from pathlib import Path

import httpx

from app.providers import http
from app.providers.base import Provider, ProviderError, Status, Submission

QUEUE_URL = "https://queue.fal.run"
REST_URL = "https://rest.fal.ai"
API_URL = "https://api.fal.ai/v1"
CHECK_ENDPOINT = "fal-ai/flux/dev"
MAX_BODY = 64 << 20
MAX_UPLOAD = 90 << 20
UPLOAD_LIFETIME_SEC = 86400
ROUTE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)+$")
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
MIME_RE = re.compile(r"^[A-Za-z0-9][\w.+-]*/[A-Za-z0-9][\w.+-]*$")
SUFFIX = {"status_url": "/status", "response_url": "", "cancel_url": "/cancel"}
EXTENSIONS = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif",
    "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm",
    "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mp4": ".m4a", "audio/flac": ".flac", "audio/ogg": ".ogg",
}
AUTH_WORDS = (
    "invalid key", "unknown key", "invalid api key", "key is invalid", "key not found", "invalid authorization",
    "authorization header", "invalid credentials", "key has expired", "key expired", "revoked",
)
BILLING_WORDS = (
    "billing", "balance", "insufficient", "credit", "locked", "spending limit", "exhausted", "payment", "top up", "top-up", "quota",
)
FRIENDLY = {
    "file_download_error": "{name} could not download one of the files sent with this request. It may have expired. Try again.",
    "image_load_error": "{name} could not open one of the images sent with this request.",
    "image_too_small": "A reference image is too small. It needs to be at least {min_width} by {min_height} pixels.",
    "image_too_large": "A reference image is too large. The most this model takes is {max_width} by {max_height} pixels.",
    "file_too_large": "A reference file is too large for this model.",
    "face_detection_error": "This model could not find a face in the image it was given.",
    "audio_duration_too_long": "An audio clip is too long. The longest this model takes is {max_duration} seconds.",
    "audio_duration_too_short": "An audio clip is too short. The shortest this model takes is {min_duration} seconds.",
    "video_duration_too_long": "A video clip is too long for this model.",
    "video_duration_too_short": "A video clip is too short for this model.",
    "unsupported_image_format": "This model does not take that image format.",
    "unsupported_audio_format": "This model does not take that audio format.",
    "unsupported_video_format": "This model does not take that video format.",
    "sequence_too_long": "Too many files or items were sent for this model.",
    "sequence_too_short": "Too few files or items were sent for this model.",
    "feature_not_supported": "This model does not support one of the chosen options.",
}

log = logging.getLogger("formcraft.fal")


def _route(route: object) -> str:
    if not isinstance(route, str) or not ROUTE_RE.match(route) or len(route) > 200:
        raise ProviderError("provider", "formcraft has no valid fal address for this model.")
    return route


def _prune(value):
    if isinstance(value, dict):
        return {key: _prune(item) for key, item in value.items() if item is not None}
    if isinstance(value, list):
        return [_prune(item) for item in value]
    return value


def _whole(value) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and value == value and value >= 0:
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _items(body) -> list[dict]:
    detail = body.get("detail") if isinstance(body, dict) else None
    return [item for item in detail if isinstance(item, dict)] if isinstance(detail, list) else []


def _field(loc) -> str:
    if not isinstance(loc, list):
        return ""
    return " > ".join(str(part) for part in loc if part != "body")


def _text(body, secrets: tuple = ()) -> str:
    if not isinstance(body, dict):
        return ""
    detail = body.get("detail")
    if isinstance(detail, str):
        return http.clean_text(detail, 300, secrets)
    items = _items(body)
    if items:
        first = items[0]
        field = _field(first.get("loc"))
        message = http.clean_text(first.get("msg"), 240, secrets)
        return f"{field}: {message}" if field and message else message
    error = body.get("error")
    if isinstance(error, dict):
        return http.clean_text(error.get("message"), 300, secrets)
    if isinstance(error, str):
        return http.clean_text(body.get("message") or error, 300, secrets)
    return http.clean_text(body.get("message"), 300, secrets)


def _types(body) -> list[str]:
    found: list[str] = []
    if isinstance(body, dict):
        for key in ("type", "error_type"):
            if isinstance(body.get(key), str):
                found.append(body[key].lower())
        if isinstance(body.get("error"), dict) and isinstance(body["error"].get("type"), str):
            found.append(body["error"]["type"].lower())
        for item in _items(body):
            if isinstance(item.get("type"), str):
                found.append(item["type"].lower())
    return found


def _brief(body, secrets: tuple = ()):
    if not isinstance(body, dict):
        return None
    brief: dict = {}
    for key in ("type", "error_type", "status"):
        if isinstance(body.get(key), str):
            brief[key] = http.clean_text(body[key], 80, secrets)
    items = []
    for item in _items(body)[:10]:
        row = {"loc": item.get("loc") if isinstance(item.get("loc"), list) else [], "type": http.clean_text(item.get("type"), 80, secrets), "msg": http.clean_text(item.get("msg"), 240, secrets)}
        if isinstance(item.get("ctx"), dict) and len(json.dumps(item["ctx"], default=str)) < 500:
            row["ctx"] = item["ctx"]
        if isinstance(item.get("categories"), list):
            row["categories"] = [http.clean_text(c, 40) for c in item["categories"][:10] if isinstance(c, str)]
        items.append(row)
    if items:
        brief["items"] = items
    else:
        text = _text(body, secrets)
        if text:
            brief["detail"] = text
    return brief or None


def _derive(base: str, endpoint, rid, which: str) -> str | None:
    if not isinstance(endpoint, str) or not ROUTE_RE.match(endpoint) or not isinstance(rid, str) or not ID_RE.match(rid):
        return None
    owner, app = endpoint.split("/")[:2]
    return f"{base}/{owner}/{app}/requests/{rid}{SUFFIX[which]}"


def _file_name(name: str, mime: str) -> str:
    stem = re.sub(r"[^\w.\- ]+", "_", Path(str(name or "")).name).strip(" .")[:100] or "upload"
    if "." not in stem:
        stem += EXTENSIONS.get(mime) or mimetypes.guess_extension(mime) or ""
    return stem


class FalProvider(Provider):
    id = "fal"
    name = "fal"

    def queue_base(self) -> str:
        return http.override("FORMCRAFT_FAL_QUEUE_URL") or QUEUE_URL

    def rest_base(self) -> str:
        return http.override("FORMCRAFT_FAL_REST_URL") or REST_URL

    def api_base(self) -> str:
        return http.override("FORMCRAFT_FAL_API_URL") or API_URL

    def dev_origins(self) -> list[str]:
        names = ("FORMCRAFT_FAL_QUEUE_URL", "FORMCRAFT_FAL_REST_URL", "FORMCRAFT_FAL_API_URL")
        return [value for value in (http.override(name) for name in names) if value]

    def _auth(self, key: str | None) -> dict:
        headers = {"Accept": "application/json"}
        if key:
            headers["Authorization"] = f"Key {key}"
        return headers

    async def call(self, method: str, url: str, key: str | None, *, headers: dict | None = None, content=None, params=None, timeout=None) -> http.Reply:
        merged = self._auth(key)
        if headers:
            merged.update(headers)
        return await http.send(method, url, who=self.name, headers=merged, content=content, params=params, timeout=timeout)

    def fail(self, reply: http.Reply, where: str, *, route: str | None = None, key: str | None = None) -> ProviderError:
        name = self.name
        status = reply.status
        body = reply.json()
        secrets = (key,) if key else ()
        text = _text(body, secrets)
        low = text.lower()
        types = _types(body)
        after = http.retry_after(reply.headers)
        detail = _brief(body, secrets)
        request_id = reply.headers.get("x-fal-request-id")
        if request_id:
            request_id = http.clean_text(request_id, 64)
            log.info("fal %s answered %s for request %s", where, status, request_id)
            detail = {**(detail or {}), "request_id": request_id}

        def make(category: str, message: str, retry: float | None = None) -> ProviderError:
            return ProviderError(category, message, status=status, retry_after=retry if retry is not None else after, detail=detail)

        auth = make("auth", f"{name} did not accept the key. Check it in Preferences, Connections.")
        billing = make("billing", f"Your {name} balance is too low for this run. Add credit on {name}, then try again.")

        if any("content_policy" in kind for kind in types):
            return self._policy(body, make)
        if status == 401:
            return auth
        if status == 402:
            return billing
        if status == 403:
            if "rejected_key" in types or any(word in low for word in AUTH_WORDS):
                return auth
            if any(word in low for word in BILLING_WORDS):
                return billing
            shown = f": {text}" if text else "."
            return make(
                "provider",
                f"{name} refused this request{shown} The key may not be allowed to use this model, or the account may be locked or over a spending limit. "
                f"Check the key's access level and the balance on fal.ai/dashboard.",
            )
        if status == 404:
            if where == "submit":
                return make("not_found", f"{name} does not offer {route or 'this model'} right now. Pick another model.")
            if where == "check":
                return make("provider", f"{name} did not understand the key test (it answered not found). Try again later.")
            return make("not_found", f"{name} no longer has this request. Results are only kept for a limited time after they finish. Try again.")
        if status == 400:
            if where == "result" and "still in progress" in low:
                return make("unavailable", f"{name} is still finishing this request.", after if after is not None else 2.0)
            if any(word in low for word in AUTH_WORDS):
                return auth
            if any(word in low for word in BILLING_WORDS):
                return billing
            return make("invalid_input", f"{name} could not use that request{': ' + text if text else '.'}")
        if status == 405:
            return make("provider", f"{name} did not accept the way formcraft followed this request (status 405). Try again.")
        if status == 413:
            return make("invalid_input", f"The request is larger than {name} accepts (64 MB). Use smaller files.")
        if status == 422:
            return self._invalid(body, make)
        if status == 429:
            return make("rate_limited", f"{name} is limiting how fast formcraft can send requests. Wait a minute, then try again.")
        if status == 499:
            return make("provider", f"{name} cancelled this request.")
        if status == 504 or status == 408:
            return make("timeout", f"{name} took too long to run this request. Try again.")
        if status >= 500:
            return make("unavailable", f"{name} had a problem running this request. Try again in a few minutes.")
        if 300 <= status < 400:
            return make("provider", f"{name} answered with an unexpected redirect (status {status}).")
        return make("provider", f"{name} answered with status {status}{': ' + text if text else '.'}")

    def _policy(self, body, make) -> ProviderError:
        flagged: list[str] = []
        for item in _items(body):
            cats = item.get("categories")
            if isinstance(cats, list):
                flagged += [c for c in cats if isinstance(c, str) and c != "model_moderated" and c not in flagged]
        extra = f" (flagged: {', '.join(flagged[:6])})" if flagged else ""
        return make("content_policy", f"{self.name} declined this request because its content checker flagged it{extra}. Change the prompt or the reference images, then try again.")

    def _invalid(self, body, make) -> ProviderError:
        items = _items(body)
        for item in items:
            if str(item.get("type", "")).lower() == "content_policy_violation":
                return self._policy(body, make)
        if not items:
            text = _text(body)
            return make("invalid_input", f"{self.name} could not use that request{': ' + text if text else '.'}")
        first = items[0]
        kind = str(first.get("type", "")).lower()
        if kind == "no_media_generated":
            return make("provider", f"{self.name} finished but made nothing for this request. Try changing the prompt.")
        ctx = first.get("ctx") if isinstance(first.get("ctx"), dict) else {}
        template = FRIENDLY.get(kind)
        if template:
            try:
                return make("invalid_input", template.format(name=self.name, **{k: v for k, v in ctx.items() if isinstance(k, str)}))
            except (KeyError, IndexError, ValueError):
                pass
        field = _field(first.get("loc"))
        message = http.clean_text(first.get("msg"), 240) or "the value is not allowed"
        return make("invalid_input", f"{self.name} could not use that request: {field + ': ' if field else ''}{message}")

    def address(self, sub: Submission, which: str) -> str:
        handles = sub.handles if isinstance(sub.handles, dict) else {}
        base = self.queue_base()
        url = handles.get(which)
        if isinstance(url, str) and url:
            if http.under(url, base):
                return url
            raise ProviderError("provider", f"The saved address for this {self.name} request does not belong to {self.name}, so formcraft did not contact it.")
        derived = _derive(base, handles.get("endpoint"), sub.request_id, which)
        if derived:
            return derived
        raise ProviderError("provider", f"This {self.name} request has no saved address, so formcraft cannot follow it.")

    async def check_key(self) -> tuple[bool, str]:
        try:
            key = await self.key()
            reply = await self.call(
                "GET", f"{self.api_base()}/models/pricing", key,
                params={"endpoint_id": CHECK_ENDPOINT}, timeout=httpx.Timeout(20.0, connect=8.0),
            )
        except ProviderError as err:
            return False, err.message
        if reply.ok():
            return True, "fal accepted the key. If a run is refused later, check that the key was created with the API access level."
        return False, self.fail(reply, "check", key=key).message

    async def upload(self, path: Path, mime: str, name: str) -> str:
        key = await self.key()
        try:
            size = (await asyncio.to_thread(path.stat)).st_size
        except OSError:
            raise ProviderError("invalid_input", "A reference file could not be read from the library.") from None
        if size <= 0:
            raise ProviderError("invalid_input", "A reference file is empty.")
        if size > MAX_UPLOAD:
            raise ProviderError("invalid_input", f"A reference file is {size >> 20} MB. formcraft can send {self.name} files up to {MAX_UPLOAD >> 20} MB.")
        ctype = mime if isinstance(mime, str) and MIME_RE.match(mime) else "application/octet-stream"
        start = json.dumps({"file_name": _file_name(name, ctype), "content_type": ctype}).encode()
        lifetime = json.dumps({"expiration_duration_seconds": UPLOAD_LIFETIME_SEC})
        reply = await self.call(
            "POST", f"{self.rest_base()}/storage/upload/initiate", key,
            params={"storage_type": "fal-cdn-v3"},
            headers={"Content-Type": "application/json", "X-Fal-Object-Lifecycle-Preference": lifetime},
            content=start,
        )
        if not reply.ok():
            raise self.fail(reply, "upload", key=key)
        data = reply.json()
        target = data.get("upload_url") if isinstance(data, dict) else None
        final = data.get("file_url") if isinstance(data, dict) else None
        if not isinstance(target, str) or not isinstance(final, str) or not final.startswith(("https://", "http://")):
            raise ProviderError("provider", f"{self.name} did not return an upload address.", status=reply.status)
        http.public_target(target, self.name, self.dev_origins())
        put = await http.send(
            "PUT", target, who=f"{self.name} storage",
            headers={"Content-Type": ctype, "Content-Length": str(size)},
            content=http.chunks(path, size),
            timeout=httpx.Timeout(connect=10.0, read=120.0, write=60.0, pool=10.0),
        )
        if not put.ok():
            raise http.storage_error(put.status, put.headers, self.name)
        return final

    async def submit(self, route: str, body: dict) -> Submission:
        key = await self.key()
        path = _route(route)
        try:
            data = json.dumps(_prune(body), separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
        except (TypeError, ValueError):
            raise ProviderError("invalid_input", "The request holds a value that cannot be sent.") from None
        if len(data) > MAX_BODY:
            raise ProviderError("invalid_input", f"The request is larger than {self.name} accepts (64 MB). Use smaller files.")
        url = f"{self.queue_base()}/{path}"
        headers = {"Content-Type": "application/json", "x-app-fal-disable-fallback": "true"}
        try:
            reply = await http.retry_unsent(lambda: self.call("POST", url, key, headers=headers, content=data))
        except ProviderError as err:
            if err.reached() is True:
                raise ProviderError(
                    err.category,
                    f"formcraft lost the connection while sending this to {self.name}, so it cannot tell whether {self.name} received it. "
                    f"It was not sent again, to avoid being charged twice. Check your {self.name} dashboard, then try again.",
                    detail={"sent": True},
                ) from None
            raise
        if not reply.ok():
            raise self.fail(reply, "submit", route=path, key=key)
        answer = reply.json()
        rid = None
        if isinstance(answer, dict):
            rid = answer.get("request_id") or reply.headers.get("x-fal-request-id")
        if not isinstance(rid, str) or not ID_RE.match(rid):
            raise ProviderError(
                "provider",
                f"{self.name} answered in a way formcraft could not read, so it cannot tell whether the request started. "
                f"It was not sent again, to avoid being charged twice. Check your {self.name} dashboard, then try again.",
                status=reply.status,
            )
        base = self.queue_base()
        handles: dict = {"endpoint": path}
        for which in SUFFIX:
            offered = answer.get(which)
            if isinstance(offered, str) and http.under(offered, base):
                handles[which] = offered
            else:
                if isinstance(offered, str) and offered:
                    log.warning("fal returned an address outside %s for %s; using the documented form", base.split("//")[-1], which)
                handles[which] = _derive(base, path, rid, which)
        return Submission(request_id=rid, handles=handles)

    async def status(self, sub: Submission) -> Status:
        key = await self.key()
        reply = await self.call("GET", self.address(sub, "status_url"), key)
        if reply.status not in (200, 202):
            raise self.fail(reply, "status", key=key)
        data = reply.json()
        if not isinstance(data, dict):
            raise ProviderError("provider", f"{self.name} sent a status formcraft could not read.", status=reply.status)
        state = str(data.get("status", "")).upper()
        if state == "IN_QUEUE":
            return Status("queued", queue_position=_whole(data.get("queue_position")))
        if state == "IN_PROGRESS":
            return Status("running")
        if state == "COMPLETED":
            if not (data.get("error") or data.get("error_type")):
                return Status("done")
            return await self._completed_badly(sub, data, key)
        log.info("fal reported a status formcraft does not know: %s", http.clean_text(state, 40))
        return Status("running")

    async def _completed_badly(self, sub: Submission, data: dict, key: str) -> Status:
        try:
            reply = await self.call("GET", self.address(sub, "response_url"), key)
        except ProviderError:
            return Status("failed", error=self._from_status(data, key))
        if reply.status == 200:
            return Status("done")
        return Status("failed", error=self.fail(reply, "result", key=key))

    def _from_status(self, data: dict, key: str) -> ProviderError:
        kind = str(data.get("error_type") or "").lower()
        text = http.clean_text(data.get("error"), 300, (key,))
        if kind in ("client_cancelled", "client_disconnected"):
            return ProviderError("provider", f"{self.name} cancelled this request.", status=499)
        if "content_policy" in kind:
            return ProviderError("content_policy", f"{self.name} declined this request because of its content rules. Change the prompt or the reference images, then try again.")
        if kind in ("startup_timeout", "request_timeout"):
            return ProviderError("timeout", f"{self.name} took too long to run this request. Try again.")
        if kind.startswith("runner_") or kind == "internal_error":
            return ProviderError("unavailable", f"{self.name} had a problem running this request. Try again in a few minutes.")
        return ProviderError("provider", f"{self.name} could not finish this request{': ' + text if text else '.'}")

    async def result(self, sub: Submission) -> dict:
        key = await self.key()
        reply = await self.call("GET", self.address(sub, "response_url"), key)
        if reply.status != 200:
            raise self.fail(reply, "result", key=key)
        data = reply.json()
        if not isinstance(data, dict):
            raise ProviderError("provider", f"{self.name} sent a result formcraft could not read.", status=reply.status)
        return data

    async def cancel(self, sub: Submission) -> bool:
        key = await self.key()
        reply = await self.call("PUT", self.address(sub, "cancel_url"), key, timeout=httpx.Timeout(10.0, connect=5.0))
        if reply.status == 200:
            return True
        if reply.status == 202:
            return False
        if reply.status == 404:
            return True
        body = reply.json()
        if reply.status == 400 and isinstance(body, dict) and str(body.get("status", "")).upper() == "ALREADY_COMPLETED":
            return False
        raise self.fail(reply, "cancel", key=key)
