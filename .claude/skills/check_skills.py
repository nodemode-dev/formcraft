#!/usr/bin/env python3
import ast
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DEFAULT_PLAN = "/home/claude/work/sidecar/formcraft_planning_docs_sidecar_v0.7.0/DEV_PLAN_release_v0.8.0.md"
MCP_TOOLS = os.path.join(ROOT, "backend", "app", "services", "mcp_tools.py")
TOOL_MAP = os.path.join(HERE, "formcraft-harness", "references", "tool-map.md")
DRIVING = os.path.join(HERE, "formcraft-driving")

NAME_MAX = 64
DESC_MAX = 1024
SIZE_MAX = 30 * 1024 * 1024
FILES_MAX = 200
MEDIA_MAX = 67
ALLOWED_KEYS = {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
ARCHIVES = {".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar", ".skill", ".mcpb", ".jar", ".whl"}
MEDIA = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tiff", ".mp4", ".mov", ".webm", ".mkv", ".avi", ".mp3", ".wav", ".flac", ".ogg", ".m4a", ".opus"}
JUNK = {"__pycache__", "node_modules", ".git", ".DS_Store", "Thumbs.db"}
TAG = re.compile(r"<\s*/?\s*[A-Za-z][A-Za-z0-9._:-]*(?:\s[^<>]*?)?/?\s*>")
NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
TOOL_RE = re.compile(r"^(?:generate|[a-z]+(?:_[a-z0-9]+)+)$")
NOT_TOOLS = {"plan_invalid", "provider_not_configured", "window_required", "not_a_project_file", "unsupported_project_kind", "invalid_kind", "unknown_setting", "invalid_setting", "tools_list", "list_changed"}
EMOJI_RANGES = ((0x2600, 0x27BF), (0x2B00, 0x2BFF), (0xFE0E, 0xFE0F), (0x1F000, 0x1FAFF))
EM_DASH = chr(0x2014)

failures = []
notes = []


def fail(where, message):
    failures.append("FAIL " + where + ": " + message)


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def is_emoji(ch):
    code = ord(ch)
    return any(low <= code <= high for low, high in EMOJI_RANGES)


def frontmatter(text):
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---", 4)
    if end < 0:
        return None
    fields = {}
    key = None
    for line in text[4:end].split("\n"):
        match = re.match(r"^([A-Za-z][\w-]*):\s*(.*)$", line)
        if match and not line.startswith(" "):
            key = match.group(1)
            fields[key] = match.group(2)
        elif key and line.startswith(" "):
            fields[key] += "\n" + line
    return fields


def scalar(raw):
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "\"'":
        return raw[1:-1].replace('\\"', '"'), True
    return raw, False


def walk(folder):
    for base, dirs, names in os.walk(folder):
        for junk in [d for d in dirs if d in JUNK]:
            fail(os.path.relpath(os.path.join(base, junk), ROOT), "junk directory in a skill")
            dirs.remove(junk)
        for name in names:
            yield os.path.join(base, name)


def check_skill(folder):
    skill = os.path.basename(folder)
    rel = os.path.relpath(folder, ROOT)
    files = list(walk(folder))
    skill_files = [f for f in files if os.path.basename(f).lower() == "skill.md"]
    if [os.path.basename(f) for f in skill_files] != ["SKILL.md"] or os.path.dirname(skill_files[0]) != folder:
        fail(rel, "needs exactly one SKILL.md at the skill root and no other file named like it")
        return
    total = sum(os.path.getsize(f) for f in files)
    if total >= SIZE_MAX:
        fail(rel, "size " + str(total) + " bytes is not under 30 MB")
    if len(files) > FILES_MAX:
        fail(rel, str(len(files)) + " files exceeds " + str(FILES_MAX))
    media = [f for f in files if os.path.splitext(f)[1].lower() in MEDIA]
    if len(media) > MEDIA_MAX:
        fail(rel, str(len(media)) + " media files exceeds " + str(MEDIA_MAX))
    notes.append("NOTE " + rel + ": " + str(len(files)) + " files, " + str(len(media)) + " media, " + str(total) + " bytes")
    for path in files:
        short = os.path.relpath(path, ROOT)
        base = os.path.basename(path)
        ext = os.path.splitext(base)[1].lower()
        if ext in ARCHIVES:
            fail(short, "archive file inside a skill")
        if base.lower() == "readme.md":
            fail(short, "README inside a skill")
        if base.lower() == "sub-skill.md" and base != "SUB-SKILL.md":
            fail(short, "sub-skill file must be spelled SUB-SKILL.md")
        if ext in MEDIA or ext in ARCHIVES:
            continue
        try:
            text = read(path)
        except (UnicodeDecodeError, OSError):
            fail(short, "not readable as UTF-8 text")
            continue
        for number, line in enumerate(text.split("\n"), 1):
            if any(is_emoji(ch) for ch in line):
                fail(short + ":" + str(number), "emoji codepoint")
            if ext == ".md":
                if EM_DASH in line:
                    fail(short + ":" + str(number), "U+2014 in markdown")
                if TAG.search(line):
                    fail(short + ":" + str(number), "tag-shaped text in markdown")
            if "\\" in line and ext == ".md" and re.search(r"[A-Za-z]\\[A-Za-z]", line):
                fail(short + ":" + str(number), "backslash path in markdown")
    for path in [f for f in files if os.path.basename(f) in ("SKILL.md", "SUB-SKILL.md")]:
        short = os.path.relpath(path, ROOT)
        fields = frontmatter(read(path))
        if fields is None:
            fail(short, "no frontmatter between two fences at the top")
            continue
        root_file = os.path.basename(path) == "SKILL.md"
        if root_file:
            for key in fields:
                if key not in ALLOWED_KEYS:
                    fail(short, "frontmatter key not accepted by claude.ai upload: " + key)
        name, _ = scalar(fields.get("name", ""))
        desc, quoted = scalar(fields.get("description", ""))
        expected = skill if root_file else os.path.basename(os.path.dirname(path))
        if not name:
            fail(short, "name missing")
        else:
            if len(name) > NAME_MAX or not NAME_RE.match(name):
                fail(short, "name must be lowercase letters, digits, single hyphens, 64 characters or fewer")
            if "claude" in name or "anthropic" in name:
                fail(short, "name contains a reserved word")
            if name != expected:
                fail(short, "name " + name + " does not equal folder " + expected)
        if not desc:
            fail(short, "description missing")
        else:
            if len(desc) > DESC_MAX:
                fail(short, "description is " + str(len(desc)) + " characters, over " + str(DESC_MAX))
            if TAG.search(desc) or TAG.search(name):
                fail(short, "XML tag in frontmatter")
            if not quoted and ": " in desc:
                fail(short, "unquoted description contains a colon and space")
        if root_file:
            notes.append("NOTE " + short + ": description " + str(len(desc)) + " characters")


def frozen_from_plan(path):
    text = read(path)
    match = re.search(r"## Frozen tool names\n(.*?)(?=\n## )", text, re.S)
    if not match:
        return None
    return set(t for t in re.findall(r"`([a-z0-9_]+)`", match.group(1)) if TOOL_RE.match(t))


def names_from_engine(path):
    tree = ast.parse(read(path))
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Dict):
            for key, value in zip(node.keys, node.values):
                if isinstance(key, ast.Constant) and key.value == "name" and isinstance(value, ast.Constant) and isinstance(value.value, str):
                    found.add(value.value)
        elif isinstance(node, ast.Call):
            for kw in node.keywords:
                if kw.arg == "name" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                    found.add(kw.value.value)
            if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                found.add(node.args[0].value)
    return set(n for n in found if TOOL_RE.match(n))


