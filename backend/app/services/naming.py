from __future__ import annotations

import re
from datetime import datetime

from app.services import mediatypes

DEFAULT_SCHEME = "default"
DEFAULT_TEMPLATE = "{model}_{YYYY}-{MM}-{DD}-{HH}-{mm}-{SS}"
TOKENS = ("model", "name", "date", "time", "prompt", "kind", "project", "seed", "n", "YYYY", "YY", "MM", "DD", "HH", "mm", "SS", "batch_index")
MAX_STEM = 200
PROMPT_WORDS = 6
PROMPT_CHARS = 40
MAX_TEMPLATE = 200
TOKEN_PATTERN = re.compile(r"\{([A-Za-z_]+)\}")
UNSAFE = re.compile(r"[\\/:*?\"<>|`%'\x00-\x1f\x7f]")
RESERVED = frozenset({"CON", "PRN", "AUX", "NUL", *(f"COM{n}" for n in range(1, 10)), *(f"LPT{n}" for n in range(1, 10))})


class SchemeError(ValueError):
    pass


def validate_scheme(raw: str) -> str:
    scheme = raw.strip()
    if not scheme:
        raise SchemeError("The naming scheme cannot be empty.")
    if scheme == DEFAULT_SCHEME:
        return scheme
    if len(scheme) > MAX_TEMPLATE:
        raise SchemeError(f"The naming scheme can be at most {MAX_TEMPLATE} characters.")
    if ".." in scheme:
        raise SchemeError("The naming scheme cannot contain two dots in a row.")
    unknown = sorted({name for name in TOKEN_PATTERN.findall(scheme) if name not in TOKENS})
    if unknown:
        raise SchemeError(f"Unknown token {{{unknown[0]}}}. The tokens are {', '.join('{' + t + '}' for t in TOKENS)}.")
    leftover = TOKEN_PATTERN.sub("", scheme)
    if "{" in leftover or "}" in leftover:
        raise SchemeError("Braces must wrap a token name, for example {model}.")
    if UNSAFE.search(leftover):
        raise SchemeError("The naming scheme cannot contain / \\ : * ? \" < > | ` % ' or control characters.")
    sample = render(scheme, model="sample", name="sample", moment=datetime(2026, 1, 2, 3, 4, 5), index=1, count=1)
    if not sample.strip("._ "):
        raise SchemeError("The naming scheme would produce an empty file name.")
    if any(part.lower() in mediatypes.UNSAFE_EXTENSIONS for part in leftover.split(".")[1:]):
        raise SchemeError("The naming scheme cannot make a name that looks like a program or script.")
    return scheme


def slug(text: str | None, fallback: str = "") -> str:
    if not text:
        return fallback
    text = re.sub(r"(?<=\d)p(?=\d)", ".", text.strip().lower())
    text = re.sub(r"[^a-z0-9.]+", "-", text).strip("-.")
    return text[:80] or fallback


def clean(text: str) -> str:
    text = UNSAFE.sub("_", text)
    text = re.sub(r"\.{2,}", ".", text)
    text = re.sub(r"\s+", " ", text).strip(" .")
    text = text[:MAX_STEM].rstrip(" .")
    if text.split(".")[0].upper() in RESERVED:
        text = "_" + text
    return text


def prompt_words(text: str | None) -> str:
    words = re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).split()[:PROMPT_WORDS]
    return "-".join(words)[:PROMPT_CHARS].strip("-")


def defang(text: str) -> str:
    head, *rest = text.split(".")
    return head + "".join(("_" if part.lower() in mediatypes.UNSAFE_EXTENSIONS else ".") + part for part in rest)


def render(
    scheme: str,
    *,
    model: str | None,
    name: str | None,
    moment: datetime,
    index: int = 1,
    count: int = 1,
    prompt: str | None = None,
    kind: str | None = None,
    project: str | None = None,
    seed: int | str | None = None,
) -> str:
    template = DEFAULT_TEMPLATE if scheme == DEFAULT_SCHEME else scheme
    stem = slug(name)
    values = {
        "model": slug(model) or stem or "formcraft",
        "name": stem or "formcraft",
        "prompt": prompt_words(prompt),
        "kind": slug(kind),
        "project": slug(project),
        "seed": re.sub(r"[^0-9]", "", str(seed if seed is not None else ""))[:12],
        "n": str(index),
        "time": moment.strftime("%H-%M-%S"),
        "date": moment.strftime("%Y-%m-%d"),
        "YYYY": moment.strftime("%Y"),
        "YY": moment.strftime("%y"),
        "MM": moment.strftime("%m"),
        "DD": moment.strftime("%d"),
        "HH": moment.strftime("%H"),
        "mm": moment.strftime("%M"),
        "SS": moment.strftime("%S"),
        "batch_index": str(index),
    }
    text = TOKEN_PATTERN.sub(lambda m: values.get(m.group(1), ""), template)
    if count > 1 and "{batch_index}" not in template and "{n}" not in template:
        text = f"{text}_{index}"
    if any(not values.get(token, "x") for token in TOKEN_PATTERN.findall(template)):
        text = re.sub(r"([_-])[_-]+", r"\1", text).strip("_-")
    return defang(clean(text)) or "formcraft"
