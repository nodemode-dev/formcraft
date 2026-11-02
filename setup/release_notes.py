#!/usr/bin/env python3
import argparse
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADING = re.compile(r"^##\s+v?(\d+\.\d+\.\d(?:-[0-9A-Za-z.]+)?)(?:\s|$)")
TOP = re.compile(r"^##\s")


def section(text, version):
    lines = text.splitlines()
    start = None
    for index, line in enumerate(lines):
        found = HEADING.match(line)
        if found and found.group(1) == version:
            start = index + 1
            break
    if start is None:
        return None
    end = len(lines)
    for index in range(start, len(lines)):
        if TOP.match(lines[index]):
            end = index
            break
    return "\n".join(lines[start:end]).strip("\n") + "\n"


def main(argv):
    p = argparse.ArgumentParser(prog="release_notes.py", description="print the CHANGELOG section of a version")
    p.add_argument("version", help="X.Y.Z or vX.Y.Z")
    p.add_argument("--changelog", default=os.path.join(ROOT, "CHANGELOG.md"))
    p.add_argument("--out", help="write to this file instead of standard output")
    args = p.parse_args(argv)
    version = args.version[1:] if args.version.startswith("v") else args.version
    if not re.fullmatch(r"\d+\.\d+\.\d(?:-[0-9A-Za-z.]+)?", version):
        print(f"release_notes: {args.version} is not a version", file=sys.stderr)
        return 2
    try:
        with open(args.changelog, encoding="utf-8") as handle:
            text = handle.read()
    except OSError as error:
        print(f"release_notes: cannot read {args.changelog}: {error.strerror}", file=sys.stderr)
        return 1
    body = section(text, version)
    if body is None:
        print(f"release_notes: CHANGELOG.md has no section for {version}", file=sys.stderr)
        return 1
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(body)
    else:
        sys.stdout.write(body)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
