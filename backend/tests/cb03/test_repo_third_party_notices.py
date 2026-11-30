import json
import subprocess
import sys
from pathlib import Path

import pytest

from app.core import config

ROOT = Path(__file__).resolve().parents[3]
NOTICES = ROOT / "THIRD-PARTY-NOTICES.txt"


@pytest.fixture
def notices(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "setup"))
    import notices as module

    return module


def test_the_check_passes_on_this_tree():
    done = subprocess.run([sys.executable, str(ROOT / "setup" / "notices.py"), "--check"], capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stdout + done.stderr
    assert "cover everything that ships" in done.stdout


def test_every_shipped_kind_has_its_sections():
    text = NOTICES.read_text(encoding="utf-8")
    for line in ("runtime: python ", "runtime: pyinstaller-bootloader 6.22.3", "python: fastapi 0.141.1", "python: pywinpty 3.0.5",
                 "python: secretstorage 3.5.0", "npm: three 0.186.1", "npm: mediabunny 1.61.6", "crate: tauri ", "binary: ffmpeg "):
        assert line in text, line


def test_full_texts_are_present_not_only_names():
    text = NOTICES.read_text(encoding="utf-8")
    assert "Permission is hereby granted, free of charge" in text
    assert "TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION" in text
    assert "Mozilla Public License Version 2.0" in text
    assert "SIL OPEN FONT LICENSE" in text.upper()
    assert "Bootloader Exception" in text or "bootloader exception" in text.lower()


def test_every_production_npm_package_and_every_locked_crate_is_listed(notices):
    listed = {(s.kind, s.name, s.version) for s in notices.parse(NOTICES.read_text(encoding="utf-8"))}
    lock = json.loads((ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for path, meta in lock.items():
        if path.startswith("node_modules/") and not meta.get("dev") and not meta.get("devOptional"):
            assert ("npm", path.split("node_modules/")[-1], meta["version"]) in listed, path
    for name, version in notices.notices_crates.locked_crates(str(ROOT / "src-tauri")):
        assert ("crate", name, version) in listed, name


def test_a_package_that_ships_without_a_notice_fails_the_check(notices, monkeypatch, tmp_path):
    text = NOTICES.read_text(encoding="utf-8")
    start = text.index("npm: three ")
    cut = tmp_path / "notices.txt"
    cut.write_text(text[:start] + "npm: three-gone 0.0.0" + text[start + len("npm: three 0.186.1"):], encoding="utf-8")
    monkeypatch.setattr(notices, "OUT", str(cut))
    problems = notices.check()
    assert any(p.startswith("npm three 0.186.1 ships but has no notice") for p in problems)
    assert any(p.startswith("npm three-gone 0.0.0 has a notice but no longer ships") for p in problems)


def test_a_crate_written_without_its_registry_source_fails_the_check(notices, monkeypatch, tmp_path):
    sections = notices.parse(NOTICES.read_text(encoding="utf-8"))
    for section in sections:
        if section.kind == "crate" and section.name == "tauri":
            section.files, section.note = [], notices.CRATE_NOTES["missing"]
    cut = tmp_path / "notices.txt"
    cut.write_text(notices.render(sections), encoding="utf-8")
    monkeypatch.setattr(notices, "OUT", str(cut))
    assert any(p.startswith("crate tauri ") and "has no licence text" in p for p in notices.check())


def test_a_missing_file_fails_the_check(notices, monkeypatch, tmp_path):
    monkeypatch.setattr(notices, "OUT", str(tmp_path / "none.txt"))
    problems = notices.check()
    assert len(problems) == 1 and problems[0].endswith("none.txt is missing")


def test_a_requirement_for_no_shipped_platform_is_not_a_root(notices):
    roots = notices.requirement_roots()
    assert "importlib-metadata" not in roots and "zipp" not in roots
    assert roots["pywinpty"] == "3.0.5" and roots["secretstorage"] == "3.5.0"


def test_writing_from_its_own_output_changes_nothing(notices):
    text = NOTICES.read_text(encoding="utf-8")
    assert notices.render(notices.parse(text)) == text


def test_the_engine_serves_the_notices_as_text(client):
    res = client.get("/api/notices")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/plain")
    assert "runtime: python " in res.text and "binary: ffmpeg " in res.text


def test_a_build_without_the_notices_says_so(client, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "notices_path", lambda: tmp_path / "none.txt")
    res = client.get("/api/notices")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "no_notices"


def test_a_frozen_engine_reads_the_copy_bundled_beside_it(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert config.notices_path() == tmp_path / "THIRD-PARTY-NOTICES.txt"


def test_crates_published_without_a_licence_file_carry_the_vendored_text(notices):
    sections = {(s.kind, s.name, s.version): s for s in notices.parse(NOTICES.read_text(encoding="utf-8"))}
    vendored = ROOT / "setup" / "licence_texts" / "crate"
    folders = sorted(p.name for p in vendored.iterdir() if p.is_dir())
    assert folders
    for folder in folders:
        name, version = folder.rsplit("-", 1)
        section = sections[("crate", name, version)]
        assert "kept in setup/licence_texts" in section.note, folder
        assert "SOURCE.txt" in [n for n, _ in section.files] and len(section.files) >= 2, folder
    assert not any(s.note == notices.CRATE_NOTES["no-files"] for s in sections.values())


def test_the_vendored_note_names_the_upstream_ref_or_the_spdx_text(notices):
    upstream = notices.notices_crates.vendored_note(
        "Upstream licence files\nRepository: https://github.com/a/b\nRef: abc123\nFiles:\n  LICENSE: https://x\n")
    assert "https://github.com/a/b at abc123" in upstream
    rebuilt = notices.notices_crates.vendored_note(
        "reconstructed from SPDX MIT, holders from authors\n\nStandard text: spdx/license-list-data v3.29.0\n")
    assert "reconstructed from SPDX MIT" in rebuilt and "spdx/license-list-data v3.29.0" in rebuilt


def test_vendored_texts_read_the_folder_and_skip_an_absent_one(notices, tmp_path):
    folder = tmp_path / "demo-1.0.0"
    folder.mkdir()
    (folder / "LICENSE-MIT").write_text("MIT text\n", encoding="utf-8")
    (folder / "SOURCE.txt").write_text("Repository: https://github.com/a/b\nRef: r1\n", encoding="utf-8")
    files, note = notices.notices_crates.vendored_texts(("demo", "1.0.0"), str(tmp_path))
    assert [n for n, _ in files] == ["LICENSE-MIT", "SOURCE.txt"] and "at r1" in note
    assert notices.notices_crates.vendored_texts(("other", "1.0.0"), str(tmp_path)) is None


def test_a_crate_left_without_any_licence_text_fails_the_check(notices, monkeypatch, tmp_path):
    sections = notices.parse(NOTICES.read_text(encoding="utf-8"))
    for section in sections:
        if section.kind == "crate" and section.name == "selectors":
            section.files, section.note = [], notices.CRATE_NOTES["no-files"]
    cut = tmp_path / "notices.txt"
    cut.write_text(notices.render(sections), encoding="utf-8")
    monkeypatch.setattr(notices, "OUT", str(cut))
    assert any(p.startswith("crate selectors ") and "has no licence text" in p for p in notices.check())
