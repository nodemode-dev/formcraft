from __future__ import annotations

import asyncio
import base64
import ipaddress
import json
import logging
import os
import re
import ssl
import threading
import time
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import AsyncIterator, Iterable
from urllib.parse import unquote_to_bytes, urljoin, urlsplit

import httpx

from app.core import config
from app.providers.base import ProviderError

USER_AGENT = f"formcraft/{config.VERSION}"
TIMEOUT = httpx.Timeout(connect=10.0, read=60.0, write=60.0, pool=10.0)
LIMITS = httpx.Limits(max_connections=24, max_keepalive_connections=8, keepalive_expiry=30.0)
MAX_REPLY = 32 << 20
MAX_FILE = 4 << 30
MAX_DATA_URI = 64 << 20
MAX_HOPS = 5
FLUSH = 1 << 20
CHUNK = 1 << 20
MAX_RETRY_AFTER = 3600.0

_state: dict = {"loop": None, "client": None}

for _noisy in ("httpx", "httpcore"):
    logging.getLogger(_noisy).setLevel(logging.WARNING)


def dev() -> bool:
    return os.environ.get("FORMCRAFT_DEV") == "1"


def override(name: str) -> str | None:
    if not dev():
        return None
    value = os.environ.get(name, "").strip().rstrip("/")
    if not value:
        return None
    try:
        parts = urlsplit(value)
        ok = parts.scheme in ("http", "https") and bool(parts.hostname) and not parts.username and not parts.query and not parts.fragment
    except ValueError:
        ok = False
    return value if ok else None


def tls() -> ssl.SSLContext:
    cafile = os.environ.get("SSL_CERT_FILE", "")
    if cafile and os.path.isfile(cafile):
        return ssl.create_default_context(cafile=cafile)
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def client() -> httpx.AsyncClient:
    loop = asyncio.get_running_loop()
    if _state["client"] is None or _state["loop"] is not loop:
        _state["client"] = httpx.AsyncClient(
            verify=tls(),
            timeout=TIMEOUT,
            limits=LIMITS,
            follow_redirects=False,
            headers={"User-Agent": USER_AGENT},
            trust_env=True,
        )
        _state["loop"] = loop
    return _state["client"]


async def close() -> None:
    held = _state["client"]
    _state["client"] = None
    _state["loop"] = None
    if held is not None:
        try:
            await held.aclose()
        except Exception:
            pass


def redact(text: str, secrets: Iterable[str] = ()) -> str:
    for secret in secrets:
        if secret and len(secret) >= 4:
            text = text.replace(secret, "[key]")
    return re.sub(r"(?i)\b(key|bearer)\s+[A-Za-z0-9._:\-]{16,}", r"\1 [hidden]", text)


def clean_text(value: object, limit: int = 300, secrets: Iterable[str] = ()) -> str:
    if not isinstance(value, str):
        return ""
    text = "".join(ch if ch.isprintable() or ch in "\n\t" else " " for ch in value)
    text = " ".join(text.split())
    text = redact(text, secrets)
    if len(text) > limit:
        text = text[: limit - 3].rstrip() + "..."
    return text


def retry_after(headers: httpx.Headers | None) -> float | None:
    raw = headers.get("retry-after") if headers is not None else None
    if not raw:
        return None
    raw = raw.strip()
    try:
        seconds = float(raw)
    except ValueError:
        try:
            seconds = parsedate_to_datetime(raw).timestamp() - time.time()
        except (TypeError, ValueError, OverflowError):
            return None
    if seconds != seconds or seconds < 0:
        return None
    return min(seconds, MAX_RETRY_AFTER)


