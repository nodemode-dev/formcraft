#!/usr/bin/env python3
import argparse
import glob
import json
import os
import platform
import stat
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = "formcraft-engine"
STAMP = (1980, 1, 1, 0, 0, 0)
PLATFORMS = {"darwin": "darwin", "linux": "linux", "win32": "win32"}
ARCHES = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}


def fail(message):
    print("mcpb: " + message, file=sys.stderr)
    return 1


def host_platform():
    return {"darwin": "darwin", "win32": "win32"}.get(sys.platform, "linux")


def find_binary(system):
    if system == "darwin":
        folder = os.path.join(ROOT, "src-tauri", "engine")
        return folder if os.path.isdir(folder) else None
    ext = ".exe" if system == "win32" else ""
    found = sorted(glob.glob(os.path.join(ROOT, "src-tauri", "binaries", ENGINE + "-*" + ext)))
    return found[0] if found else None


def add_entry(archive, name, path):
    info = os.lstat(path)
    entry = zipfile.ZipInfo(name, STAMP)
    entry.create_system = 3
    if stat.S_ISLNK(info.st_mode):
        entry.external_attr = (stat.S_IFLNK | 0o777) << 16
        archive.writestr(entry, os.readlink(path).encode("utf-8"))
        return
    mode = 0o755 if info.st_mode & stat.S_IXUSR else 0o644
    entry.external_attr = (stat.S_IFREG | mode) << 16
    entry.compress_type = zipfile.ZIP_DEFLATED
    with open(path, "rb") as source, archive.open(entry, "w", force_zip64=True) as target:
        while True:
            chunk = source.read(1 << 20)
            if not chunk:
                break
            target.write(chunk)


def server_files(binary, system):
    exe = ENGINE + (".exe" if system == "win32" else "")
    if os.path.isfile(binary):
        rows = [("server/" + exe, binary)]
        beside = os.path.join(os.path.dirname(binary), ENGINE + "-files")
        for base, folders, files in os.walk(beside if system == "win32" else ""):
            folders.sort()
            for name in sorted(files):
                full = os.path.join(base, name)
                rows.append(("server/" + ENGINE + "-files/" + os.path.relpath(full, beside).replace(os.sep, "/"), full))
        return rows
    rows = []
    for base, folders, files in os.walk(binary):
        folders.sort()
        for name in sorted(files + [d for d in folders if os.path.islink(os.path.join(base, d))]):
            full = os.path.join(base, name)
            rows.append(("server/" + os.path.relpath(full, binary).replace(os.sep, "/"), full))
    names = [row[0] for row in rows]
    if "server/" + exe not in names:
        return None
    return rows


def main(argv):
    p = argparse.ArgumentParser(prog="mcpb.py", description="pack the formcraft MCP bundle from a built engine")
    p.add_argument("--binary", help="the built engine: a file, or a folder on macOS (default: src-tauri/binaries or src-tauri/engine)")
    p.add_argument("--out", help="folder for the bundle (default: $DIST, else dist/)")
    p.add_argument("--platform", choices=sorted(PLATFORMS), default=host_platform(), help="platform the engine was built for (default: this one)")
    p.add_argument("--arch", default=ARCHES.get(platform.machine().lower(), platform.machine().lower() or "unknown"), help="arch label for the file name")
    args = p.parse_args(argv)
    with open(os.path.join(ROOT, "setup", "mcpb", "manifest.json"), encoding="utf-8") as handle:
        manifest = json.load(handle)
    with open(os.path.join(ROOT, "src-tauri", "tauri.conf.json"), encoding="utf-8") as handle:
        version = json.load(handle)["version"]
    if manifest.get("version") != version:
        return fail(f"setup/mcpb/manifest.json says {manifest.get('version')} but tauri.conf.json says {version}")
    binary = args.binary or find_binary(args.platform)
    if not binary or not os.path.exists(binary):
        return fail("no built engine found" + (f": {binary}" if binary else "") + ", run ./formcraft freeze first or pass --binary")
    files = server_files(binary, args.platform)
    if files is None:
        return fail(f"the folder {binary} has no {ENGINE} executable at its top")
    icon = os.path.join(ROOT, "assets", "formcraft_icon.png")
    if not os.path.isfile(icon):
        return fail("assets/formcraft_icon.png is missing")
    manifest["compatibility"] = {"platforms": [args.platform]}
    if args.platform != "win32":
        manifest["server"]["mcp_config"].pop("platform_overrides", None)
    out = args.out or os.environ.get("DIST") or os.path.join(ROOT, "dist")
    os.makedirs(out, exist_ok=True)
    target = os.path.join(out, f"formcraft-mcp-{version}-{args.platform}-{args.arch}.mcpb")
    partial = target + ".part"
    try:
        with zipfile.ZipFile(partial, "w", allowZip64=True) as archive:
            entry = zipfile.ZipInfo("manifest.json", STAMP)
            entry.external_attr = 0o100644 << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, json.dumps(manifest, indent=2) + "\n")
            add_entry(archive, "icon.png", icon)
            for name, path in files:
                add_entry(archive, name, path)
        os.replace(partial, target)
    except OSError as error:
        if os.path.exists(partial):
            os.unlink(partial)
        return fail(f"could not write the bundle: {error.strerror}")
    print(f"mcpb: {target} ({os.path.getsize(target)} bytes, {len(files)} server files)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
