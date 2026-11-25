import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]


def _licences() -> str:
    return (ROOT / "LICENSES.md").read_text(encoding="utf-8")


def _rows(text: str) -> dict[str, str]:
    rows = {}
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if line.startswith("| ") and len(cells) >= 3:
            rows.setdefault(cells[0].split(" (")[0].strip("`").lower(), line)
    return rows


def _package() -> dict:
    return json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))


def _pins(name: str) -> dict[str, str]:
    pins = {}
    for line in (ROOT / "backend" / name).read_text(encoding="utf-8").splitlines():
        found = re.match(r"^([A-Za-z0-9_.\-]+)==([^;\s]+)", line.strip())
        if found:
            pins[found.group(1)] = found.group(2)
    return pins


@pytest.mark.parametrize("section", ["dependencies", "devDependencies"])
def test_every_window_package_has_a_row_with_its_pinned_version(section):
    rows = _rows(_licences())
    for name, version in _package()[section].items():
        assert name.lower() in rows, name
        assert version in rows[name.lower()], name


def test_every_engine_pin_has_a_row_with_its_pinned_version():
    rows = _rows(_licences())
    for name, version in _pins("requirements.txt").items():
        assert name.lower() in rows, name
        assert version in rows[name.lower()], name


@pytest.mark.parametrize(("name", "licence"), [("@xterm/xterm", "MIT"), ("@xterm/addon-fit", "MIT"), ("websockets", "BSD-3-Clause"), ("ptyprocess", "ISC"), ("pywinpty", "MIT")])
def test_the_terminal_packages_name_their_licence(name, licence):
    assert licence in _rows(_licences())[name]


@pytest.mark.parametrize("name", ["@xterm/xterm", "@xterm/addon-fit", "websockets", "ptyprocess", "pywinpty"])
def test_notice_names_each_shipped_terminal_package(name):
    assert name in (ROOT / "NOTICE").read_text(encoding="utf-8")