@dataclass
class Reply:
    status: int
    headers: httpx.Headers
    body: bytes

    def json(self):
        if not self.body:
            return None
        try:
            return json.loads(self.body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return None

    def ok(self) -> bool:
        return 200 <= self.status < 300


def _chain(exc: BaseException):
    seen = 0
    while exc is not None and seen < 6:
        yield exc
        exc = exc.__cause__ or exc.__context__
        seen += 1


def transport(exc: BaseException, who: str) -> ProviderError:
    if isinstance(exc, httpx.PoolTimeout):
        return ProviderError("network", f"formcraft has too many connections open to {who} right now. Try again in a moment.", detail={"sent": False})
    if isinstance(exc, (httpx.ConnectTimeout, httpx.ConnectError, httpx.ProxyError)):
        for link in _chain(exc):
            if isinstance(link, ssl.SSLError) or "CERTIFICATE_VERIFY_FAILED" in str(link):
                return ProviderError(
                    "network",
                    f"formcraft could not make a secure connection to {who}. If this computer uses a proxy or filter, check that its certificate is trusted.",
                    detail={"sent": False},
                )
        return ProviderError("network", f"formcraft could not reach {who}. Check your connection, then try again.", detail={"sent": False})
    if isinstance(exc, (httpx.ReadTimeout, httpx.WriteTimeout)):
        return ProviderError("timeout", f"{who} did not answer in time.", detail={"sent": True})
    if isinstance(exc, (httpx.UnsupportedProtocol, httpx.InvalidURL)):
        return ProviderError("provider", f"formcraft was given an address it cannot use for {who}.", detail={"sent": False})
    return ProviderError("network", f"The connection to {who} was interrupted.", detail={"sent": True})


async def send(
    method: str,
    url: str,
    *,
    who: str,
    headers: dict | None = None,
    content: bytes | AsyncIterator[bytes] | None = None,
    params: dict | None = None,
    timeout: float | httpx.Timeout | None = None,
) -> Reply:
    http = client()
    if isinstance(timeout, (int, float)):
        timeout = httpx.Timeout(float(timeout), connect=min(float(timeout), 10.0))
    try:
        request = http.build_request(method, url, headers=headers, content=content, params=params, timeout=timeout or TIMEOUT)
        response = await http.send(request, stream=True, follow_redirects=False)
        try:
            total = 0
            parts: list[bytes] = []
            async for chunk in response.aiter_bytes():
                total += len(chunk)
                if total > MAX_REPLY:
                    raise ProviderError("provider", f"{who} sent an answer that is larger than formcraft accepts.", status=response.status_code)
                parts.append(chunk)
            return Reply(response.status_code, response.headers, b"".join(parts))
        finally:
            await response.aclose()
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise transport(exc, who) from None


async def retry_unsent(factory, tries: int = 3, delays: tuple = (1.0, 2.0)):
    attempt = 0
    while True:
        attempt += 1
        try:
            return await factory()
        except ProviderError as err:
            if err.category != "network" or err.reached() is not False or attempt >= tries:
                raise
            await asyncio.sleep(delays[min(attempt - 1, len(delays) - 1)])


async def chunks(path: Path, size: int) -> AsyncIterator[bytes]:
    handle = await asyncio.to_thread(path.open, "rb")
    try:
        sent = 0
        while sent < size:
            block = await asyncio.to_thread(handle.read, min(CHUNK, size - sent))
            if not block:
                break
            sent += len(block)
            yield block
    finally:
        await asyncio.to_thread(handle.close)


def _port(parts) -> int | None:
    try:
        return parts.port or {"https": 443, "http": 80}.get(parts.scheme)
    except ValueError:
        return None


def under(url: object, base: str) -> bool:
    if not isinstance(url, str) or not url or len(url) > 2048:
        return False
    if any(ord(ch) <= 32 or ord(ch) == 127 or ch == "\\" for ch in url):
        return False
    try:
        got = urlsplit(url)
        want = urlsplit(base)
    except ValueError:
        return False
    if got.scheme != want.scheme or got.username or got.password or got.fragment:
        return False
    if (got.hostname or "") != (want.hostname or "") or _port(got) != _port(want) or _port(got) is None:
        return False
    return url.startswith(base.rstrip("/") + "/")


def _private_host(host: str) -> bool:
    host = host.strip("[]").lower()
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal", ".lan", ".home.arpa")):
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified


def public_target(url: str, who: str, dev_origins: Iterable[str] = ()) -> None:
    refuse = ProviderError("provider", f"formcraft would not download a file from the address {who} gave, because it is not a public web address.")
    if not isinstance(url, str) or len(url) > 4096 or any(ord(ch) <= 32 or ord(ch) == 127 for ch in url):
        raise refuse
    try:
        parts = urlsplit(url)
        port = _port(parts)
    except ValueError:
        raise refuse from None
    if not parts.hostname or parts.username or parts.password or port is None:
        raise refuse
    if dev():
        for base in dev_origins:
            known = urlsplit(base)
            if parts.scheme == known.scheme and parts.hostname == known.hostname and port == _port(known):
                return
    if parts.scheme != "https" or _private_host(parts.hostname):
        raise refuse


def storage_error(status: int, headers: httpx.Headers, who: str) -> ProviderError:
    if status == 429:
        return ProviderError("rate_limited", f"{who} is limiting uploads right now. Wait a moment, then try again.", status=status, retry_after=retry_after(headers))
    if status >= 500:
        return ProviderError("unavailable", f"{who} storage is not available right now. Try again in a few minutes.", status=status)
    if status in (401, 403):
        return ProviderError("provider", f"{who} storage refused the upload (the upload address may have expired). Try again.", status=status)
    if status == 413:
        return ProviderError("invalid_input", f"{who} storage says that file is too large.", status=status)
    return ProviderError("provider", f"{who} storage refused the upload (status {status}). Try again.", status=status)


def file_error(status: int, headers: httpx.Headers, who: str) -> ProviderError:
    if status in (401, 403, 404, 410):
        return ProviderError("not_found", f"This file is no longer available from {who}. Results are only kept there for a limited time.", status=status)
    if status == 429:
        return ProviderError("rate_limited", f"{who} is limiting downloads right now. Wait a moment, then try again.", status=status, retry_after=retry_after(headers))
    if status >= 500:
        return ProviderError("unavailable", f"{who} could not serve a result file right now. Try again in a few minutes.", status=status)
    return ProviderError("provider", f"{who} answered {status} when formcraft fetched a result file.", status=status)


async def _write_data_uri(url: str, dest: Path, who: str) -> None:
    if len(url) > MAX_DATA_URI:
        raise ProviderError("provider", f"{who} sent a file that is larger than formcraft accepts inline.")
    head, _, payload = url[5:].partition(",")
    try:
        data = base64.b64decode(payload, validate=False) if ";base64" in head.lower() else unquote_to_bytes(payload)
    except (ValueError, TypeError):
        raise ProviderError("provider", f"{who} sent a file formcraft could not read.") from None
    if not data:
        raise ProviderError("provider", f"{who} sent an empty file.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(dest.write_bytes, data)


async def _stream_to(response: httpx.Response, dest: Path, cancel: threading.Event | None, who: str) -> None:
    declared = response.headers.get("content-length", "")
    expected = int(declared) if declared.isdigit() and not response.headers.get("content-encoding") else None
    dest.parent.mkdir(parents=True, exist_ok=True)
    handle = await asyncio.to_thread(dest.open, "wb")
    done = False
    total = 0
    try:
        buffer = bytearray()
        async for chunk in response.aiter_bytes(65536):
            if cancel is not None and cancel.is_set():
                raise asyncio.CancelledError()
            total += len(chunk)
            if total > MAX_FILE:
                raise ProviderError("provider", f"A file from {who} is larger than formcraft will download.")
            buffer += chunk
            if len(buffer) >= FLUSH:
                await asyncio.to_thread(handle.write, bytes(buffer))
                buffer.clear()
        if buffer:
            await asyncio.to_thread(handle.write, bytes(buffer))
        if total == 0:
            raise ProviderError("provider", f"{who} sent an empty file.")
        if expected is not None and total != expected:
            raise ProviderError("network", f"The download from {who} was cut short.", detail={"sent": True})
        done = True
    except httpx.HTTPError as exc:
        raise transport(exc, who) from None
    finally:
        await asyncio.to_thread(handle.close)
        if not done:
            dest.unlink(missing_ok=True)


async def download(url: str, dest: Path, cancel: threading.Event | None, *, who: str, dev_origins: Iterable[str] = ()) -> None:
    origins = list(dev_origins)
    if isinstance(url, str) and url[:5].lower() == "data:":
        await _write_data_uri(url, dest, who)
        return
    current = url
    http = client()
    for _ in range(MAX_HOPS + 1):
        if cancel is not None and cancel.is_set():
            raise asyncio.CancelledError()
        public_target(current, who, origins)
        try:
            request = http.build_request("GET", current, headers={"Accept": "*/*"}, timeout=TIMEOUT)
            response = await http.send(request, stream=True, follow_redirects=False)
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            raise transport(exc, who) from None
        try:
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location", "")
                if not location:
                    raise ProviderError("provider", f"{who} redirected a download without saying where.", status=response.status_code)
                current = urljoin(current, location)
                continue
            if response.status_code != 200:
                raise file_error(response.status_code, response.headers, who)
            await _stream_to(response, dest, cancel, who)
            return
        finally:
            await response.aclose()
    raise ProviderError("provider", f"{who} redirected a download too many times.")