def names_from_tool_map(path):
    names = set()
    in_tools = False
    for line in read(path).split("\n"):
        if not line.startswith("|"):
            in_tools = False
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells and cells[0] == "Tool":
            in_tools = True
            continue
        if in_tools and cells and not set(cells[0]) <= set("-: "):
            names.update(t for t in re.findall(r"`([^`]+)`", cells[0]) if TOOL_RE.match(t))
    return names


def prefixes(names):
    return set(n.split("_", 1)[0] for n in names)


def check_drift():
    if not os.path.isfile(TOOL_MAP):
        fail("tool-map", "references/tool-map.md not found")
        return
    mapped = names_from_tool_map(TOOL_MAP)
    plan = os.environ.get("FORMCRAFT_PLAN", DEFAULT_PLAN)
    frozen = frozen_from_plan(plan) if os.path.isfile(plan) else None
    if frozen is None:
        notes.append("NOTE frozen list: plan not found, set FORMCRAFT_PLAN to compare")
    else:
        notes.append("NOTE frozen list: " + str(len(frozen)) + " names in the plan, " + str(len(mapped)) + " in tool-map")
        for name in sorted(frozen - mapped):
            fail("tool-map", "frozen tool missing from tool-map.md: " + name)
        for name in sorted(mapped - frozen):
            fail("tool-map", "tool in tool-map.md is not in the frozen list: " + name)
    reference = frozen
    if os.path.isfile(MCP_TOOLS):
        try:
            engine = names_from_engine(MCP_TOOLS)
        except (SyntaxError, OSError) as err:
            fail("mcp_tools.py", "cannot parse: " + str(err))
            engine = None
        if engine is not None:
            engine_direct = engine & (reference if reference else mapped)
            notes.append("NOTE mcp_tools.py: " + str(len(engine_direct)) + " engine tool names found")
            for name in sorted(engine - (reference if reference else mapped) - NOT_TOOLS):
                if name.split("_", 1)[0] in prefixes(mapped):
                    fail("mcp_tools.py", "engine tool name not in tool-map.md or the frozen list: " + name)
    else:
        notes.append("NOTE mcp_tools.py: not present, engine table not compared")
    known = reference if reference else mapped
    pre = prefixes(known)
    if os.path.isdir(DRIVING):
        for path in walk(DRIVING):
            if not path.endswith(".md"):
                continue
            for number, line in enumerate(read(path).split("\n"), 1):
                for token in re.findall(r"`([a-z0-9_]+)`", line):
                    if TOOL_RE.match(token) and token.split("_", 1)[0] in pre and token not in known and token not in NOT_TOOLS:
                        fail(os.path.relpath(path, ROOT) + ":" + str(number), "unknown tool name " + token)


def main():
    base = HERE
    folders = sorted(os.path.join(base, n) for n in os.listdir(base) if os.path.isdir(os.path.join(base, n)) and n not in JUNK)
    if not folders:
        fail(".claude/skills", "no skill folders")
    for folder in folders:
        check_skill(folder)
    check_drift()
    for line in notes:
        print(line)
    for line in failures:
        print(line)
    print("skills checked: " + str(len(folders)) + ", failures: " + str(len(failures)))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
