#!/usr/bin/env python3
import argparse
import glob
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def cmd_config(args):
    conf, bundle = {}, {}
    if os.environ.get("TAURI_SIGNING_PRIVATE_KEY"):
        bundle["createUpdaterArtifacts"] = True
        pub = os.environ.get("TAURI_UPDATER_PUBKEY", "")
        if pub:
            conf["plugins"] = {"updater": {"pubkey": pub}}
        else:
            with open(os.path.join(ROOT, "src-tauri", "tauri.conf.json"), encoding="utf-8") as handle:
                if not json.load(handle).get("plugins", {}).get("updater", {}).get("pubkey"):
                    print("warning: the updater key is set but no public key is configured, so installed apps cannot verify updates", file=sys.stderr)
    if bundle:
        conf["bundle"] = bundle
    print(json.dumps(conf) if conf else "")
    return 0


def built_trees():
    pattern = os.path.join(ROOT, "src-tauri", "target", "**", "bundle", "deb", "*", "data")
    return sorted(path for path in glob.glob(pattern, recursive=True) if os.path.isdir(os.path.join(path, "usr")))


def built_debs():
    pattern = os.path.join(ROOT, "src-tauri", "target", "**", "bundle", "deb", "*.deb")
    return sorted(glob.glob(pattern, recursive=True))


def tar_tree(tree, version, arch, out):
    base = f"formcraft-{version}-linux-{arch}"
    target = os.path.join(out, base + ".tar.gz")
    partial = target + ".part"

    def clean(info):
        info.uid = info.gid = 0
        info.uname = info.gname = ""
        info.mtime = 0
        return info

    os.makedirs(out, exist_ok=True)
    with tarfile.open(partial, "w:gz") as archive:
        archive.add(os.path.join(tree, "usr"), arcname=base + "/usr", filter=clean)
    os.replace(partial, target)
    print(target)
    return 0


def cmd_linux_tar(args):
    if sys.platform != "linux":
        print("linux-tar: this runs on Linux only", file=sys.stderr)
        return 1
    with open(os.path.join(ROOT, "src-tauri", "tauri.conf.json"), encoding="utf-8") as handle:
        version = json.load(handle)["version"]
    out = args.out or os.environ.get("DIST") or os.path.join(ROOT, "dist")
    arch = {"x86_64": "x64", "aarch64": "arm64"}.get(platform.machine(), platform.machine())
    trees = built_trees()
    if trees:
        return tar_tree(trees[-1], version, arch, out)
    debs = built_debs()
    if not debs:
        print("linux-tar: nothing is built, run ./formcraft desktop build first", file=sys.stderr)
        return 1
    if not shutil.which("dpkg-deb"):
        print("linux-tar: found a .deb but dpkg-deb is not installed to unpack it", file=sys.stderr)
        return 1
    with tempfile.TemporaryDirectory() as scratch:
        done = subprocess.run(["dpkg-deb", "-x", debs[-1], scratch])
        if done.returncode != 0 or not os.path.isdir(os.path.join(scratch, "usr")):
            print("linux-tar: the .deb could not be unpacked", file=sys.stderr)
            return 1
        return tar_tree(scratch, version, arch, out)


def parser():
    p = argparse.ArgumentParser(prog="package_desktop.py", description="formcraft desktop packaging steps")
    sub = p.add_subparsers(dest="cmd", required=True)
    sp = sub.add_parser("config", help="print the Tauri --config JSON built from the environment, or an empty line")
    sp.set_defaults(fn=cmd_config)
    sp = sub.add_parser("linux-tar", help="pack the built Linux app tree into a .tar.gz")
    sp.add_argument("--out", help="folder for the archive (default: $DIST, else dist/)")
    sp.set_defaults(fn=cmd_linux_tar)
    return p


def main(argv):
    args = parser().parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
