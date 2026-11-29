import os
import re
from pathlib import Path

NEVER = re.compile(r'[\x00-\x1f\x7f&|<>^()!%"]')
REFUSED = ("This program is a Windows command script, which starts through the command interpreter, and one of its words holds "
           "a character that interpreter reads itself (& | < > ^ ( ) ! % \" or a control character), so it was not started. "
           "Pass long or free text through standard input or a file if the program supports it.")
SUFFIXES = (".cmd", ".bat")
SCRIPTS = (".js", ".cjs", ".mjs")
HERE = re.compile(r"^%~?dp0%?[\\/]?", re.IGNORECASE)
QUOTED = re.compile(r'"([^"]*)"')
MAX_BYTES = 64 * 1024


def safe(words: list) -> bool:
    return all(isinstance(word, (str, Path)) and not NEVER.search(str(word)) for word in words)


def _text(shim: Path) -> str | None:
    try:
        if not shim.is_file() or shim.stat().st_size > MAX_BYTES:
            return None
        return shim.read_bytes().decode("utf-8", errors="replace")
    except OSError:
        return None


def _target(text: str) -> str | None:
    line = next((ln for ln in reversed(text.splitlines()) if "%*" in ln), None)
    if line is None:
        return None
    named = [HERE.sub("", word) for word in QUOTED.findall(line) if HERE.match(word)]
    named = [word for word in named if word.lower() != "node.exe"]
    return named[-1] if named and "%" not in named[-1] else None


def _inside(target: Path, shim: Path) -> bool:
    folder = shim.parent.resolve()
    root = folder.parent if folder.name.lower() == ".bin" else folder
    return target.is_relative_to(root)


def _node(shim: Path, env: dict) -> str | None:
    folders = [str(shim.parent)] + [p for p in (env.get("PATH") or "").split(";") if p]
    return next((str(Path(f) / "node.exe") for f in folders if (Path(f) / "node.exe").is_file()), None)


def resolve(path: str | os.PathLike, env: dict | None = None) -> list[str] | None:
    """The program an npm-style command script starts, as words to run without the command interpreter: [node, script]
    for a JavaScript target, [program] for an .exe target. None when the script is not of that form or its target is
    missing or outside the script's folder."""
    shim = Path(path)
    text = _text(shim) if shim.suffix.lower() in SUFFIXES else None
    rel = _target(text) if text else None
    if not rel:
        return None
    target = Path(shim.parent, *[part for part in re.split(r"[\\/]+", rel) if part]).resolve()
    if not target.is_file() or not _inside(target, shim):
        return None
    if target.suffix.lower() == ".exe":
        return [str(target)]
    if target.suffix.lower() in SCRIPTS:
        node = _node(shim, os.environ if env is None else env)
        return [node, str(target)] if node else None
    return None
