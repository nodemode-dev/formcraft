#!/usr/bin/env python3
"""Build tool, not shipped: checks the starter pack manifest.

Checks every entry's fields, that its address is pinned to a commit on an allowed host, and that the
file behind the address has the stated size and SHA-256. Run it before a release:

    python setup/pack_manifest.py                      # the manifest that ships in the engine
    python setup/pack_manifest.py path/to/manifest.json
    python setup/pack_manifest.py --quick              # fields, pins and sizes only (no full download)
    python setup/pack_manifest.py --only kaykit-knight --timeout 60
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import ssl
import sys
import urllib.request
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "backend" / "app" / "pack" / "manifest.json"
HOSTS = {"raw.githubusercontent.com", "github.com", "media.githubusercontent.com", "objects.githubusercontent.com"}
LICENCES = {"CC0-1.0", "CC-BY-4.0"}
KINDS = {"character", "set", "sky"}
ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
RAW_RE = re.compile(r"^/([^/]+)/([^/]+)/([^/]+)/(.+)$")


def tls() -> ssl.SSLContext:
    cafile = os.environ.get("SSL_CERT_FILE", "")
    if cafile and os.path.isfile(cafile):
        return ssl.create_default_context(cafile=cafile)
    return ssl.create_default_context()


def pinned(url: str) -> str | None:
    parts = urlsplit(url)
    if parts.scheme != "https":
        return "the address is not https"
    if parts.hostname not in HOSTS:
        return f"host {parts.hostname} is not an allowed starter pack host"
    if parts.hostname in ("raw.githubusercontent.com", "media.githubusercontent.com"):
        match = RAW_RE.match(parts.path)
        if not match or not COMMIT_RE.match(match.group(3)):
            return "the address is not pinned to a 40 character commit"
    elif "/releases/download/" not in parts.path and "/raw/" not in parts.path:
        return "a github.com address must be a release download or a raw path pinned to a commit"
    return None


def check_fields(entry: dict, seen: set[str]) -> list[str]:
    bad: list[str] = []
    name = entry.get("id")
    if not isinstance(name, str) or not ID_RE.match(name):
        return [f"invalid id {name!r}"]
    if name in seen:
        bad.append("id appears twice")
    seen.add(name)
    if entry.get("kind") not in KINDS:
        bad.append(f"kind must be one of {sorted(KINDS)}")
    if entry.get("licence") not in LICENCES:
        bad.append(f"licence must be one of {sorted(LICENCES)}")
    for key in ("name", "source", "credit", "author"):
        if not isinstance(entry.get(key), str) or not entry[key].strip():
            bad.append(f"{key} is missing")
    if entry.get("kind") == "character" and not entry.get("rig"):
        bad.append("a character needs a rig key")
    if entry.get("kind") == "character" and entry.get("facing", "+z") not in ("+z", "-z", "+x", "-x"):
        bad.append("facing must be +z, -z, +x or -x")
    files = entry.get("files")
    if not isinstance(files, list) or not files:
        return bad + ["files must be a non-empty list"]
    if entry.get("file") not in [f.get("path") for f in files if isinstance(f, dict)]:
        bad.append("file must name one of the paths in files")
    return bad


def check_file(entry: dict, item_id: str) -> list[str]:
    bad: list[str] = []
    path = entry.get("path")
    if not isinstance(path, str) or not path or path.startswith("/") or "\\" in path or ".." in PurePosixPath(path).parts:
        bad.append("path is not a safe relative path")
    if not isinstance(entry.get("sha256"), str) or not SHA_RE.match(entry["sha256"]):
        bad.append("sha256 must be 64 lowercase hex characters")
    size = entry.get("bytes")
    if isinstance(size, bool) or not isinstance(size, int) or size <= 0:
        bad.append("bytes must be a positive whole number")
    url = entry.get("url")
    if entry.get("bundled") is True:
        local = DEFAULT.parent.joinpath(*PurePosixPath(path).parts) if isinstance(path, str) and not bad else None
        if local is None or not local.is_file():
            bad.append("bundled file is not in backend/app/pack")
        elif local.stat().st_size != entry.get("bytes") or hashlib.sha256(local.read_bytes()).hexdigest() != entry.get("sha256"):
            bad.append("bundled file does not match its sha256 or size")
    elif not isinstance(url, str):
        bad.append("url is missing")
    else:
        why = pinned(url)
        if why:
            bad.append(why)
    return bad


def fetch(url: str, timeout: float, full: bool) -> tuple[int, str | None, str | None]:
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=tls()))
    request = urllib.request.Request(url, method="GET" if full else "HEAD", headers={"User-Agent": "formcraft-pack-check"})
    digest = hashlib.sha256()
    total = 0
    try:
        with opener.open(request, timeout=timeout) as response:
            if not full:
                length = response.headers.get("Content-Length", "")
                return (int(length) if length.isdigit() else -1), None, None
            for block in iter(lambda: response.read(1 << 20), b""):
                total += len(block)
                digest.update(block)
    except Exception as err:  # noqa: BLE001 - report any network failure as text
        return -1, None, f"{type(err).__name__}: {err}"
    return total, digest.hexdigest(), None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("manifest", nargs="?", default=str(DEFAULT))
    ap.add_argument("--quick", action="store_true", help="do not download; compare Content-Length only")
    ap.add_argument("--only", action="append", default=[], help="check only this id (repeatable)")
    ap.add_argument("--timeout", type=float, default=30.0)
    args = ap.parse_args()

    data = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    if data.get("schema") != 1 or not isinstance(data.get("items"), list):
        print("manifest: schema must be 1 and items must be a list")
        return 2
    failures = 0
    seen: set[str] = set()
    paths: set[str] = set()
    total = 0
    for entry in data["items"]:
        name = entry.get("id", "?") if isinstance(entry, dict) else "?"
        if args.only and name not in args.only:
            continue
        problems = check_fields(entry, seen) if isinstance(entry, dict) else ["entry is not an object"]
        files = entry.get("files") if isinstance(entry, dict) and isinstance(entry.get("files"), list) else []
        for part in files:
            label = part.get("path", "?") if isinstance(part, dict) else "?"
            sub = check_file(part, name) if isinstance(part, dict) else ["file entry is not an object"]
            if isinstance(part, dict) and isinstance(part.get("path"), str):
                low = part["path"].lower()
                if low in paths:
                    sub.append("path is used twice")
                paths.add(low)
            if not sub and part.get("bundled") is True:
                total += part["bytes"]
            elif not sub:
                size, found, error = fetch(part["url"], args.timeout, not args.quick)
                if error:
                    sub.append(error)
                elif size != part["bytes"] and not (args.quick and size == -1):
                    sub.append(f"size is {size}, manifest says {part['bytes']}")
                elif found is not None and found != part["sha256"]:
                    sub.append(f"sha256 is {found}, manifest says {part['sha256']}")
                total += part["bytes"]
            problems += [f"{label}: {p}" for p in sub]
        if isinstance(entry, dict) and entry.get("pending"):
            problems = [p for p in problems if "HTTP Error 404" not in p]
        print(f"{'FAIL' if problems else 'ok  '} {name}" + "".join(f"\n       {p}" for p in problems))
        failures += bool(problems)
    claimed = data.get("totalBytes")
    if isinstance(claimed, int) and not args.only:
        listed = sum(p.get("bytes", 0) for e in data["items"] if isinstance(e, dict) for p in e.get("files", []) if isinstance(p, dict))
        if listed != claimed:
            print(f"FAIL totalBytes says {claimed}, the files add up to {listed}")
            failures += 1
    print(f"{len(seen)} entries, {total / (1 << 20):.1f} MB listed, {failures} failing")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
