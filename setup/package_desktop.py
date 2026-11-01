#!/usr/bin/env python3
import argparse
import json
import os
import sys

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


def parser():
    p = argparse.ArgumentParser(prog="package_desktop.py", description="formcraft desktop packaging steps")
    sub = p.add_subparsers(dest="cmd", required=True)
    sp = sub.add_parser("config", help="print the Tauri --config JSON built from the environment, or an empty line")
    sp.set_defaults(fn=cmd_config)
    return p


def main(argv):
    args = parser().parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
