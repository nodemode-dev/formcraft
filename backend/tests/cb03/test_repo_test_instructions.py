from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
PACKS = [ROOT / ".claude" / "skills" / "formcraft-harness", ROOT / ".agents" / "skills" / "formcraft-harness"]
FORBIDDING = ["No tests of any kind", "Never add a test runner", "no tests until stable", "none may be added until"]


def _text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


@pytest.mark.parametrize("pack", PACKS, ids=[".claude", ".agents"])
def test_no_skill_sentence_forbids_tests(pack):
    for path in pack.rglob("*.md"):
        body = _text(path)
        for phrase in FORBIDDING:
            assert phrase not in body, f"{path.relative_to(ROOT)}: {phrase}"


@pytest.mark.parametrize("pack", PACKS, ids=[".claude", ".agents"])
@pytest.mark.parametrize("name", ["SKILL.md", "sub-skills/release-keeper/SUB-SKILL.md"])
def test_the_harness_says_tests_run_through_the_app_command(pack, name):
    assert "./formcraft test" in _text(pack / name)


def test_the_skill_mirror_matches_its_source():
    source, mirror = PACKS
    for path in source.rglob("*.md"):
        assert _text(path) == _text(mirror / path.relative_to(source)), str(path.relative_to(source))


@pytest.mark.parametrize("command", ["./formcraft test", "./formcraft test interface", "./formcraft test engine", "docs/TESTING.md"])
def test_contributing_names_the_test_commands(command):
    assert command in _text(ROOT / "CONTRIBUTING.md")
