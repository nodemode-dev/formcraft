#!/usr/bin/env python3
import json
import os
import re
import sys
import tomllib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION_FORM = re.compile(r"^\d+\.\d+\.\d(?:-[0-9A-Za-z.]+)?$")
CONFIG_PATTERN = r"^VERSION\s*(?::\s*[\w\[\], ]+)?=\s*[\"']([^\"']+)[\"']"
BADGE_PATTERN = r"badge/version-v?(\d+\.\d+\.\d+(?:--[0-9A-Za-z.]+)?)-"
STATUS_PATTERN = r"badge/status-Live%20--%20v(\d+\.\d+\.\d+(?:--[0-9A-Za-z.]+)?)-"


def read_text(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
        return handle.read()


def json_version(rel):
    return json.loads(read_text(rel))["version"]


def package_lock_root(rel):
    return json.loads(read_text(rel))["packages"][""]["version"]


def toml_version(rel):
    return tomllib.loads(read_text(rel))["package"]["version"]


def regex_version(pattern, fix=None):
    def read(rel):
        found = re.search(pattern, read_text(rel), re.M)
        if not found:
            raise LookupError("no version found in the file")
        return found.group(1).replace("--", "-") if fix else found.group(1)
    return read


def cargo_lock_version(rel):
    name = tomllib.loads(read_text("src-tauri/Cargo.toml"))["package"]["name"]
    for entry in tomllib.loads(read_text(rel)).get("package", []):
        if entry.get("name") == name:
            return entry["version"]
    raise LookupError("package " + name + " is not in the lock file")


def workspace_version(rel):
    return tomllib.loads(read_text(rel))["workspace"]["package"]["version"]


REQUIRED = [
    ("src-tauri/tauri.conf.json", json_version),
    ("frontend/package.json", json_version),
    ("src-tauri/Cargo.toml", toml_version),
    ("backend/app/core/config.py", regex_version(CONFIG_PATTERN)),
    ("README.md", regex_version(BADGE_PATTERN, fix=True)),
]

OPTIONAL = [
    ("native/Cargo.toml", workspace_version),
    ("frontend/package-lock.json", json_version),
    ("frontend/package-lock.json (root package)", package_lock_root),
    ("src-tauri/Cargo.lock", cargo_lock_version),
    ("setup/form-app.json", json_version),
    ("setup/mcpb/manifest.json", json_version),
    ("README.md (status badge)", regex_version(STATUS_PATTERN, fix=True)),
]


def read_site(label, reader):
    rel = label.split(" ")[0]
    if not os.path.isfile(os.path.join(ROOT, rel)):
        return "missing", "file not found"
    try:
        return "found", reader(rel)
    except (KeyError, LookupError, ValueError, TypeError, OSError) as error:
        return "unreadable", str(error) or error.__class__.__name__


def main():
    rows = []
    for label, reader in REQUIRED:
        state, value = read_site(label, reader)
        rows.append((label, state, value, True))
    for label, reader in OPTIONAL:
        state, value = read_site(label, reader)
        if state != "missing":
            rows.append((label, state, value, False))
    expected = None
    source = None
    for label, state, value, _required in rows:
        if state == "found":
            expected, source = value, label
            break
    width = max(len(row[0]) for row in rows)
    problems = 0
    print("formcraft version sites")
    for label, state, value, _required in rows:
        if state == "found" and value == expected:
            mark = "ok"
        elif state == "found":
            mark, problems = "DIFFERS", problems + 1
        else:
            mark, problems = state.upper(), problems + 1
        print(f"  {mark:<10} {label:<{width}}  {value}")
    if expected is None:
        print("result: FAIL, no version site could be read")
        return 1
    if not VERSION_FORM.match(expected):
        print(f"result: FAIL, {expected} is not major.minor.patch with a one digit patch")
        return 1
    if problems:
        print(f"result: FAIL, {problems} of {len(rows)} sites do not read {expected} (taken from {source})")
        return 1
    print(f"result: all {len(rows)} sites read {expected}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
